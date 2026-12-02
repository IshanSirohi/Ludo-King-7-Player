import crypto from 'node:crypto';
import type { InitPlayerInput } from '@ludo/shared';
import type {
  ClientToServerEvents,
  ColorIndex,
  GameMode,
  PlayerCount,
  PlayerIdentityPayload,
  QueueStatus,
  RoomConfig,
  ServerToClientEvents,
} from '@ludo/shared';
import type { Server } from 'socket.io';
import type { DataStore } from '../db/store';
import {
  BOT_AVATARS,
  BOT_NAMES,
  VALID_ENTRY_FEES,
  VALID_MODES,
  sanitizeIdentity,
} from '../utils/shared';
import { GameSession } from './GameSession';
import type { GameRegistry, RoomManager } from './RoomManager';

type TypedIO = Pick<Server<ClientToServerEvents, ServerToClientEvents>, 'to'> & {
  sockets?: {
    sockets: Map<string, { join(room: string): void }>;
  };
};

interface QueueEntry {
  socketId: string;
  player: PlayerIdentityPayload;
  key: string;
  mode: GameMode;
  playerCount: PlayerCount;
  entryFee: number;
  joinedAt: number;
}

function makeQueueKey(playerCount: PlayerCount, mode: GameMode, entryFee: number): string {
  return `${playerCount}:${mode}:${entryFee}`;
}

export class Matchmaker {
  /** queueKey -> entries */
  private readonly queues = new Map<string, QueueEntry[]>();
  /** socketId -> queueKey */
  private readonly socketQueue = new Map<string, string>();
  private readonly cleanupTimers = new Map<string, NodeJS.Timeout>();
  private readonly io: TypedIO;
  private readonly store: DataStore;
  private readonly rooms: RoomManager;
  private readonly registry: GameRegistry;
  private readonly cleanupDelayMs: number;

  constructor(
    io: TypedIO,
    store: DataStore,
    rooms: RoomManager,
    registry: GameRegistry,
    options?: { cleanupDelayMs?: number },
  ) {
    this.io = io;
    this.store = store;
    this.rooms = rooms;
    this.registry = registry;
    this.cleanupDelayMs = options?.cleanupDelayMs ?? 60_000;
  }

  getQueueStatus(playerCount: PlayerCount, mode: GameMode, entryFee: number): QueueStatus {
    const key = makeQueueKey(playerCount, mode, entryFee);
    const list = this.queues.get(key) ?? [];
    return {
      mode,
      playerCount,
      entryFee,
      playersFound: list.length,
      playersNeeded: playerCount,
      previews: list.map((e) => ({
        id: e.player.id,
        name: e.player.name,
        avatar: e.player.avatar,
      })),
    };
  }

  async joinQueue(
    socketId: string,
    payload: {
      player: PlayerIdentityPayload;
      mode: GameMode;
      playerCount: PlayerCount;
      entryFee: number;
    },
  ): Promise<{ ok: true; matched: boolean } | { ok: false; error: string }> {
    if (!payload || typeof payload !== 'object') {
      this.io.to(socketId).emit('queue:error', { message: 'Invalid queue payload' });
      return { ok: false, error: 'Invalid queue payload' };
    }
    const { player, mode, playerCount, entryFee } = payload;
    const cleanPlayer = sanitizeIdentity(player);
    if (!cleanPlayer) {
      this.io.to(socketId).emit('queue:error', { message: 'Invalid player identity' });
      return { ok: false, error: 'Invalid player identity' };
    }
    if (!VALID_MODES.has(mode)) {
      this.io.to(socketId).emit('queue:error', { message: 'Invalid game mode' });
      return { ok: false, error: 'Invalid game mode' };
    }
    if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 7) {
      this.io.to(socketId).emit('queue:error', { message: 'Player count must be 2 to 7' });
      return { ok: false, error: 'Player count must be 2 to 7' };
    }
    if (mode === 'teamup' && playerCount !== 4 && playerCount !== 6) {
      this.io.to(socketId).emit('queue:error', { message: 'Team-Up requires 4 or 6 players' });
      return { ok: false, error: 'Team-Up requires 4 or 6 players' };
    }
    if (!Number.isFinite(entryFee) || !VALID_ENTRY_FEES.has(entryFee)) {
      this.io.to(socketId).emit('queue:error', { message: 'Invalid entry fee tier' });
      return { ok: false, error: 'Invalid entry fee' };
    }

