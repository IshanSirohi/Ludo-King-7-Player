import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameState, QueueStatus, RoomState } from '@ludo/shared';
import { createStore, type DataStore } from '../src/db/store';
import type { GameSession } from '../src/managers/GameSession';
import { Matchmaker } from '../src/managers/Matchmaker';
import { RoomManager, type GameRegistry } from '../src/managers/RoomManager';

function createMockIO() {
  const emitted: Array<{ target: string; event: string; data: unknown }> = [];
  const joinedRooms = new Map<string, Set<string>>();
  const sockets = new Map<string, { join(room: string): void }>();

  const ensureSocket = (id: string) => {
    if (!sockets.has(id)) {
      sockets.set(id, {
        join(room: string) {
          let set = joinedRooms.get(id);
          if (!set) {
            set = new Set();
            joinedRooms.set(id, set);
          }
          set.add(room);
        },
      });
    }
  };

  return {
    emitted,
    joinedRooms,
    sockets,
    ensureSocket,
    io: {
      sockets: { sockets },
      to(target: string) {
        return {
          emit(event: string, data: unknown) {
            emitted.push({ target, event, data });
            return true;
          },
        };
      },
    },
  };
}

function createTestRegistry(): GameRegistry & { sessions: Map<string, GameSession> } {
  const sessions = new Map<string, GameSession>();
  return {
    sessions,
    getSession: (code) => sessions.get(code.toUpperCase()),
    registerSession: (s) => sessions.set(s.roomCode.toUpperCase(), s),
    deleteSession: (code) => {
      sessions.get(code.toUpperCase())?.destroy();
      sessions.delete(code.toUpperCase());
    },
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('RoomManager & Matchmaker', () => {
  let store: DataStore;
  let mock: ReturnType<typeof createMockIO>;
  let registry: ReturnType<typeof createTestRegistry>;
  let rooms: RoomManager;
  let matchmaker: Matchmaker;

  beforeEach(async () => {
    store = createStore({ mongoUri: '', jsonPath: null });
    await store.init();
    mock = createMockIO();
    registry = createTestRegistry();
    rooms = new RoomManager(mock.io as never, store, registry, { cleanupDelayMs: 30 });
    matchmaker = new Matchmaker(mock.io as never, store, rooms, registry, { cleanupDelayMs: 30 });
  });

  afterEach(async () => {
    matchmaker.destroy();
    rooms.destroy();
    for (const s of registry.sessions.values()) s.destroy();
    await store.close();
  });

  it('creates private rooms with 6-char codes, fillBots=false, and entryFee/prizePool forced to 0', () => {
    const res = rooms.createRoom(
      'sock-1',
      { id: 'p1', name: 'Host', avatar: 'crown' },
      { playerCount: 4, entryFee: 50000, prizePool: 200000 } as never,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.room.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(res.room.config.fillBots).toBe(false);
    expect(res.room.config.playerCount).toBe(4);
    expect(res.room.config.entryFee).toBe(0);
    expect(res.room.config.prizePool).toBe(0);
    expect(res.room.players).toHaveLength(1);
    expect(res.room.players[0].isHost).toBe(true);
  });

  it('enforces host controls, color exclusivity, and starts 2P without forced bots', () => {
    const created = rooms.createRoom('sock-1', { id: 'p1', name: 'Host', avatar: 'crown' }, { playerCount: 6 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.room.code;

    const earlyStart = rooms.startMatch('sock-1', code);
    expect(earlyStart.ok).toBe(false);

    const joined = rooms.joinRoom('sock-2', code, { id: 'p2', name: 'Guest', avatar: 'lion' });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.room.players[1].color).not.toBe(joined.room.players[0].color);

    const badCfg = rooms.updateConfig('sock-2', code, { mode: 'quick' });
    expect(badCfg.ok).toBe(false);

    const dupColor = rooms.chooseColor('sock-2', code, created.room.players[0].color);
    expect(dupColor.ok).toBe(false);

    const started = rooms.startMatch('sock-1', code);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.gameState.players).toHaveLength(2);
    expect(started.gameState.players.every((p) => !p.isBot)).toBe(true);
    expect(started.gameState.config.playerCount).toBe(2);
    expect(started.gameState.config.entryFee).toBe(0);
    expect(started.gameState.config.prizePool).toBe(0);
  });

  it('fills remaining slots with bots only when fillBots is explicitly enabled', () => {
    const created = rooms.createRoom(
      'sock-1',
      { id: 'p1', name: 'Host', avatar: 'crown' },
      { playerCount: 4, fillBots: true },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.room.code;

    rooms.joinRoom('sock-2', code, { id: 'p2', name: 'Guest', avatar: 'lion' });
    const started = rooms.startMatch('sock-1', code);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    expect(started.gameState.players).toHaveLength(4);
    expect(started.gameState.players.filter((p) => p.isBot)).toHaveLength(2);
  });

  it('transfers host cleanly if host leaves waiting room', () => {
    const created = rooms.createRoom('sock-1', { id: 'p1', name: 'Host', avatar: 'crown' }, {});
    if (!created.ok) throw new Error('expected ok');
    const code = created.room.code;
    rooms.joinRoom('sock-2', code, { id: 'p2', name: 'Guest', avatar: 'lion' });

    rooms.leaveRoom('sock-1', code);
    const updated = rooms.getRoomState(code) as RoomState;
    expect(updated.hostId).toBe('p2');
    expect(updated.players).toHaveLength(1);
    expect(updated.players[0].isHost).toBe(true);
  });

  it('queues by (playerCount, mode, entryFee), debits upfront, and launches match when full', async () => {
    mock.ensureSocket('q1');
    mock.ensureSocket('q2');
    mock.ensureSocket('q3');

    const r1 = await matchmaker.joinQueue('q1', {
      player: { id: 'qp1', name: 'One', avatar: 'crown' },
      mode: 'quick',
      playerCount: 3,
      entryFee: 100,
    });
    expect(r1).toEqual({ ok: true, matched: false });

    const r2 = await matchmaker.joinQueue('q2', {
      player: { id: 'qp2', name: 'Two', avatar: 'lion' },
      mode: 'quick',
      playerCount: 3,
      entryFee: 100,
    });
    expect(r2).toEqual({ ok: true, matched: false });

    const statusEvents = mock.emitted.filter((e) => e.event === 'queue:status');
    const lastStatus = statusEvents[statusEvents.length - 1].data as QueueStatus;
    expect(lastStatus.playersFound).toBe(2);
    expect(lastStatus.playersNeeded).toBe(3);

    const r3 = await matchmaker.joinQueue('q3', {
      player: { id: 'qp3', name: 'Three', avatar: 'gem' },
      mode: 'quick',
      playerCount: 3,
      entryFee: 100,
    });
    expect(r3).toEqual({ ok: true, matched: true });

    const matchedEvents = mock.emitted.filter((e) => e.event === 'queue:matched');
    expect(matchedEvents).toHaveLength(3);
    const firstPayload = matchedEvents[0].data as { roomCode: string; gameState: GameState; sessionToken: string };
    expect(firstPayload.gameState.players).toHaveLength(3);
    expect(firstPayload.gameState.config.mode).toBe('quick');
    expect(firstPayload.sessionToken).toBeTruthy();

    expect((await store.getUserById('qp1'))?.coins).toBe(4900);
    expect((await store.getUserById('qp2'))?.coins).toBe(4900);
    expect((await store.getUserById('qp3'))?.coins).toBe(4900);
  });

  it('refunds debited players, emits queue:error, and aborts launch when entryFee debit fails', async () => {
    mock.ensureSocket('r1');
    mock.ensureSocket('r2');

    await store.ensureUser({ id: 'rich-1', name: 'RichOne' });
    await store.ensureUser({ id: 'broke-2', name: 'BrokeTwo' });

    await matchmaker.joinQueue('r1', {
      player: { id: 'rich-1', name: 'RichOne', avatar: 'crown' },
      mode: 'classic',
      playerCount: 2,
      entryFee: 500,
    });

    // Player 2 loses coins while waiting after passing initial queue entry
    await store.adjustCoins('broke-2', -4900);

    const r2 = await matchmaker.joinQueue('r2', {
      player: { id: 'broke-2', name: 'BrokeTwo', avatar: 'lion' },
      mode: 'classic',
      playerCount: 2,
      entryFee: 500,
    });
    expect(r2.ok).toBe(false);
    expect(registry.sessions.size).toBe(0);
    expect((await store.getUserById('rich-1'))?.coins).toBe(5000);

    const errors = mock.emitted.filter((e) => e.event === 'queue:error');
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('supports quickDemoFillBots with entryFee/prizePool forced to 0', async () => {
    mock.ensureSocket('solo');
    const notQueued = await matchmaker.quickDemoFillBots('solo');
    expect(notQueued.ok).toBe(false);

    await matchmaker.joinQueue('solo', {
      player: { id: 'solo-1', name: 'SoloTester', avatar: 'crown' },
      mode: 'classic',
      playerCount: 4,
      entryFee: 500,
    });

    const filled = await matchmaker.quickDemoFillBots('solo');
    expect(filled.ok).toBe(true);
    if (!filled.ok) return;

    const session = registry.getSession(filled.roomCode);
    expect(session).toBeDefined();
    const state = session!.getState();
    expect(state.players).toHaveLength(4);
    expect(state.players.filter((p) => !p.isBot)).toHaveLength(1);
    expect(state.players.filter((p) => p.isBot)).toHaveLength(3);
    expect(state.config.entryFee).toBe(0);
    expect(state.config.prizePool).toBe(0);
    expect((await store.getUserById('solo-1'))?.coins).toBe(5000);
  });

  it('aborts joinQueue if socket disconnects while store.ensureUser awaits', async () => {
    mock.ensureSocket('ghost-sock');
    const origEnsure = store.ensureUser.bind(store);
    store.ensureUser = async (identity) => {
      mock.sockets.delete('ghost-sock');
      return origEnsure(identity);
    };

    const res = await matchmaker.joinQueue('ghost-sock', {
      player: { id: 'ghost-1', name: 'Ghost', avatar: 'crown' },
      mode: 'classic',
      playerCount: 2,
      entryFee: 0,
    });
    expect(res).toEqual({ ok: false, error: 'Socket disconnected' });
    expect(matchmaker.getQueueStatus(2, 'classic', 0).playersFound).toBe(0);
  });

  it('deletes finished GameSession and RoomManager room after cleanupDelayMs', async () => {
    const created = rooms.createRoom('s1', { id: 'p1', name: 'P1', avatar: 'crown' }, { playerCount: 2 });
    if (!created.ok) throw new Error('expected ok');
    const code = created.room.code;
    rooms.joinRoom('s2', code, { id: 'p2', name: 'P2', avatar: 'lion' });

    const started = rooms.startMatch('s1', code);
    if (!started.ok) throw new Error('expected ok');

    expect(registry.getSession(code)).toBeDefined();
    expect(rooms.getRoomState(code)).not.toBeNull();

    // Resign triggers finishMatch + onFinished cleanup timer
    started.session.handleResign('s1');
    await wait(60);

    expect(registry.getSession(code)).toBeUndefined();
    expect(rooms.getRoomState(code)).toBeNull();
  });

  it('prevents kicked players from rejoining the room and rejects non-tier entry fees', async () => {
    const created = rooms.createRoom('host-s', { id: 'host', name: 'Host', avatar: 'crown' }, { playerCount: 4 });
    if (!created.ok) throw new Error('expected ok');
    const code = created.room.code;

    rooms.joinRoom('troll-s', code, { id: 'troll', name: 'Troll', avatar: 'lion' });
    const kicked = rooms.kickPlayer('host-s', code, 'troll');
    expect(kicked.ok).toBe(true);

    const rejoin = rooms.joinRoom('troll-s2', code, { id: 'troll', name: 'Troll', avatar: 'lion' });
    expect(rejoin.ok).toBe(false);

    mock.ensureSocket('bad-fee-s');
    const badFee = await matchmaker.joinQueue('bad-fee-s', {
      player: { id: 'badfee', name: 'BadFee', avatar: 'crown' },
      mode: 'classic',
      playerCount: 2,
      entryFee: 123,
    });
    expect(badFee.ok).toBe(false);
  });
});
