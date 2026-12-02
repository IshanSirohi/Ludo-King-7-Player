import crypto from 'node:crypto';
import type { InitPlayerInput } from '@ludo/shared';
import type {
  BoardTheme,
  ChatMessage,
  ClientToServerEvents,
  ColorIndex,
  GameMode,
  GameState,
  PlayerCount,
  PlayerIdentityPayload,
  RoomConfig,
  RoomPlayerSlot,
  RoomState,
  ServerToClientEvents,
} from '@ludo/shared';
import type { Server } from 'socket.io';
import type { DataStore } from '../db/store';
import {
  BOT_AVATARS,
  BOT_NAMES,
  VALID_MODES,
  VALID_THEMES,
  buildChatMessage,
  normalizeRoomCode,
  sanitizeIdentity,
} from '../utils/shared';
import { GameSession } from './GameSession';

type TypedIO = Pick<Server<ClientToServerEvents, ServerToClientEvents>, 'to'>;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface GameRegistry {
  getSession(roomCode: string): GameSession | undefined;
  registerSession(session: GameSession): void;
  deleteSession(roomCode: string): void;
  size?(): number;
}

interface InternalRoom {
  code: string;
  hostId: string;
  config: RoomConfig;
  players: Array<RoomPlayerSlot & { socketId: string; sessionToken: string }>;
  kickedIds: Set<string>;
  status: 'waiting' | 'playing' | 'finished';
  graceTimers: Map<string, NodeJS.Timeout>;
}

function normalizePlayerCount(value: unknown, fallback: PlayerCount = 4): PlayerCount {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 7) {
    return value as PlayerCount;
  }
  return fallback;
}

function normalizeConfig(partial: Partial<RoomConfig> | undefined, base?: RoomConfig): RoomConfig {
  const mode: GameMode =
    partial?.mode && VALID_MODES.has(partial.mode) ? partial.mode : (base?.mode ?? 'classic');
  let playerCount = normalizePlayerCount(partial?.playerCount, base?.playerCount ?? 4);
  if (mode === 'teamup' && playerCount !== 4 && playerCount !== 6) {
    playerCount = 4;
  }
  const theme: BoardTheme =
    partial?.theme && VALID_THEMES.has(partial.theme) ? partial.theme : (base?.theme ?? 'classic-royal');
  const safePairs = typeof partial?.safePairs === 'boolean' ? partial.safePairs : (base?.safePairs ?? true);
  const quickWinCount: 1 | 2 =
    partial?.quickWinCount === 2 ? 2 : partial?.quickWinCount === 1 ? 1 : (base?.quickWinCount ?? 1);
  // Private room fillBots defaults to FALSE; entryFee/prizePool are always 0
  const fillBots = typeof partial?.fillBots === 'boolean' ? partial.fillBots : (base?.fillBots ?? false);

  return {
    playerCount,
    mode,
    theme,
    entryFee: 0,
    prizePool: 0,
    safePairs,
    quickWinCount,
    fillBots,
    isPrivate: true,
  };
}

function pickUnusedColor(taken: Set<ColorIndex>): ColorIndex {
  for (let c = 0; c <= 6; c++) {
    if (!taken.has(c as ColorIndex)) return c as ColorIndex;
  }
  return 0;
}

export class RoomManager {
  private static readonly MAX_ACTIVE_ROOMS = 2000;
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly socketToRoom = new Map<string, string>();
  private readonly cleanupTimers = new Map<string, NodeJS.Timeout>();
  private readonly io: TypedIO;
  private readonly store: DataStore;
  private readonly registry: GameRegistry;
  private readonly cleanupDelayMs: number;

  constructor(
    io: TypedIO,
    store: DataStore,
    registry: GameRegistry,
    options?: { cleanupDelayMs?: number },
  ) {
    this.io = io;
    this.store = store;
    this.registry = registry;
    this.cleanupDelayMs = options?.cleanupDelayMs ?? 60_000;
  }

  generateUniqueCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code) && !this.registry.getSession(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate unique room code');
  }

  getRoomState(roomCode: string): RoomState | null {
    const room = this.rooms.get(normalizeRoomCode(roomCode));
    return room ? this.toPublicRoom(room) : null;
  }

  isRoomMember(roomCode: string, socketId: string, playerId?: string): boolean {
    const code = normalizeRoomCode(roomCode);
    const room = this.rooms.get(code);
    if (room) {
      const slot = room.players.find((p) => p.socketId === socketId);
      if (slot && (!playerId || slot.id === playerId)) return true;
    }
    const session = this.registry.getSession(code);
    return session ? session.isMember(socketId, playerId) : false;
  }

  getInviteContext(
    socketId: string,
    rawRoomCode: string,
  ):
    | {
        ok: true;
        roomCode: string;
        mode: GameMode;
        playerCount: PlayerCount;
        memberIds: Set<string>;
        inviter: { id: string; name: string; avatar: string };
      }
    | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { ok: false, error: 'Match has already started' };
    const caller = room.players.find((p) => p.socketId === socketId);
    if (!caller) return { ok: false, error: 'You are not in this room' };
    if (room.players.length >= room.config.playerCount) {
      return { ok: false, error: 'Room is already full' };
    }
    return {
      ok: true,
      roomCode: room.code,
      mode: room.config.mode,
      playerCount: room.config.playerCount,
      memberIds: new Set(room.players.map((p) => p.id)),
      inviter: { id: caller.id, name: caller.name, avatar: caller.avatar },
    };
  }

  getRoomForSocket(socketId: string): string | undefined {
    return this.socketToRoom.get(socketId);
  }

  createRoom(
    socketId: string,
    rawPlayer: PlayerIdentityPayload,
    rawConfig: Partial<RoomConfig>,
  ): { ok: true; room: RoomState; sessionToken: string } | { ok: false; error: string } {
    if (this.rooms.size >= RoomManager.MAX_ACTIVE_ROOMS) {
      return { ok: false, error: 'Server room capacity reached, please try again shortly' };
    }
    const player = sanitizeIdentity(rawPlayer);
    if (!player) return { ok: false, error: 'Invalid player identity' };

    // Remove socket from any previous waiting room
    const prevCode = this.socketToRoom.get(socketId);
    if (prevCode) {
      this.leaveRoom(socketId, prevCode);
    }

    const code = this.generateUniqueCode();
    const config = normalizeConfig(rawConfig);
    const sessionToken = crypto.randomBytes(24).toString('hex');

    const room: InternalRoom = {
      code,
      hostId: player.id,
      config,
      players: [
        {
          id: player.id,
          name: player.name,
          avatar: player.avatar,
          country: player.country,
          color: 0,
          isBot: false,
          ready: true,
          connected: true,
          isHost: true,
          socketId,
          sessionToken,
        },
      ],
      kickedIds: new Set(),
      status: 'waiting',
      graceTimers: new Map(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, code);
    void this.store.ensureUser(player).catch(() => {});

    return { ok: true, room: this.toPublicRoom(room), sessionToken };
  }

  joinRoom(
    socketId: string,
    rawRoomCode: string,
    rawPlayer: PlayerIdentityPayload,
  ):
    | { ok: true; room: RoomState; gameState?: GameState; sessionToken: string }
    | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const player = sanitizeIdentity(rawPlayer);
    if (!code) return { ok: false, error: 'Room code is required' };
    if (!player) return { ok: false, error: 'Invalid player identity' };

    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found' };
    }

    // Check if player is rejoining an existing seat in this room
    const existing = room.players.find((p) => p.id === player.id);
    if (existing) {
      const prevCode = this.socketToRoom.get(socketId);
      if (prevCode && prevCode !== code) {
        this.leaveRoom(socketId, prevCode);
      }
      const grace = room.graceTimers.get(player.id);
      if (grace) {
        clearTimeout(grace);
        room.graceTimers.delete(player.id);
      }
      if (existing.socketId && existing.socketId !== socketId) {
        this.socketToRoom.delete(existing.socketId);
      }
      existing.socketId = socketId;
      existing.connected = true;
      existing.name = player.name;
      existing.avatar = player.avatar;
      this.socketToRoom.set(socketId, code);

      const session = this.registry.getSession(code);
      if (session) {
        session.bindSocket(socketId, player.id);
      }
      const pub = this.toPublicRoom(room);
      this.io.to(code).emit('room:state', pub);
      return {
        ok: true,
        room: pub,
        gameState: session?.getState(),
        sessionToken: existing.sessionToken,
      };
    }

    if (room.kickedIds.has(player.id)) {
      return { ok: false, error: 'You were removed from this room by the host' };
    }
    if (room.status !== 'waiting') {
      return { ok: false, error: 'Match has already started' };
    }
    if (room.players.length >= room.config.playerCount) {
      return { ok: false, error: 'Room is full' };
    }

    const prevCode = this.socketToRoom.get(socketId);
    if (prevCode && prevCode !== code) {
      this.leaveRoom(socketId, prevCode);
    }

    const takenColors = new Set(room.players.map((p) => p.color));
    const color = pickUnusedColor(takenColors);
    const sessionToken = crypto.randomBytes(24).toString('hex');

    room.players.push({
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      country: player.country,
      color,
      isBot: false,
      ready: false,
      connected: true,
      isHost: false,
      socketId,
      sessionToken,
    });

    this.socketToRoom.set(socketId, code);
    void this.store.ensureUser(player).catch(() => {});

    const pub = this.toPublicRoom(room);
    this.io.to(code).emit('room:state', pub);
    return { ok: true, room: pub, sessionToken };
  }

  updateConfig(
    socketId: string,
    rawRoomCode: string,
    patch: Partial<RoomConfig>,
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { ok: false, error: 'Cannot change settings after start' };

    const caller = room.players.find((p) => p.socketId === socketId);
    if (!caller || caller.id !== room.hostId) {
      return { ok: false, error: 'Only the host can update room settings' };
    }

    const nextConfig = normalizeConfig(patch, room.config);
    if (nextConfig.playerCount < room.players.length) {
      return { ok: false, error: 'Cannot set player count below currently joined players' };
    }

    room.config = nextConfig;
    const pub = this.toPublicRoom(room);
    this.io.to(code).emit('room:state', pub);
    return { ok: true, room: pub };
  }

  chooseColor(
    socketId: string,
    rawRoomCode: string,
    color: ColorIndex,
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { ok: false, error: 'Cannot change color after start' };
    if (!Number.isInteger(color) || color < 0 || color > 6) {
      return { ok: false, error: 'Invalid color index' };
    }

    const caller = room.players.find((p) => p.socketId === socketId);
    if (!caller) return { ok: false, error: 'Not a room member' };

    const takenByOther = room.players.some((p) => p.id !== caller.id && p.color === color);
    if (takenByOther) return { ok: false, error: 'Color already chosen by another player' };

    caller.color = color;
    const pub = this.toPublicRoom(room);
    this.io.to(code).emit('room:state', pub);
    return { ok: true, room: pub };
  }

  toggleReady(
    socketId: string,
    rawRoomCode: string,
    ready?: boolean,
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { ok: false, error: 'Match already started' };

    const caller = room.players.find((p) => p.socketId === socketId);
    if (!caller) return { ok: false, error: 'Not a room member' };

    caller.ready = ready !== undefined ? Boolean(ready) : !caller.ready;
    const pub = this.toPublicRoom(room);
    this.io.to(code).emit('room:state', pub);
    return { ok: true, room: pub };
  }

  kickPlayer(
    socketId: string,
    rawRoomCode: string,
    targetPlayerId: string,
  ): { ok: true; room: RoomState; kickedSocketId: string } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { ok: false, error: 'Cannot kick after match starts' };

    const caller = room.players.find((p) => p.socketId === socketId);
    if (!caller || caller.id !== room.hostId) {
      return { ok: false, error: 'Only the host can kick players' };
    }
    if (targetPlayerId === room.hostId) {
      return { ok: false, error: 'Host cannot kick themselves' };
    }

    const idx = room.players.findIndex((p) => p.id === targetPlayerId);
    if (idx === -1) return { ok: false, error: 'Player not found in room' };

    const [removed] = room.players.splice(idx, 1);
    room.kickedIds.add(removed.id);
    const grace = room.graceTimers.get(removed.id);
    if (grace) {
      clearTimeout(grace);
      room.graceTimers.delete(removed.id);
    }
    this.socketToRoom.delete(removed.socketId);
    this.io.to(removed.socketId).emit('room:closed', { roomCode: code, reason: 'Removed by host' });

    const pub = this.toPublicRoom(room);
    this.io.to(code).emit('room:state', pub);
    return { ok: true, room: pub, kickedSocketId: removed.socketId };
  }

  startMatch(
    socketId: string,
    rawRoomCode: string,
  ): { ok: true; session: GameSession; gameState: GameState } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.status !== 'waiting') return { ok: false, error: 'Match already started' };

    const caller = room.players.find((p) => p.socketId === socketId);
    if (!caller || caller.id !== room.hostId) {
      return { ok: false, error: 'Only the host can start the match' };
    }
    if (room.players.length < 2) {
      return { ok: false, error: 'Need at least 2 players to start' };
    }

    const plannedPlayerCount = room.config.fillBots
      ? Math.max(room.players.length, room.config.playerCount)
      : room.players.length;
    if (room.config.mode === 'teamup' && plannedPlayerCount !== 4 && plannedPlayerCount !== 6) {
      return { ok: false, error: 'Team-Up mode requires 4 or 6 players (or enable Fill Bots)' };
    }

    // Clear waiting grace timers
    for (const timer of room.graceTimers.values()) clearTimeout(timer);
    room.graceTimers.clear();

    const inputs: InitPlayerInput[] = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      country: p.country,
      color: p.color,
      isBot: false,
      ready: p.ready,
      connected: p.connected,
      autoMove: false,
    }));

    const sessionTokensByPlayer = new Map<string, string>();
    for (const p of room.players) {
      sessionTokensByPlayer.set(p.id, p.sessionToken);
    }

    // Only add bots if host explicitly enabled fillBots
    if (room.config.fillBots && inputs.length < room.config.playerCount) {
      const takenColors = new Set<ColorIndex>(inputs.map((i) => i.color));
      let botSeq = 0;
      while (inputs.length < room.config.playerCount) {
        const color = pickUnusedColor(takenColors);
        takenColors.add(color);
        inputs.push({
          id: `bot-${code}-${botSeq}`,
          name: BOT_NAMES[botSeq % BOT_NAMES.length],
          avatar: BOT_AVATARS[botSeq % BOT_AVATARS.length],
          color,
          isBot: true,
          ready: true,
          connected: true,
          autoMove: false,
        });
        botSeq++;
      }
    }

    const effectiveConfig: RoomConfig = {
      ...room.config,
      playerCount: inputs.length as PlayerCount,
      entryFee: 0,
      prizePool: 0,
      isPrivate: true,
    };
    room.config = effectiveConfig;
    room.status = 'playing';

    const session = new GameSession({
      roomCode: code,
      config: effectiveConfig,
      players: inputs,
      sessionTokensByPlayer,
      io: this.io,
      store: this.store,
      onFinished: () => {
        const r = this.rooms.get(code);
        if (r) {
          r.status = 'finished';
          this.io.to(code).emit('room:state', this.toPublicRoom(r));
        }
        this.scheduleRoomCleanup(code);
      },
    });

    for (const p of room.players) {
      session.bindSocket(p.socketId, p.id);
    }

    this.registry.registerSession(session);
    session.start();

    const gameState = session.getState();
    this.io.to(code).emit('room:state', this.toPublicRoom(room));
    this.io.to(code).emit('game:state', gameState);

    return { ok: true, session, gameState };
  }

  leaveRoom(socketId: string, rawRoomCode?: string): void {
    const code = normalizeRoomCode(rawRoomCode) || normalizeRoomCode(this.socketToRoom.get(socketId));
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) {
      this.socketToRoom.delete(socketId);
      return;
    }

    const idx = room.players.findIndex((p) => p.socketId === socketId);
    if (idx === -1) return;

    this.socketToRoom.delete(socketId);

    if (room.status === 'playing') {
      // During an active match, treat disconnect/leave as temporary disconnect unless resigned
      room.players[idx].connected = false;
      return;
    }

    const [removed] = room.players.splice(idx, 1);
    const grace = room.graceTimers.get(removed.id);
    if (grace) {
      clearTimeout(grace);
      room.graceTimers.delete(removed.id);
    }

    if (room.players.length === 0) {
      this.removeRoom(code, 'Room empty');
      return;
    }

    if (removed.id === room.hostId) {
      const nextHost = room.players.find((p) => p.connected) ?? room.players[0];
      room.hostId = nextHost.id;
      for (const p of room.players) {
        p.isHost = p.id === nextHost.id;
      }
      nextHost.ready = true;
    }

    this.io.to(code).emit('room:state', this.toPublicRoom(room));
  }

  handleDisconnect(socketId: string): void {
    const code = this.socketToRoom.get(socketId);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) {
      this.socketToRoom.delete(socketId);
      return;
    }

    const player = room.players.find((p) => p.socketId === socketId);
    if (!player) return;

    player.connected = false;

    if (room.status === 'waiting') {
      this.io.to(code).emit('room:state', this.toPublicRoom(room));
      const timer = setTimeout(() => {
        const currentRoom = this.rooms.get(code);
        if (!currentRoom || currentRoom.status !== 'waiting') return;
        const target = currentRoom.players.find((p) => p.id === player.id);
        if (target && !target.connected) {
          this.leaveRoom(target.socketId, code);
        }
      }, 10_000);
      room.graceTimers.set(player.id, timer);
    }
  }

  createWaitingRoomChat(socketId: string, rawRoomCode: string, kind: ChatMessage['kind'], rawText: string): ChatMessage | null {
    const code = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(code);
    if (!room) return null;
    const player = room.players.find((p) => p.socketId === socketId);
    if (!player) return null;

    return buildChatMessage({
      roomCode: code,
      senderId: player.id,
      senderName: player.name,
      senderColor: player.color,
      kind,
      rawText,
    });
  }

  attachReconnectToRoom(roomCode: string, socketId: string, playerId: string): RoomState | undefined {
    const room = this.rooms.get(normalizeRoomCode(roomCode));
    if (!room) return undefined;
    const slot = room.players.find((p) => p.id === playerId);
    if (!slot) return undefined;
    if (slot.socketId && slot.socketId !== socketId) {
      this.socketToRoom.delete(slot.socketId);
    }
    slot.socketId = socketId;
    slot.connected = true;
    this.socketToRoom.set(socketId, room.code);
    return this.toPublicRoom(room);
  }

  private scheduleRoomCleanup(code: string): void {
    const existing = this.cleanupTimers.get(code);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.cleanupTimers.delete(code);
      this.registry.deleteSession(code);
      this.removeRoom(code);
    }, this.cleanupDelayMs);
    timer.unref?.();
    this.cleanupTimers.set(code, timer);
  }

  private removeRoom(code: string, closeReason?: string): void {
    const cleanupTimer = this.cleanupTimers.get(code);
    if (cleanupTimer) {
      clearTimeout(cleanupTimer);
      this.cleanupTimers.delete(code);
    }
    const room = this.rooms.get(code);
    if (!room) return;
    for (const timer of room.graceTimers.values()) clearTimeout(timer);
    room.graceTimers.clear();
    for (const p of room.players) {
      if (this.socketToRoom.get(p.socketId) === code) {
        this.socketToRoom.delete(p.socketId);
      }
    }
    this.rooms.delete(code);
    if (closeReason) {
      this.io.to(code).emit('room:closed', { roomCode: code, reason: closeReason });
    }
  }

  destroy(): void {
    for (const timer of this.cleanupTimers.values()) clearTimeout(timer);
    this.cleanupTimers.clear();
    for (const room of this.rooms.values()) {
      for (const timer of room.graceTimers.values()) clearTimeout(timer);
      room.graceTimers.clear();
    }
    this.rooms.clear();
    this.socketToRoom.clear();
  }

  private toPublicRoom(room: InternalRoom): RoomState {
    return {
      code: room.code,
      hostId: room.hostId,
      config: { ...room.config },
      status: room.status,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        country: p.country,
        color: p.color,
        isBot: p.isBot,
        ready: p.ready,
        connected: p.connected,
        isHost: p.id === room.hostId,
      })),
    };
  }
}