    const user = await this.store.ensureUser(cleanPlayer);
    if (this.io.sockets && !this.io.sockets.sockets.has(socketId)) {
      return { ok: false, error: 'Socket disconnected' };
    }
    if (entryFee > 0 && user.coins < entryFee) {
      this.io.to(socketId).emit('queue:error', { message: 'Insufficient coins for this entry tier' });
      return { ok: false, error: 'Insufficient coins for this entry tier' };
    }

    // Leave any existing queue first
    this.leaveQueue(socketId);

    const key = makeQueueKey(playerCount, mode, entryFee);
    let bucket = this.queues.get(key);
    if (!bucket) {
      bucket = [];
      this.queues.set(key, bucket);
    }

    // Remove duplicate player id if already queued on a stale socket
    const dupIdx = bucket.findIndex((e) => e.player.id === cleanPlayer.id);
    if (dupIdx !== -1) {
      const [old] = bucket.splice(dupIdx, 1);
      this.socketQueue.delete(old.socketId);
    }

    bucket.push({
      socketId,
      player: cleanPlayer,
      key,
      mode,
      playerCount,
      entryFee,
      joinedAt: Date.now(),
    });
    this.socketQueue.set(socketId, key);

    if (bucket.length >= playerCount) {
      const matched = bucket.splice(0, playerCount);
      for (const entry of matched) {
        this.socketQueue.delete(entry.socketId);
      }
      if (bucket.length === 0) {
        this.queues.delete(key);
      } else {
        this.broadcastBucketStatus(bucket, playerCount, mode, entryFee);
      }
      const roomCode = await this.launchMatch(matched, mode, playerCount, entryFee);
      if (!roomCode) {
        return { ok: false, error: 'Failed to collect entry fee for match' };
      }
      return { ok: true, matched: true };
    }

