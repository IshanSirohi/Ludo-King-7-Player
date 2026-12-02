import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import cors from 'cors';
import express, { type Express } from 'express';
import { Server, type Socket } from 'socket.io';
import type { ClientToServerEvents, PlayerIdentityPayload, ServerToClientEvents } from '@ludo/shared';
import { createStore, type DataStore } from './db/store';
import type { GameSession } from './managers/GameSession';
import { Matchmaker } from './managers/Matchmaker';
import { RoomManager, type GameRegistry } from './managers/RoomManager';
import { VoiceSignaling } from './managers/VoiceSignaling';
import { createApiRouter } from './routes/api';
import {
  SlidingWindowLimiter,
  asRecord,
  extractBearerToken,
  isRecord,
  normalizeRoomCode,
  resolveJwtSecret,
  verifyAuthToken,
} from './utils/shared';

interface SocketData {
  userId: string;
}

class InMemoryGameRegistry implements GameRegistry {
  private readonly sessions = new Map<string, GameSession>();

  getSession(roomCode: string): GameSession | undefined {
    return this.sessions.get(roomCode.trim().toUpperCase());
  }

  registerSession(session: GameSession): void {
    this.sessions.set(session.roomCode.toUpperCase(), session);
  }

  deleteSession(roomCode: string): void {
    const code = roomCode.trim().toUpperCase();
    const existing = this.sessions.get(code);
    if (existing) {
      existing.destroy();
      this.sessions.delete(code);
    }
  }

  size(): number {
    return this.sessions.size;
  }

  findSessionForSocket(socketId: string): GameSession | undefined {
    for (const session of this.sessions.values()) {
      if (session.isMember(socketId)) return session;
    }
    return undefined;
  }

  destroyAll(): void {
    for (const session of this.sessions.values()) {
      session.destroy();
    }
    this.sessions.clear();
  }
}

export interface LudoServerInstance {
  app: Express;
  httpServer: http.Server;
  io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  store: DataStore;
  rooms: RoomManager;
  matchmaker: Matchmaker;
  voice: VoiceSignaling;
  registry: InMemoryGameRegistry;
  start(port?: number): Promise<number>;
  stop(): Promise<void>;
}

