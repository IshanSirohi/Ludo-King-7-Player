import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  GameState,
  RoomConfig,
  ServerToClientEvents,
} from '@ludo/shared';
import { createStore, type DataStore } from '../src/db/store';
import { createLudoServer, type LudoServerInstance } from '../src/index';
import { GameSession } from '../src/managers/GameSession';

type TypedClient = Socket<ServerToClientEvents, ClientToServerEvents>;

async function createGuestAuth(baseUrl: string, username: string): Promise<{ id: string; token: string }> {
  const res = await fetch(`${baseUrl}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  const data = (await res.json()) as { user: { id: string }; token: string };
  return { id: data.user.id, token: data.token };
}

function connectClient(url: string, token?: string): Promise<TypedClient> {
  return new Promise((resolve, reject) => {
    const client: TypedClient = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
      auth: token ? { token } : undefined,
    });
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });
}

function createMockIO() {
  const emitted: Array<{ target: string; event: string; data: unknown }> = [];
  return {
    emitted,
    io: {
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const BASE_CONFIG: RoomConfig = {
  playerCount: 2,
  mode: 'classic',
  theme: 'classic-royal',
  entryFee: 0,
  prizePool: 0,
  safePairs: true,
  quickWinCount: 1,
  fillBots: false,
  isPrivate: true,
};

describe('GameSession authoritative rules & Socket.IO trust boundary', () => {
  let store: DataStore;

  beforeEach(async () => {
    store = createStore({ mongoUri: '', jsonPath: null });
    await store.init();
  });

  afterEach(async () => {
    await store.close();
  });

  it('rejects wrong-turn rolls and illegal token moves', () => {
    const mock = createMockIO();
    const tokens = new Map([
      ['p1', 'tok-1'],
      ['p2', 'tok-2'],
    ]);
    const rolls = [6, 3];
    const session = new GameSession({
      roomCode: 'TST001',
      config: BASE_CONFIG,
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'yellow', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: tokens,
      io: mock.io as never,
      store,
      rollDiceFn: () => rolls.shift() ?? 1,
    });
    session.bindSocket('s1', 'p1');
    session.bindSocket('s2', 'p2');
    session.start();

    expect(session.handleRollDice('s2').ok).toBe(false);

    const okRoll = session.handleRollDice('s1');
    expect(okRoll.ok).toBe(true);
    expect(session.getState().diceValue).toBe(6);

    expect(session.handleRollDice('s1').ok).toBe(false);
    expect(session.handleMoveToken('s1', 99).ok).toBe(false);
    expect(session.handleMoveToken('s2', 0).ok).toBe(false);
    expect(session.handleMoveToken('s1', 0).ok).toBe(true);

    session.destroy();
  });

  it('forfeits turn on 3 consecutive sixes', () => {
    const mock = createMockIO();
    const rolls = [6, 6, 6];
    const session = new GameSession({
      roomCode: 'SIX003',
      config: BASE_CONFIG,
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'yellow', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        ['p1', 't1'],
        ['p2', 't2'],
      ]),
      io: mock.io as never,
      store,
      rollDiceFn: () => rolls.shift() ?? 1,
    });
    session.bindSocket('s1', 'p1');
    session.bindSocket('s2', 'p2');
    session.start();

    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);
    expect(session.getState().currentTurnIndex).toBe(0);

    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);
    expect(session.getState().currentTurnIndex).toBe(0);

    session.handleRollDice('s1');
    const state = session.getState();
    expect(state.currentTurnIndex).toBe(1);
    expect(state.consecutiveSixes).toBe(0);
    expect(state.lastMove?.threeSixesForfeited).toBe(true);

    const skipEvent = mock.emitted.find((e) => e.event === 'game:turn-skipped');
    expect((skipEvent?.data as { reason: string }).reason).toBe('three-sixes');
    session.destroy();
  });

  it('auto-skips after delay when 0 legal moves and auto-moves single distinct move when autoMove=true', async () => {
    const mock = createMockIO();
    const rolls = [4, 6, 3];
    const session = new GameSession({
      roomCode: 'AUT001',
      config: BASE_CONFIG,
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'yellow', color: 2, isBot: false, autoMove: true },
      ],
      sessionTokensByPlayer: new Map([
        ['p1', 't1'],
        ['p2', 't2'],
      ]),
      io: mock.io as never,
      store,
      rollDiceFn: () => rolls.shift() ?? 1,
      autoSkipDelayMs: 30,
      autoMoveDelayMs: 30,
    });
    session.bindSocket('s1', 'p1');
    session.bindSocket('s2', 'p2');
    session.start();

    session.handleRollDice('s1');
    expect(session.getState().legalMoves).toEqual([]);
    await wait(60);
    expect(session.getState().currentTurnIndex).toBe(1);

    session.handleRollDice('s2');
    await wait(60);
    expect(session.getState().players[1].tokens[0].progress).toBe(0);
    session.destroy();
  });

  it('eliminates AFK player as last while keeping them connected after 3 timeouts, and awards last player left on resigns', async () => {
    const mockForfeit = createMockIO();
    const sForfeit = new GameSession({
      roomCode: 'AFK2PF',
      config: BASE_CONFIG,
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'yellow', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        ['p1', 't1'],
        ['p2', 't2'],
      ]),
      io: mockForfeit.io as never,
      store,
      rollDiceFn: () => 6,
      turnDurationMsOverride: 20,
    });
    sForfeit.bindSocket('s1', 'p1');
    sForfeit.bindSocket('s2', 'p2');
    sForfeit.start();

    await wait(160);
    const finishedState = sForfeit.getState();
    expect(finishedState.status).toBe('finished');
    expect(finishedState.finishOrder).toEqual(['p2', 'p1']);
    expect(finishedState.players[0].isBot).toBe(false);
    expect(finishedState.players[0].connected).toBe(true);
    sForfeit.destroy();

    const mock4 = createMockIO();
    const s4p = new GameSession({
      roomCode: 'AFK4PP',
      config: { ...BASE_CONFIG, playerCount: 4 },
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'green', color: 1, isBot: false },
        { id: 'p3', name: 'P3', avatar: 'yellow', color: 2, isBot: false },
        { id: 'p4', name: 'P4', avatar: 'blue', color: 3, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        ['p1', 't1'],
        ['p2', 't2'],
        ['p3', 't3'],
        ['p4', 't4'],
      ]),
      io: mock4.io as never,
      store,
      rollDiceFn: () => 6,
      turnDurationMsOverride: 25,
    });
    s4p.bindSocket('s1', 'p1');
    s4p.bindSocket('s2', 'p2');
    s4p.bindSocket('s3', 'p3');
    s4p.bindSocket('s4', 'p4');
    s4p.start();

    // 3 strikes for p1 at ~25ms each (~75ms), before p2 accumulates 3 strikes
    await wait(95);
    const midState = s4p.getState();
    const p1State = midState.players[0];
    expect(p1State.afkLives).toBe(0);
    expect(p1State.finishRank).toBe(4);
    expect(p1State.isBot).toBe(false);
    expect(p1State.connected).toBe(true);
    const warnings = mock4.emitted.filter((e) => e.event === 'game:afk-warning');
    expect(
      warnings.some(
        (w) =>
          (w.data as { playerId: string; eliminatedRank?: number; convertedToBot: boolean }).playerId === 'p1' &&
          (w.data as { eliminatedRank?: number }).eliminatedRank === 4 &&
          (w.data as { convertedToBot: boolean }).convertedToBot === false,
      ),
    ).toBe(true);

    // Remaining players p2 & p3 leave -> p4 is last active player and wins rank 1 immediately
    expect(s4p.handleResign('s2')).toBe(true);
    expect(s4p.handleResign('s3')).toBe(true);
    await wait(25);
    const end4State = s4p.getState();
    expect(end4State.status).toBe('finished');
    expect(end4State.players[3].finishRank).toBe(1);
    expect(end4State.finishOrder).toEqual(['p4', 'p3', 'p2', 'p1']);
    s4p.destroy();
  });

  it('captures opponent token back to yard and grants bonus roll', () => {
    const mock = createMockIO();
    const rolls = [6, 5, 6, 1, 6, 6, 5, 1, 6];
    const session = new GameSession({
      roomCode: 'CAP001',
      config: BASE_CONFIG,
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'yellow', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        ['p1', 't1'],
        ['p2', 't2'],
      ]),
      io: mock.io as never,
      store,
      rollDiceFn: () => rolls.shift() ?? 1,
    });
    session.bindSocket('s1', 'p1');
    session.bindSocket('s2', 'p2');
    session.start();

    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);
    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);

    session.handleRollDice('s2');
    session.handleMoveToken('s2', 0);
    session.handleRollDice('s2');
    session.handleMoveToken('s2', 0);

    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);
    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);
    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);

    session.handleRollDice('s2');
    session.handleMoveToken('s2', 0);

    session.handleRollDice('s1');
    session.handleMoveToken('s1', 0);

    const state = session.getState();
    expect(state.players[1].tokens[0].progress).toBe(-1);
    expect(state.lastMove?.captured).toHaveLength(1);
    expect(state.lastMove?.bonusRoll).toBe(true);
    expect(state.currentTurnIndex).toBe(0);
    session.destroy();
  });

  it('never awards coins on private or fillBots matches, and pays prizePool on paid public matches', async () => {
    const p1 = await store.createGuestUser({ username: 'PrivWinner' });
    const p2 = await store.createGuestUser({ username: 'PrivLoser' });

    const privSession = new GameSession({
      roomCode: 'PRV001',
      config: { ...BASE_CONFIG, entryFee: 500, prizePool: 1000, isPrivate: true },
      players: [
        { id: p1.id, name: 'PrivWinner', avatar: 'crown', color: 0, isBot: false },
        { id: p2.id, name: 'PrivLoser', avatar: 'lion', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        [p1.id, 'tp1'],
        [p2.id, 'tp2'],
      ]),
      io: createMockIO().io as never,
      store,
    });
    privSession.bindSocket('sp1', p1.id);
    privSession.bindSocket('sp2', p2.id);
    privSession.start();
    privSession.handleResign('sp2');
    await wait(30);
    expect((await store.getUserById(p1.id))?.coins).toBe(5000);
    // Resigner loses server-enforced LEAVE_PENALTY_COINS (100)
    expect((await store.getUserById(p2.id))?.coins).toBe(4900);
    privSession.destroy();

    const pubSession = new GameSession({
      roomCode: 'PUB001',
      config: { ...BASE_CONFIG, entryFee: 500, prizePool: 1000, isPrivate: false, fillBots: false },
      players: [
        { id: p1.id, name: 'PrivWinner', avatar: 'crown', color: 0, isBot: false },
        { id: p2.id, name: 'PrivLoser', avatar: 'lion', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        [p1.id, 'tu1'],
        [p2.id, 'tu2'],
      ]),
      io: createMockIO().io as never,
      store,
    });
    pubSession.bindSocket('su1', p1.id);
    pubSession.bindSocket('su2', p2.id);
    pubSession.start();
    pubSession.handleResign('su2');
    await wait(30);
    expect((await store.getUserById(p1.id))?.coins).toBe(6000);
    pubSession.destroy();
  });

  it('allows finished Team-Up teammate to roll and move active ally token via handleMoveToken', () => {
    const mock = createMockIO();
    const rolls = [1];
    const session = new GameSession({
      roomCode: 'TEA001',
      config: { ...BASE_CONFIG, playerCount: 4, mode: 'teamup' },
      players: [
        { id: 't0', name: 'T0', avatar: 'crown', color: 0, isBot: false },
        { id: 't1', name: 'T1', avatar: 'green', color: 1, isBot: false },
        { id: 't2', name: 'T2', avatar: 'yellow', color: 2, isBot: false },
        { id: 't3', name: 'T3', avatar: 'blue', color: 3, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        ['t0', 'tok0'],
        ['t1', 'tok1'],
        ['t2', 'tok2'],
        ['t3', 'tok3'],
      ]),
      io: mock.io as never,
      store,
      rollDiceFn: () => rolls.shift() ?? 1,
    });
    session.bindSocket('s0', 't0');
    session.bindSocket('s1', 't1');
    session.bindSocket('s2', 't2');
    session.bindSocket('s3', 't3');

    // Configure internal state where t0 (team 0) has finished and is activeRollerIndex rolling for ally t2 (team 0)
    const internal = (session as unknown as { state: GameState }).state;
    internal.players[0].finishRank = 1;
    internal.players[0].finishedTokens = 4;
    for (const tok of internal.players[0].tokens) tok.progress = internal.homeProgress;
    internal.players[2].tokens[0].progress = 5;
    internal.activeRollerIndex = 0;
    internal.currentTurnIndex = 2;
    internal.phase = 'rolling';

    expect(session.handleRollDice('s0').ok).toBe(true);
    expect(session.getState().legalMoves).toContain(0);

    // Enemy player t1 cannot move t2's token
    expect(session.handleMoveToken('s1', 0).ok).toBe(false);
    // Finished teammate roller t0 CAN move t2's token!
    expect(session.handleMoveToken('s0', 0).ok).toBe(true);
    expect(session.getState().players[2].tokens[0].progress).toBe(6);

    session.destroy();
  });

  it('requires Socket.IO auth, blocks seat hijack, and validates reconnect owner', async () => {
    const server: LudoServerInstance = await createLudoServer({ mongoUri: '', jsonPath: null, jwtSecret: 'sock-secret' });
    const port = await server.start(0);
    const url = `http://127.0.0.1:${port}`;

    // Unauthenticated socket rejected
    await expect(connectClient(url)).rejects.toThrow(/Authentication required/);

    const u1 = await createGuestAuth(url, 'Alice');
    const u2 = await createGuestAuth(url, 'Bob');

    const c1 = await connectClient(url, u1.token);
    const c2 = await connectClient(url, u2.token);

    try {
      // Spoofing another player's ID on room:create is overwritten with socket.data.userId
      const createAck = await new Promise<{ ok: true; room: { code: string; hostId: string }; sessionToken: string }>(
        (resolve) => {
          c1.emit(
            'room:create',
            { player: { id: 'spoofed-victim', name: 'Alice', avatar: 'crown' }, config: { playerCount: 2 } },
            (res) => resolve(res as never),
          );
        },
      );
      expect(createAck.ok).toBe(true);
      expect(createAck.room.hostId).toBe(u1.id);
      const roomCode = createAck.room.code;

      // c2 attempting to hijack u1's seat via room:join with u1.id gets joined as u2.id instead
      const joinAck = await new Promise<{ ok: true; room: { players: Array<{ id: string }> }; sessionToken: string }>(
        (resolve) => {
          c2.emit('room:join', { roomCode, player: { id: u1.id, name: 'Bob', avatar: 'lion' } }, (res) =>
            resolve(res as never),
          );
        },
      );
      expect(joinAck.ok).toBe(true);
      expect(joinAck.room.players.map((p) => p.id)).toEqual([u1.id, u2.id]);

      const startAck = await new Promise<{ ok: true; gameState: GameState }>((resolve) => {
        c1.emit('room:start', { roomCode }, (res) => resolve(res as never));
      });
      expect(startAck.ok).toBe(true);
      expect(startAck.gameState.turnDurationMs).toBe(18_000);

      // Authoritative dice
      const rolledPromise = new Promise<{ diceValue: number; state: GameState }>((resolve) => {
        c2.once('game:dice-rolled', (payload) => resolve(payload));
      });
      c1.emit('game:roll-dice', { roomCode, diceValue: 6 } as never);
      const rolled = await rolledPromise;
      expect(rolled.diceValue).toBeGreaterThanOrEqual(1);
      expect(rolled.diceValue).toBeLessThanOrEqual(6);

      // c2 cannot reconnect as u1 even using u1's stolen sessionToken
      const hijackReconnect = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        c2.emit('game:reconnect', { roomCode, sessionToken: createAck.sessionToken }, (res) =>
          resolve(res as never),
        );
      });
      expect(hijackReconnect.ok).toBe(false);

      // Owner u1 disconnects and reconnects cleanly
      c1.disconnect();
      await wait(40);
      const c1Reconnected = await connectClient(url, u1.token);

      let c2GotSpam = false;
      c2.once('game:state', () => {
        c2GotSpam = true;
      });

      const reconnectAck = await new Promise<{ ok: true; gameState: GameState }>((resolve) => {
        c1Reconnected.emit('game:reconnect', { roomCode, sessionToken: createAck.sessionToken }, (res) =>
          resolve(res as never),
        );
      });
      await wait(40);
      expect(reconnectAck.ok).toBe(true);
      expect(reconnectAck.gameState.roomCode).toBe(roomCode);
      expect(reconnectAck.gameState.players[0].connected).toBe(true);
      expect(reconnectAck.gameState.turnDeadline).toBeGreaterThan(Date.now());
      expect(c2GotSpam).toBe(false);

      // Malformed non-string / null socket payloads must never crash the server
      c1Reconnected.emit('room:leave', { roomCode: 123 } as never);
      c1Reconnected.emit('room:update-config', { roomCode: 123, config: 'bad' } as never);
      c1Reconnected.emit('queue:join', null as never);
      c1Reconnected.emit('game:roll-dice', { roomCode: 999 } as never);
      c1Reconnected.emit('chat:send', { roomCode: 123, text: 456 } as never);
      c1Reconnected.emit('voice:offer', { roomCode: 123, targetPeerId: 'x', sdp: {} } as never);
      await wait(40);

      const healthAfter = await fetch(`${url}/api/health`);
      expect(healthAfter.status).toBe(200);

      c1Reconnected.disconnect();
    } finally {
      c1.disconnect();
      c2.disconnect();
      await server.stop();
    }
  });

  it('auto-moves single legal option immediately when handleToggleAutoMove enables it mid-turn', async () => {
    const mock = createMockIO();
    const rolls = [6];
    const session = new GameSession({
      roomCode: 'AUTO01',
      config: BASE_CONFIG,
      players: [
        { id: 'p1', name: 'P1', avatar: 'crown', color: 0, isBot: false },
        { id: 'p2', name: 'P2', avatar: 'yellow', color: 2, isBot: false },
      ],
      sessionTokensByPlayer: new Map([
        ['p1', 'tok-1'],
        ['p2', 'tok-2'],
      ]),
      io: mock.io as never,
      store,
      rollDiceFn: () => rolls.shift() ?? 1,
      autoMoveDelayMs: 25,
    });
    session.bindSocket('s1', 'p1');
    session.bindSocket('s2', 'p2');
    session.start();

    // Roll a 6 while all 4 tokens are in yard -> 1 distinct legal choice (enter tile 0)
    expect(session.handleRollDice('s1').ok).toBe(true);
    expect(session.getState().phase).toBe('moving');
    expect(session.getState().players[0].tokens[0].progress).toBe(-1);

    // Enable Auto-Move mid-turn from in-game settings -> schedules and executes the move automatically
    session.handleToggleAutoMove('s1', true);
    expect(session.getState().players[0].autoMove).toBe(true);

    await wait(60);
    expect(session.getState().players[0].tokens[0].progress).toBe(0);
    expect(session.getState().phase).toBe('rolling');

    session.destroy();
  });

  it('delivers room:invite only from room members to online added friends', async () => {
    const server: LudoServerInstance = await createLudoServer({ mongoUri: '', jsonPath: null, jwtSecret: 'inv-secret' });
    const port = await server.start(0);
    const url = `http://127.0.0.1:${port}`;

    const host = await createGuestAuth(url, 'HostUser');
    const friend = await createGuestAuth(url, 'FriendUser');
    const stranger = await createGuestAuth(url, 'StrangerUser');
    const offlineFriend = await createGuestAuth(url, 'OfflineFriend');

    // Host adds FriendUser & OfflineFriend
    for (const target of [friend.id, offlineFriend.id]) {
      const res = await fetch(`${url}/api/friends/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ friendId: target }),
      });
      expect(res.status).toBe(200);
    }

    const cHost = await connectClient(url, host.token);
    const cFriend = await connectClient(url, friend.token);
    const cStranger = await connectClient(url, stranger.token);

    try {
      // Online search flag distinguishes connected vs disconnected users
      const searchRes = await fetch(`${url}/api/friends/search?q=Friend`, {
        headers: { Authorization: `Bearer ${host.token}` },
      });
      const searchBody = (await searchRes.json()) as {
        players: Array<{ id: string; online: boolean }>;
      };
      expect(searchBody.players.find((p) => p.id === friend.id)?.online).toBe(true);
      expect(searchBody.players.find((p) => p.id === offlineFriend.id)?.online).toBe(false);

      const createAck = await new Promise<{ ok: true; room: { code: string } }>((resolve) => {
        cHost.emit(
          'room:create',
          { player: { id: host.id, name: 'HostUser', avatar: 'crown' }, config: { playerCount: 2 } },
          (res) => resolve(res as never),
        );
      });
      const roomCode = createAck.room.code;

      const emitInvite = (sock: TypedClient, targetUserId: string) =>
        new Promise<{ ok: boolean; error?: string }>((resolve) => {
          sock.emit('room:invite', { roomCode, targetUserId }, (res) => resolve(res));
        });

      // Blocks inviting non-friend, offline friend, and invites from non-members
      expect((await emitInvite(cHost, stranger.id)).ok).toBe(false);
      expect((await emitInvite(cHost, offlineFriend.id)).ok).toBe(false);
      expect((await emitInvite(cStranger, friend.id)).ok).toBe(false);

      // Delivers invite to connected friend
      const received = new Promise<{
        roomCode: string;
        inviterId: string;
        inviterName: string;
        mode: string;
        playerCount: number;
      }>((resolve) => {
        cFriend.once('room:invited', (payload) => resolve(payload));
      });

      const okAck = await emitInvite(cHost, friend.id);
      expect(okAck.ok).toBe(true);

      const invite = await received;
      expect(invite.roomCode).toBe(roomCode);
      expect(invite.inviterId).toBe(host.id);
      expect(invite.inviterName).toBe('HostUser');
      expect(invite.playerCount).toBe(2);
    } finally {
      cHost.disconnect();
      cFriend.disconnect();
      cStranger.disconnect();
      await server.stop();
    }
  });
});