    this.broadcastBucketStatus(bucket, playerCount, mode, entryFee);
    return { ok: true, matched: false };
  }

  leaveQueue(socketId: string): void {
    const key = this.socketQueue.get(socketId);
    if (!key) return;
    this.socketQueue.delete(socketId);

    const bucket = this.queues.get(key);
    if (!bucket) return;

    const idx = bucket.findIndex((e) => e.socketId === socketId);
    if (idx === -1) return;

    const [removed] = bucket.splice(idx, 1);
    if (bucket.length === 0) {
      this.queues.delete(key);
    } else {
      this.broadcastBucketStatus(bucket, removed.playerCount, removed.mode, removed.entryFee);
    }
  }

  async quickDemoFillBots(socketId: string): Promise<{ ok: true; roomCode: string } | { ok: false; error: string }> {
    const key = this.socketQueue.get(socketId);
    if (!key) {
      this.io.to(socketId).emit('queue:error', { message: 'Join a matchmaking queue first' });
      return { ok: false, error: 'Not currently in a queue' };
    }

    const bucket = this.queues.get(key);
    const idx = bucket ? bucket.findIndex((e) => e.socketId === socketId) : -1;
    if (!bucket || idx === -1) {
      this.socketQueue.delete(socketId);
      return { ok: false, error: 'Queue entry not found' };
    }

    const [entry] = bucket.splice(idx, 1);
    this.socketQueue.delete(socketId);

    if (bucket.length === 0) {
      this.queues.delete(key);
    } else {
      this.broadcastBucketStatus(bucket, entry.playerCount, entry.mode, entry.entryFee);
    }

    const roomCode = await this.launchMatch([entry], entry.mode, entry.playerCount, entry.entryFee, true);
    if (!roomCode) {
      return { ok: false, error: 'Failed to launch demo match' };
    }
    return { ok: true, roomCode };
  }

  handleDisconnect(socketId: string): void {
    this.leaveQueue(socketId);
  }

  destroy(): void {
    for (const timer of this.cleanupTimers.values()) {
      clearTimeout(timer);
    }
    this.cleanupTimers.clear();
  }

  private broadcastBucketStatus(
    bucket: QueueEntry[],
    playerCount: PlayerCount,
    mode: GameMode,
    entryFee: number,
  ): void {
    const status: QueueStatus = {
      mode,
      playerCount,
      entryFee,
      playersFound: bucket.length,
      playersNeeded: playerCount,
      previews: bucket.map((e) => ({
        id: e.player.id,
        name: e.player.name,
        avatar: e.player.avatar,
      })),
    };
    for (const entry of bucket) {
      this.io.to(entry.socketId).emit('queue:status', status);
    }
  }

  private async launchMatch(
    humans: QueueEntry[],
    mode: GameMode,
    playerCount: PlayerCount,
    entryFee: number,
    fillBots = false,
  ): Promise<string | null> {
    if (this.registry.size && this.registry.size() >= 2000) {
      for (const h of humans) {
        this.io.to(h.socketId).emit('queue:error', { message: 'Server is at match capacity, please retry shortly' });
      }
      return null;
    }
    const effectiveEntryFee = fillBots ? 0 : entryFee;
    const roomCode = this.rooms.generateUniqueCode();
    const config: RoomConfig = {
      playerCount,
      mode,
      theme: 'classic-royal',
      entryFee: effectiveEntryFee,
      prizePool: effectiveEntryFee * playerCount,
      safePairs: true,
      quickWinCount: 1,
      fillBots,
      isPrivate: false,
    };

    const inputs: InitPlayerInput[] = [];
    const sessionTokensByPlayer = new Map<string, string>();

    humans.forEach((h, i) => {
      const token = crypto.randomBytes(24).toString('hex');
      sessionTokensByPlayer.set(h.player.id, token);
      inputs.push({
        id: h.player.id,
        name: h.player.name,
        avatar: h.player.avatar,
        country: h.player.country,
        color: i as ColorIndex,
        isBot: false,
        ready: true,
        connected: true,
        autoMove: false,
      });
    });

    if (fillBots) {
      let botIdx = 0;
      while (inputs.length < playerCount) {
        inputs.push({
          id: `bot-${roomCode}-${botIdx}`,
          name: BOT_NAMES[botIdx % BOT_NAMES.length],
          avatar: BOT_AVATARS[botIdx % BOT_AVATARS.length],
          color: inputs.length as ColorIndex,
          isBot: true,
          ready: true,
          connected: true,
          autoMove: false,
        });
        botIdx++;
      }
    }

    if (effectiveEntryFee > 0) {
      const debitedIds: string[] = [];
      for (const h of humans) {
        try {
          const updated = await this.store.adjustCoins(h.player.id, -effectiveEntryFee);
          if (!updated) {
            throw new Error('Player account not found');
          }
          debitedIds.push(h.player.id);
        } catch (err) {
          for (const uid of debitedIds) {
            try {
              await this.store.adjustCoins(uid, effectiveEntryFee);
            } catch {
              // Best-effort rollback
            }
          }
          const failMsg = err instanceof Error ? err.message : 'Insufficient coins for entry fee';
          for (const peer of humans) {
            this.io.to(peer.socketId).emit('queue:error', {
              message:
                peer.socketId === h.socketId
                  ? failMsg
                  : 'Match cancelled: a player lacked sufficient coins. Please search again.',
            });
          }
          return null;
        }
      }
    }

    const session = new GameSession({
      roomCode,
      config,
      players: inputs,
      sessionTokensByPlayer,
      io: this.io,
      store: this.store,
      onFinished: () => {
        const existing = this.cleanupTimers.get(roomCode);
        if (existing) clearTimeout(existing);
        const timer = setTimeout(() => {
          this.cleanupTimers.delete(roomCode);
          this.registry.deleteSession(roomCode);
        }, this.cleanupDelayMs);
        timer.unref?.();
        this.cleanupTimers.set(roomCode, timer);
      },
    });

    for (const h of humans) {
      session.bindSocket(h.socketId, h.player.id);
      this.io.sockets?.sockets.get(h.socketId)?.join(roomCode);
    }

    this.registry.registerSession(session);
    session.start();

    const gameState = session.getState();
    for (const h of humans) {
      const sessionToken = sessionTokensByPlayer.get(h.player.id)!;
      this.io.to(h.socketId).emit('queue:matched', {
        roomCode,
        gameState,
        sessionToken,
      });
    }

    return roomCode;
  }
}
