import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStore, sanitizeUser, type StoredUser } from '../src/db/store';
import { createLudoServer, type LudoServerInstance } from '../src/index';
import { SlidingWindowLimiter, signAuthToken, verifyAuthToken } from '../src/utils/shared';

describe('Store & REST API routes', () => {
  let server: LudoServerInstance;
  let baseUrl: string;

  beforeEach(async () => {
    server = await createLudoServer({ mongoUri: '', jsonPath: null, jwtSecret: 'test-secret' });
    const port = await server.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    delete process.env.TURN_URL;
    delete process.env.TURN_SECRET;
    delete process.env.TURN_USERNAME;
    delete process.env.TURN_CREDENTIAL;
    delete process.env.VITE_TURN_URL;
    await server.stop();
  });

  it('returns /api/health with memory storage status and production security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-powered-by')).toBeNull();
    const body = (await res.json()) as { ok: boolean; status: string; storage: string };
    expect(body.ok).toBe(true);
    expect(body.status).toBe('ok');
    expect(body.storage).toBe('memory');
  });

  it('requires JWT_SECRET in production and rejects expired tokens', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      await expect(createLudoServer({ mongoUri: '', jsonPath: null })).rejects.toThrow(/JWT_SECRET/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevSecret !== undefined) process.env.JWT_SECRET = prevSecret;
    }

    const expired = signAuthToken('guest-expired', 'test-secret', -5_000);
    expect(verifyAuthToken(expired, 'test-secret')).toBeNull();
    const res = await fetch(`${baseUrl}/api/profile/guest-expired`, {
      headers: { Authorization: `Bearer ${expired}` },
    });
    expect(res.status).toBe(401);
  });

  it('registers, logs in with scrypt verification, and keeps email private outside owner routes', async () => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'King@Ludo.io',
        password: 'super-secret-password',
        username: 'KingTester',
        country: 'IN',
      }),
    });
    expect(regRes.status).toBe(201);
    const regData = (await regRes.json()) as { ok: boolean; user: Record<string, unknown>; token: string };
    expect(regData.ok).toBe(true);
    expect(regData.user.email).toBe('king@ludo.io');
    expect(regData.user.passwordHash).toBeUndefined();
    expect(typeof regData.token).toBe('string');

    // sanitizeUser hides email by default
    expect(
      sanitizeUser({
        ...(regData.user as unknown as StoredUser),
        passwordHash: 'hash',
        email: 'king@ludo.io',
      }).email,
    ).toBeUndefined();

    // Duplicate email rejected
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'king@ludo.io',
        password: 'another-password',
        username: 'DupUser',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Wrong password rejected
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'king@ludo.io', password: 'wrong-password' }),
    });
    expect(badLogin.status).toBe(401);

    // Correct password succeeds and self GET includes email
    const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'king@ludo.io', password: 'super-secret-password' }),
    });
    expect(okLogin.status).toBe(200);
    const loginData = (await okLogin.json()) as { ok: boolean; user: { id: string; email?: string }; token: string };
    expect(loginData.user.id).toBe(regData.user.id);
    expect(loginData.user.email).toBe('king@ludo.io');

    const selfRes = await fetch(`${baseUrl}/api/profile/${loginData.user.id}`, {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    expect(selfRes.status).toBe(200);
    const selfData = (await selfRes.json()) as { user: { email?: string } };
    expect(selfData.user.email).toBe('king@ludo.io');
  });

  it('blocks guest account takeover and enforces 401/403 ownership on protected endpoints', async () => {
    // 1. Registered / existing non-guest user takeover blocked via HTTP and store
    const realRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'realuser@ludo.io', password: 'password123', username: 'RealUser' }),
    });
    expect(realRegRes.status).toBe(201);
    const realUserId = ((await realRegRes.json()) as { user: { id: string } }).user.id;

    const takeoverSeedRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: realUserId, username: 'Attacker' }),
    });
    expect(takeoverSeedRes.status).toBe(200);
    const takeoverSeedBody = (await takeoverSeedRes.json()) as { user: { id: string; isGuest: boolean } };
    expect(takeoverSeedBody.user.id).not.toBe(realUserId);
    expect(takeoverSeedBody.user.id.startsWith('guest-')).toBe(true);

    await expect(server.store.createGuestUser({ id: realUserId })).rejects.toThrow(/non-guest/i);

    // 2. Unauthenticated guest takeover of another guest ID blocked (mints new guest)
    const victimRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Victim' }),
    });
    const victimData = (await victimRes.json()) as { user: { id: string }; token: string };

    const spoofGuestRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: victimData.user.id }),
    });
    const spoofGuestData = (await spoofGuestRes.json()) as { user: { id: string }; token: string };
    expect(spoofGuestData.user.id).not.toBe(victimData.user.id);

    // 3. Reclaiming own guest ID with valid Bearer token preserves that guest ID
    const reclaimRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${victimData.token}`,
      },
      body: JSON.stringify({ id: victimData.user.id }),
    });
    expect(reclaimRes.status).toBe(200);
    expect(((await reclaimRes.json()) as { user: { id: string } }).user.id).toBe(victimData.user.id);

    // 4. 401 when unauthenticated on protected endpoints
    for (const [method, urlPath] of [
      ['GET', `/api/profile/${victimData.user.id}`],
      ['PATCH', `/api/profile/${victimData.user.id}`],
      ['POST', '/api/rewards/daily'],
      ['POST', '/api/rewards/spin'],
      ['GET', `/api/friends/${victimData.user.id}`],
      ['POST', '/api/friends/add'],
      ['GET', '/api/matches'],
      ['GET', `/api/matches/${victimData.user.id}`],
      ['GET', '/api/voice/ice-servers'],
    ] as const) {
      const r = await fetch(`${baseUrl}${urlPath}`, { method });
      expect(r.status).toBe(401);
    }

    // 5. 403 IDOR checks when using attacker token against victim IDs
    const idorProfile = await fetch(`${baseUrl}/api/profile/${victimData.user.id}`, {
      headers: { Authorization: `Bearer ${spoofGuestData.token}` },
    });
    expect(idorProfile.status).toBe(403);

    const idorPatch = await fetch(`${baseUrl}/api/profile/${victimData.user.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${spoofGuestData.token}`,
      },
      body: JSON.stringify({ username: 'Hacked' }),
    });
    expect(idorPatch.status).toBe(403);

    const idorDaily = await fetch(`${baseUrl}/api/rewards/daily`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${spoofGuestData.token}`,
      },
      body: JSON.stringify({ userId: victimData.user.id }),
    });
    expect(idorDaily.status).toBe(403);

    const idorFriend = await fetch(`${baseUrl}/api/friends/add`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${spoofGuestData.token}`,
      },
      body: JSON.stringify({ userId: victimData.user.id, friendId: 'NonExistentFriend' }),
    });
    expect(idorFriend.status).toBe(403);
  });

  it('creates guest user, updates profile safely, and ignores client coin spoofing', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'GuestHero', country: 'US' }),
    });
    const guestData = (await guestRes.json()) as {
      ok: boolean;
      user: { id: string; coins: number };
      token: string;
    };
    expect(guestData.ok).toBe(true);
    const initialCoins = guestData.user.coins;

    const patchRes = await fetch(`${baseUrl}/api/profile/${guestData.user.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guestData.token}`,
      },
      body: JSON.stringify({
        username: 'RoyalHero',
        equippedTheme: 'night-disco',
        equippedDice: 'gold',
        coins: 9999999,
      }),
    });
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as {
      ok: boolean;
      user: { username: string; equippedTheme: string; equippedDice: string; coins: number };
    };
    expect(updated.user.username).toBe('RoyalHero');
    expect(updated.user.equippedTheme).toBe('night-disco');
    expect(updated.user.equippedDice).toBe('gold');
    expect(updated.user.coins).toBe(initialCoins);
  });

  it('validates daily bonus & spin wheel cooldowns server-side', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Spinner' }),
    });
    const { user, token } = (await guestRes.json()) as {
      user: { id: string; coins: number; gems: number };
      token: string;
    };

    const daily1 = await fetch(`${baseUrl}/api/rewards/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ userId: user.id }),
    });
    expect(daily1.status).toBe(200);
    const dailyBody = (await daily1.json()) as { ok: boolean; coinsAwarded: number; user: { coins: number } };
    expect(dailyBody.coinsAwarded).toBe(500);
    expect(dailyBody.user.coins).toBe(user.coins + 500);

    const daily2 = await fetch(`${baseUrl}/api/rewards/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ userId: user.id }),
    });
    expect(daily2.status).toBe(429);

    const spin1 = await fetch(`${baseUrl}/api/rewards/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ userId: user.id }),
    });
    expect(spin1.status).toBe(200);
    const spinBody = (await spin1.json()) as { ok: boolean; segmentIndex: number; amount: number };
    expect(spinBody.segmentIndex).toBeGreaterThanOrEqual(0);
    expect(spinBody.amount).toBeGreaterThan(0);

    const spin2 = await fetch(`${baseUrl}/api/rewards/spin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ userId: user.id }),
    });
    expect(spin2.status).toBe(429);
  });

  it('adds friends (with length limits), scopes /api/matches to owner, and mints TURN HMAC credentials', async () => {
    const r1 = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Alpha' }),
    });
    const d1 = (await r1.json()) as { user: { id: string }; token: string };

    const r2 = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Beta' }),
    });
    const d2 = (await r2.json()) as { user: { id: string }; token: string };

    const addRes = await fetch(`${baseUrl}/api/friends/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${d1.token}` },
      body: JSON.stringify({ friendId: 'Beta' }),
    });
    expect(addRes.status).toBe(200);

    const longFriendRes = await fetch(`${baseUrl}/api/friends/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${d1.token}` },
      body: JSON.stringify({ friendId: 'x'.repeat(65) }),
    });
    expect(longFriendRes.status).toBe(400);

    const listRes = await fetch(`${baseUrl}/api/friends/${d1.user.id}`, {
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    const listData = (await listRes.json()) as { friends: Array<{ id: string; username: string }> };
    expect(listData.friends.map((f) => f.id)).toContain(d2.user.id);

    // Leaderboard starts empty (no fake seeded bots or zero-game users) until a real match completes
    const emptyLbRes = await fetch(`${baseUrl}/api/leaderboard`);
    const emptyLbData = (await emptyLbRes.json()) as { leaderboard: Array<{ id: string; username: string }> };
    expect(emptyLbData.leaderboard).toEqual([]);

    await server.store.recordMatch(
      {
        id: 'match-lb-1',
        roomCode: 'LB0001',
        mode: 'classic',
        playerCount: 2,
        players: [
          { id: d1.user.id, name: 'Alpha', avatar: 'crown', color: 0, rank: 1, isBot: false },
          { id: d2.user.id, name: 'Beta', avatar: 'lion', color: 1, rank: 2, isBot: false },
        ],
        winnerId: d1.user.id,
        entryFee: 0,
        prizePool: 0,
        durationSec: 45,
        finishedAt: Date.now(),
      },
      new Map([
        [d1.user.id, { coinDelta: 100, xpDelta: 150, won: true, captures: 1, sixes: 2 }],
        [d2.user.id, { coinDelta: 0, xpDelta: 35, won: false, captures: 0, sixes: 1 }],
      ]),
    );

    const lbRes = await fetch(`${baseUrl}/api/leaderboard`);
    const lbData = (await lbRes.json()) as { leaderboard: Array<{ id: string; username: string }> };
    expect(lbData.leaderboard.map((e) => e.id)).toEqual([d1.user.id, d2.user.id]);

    // /api/matches requires auth and blocks cross-user ?userId= queries
    const ownMatches = await fetch(`${baseUrl}/api/matches`, {
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    expect(ownMatches.status).toBe(200);
    expect(((await ownMatches.json()) as { ok: boolean }).ok).toBe(true);

    const idorMatches = await fetch(`${baseUrl}/api/matches?userId=${encodeURIComponent(d2.user.id)}`, {
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    expect(idorMatches.status).toBe(403);

    // Unused room-existence oracle endpoint was removed
    const removedRoomEndpoint = await fetch(`${baseUrl}/api/rooms/ABCD12`, {
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    expect(removedRoomEndpoint.status).toBe(404);

    // TURN endpoint ignores VITE_TURN_* and mints HMAC-SHA1 credentials with TURN_SECRET
    process.env.VITE_TURN_URL = 'turn:should-never-be-read.invalid:3478';
    const stunOnlyRes = await fetch(`${baseUrl}/api/voice/ice-servers`, {
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    const stunOnly = (await stunOnlyRes.json()) as { iceServers: Array<{ urls: string | string[] }> };
    expect(stunOnly.iceServers).toHaveLength(1);

    process.env.TURN_URL = 'turn:turn.ludo.example:3478';
    process.env.TURN_SECRET = 'turn-hmac-secret';
    const turnRes = await fetch(`${baseUrl}/api/voice/ice-servers`, {
      headers: { Authorization: `Bearer ${d1.token}` },
    });
    const turnBody = (await turnRes.json()) as {
      iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
    };
    expect(turnBody.iceServers).toHaveLength(2);
    const turn = turnBody.iceServers[1];
    expect(turn.urls).toBe('turn:turn.ludo.example:3478');
    expect(turn.username?.endsWith(`:${d1.user.id}`)).toBe(true);
    const expectedCred = crypto
      .createHmac('sha1', 'turn-hmac-secret')
      .update(turn.username!)
      .digest('base64');
    expect(turn.credential).toBe(expectedCred);
  });

  it('rate limits /api/auth/* requests and flushes MemoryJsonStore on close()', async () => {
    for (let i = 0; i < 20; i++) {
      const ok = await fetch(`${baseUrl}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(ok.status).toBe(200);
    }
    const blocked = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(blocked.status).toBe(429);

    // CORS allows localhost in dev and blocks untrusted origins
    const localCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(localCors.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

    const evilCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(evilCors.headers.get('access-control-allow-origin')).toBeNull();

    const tmpFile = path.join(os.tmpdir(), `myludo-persist-${crypto.randomUUID().slice(0, 8)}.json`);
    try {
      const store1 = createStore({ mongoUri: '', jsonPath: tmpFile });
      await store1.init();
      const created = await store1.createGuestUser({ username: 'DiskSaver' });
      await store1.close();

      const store2 = createStore({ mongoUri: '', jsonPath: tmpFile });
      await store2.init();
      const loaded = await store2.getUserById(created.id);
      expect(loaded?.username).toBe('DiskSaver');
      await store2.close();
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('deducts leave penalty coins for both guest and registered accounts and clamps at zero', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'LeaveGuest' }),
    });
    const guest = (await guestRes.json()) as { user: { id: string; coins: number }; token: string };

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'leaver@ludo.io',
        password: 'password123',
        username: 'LeaveUser',
      }),
    });
    const reg = (await regRes.json()) as { user: { id: string; coins: number }; token: string };

    expect((await fetch(`${baseUrl}/api/matches/leave-penalty`, { method: 'POST' })).status).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/matches/leave-penalty`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
          body: JSON.stringify({ userId: reg.user.id }),
        })
      ).status,
    ).toBe(403);

    const gPen = await fetch(`${baseUrl}/api/matches/leave-penalty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ userId: guest.user.id }),
    });
    expect(gPen.status).toBe(200);
    const gBody = (await gPen.json()) as { deducted: number; user: { coins: number } };
    expect(gBody.deducted).toBe(100);
    expect(gBody.user.coins).toBe(guest.user.coins - 100);

    const rPen = await fetch(`${baseUrl}/api/matches/leave-penalty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.token}` },
      body: JSON.stringify({ userId: reg.user.id }),
    });
    expect(rPen.status).toBe(200);
    const rBody = (await rPen.json()) as { deducted: number; user: { coins: number } };
    expect(rBody.deducted).toBe(100);
    expect(rBody.user.coins).toBe(reg.user.coins - 100);

    // Clamp when user has fewer than 100 coins
    await server.store.adjustCoins(guest.user.id, -(gBody.user.coins - 35));
    const lowPen = await fetch(`${baseUrl}/api/matches/leave-penalty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({}),
    });
    expect(lowPen.status).toBe(200);
    const lowBody = (await lowPen.json()) as { deducted: number; user: { coins: number } };
    expect(lowBody.deducted).toBe(35);
    expect(lowBody.user.coins).toBe(0);
  });

  it('rejects oversized avatar/country on signup/guest and rate limits leave-penalty and friends lookup', async () => {
    const bigAvatarGuest = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'BadAvatar', avatar: 'A'.repeat(200) }),
    });
    expect(bigAvatarGuest.status).toBe(400);

    const bigCountryReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'badcountry@ludo.io',
        password: 'password123',
        username: 'BadCountry',
        country: 'INDIA_TOO_LONG',
      }),
    });
    expect(bigCountryReg.status).toBe(400);

    const caller = (await (
      await fetch(`${baseUrl}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'RateTester' }),
      })
    ).json()) as { user: { id: string }; token: string };

    // Leave penalty endpoint limited to 15/min per user
    for (let i = 0; i < 15; i++) {
      const r = await fetch(`${baseUrl}/api/matches/leave-penalty`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${caller.token}` },
        body: JSON.stringify({}),
      });
      expect(r.status).toBe(200);
    }
    const blockedPenalty = await fetch(`${baseUrl}/api/matches/leave-penalty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${caller.token}` },
      body: JSON.stringify({}),
    });
    expect(blockedPenalty.status).toBe(429);

    // Friends lookup limited to 20/min per user
    for (let i = 0; i < 20; i++) {
      const f = await fetch(`${baseUrl}/api/friends/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${caller.token}` },
        body: JSON.stringify({ friendId: `NoSuchPlayer${i}` }),
      });
      expect(f.status).toBe(404);
    }
    const blockedFriend = await fetch(`${baseUrl}/api/friends/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${caller.token}` },
      body: JSON.stringify({ friendId: 'NoSuchPlayer20' }),
    });
    expect(blockedFriend.status).toBe(429);
  });

  it('searches registered/guest players by prefix/substring while excluding self and AI champs', async () => {
    const createGuest = async (username: string) =>
      (await (
        await fetch(`${baseUrl}/api/auth/guest`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        })
      ).json()) as { user: { id: string; username: string }; token: string };

    const alpha = await createGuest('Alpha');
    await createGuest('Harsh');
    await createGuest('Harish');
    await createGuest('Rohan');
    await createGuest('Meera');
    await server.store.createGuestUser({ id: 'champ-harry', username: 'HarryBot' });

    const unauth = await fetch(`${baseUrl}/api/friends/search?q=h`);
    expect(unauth.status).toBe(401);

    const hRes = await fetch(`${baseUrl}/api/friends/search?q=h`, {
      headers: { Authorization: `Bearer ${alpha.token}` },
    });
    expect(hRes.status).toBe(200);
    const hBody = (await hRes.json()) as {
      ok: boolean;
      players: Array<{ id: string; username: string; online: boolean }>;
    };
    const names = hBody.players.map((p) => p.username);
    expect(names).toContain('Harsh');
    expect(names).toContain('Harish');
    expect(names).toContain('Rohan');
    expect(names).not.toContain('Meera');
    expect(names).not.toContain('HarryBot');
    expect(names.indexOf('Harsh')).toBeLessThan(names.indexOf('Rohan'));
    expect(names.indexOf('Harish')).toBeLessThan(names.indexOf('Rohan'));
    expect(hBody.players.every((p) => typeof p.online === 'boolean')).toBe(true);

    // Excludes the searching player themselves
    const selfRes = await fetch(`${baseUrl}/api/friends/search?q=Al`, {
      headers: { Authorization: `Bearer ${alpha.token}` },
    });
    const selfBody = (await selfRes.json()) as { players: Array<{ id: string }> };
    expect(selfBody.players.some((p) => p.id === alpha.user.id)).toBe(false);
  });

  it('throttles per-account login brute-force, strips control chars, and bounds limiter memory & token length', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'BruteTarget@ludo.io',
        password: 'password123',
        username: 'Al\u0007ice\nKing',
      }),
    });
    expect(reg.status).toBe(201);
    const regBody = (await reg.json()) as { user: { username: string } };
    expect(regBody.user.username).toBe('AliceKing');

    // 10 login attempts allowed per email window; 11th returns 429 before global 20/min IP limit
    for (let i = 0; i < 10; i++) {
      const attempt = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'brutetarget@ludo.io', password: 'wrongpass' }),
      });
      expect(attempt.status).toBe(401);
    }
    const locked = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'brutetarget@ludo.io', password: 'password123' }),
    });
    expect(locked.status).toBe(429);

    // Oversized tokens fail immediately before HMAC verification
    expect(verifyAuthToken(`${'a'.repeat(1100)}.sig`, 'test-secret')).toBeNull();

    // SlidingWindowLimiter evicts oldest entries cleanly when maxEntries cap is reached
    const capped = new SlidingWindowLimiter(5, 60_000, 3);
    capped.consume('k1', 1000);
    capped.consume('k2', 1001);
    capped.consume('k3', 1002);
    capped.consume('k4', 1003);
    const hits = (capped as unknown as { hits: Map<string, number[]> }).hits;
    expect(hits.size).toBeLessThanOrEqual(3);
    expect(hits.has('k1')).toBe(false);
    expect(hits.has('k4')).toBe(true);
  });

  it('rate limits profile updates per authenticated user', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ProfileSpammer' }),
    });
    const { user, token } = (await reg.json()) as { user: { id: string }; token: string };

    for (let i = 0; i < 25; i++) {
      const r = await fetch(`${baseUrl}/api/profile/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: `User_${i}` }),
      });
      expect(r.status).toBe(200);
    }
    const blocked = await fetch(`${baseUrl}/api/profile/${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ username: 'User_25' }),
    });
    expect(blocked.status).toBe(429);
  });
});