function createCorsOriginValidator(corsOriginOption?: string) {
  const raw = (corsOriginOption ?? process.env.CORS_ORIGIN ?? '').trim();
  const allowlist = new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const isProd = process.env.NODE_ENV === 'production';

  const isAllowed = (origin: string | undefined): boolean => {
    if (!origin) return true;
    if ((!isProd && allowlist.has('*')) || allowlist.has(origin)) return true;
    if (!isProd) {
      try {
        const parsed = new URL(origin);
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1')
        ) {
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  };

  return {
    origin(origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) {
      callback(null, isAllowed(origin));
    },
    credentials: true,
  };
}

export async function createLudoServer(options?: {
  mongoUri?: string;
  jsonPath?: string | null;
  jwtSecret?: string;
  corsOrigin?: string;
  cleanupDelayMs?: number;
}): Promise<LudoServerInstance> {
  const jwtSecret = resolveJwtSecret(options?.jwtSecret);
  const corsOptions = createCorsOriginValidator(options?.corsOrigin);

  const store = createStore({
    mongoUri: options?.mongoUri,
    jsonPath: options?.jsonPath,
  });
  await store.init();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '256kb' }));

  const httpServer = http.createServer(app);
  httpServer.requestTimeout = 15_000;
  httpServer.headersTimeout = 10_000;
  httpServer.keepAliveTimeout = 65_000;

  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(
    httpServer,
    {
      cors: corsOptions,
      maxHttpBufferSize: 64 * 1024,
      perMessageDeflate: { threshold: 512 },
      pingInterval: 20_000,
      pingTimeout: 25_000,
    },
  );

  const registry = new InMemoryGameRegistry();
  const rooms = new RoomManager(io, store, registry, { cleanupDelayMs: options?.cleanupDelayMs });
  const matchmaker = new Matchmaker(io, store, rooms, registry, { cleanupDelayMs: options?.cleanupDelayMs });
  const voice = new VoiceSignaling(io, {
    isRoomMember: (roomCode, socketId, playerId) => rooms.isRoomMember(roomCode, socketId, playerId),
  });

  const MAX_SOCKETS_PER_IP = 25;
  const resolveSocketIp = (
    socket: Pick<Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>, 'handshake'>,
  ): string => {
    const rawAddr = socket.handshake.address || 'unknown';
    const clean = rawAddr.replace(/^::ffff:/i, '');
    const isProxy =
      clean === '127.0.0.1' ||
      clean === '::1' ||
      clean.startsWith('10.') ||
      clean.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(clean) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(clean);
    if (isProxy) {
      const xff = socket.handshake.headers?.['x-forwarded-for'];
      const header = Array.isArray(xff) ? xff[xff.length - 1] : xff;
      if (typeof header === 'string' && header.trim()) {
        const parts = header.split(',').map((s) => s.trim()).filter(Boolean);
        if (parts.length > 0) return parts[parts.length - 1];
      }
    }
    return rawAddr;
  };
  const chatLimiter = new SlidingWindowLimiter(8, 5_000);
  const voiceLimiter = new SlidingWindowLimiter(60, 5_000);
  const roomLimiter = new SlidingWindowLimiter(10, 60_000);
  const roomIpLimiter = new SlidingWindowLimiter(15, 60_000);
  const reconnectLimiter = new SlidingWindowLimiter(10, 60_000);
  const userSockets = new Map<string, Set<string>>();
  const ipSockets = new Map<string, Set<string>>();

  app.use(
    '/api',
    createApiRouter({
      store,
      jwtSecret,
      isUserOnline: (uid) => (userSockets.get(uid)?.size ?? 0) > 0,
    }),
  );

  io.use((socket, next) => {
    const ipKey = resolveSocketIp(socket);
    if ((ipSockets.get(ipKey)?.size ?? 0) >= MAX_SOCKETS_PER_IP) {
      next(new Error('Too many concurrent connections'));
      return;
    }
    const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token.trim() : '';
    const headerToken = extractBearerToken(socket.handshake.headers?.authorization);
    const token = authToken || headerToken || '';
    const userId = token ? verifyAuthToken(token, jwtSecret) : null;
    if (!userId) {
      next(new Error('Authentication required'));
      return;
    }
    socket.data.userId = userId;
    next();
  });

  const leavePriorContext = (
    socket: Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>,
    exceptRoomCode?: string,
  ) => {
    const keep = exceptRoomCode?.trim().toUpperCase();
    const prevRoom = rooms.getRoomForSocket(socket.id);
    if (prevRoom && prevRoom !== keep) {
      voice.leaveChannel(socket.id, prevRoom);
      rooms.leaveRoom(socket.id, prevRoom);
      void socket.leave(prevRoom);
    }
    const prevVoiceRoom = voice.getRoomForSocket(socket.id);
    if (prevVoiceRoom && prevVoiceRoom !== keep) {
      voice.leaveChannel(socket.id, prevVoiceRoom);
    }
    for (const joined of socket.rooms) {
      if (joined !== socket.id && joined !== keep) {
        void socket.leave(joined);
      }
    }
  };

  io.on('connection', (socket) => {
    const ipKey = resolveSocketIp(socket);
    const ipSet = ipSockets.get(ipKey) ?? new Set<string>();
    ipSet.add(socket.id);
    ipSockets.set(ipKey, ipSet);

    const activeSet = userSockets.get(socket.data.userId) ?? new Set<string>();
    activeSet.add(socket.id);
    userSockets.set(socket.data.userId, activeSet);

    const socketEventLimiter = new SlidingWindowLimiter(35, 5_000);
    socket.use(([event], next) => {
      // High-rate WebRTC trickle ICE / mute events are bounded by voiceLimiter below
      if (typeof event === 'string' && event.startsWith('voice:')) {
        next();
        return;
      }
      if (!socketEventLimiter.consume(socket.id).allowed) {
        next(new Error('Rate limit exceeded'));
        return;
      }
      next();
    });

    const forcePlayerIdentity = (rawPlayer: unknown): PlayerIdentityPayload => {
      const p = isRecord(rawPlayer) ? rawPlayer : {};
      return {
        id: socket.data.userId,
        name: typeof p.name === 'string' ? p.name : 'Player',
        avatar: typeof p.avatar === 'string' ? p.avatar : '👑',
        country: typeof p.country === 'string' ? p.country : undefined,
      };
    };

    socket.on('room:create', (payload, ack) => {
      try {
        if (
          !roomLimiter.consume(socket.data.userId || socket.id).allowed ||
          !roomIpLimiter.consume(ipKey).allowed
        ) {
          const error = 'Too many rooms created recently, please wait a moment';
          socket.emit('room:error', { message: error });
          if (typeof ack === 'function') ack({ ok: false, error });
          return;
        }
        const safePayload = asRecord(payload);
        matchmaker.leaveQueue(socket.id);
        const res = rooms.createRoom(
          socket.id,
          forcePlayerIdentity(safePayload.player),
          asRecord(safePayload.config),
        );
        if (!res.ok) {
          socket.emit('room:error', { message: res.error });
          if (typeof ack === 'function') ack({ ok: false, error: res.error });
          return;
        }
        leavePriorContext(socket, res.room.code);
        void socket.join(res.room.code);
        socket.emit('room:state', res.room);
        if (typeof ack === 'function') ack({ ok: true, room: res.room, sessionToken: res.sessionToken });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create room';
        socket.emit('room:error', { message });
        if (typeof ack === 'function') ack({ ok: false, error: message });
      }
    });

    socket.on('room:join', (payload, ack) => {
      try {
        const safePayload = asRecord(payload);
        const code = normalizeRoomCode(safePayload.roomCode);
        matchmaker.leaveQueue(socket.id);
        const res = rooms.joinRoom(socket.id, code, forcePlayerIdentity(safePayload.player));
        if (!res.ok) {
          socket.emit('room:error', { message: res.error });
          if (typeof ack === 'function') ack({ ok: false, error: res.error });
          return;
        }
        leavePriorContext(socket, res.room.code);
        void socket.join(res.room.code);
        socket.emit('room:state', res.room);
        if (res.gameState) {
          socket.emit('game:state', res.gameState);
        }
        const participants = voice.getParticipants(res.room.code);
        if (participants.length > 0) {
          socket.emit('voice:participants', { roomCode: res.room.code, participants });
        }
        if (typeof ack === 'function') ack({ ok: true, room: res.room, gameState: res.gameState, sessionToken: res.sessionToken });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to join room';
        socket.emit('room:error', { message });
        if (typeof ack === 'function') ack({ ok: false, error: message });
      }
    });

    socket.on('room:leave', (payload) => {
      const code = normalizeRoomCode(asRecord(payload).roomCode);
      if (code) {
        voice.leaveChannel(socket.id, code);
        rooms.leaveRoom(socket.id, code);
        registry.getSession(code)?.handleDisconnect(socket.id);
        void socket.leave(code);
      } else {
        leavePriorContext(socket);
      }
    });

    socket.on('room:update-config', (payload) => {
      const safe = asRecord(payload);
      const res = rooms.updateConfig(
        socket.id,
        normalizeRoomCode(safe.roomCode),
        asRecord(safe.config),
      );
      if (!res.ok) socket.emit('room:error', { message: res.error });
    });

    socket.on('room:choose-color', (payload) => {
      const safe = asRecord(payload);
      const res = rooms.chooseColor(socket.id, normalizeRoomCode(safe.roomCode), safe.color as never);
      if (!res.ok) socket.emit('room:error', { message: res.error });
    });

    socket.on('room:toggle-ready', (payload) => {
      const safe = asRecord(payload);
      const res = rooms.toggleReady(
        socket.id,
        normalizeRoomCode(safe.roomCode),
        typeof safe.ready === 'boolean' ? safe.ready : undefined,
      );
      if (!res.ok) socket.emit('room:error', { message: res.error });
    });

    socket.on('room:kick', (payload) => {
      const safe = asRecord(payload);
      const code = normalizeRoomCode(safe.roomCode);
      const targetId = typeof safe.targetPlayerId === 'string' ? safe.targetPlayerId : '';
      const res = rooms.kickPlayer(socket.id, code, targetId);
      if (!res.ok) {
        socket.emit('room:error', { message: res.error });
        return;
      }
      voice.leaveChannel(res.kickedSocketId, code);
      void io.sockets.sockets.get(res.kickedSocketId)?.leave(code);
    });

    socket.on('room:start', (payload, ack) => {
      try {
        const code = normalizeRoomCode(asRecord(payload).roomCode);
        const res = rooms.startMatch(socket.id, code);
        if (!res.ok) {
          socket.emit('room:error', { message: res.error });
          if (typeof ack === 'function') ack({ ok: false, error: res.error });
          return;
        }
        if (typeof ack === 'function') ack({ ok: true, gameState: res.gameState });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to start match';
        socket.emit('room:error', { message });
        if (typeof ack === 'function') ack({ ok: false, error: message });
      }
    });

    socket.on('room:invite', (payload, ack) => {
      const safe = asRecord(payload);
      const roomCode = normalizeRoomCode(safe.roomCode);
      const targetUserId = typeof safe.targetUserId === 'string' ? safe.targetUserId.trim() : '';
      if (!roomCode || !targetUserId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Invalid invite request' });
        return;
      }
      if (targetUserId === socket.data.userId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Cannot invite yourself' });
        return;
      }
      if (!chatLimiter.consume(socket.data.userId || socket.id).allowed) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Slow down! Too many invites sent.' });
        return;
      }
      const ctx = rooms.getInviteContext(socket.id, roomCode);
      if (!ctx.ok) {
        if (typeof ack === 'function') ack({ ok: false, error: ctx.error });
        return;
      }
      if (ctx.memberIds.has(targetUserId)) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Player is already in the room' });
        return;
      }
      void (async () => {
        try {
          const callerProfile = await store.getUserById(socket.data.userId);
          if (!callerProfile || !callerProfile.friends.includes(targetUserId)) {
            if (typeof ack === 'function') ack({ ok: false, error: 'Add this player as a friend first' });
            return;
          }
          const targets = userSockets.get(targetUserId);
          if (!targets || targets.size === 0) {
            if (typeof ack === 'function') ack({ ok: false, error: 'Friend is offline right now (copy invite link instead)' });
            return;
          }
          const invite = {
            roomCode: ctx.roomCode,
            inviterId: ctx.inviter.id,
            inviterName: ctx.inviter.name,
            inviterAvatar: ctx.inviter.avatar,
            mode: ctx.mode,
            playerCount: ctx.playerCount,
            createdAt: Date.now(),
          };
          for (const targetSid of targets) {
            io.to(targetSid).emit('room:invited', invite);
          }
          if (typeof ack === 'function') ack({ ok: true });
        } catch {
          if (typeof ack === 'function') ack({ ok: false, error: 'Failed to send invite' });
        }
      })();
    });

    socket.on('queue:join', (payload) => {
      if (!isRecord(payload)) {
        socket.emit('queue:error', { message: 'Invalid queue payload' });
        return;
      }
      leavePriorContext(socket);
      void matchmaker
        .joinQueue(socket.id, {
          player: forcePlayerIdentity(payload.player),
          mode: payload.mode as never,
          playerCount: payload.playerCount as never,
          entryFee: payload.entryFee as never,
        })
        .catch(() => {
          socket.emit('queue:error', { message: 'Failed to join matchmaking queue' });
        });
    });

    socket.on('queue:leave', () => {
      matchmaker.leaveQueue(socket.id);
    });

    socket.on('queue:demo-fill-bots', () => {
      if (
        !roomLimiter.consume(socket.data.userId || socket.id).allowed ||
        !roomIpLimiter.consume(ipKey).allowed
      ) {
        socket.emit('queue:error', { message: 'Too many matches created recently, please wait a moment' });
        return;
      }
      void matchmaker.quickDemoFillBots(socket.id).catch(() => {});
    });

    socket.on('game:roll-dice', (payload) => {
      const code = normalizeRoomCode(asRecord(payload).roomCode);
      const session = code ? registry.getSession(code) : undefined;
      if (!session) {
        socket.emit('game:error', { message: 'Match session not found' });
        return;
      }
      const res = session.handleRollDice(socket.id);
      if (!res.ok) socket.emit('game:error', { message: res.error });
    });

    socket.on('game:move-token', (payload) => {
      const safe = asRecord(payload);
      const code = normalizeRoomCode(safe.roomCode);
      const session = code ? registry.getSession(code) : undefined;
      if (!session) {
        socket.emit('game:error', { message: 'Match session not found' });
        return;
      }
      const res = session.handleMoveToken(socket.id, safe.tokenId as never);
      if (!res.ok) socket.emit('game:error', { message: res.error });
    });

    socket.on('game:toggle-auto-move', (payload) => {
      const safe = asRecord(payload);
      const code = normalizeRoomCode(safe.roomCode);
      const session = code ? registry.getSession(code) : undefined;
      if (typeof safe.autoMove === 'boolean') {
        session?.handleToggleAutoMove(socket.id, safe.autoMove);
      }
    });

    socket.on('game:reconnect', (payload, ack) => {
      if (!reconnectLimiter.consume(socket.data.userId || socket.id).allowed) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Too many reconnect attempts, please wait a moment' });
        return;
      }
      const safe = asRecord(payload);
      const code = normalizeRoomCode(safe.roomCode);
      const sessionToken = typeof safe.sessionToken === 'string' ? safe.sessionToken : '';
      if (!code || !sessionToken) {
        if (typeof ack === 'function') ack({ ok: false, error: 'roomCode and sessionToken are required' });
        return;
      }
      const session = registry.getSession(code);
      if (!session) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Active match not found' });
        return;
      }
      const result = session.reconnect(socket.id, sessionToken, socket.data.userId);
      if (!result) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Invalid reconnect token' });
        return;
      }
      leavePriorContext(socket, code);
      void socket.join(code);
      const room = rooms.attachReconnectToRoom(code, socket.id, result.playerId);
      if (room) {
        socket.emit('room:state', room);
      }
      socket.emit('game:state', result.state);
      const participants = voice.getParticipants(code);
      if (participants.length > 0) {
        socket.emit('voice:participants', { roomCode: code, participants });
      }
      if (typeof ack === 'function') ack({ ok: true, gameState: result.state, room });
    });

    socket.on('game:resign', (payload) => {
      const code = normalizeRoomCode(asRecord(payload).roomCode);
      const session = code ? registry.getSession(code) : undefined;
      session?.handleResign(socket.id);
    });

    const handleChat = (kind: 'text' | 'quick' | 'emoji', rawPayload: unknown, field: 'text' | 'emoji') => {
      if (!isRecord(rawPayload)) return;
      const code = normalizeRoomCode(rawPayload.roomCode);
      const text = rawPayload[field];
      if (!code || typeof text !== 'string') return;
      if (!chatLimiter.consume(socket.data.userId || socket.id).allowed) {
        socket.emit('room:error', { message: 'Slow down! Too many chat messages sent.' });
        return;
      }
      const session = registry.getSession(code);
      const msg = session
        ? session.createChatMessage(socket.id, kind, text)
        : rooms.createWaitingRoomChat(socket.id, code, kind, text);
      if (msg) {
        io.to(code).emit('chat:message', msg);
      }
    };

    socket.on('chat:send', (payload) => handleChat('text', payload, 'text'));
    socket.on('chat:quick', (payload) => handleChat('quick', payload, 'text'));
    socket.on('chat:emoji', (payload) => handleChat('emoji', payload, 'emoji'));

    socket.on('voice:join', (payload) => {
      if (!isRecord(payload) || !voiceLimiter.consume(socket.id).allowed) return;
      voice.joinChannel(socket, {
        roomCode: normalizeRoomCode(payload.roomCode),
        playerId: socket.data.userId,
        name: typeof payload.name === 'string' ? payload.name : 'Player',
      });
    });

    socket.on('voice:leave', (payload) => {
      if (!voiceLimiter.consume(socket.id).allowed) return;
      const code = isRecord(payload) ? normalizeRoomCode(payload.roomCode) : undefined;
      voice.leaveChannel(socket.id, code || undefined);
    });

    socket.on('voice:offer', (payload) => {
      if (!isRecord(payload) || !voiceLimiter.consume(socket.id).allowed) return;
      voice.relayOffer(socket.id, payload as never);
    });

    socket.on('voice:answer', (payload) => {
      if (!isRecord(payload) || !voiceLimiter.consume(socket.id).allowed) return;
      voice.relayAnswer(socket.id, payload as never);
    });

    socket.on('voice:ice-candidate', (payload) => {
      if (!isRecord(payload) || !voiceLimiter.consume(socket.id).allowed) return;
      voice.relayIceCandidate(socket.id, payload as never);
    });

    socket.on('voice:mute-state', (payload) => {
      if (!isRecord(payload) || !voiceLimiter.consume(socket.id).allowed) return;
      voice.updateMuteState(socket.id, payload as never);
    });

    socket.on('disconnect', () => {
      const ipSetForDisconnect = ipSockets.get(ipKey);
      if (ipSetForDisconnect) {
        ipSetForDisconnect.delete(socket.id);
        if (ipSetForDisconnect.size === 0) ipSockets.delete(ipKey);
      }
      const set = userSockets.get(socket.data.userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) userSockets.delete(socket.data.userId);
      }
      matchmaker.handleDisconnect(socket.id);
      voice.handleDisconnect(socket.id);
      rooms.handleDisconnect(socket.id);
      const session = registry.findSessionForSocket(socket.id);
      session?.handleDisconnect(socket.id);
    });
  });

  return {
    app,
    httpServer,
    io,
    store,
    rooms,
    matchmaker,
    voice,
    registry,
    start(port = Number(process.env.PORT) || 3001): Promise<number> {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, () => {
          httpServer.off('error', reject);
          const addr = httpServer.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : port;
          resolve(actualPort);
        });
      });
    },
    async stop(): Promise<void> {
      matchmaker.destroy();
      rooms.destroy();
      registry.destroyAll();
      chatLimiter.clear();
      voiceLimiter.clear();
      roomLimiter.clear();
      roomIpLimiter.clear();
      reconnectLimiter.clear();
      ipSockets.clear();
      userSockets.clear();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
      await store.close();
    },
  };
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  createLudoServer()
    .then((server) => server.start())
    .then((port) => {
      console.log(`[ludo-server] listening on http://localhost:${port}`);
    })
    .catch((err) => {
      console.error('[ludo-server] failed to start:', err);
      process.exit(1);
    });
}
