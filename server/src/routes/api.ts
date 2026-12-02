import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { StoreError, type DataStore } from '../db/store';
import {
  SlidingWindowLimiter,
  extractBearerToken,
  isRecord,
  resolveJwtSecret,
  signAuthToken,
  verifyAuthToken,
} from '../utils/shared';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

function assertSelf(req: Request, paramId: string): string {
  if (!req.userId || req.userId !== paramId) {
    throw new StoreError('Forbidden', 403);
  }
  return req.userId;
}

function resolveBodySelfUserId(req: Request, body: Record<string, unknown>): string {
  if (!req.userId) {
    throw new StoreError('Authentication required', 401);
  }
  if (typeof body.userId === 'string' && body.userId.trim() && body.userId.trim() !== req.userId) {
    throw new StoreError('Forbidden', 403);
  }
  return req.userId;
}

function createRateLimitMiddleware(limiter: SlidingWindowLimiter, keyFn: (req: Request) => string, message: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = limiter.consume(keyFn(req));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))));
      res.status(429).json({ ok: false, error: message });
      return;
    }
    next();
  };
}

export function createApiRouter(deps: {
  store: DataStore;
  jwtSecret?: string;
  isUserOnline?: (userId: string) => boolean;
}): Router {
  const router = Router();
  const secret = resolveJwtSecret(deps.jwtSecret);
  const globalApiLimiter = new SlidingWindowLimiter(180, 60_000);
  const authLimiter = new SlidingWindowLimiter(20, 60_000);
  const guestCreateLimiter = new SlidingWindowLimiter(25, 15 * 60_000);
  const loginAccountLimiter = new SlidingWindowLimiter(10, 10 * 60_000);
  const profileLimiter = new SlidingWindowLimiter(25, 60_000);
  const rewardsLimiter = new SlidingWindowLimiter(15, 60_000);
  const socialLimiter = new SlidingWindowLimiter(20, 60_000);
  const searchLimiter = new SlidingWindowLimiter(45, 60_000);

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req.headers.authorization);
    const userId = token ? verifyAuthToken(token, secret) : null;
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    req.userId = userId;
    next();
  };

  const limitGlobalByIp = createRateLimitMiddleware(
    globalApiLimiter,
    (req) => req.ip || req.socket.remoteAddress || 'unknown',
    'Too many requests, please slow down a moment',
  );

  const limitAuthByIp = createRateLimitMiddleware(
    authLimiter,
    (req) => req.ip || req.socket.remoteAddress || 'unknown',
    'Too many authentication requests, please try again shortly',
  );

  const limitProfileByUser = createRateLimitMiddleware(
    profileLimiter,
    (req) => req.userId || req.ip || 'unknown',
    'Too many profile updates, please wait a moment',
  );

  const limitRewardsByUser = createRateLimitMiddleware(
    rewardsLimiter,
    (req) => req.userId || req.ip || 'unknown',
    'Too many reward requests, please try again shortly',
  );

  const limitSocialByUser = createRateLimitMiddleware(
    socialLimiter,
    (req) => req.userId || req.ip || 'unknown',
    'Too many friend requests, please wait a moment',
  );

  const limitSearchByUser = createRateLimitMiddleware(
    searchLimiter,
    (req) => req.userId || req.ip || 'unknown',
    'Too many search requests, slow down a moment',
  );

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'ok',
      storage: deps.store.backend,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: Date.now(),
    });
  });

  router.use(limitGlobalByIp);
  router.use('/auth', limitAuthByIp);

  router.post(
    '/auth/guest',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestedId = typeof body.id === 'string' ? body.id.trim() : undefined;
      const bearer = extractBearerToken(req.headers.authorization);
      const authSub = bearer ? verifyAuthToken(bearer, secret) : null;
      const verifiedGuestId =
        requestedId && requestedId.startsWith('guest-') && authSub === requestedId
          ? requestedId
          : undefined;

      if (!verifiedGuestId) {
        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        const quota = guestCreateLimiter.consume(ip);
        if (!quota.allowed) {
          res.setHeader('Retry-After', String(Math.max(1, Math.ceil(quota.retryAfterMs / 1000))));
          res.status(429).json({ ok: false, error: 'Too many guest accounts created recently, please wait' });
          return;
        }
      }

      const user = await deps.store.createGuestUser({
        id: verifiedGuestId,
        username: typeof body.username === 'string' ? body.username : undefined,
        avatar: typeof body.avatar === 'string' ? body.avatar : undefined,
        country: typeof body.country === 'string' ? body.country : undefined,
      });
      res.json({ ok: true, user, token: signAuthToken(user.id, secret) });
    }),
  );

  router.post(
    '/auth/register',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (
        typeof body.email !== 'string' ||
        typeof body.password !== 'string' ||
        typeof body.username !== 'string'
      ) {
        throw new StoreError('email, password, and username are required', 400);
      }
      const user = await deps.store.registerUser({
        email: body.email,
        password: body.password,
        username: body.username,
        avatar: typeof body.avatar === 'string' ? body.avatar : undefined,
        country: typeof body.country === 'string' ? body.country : undefined,
      });
      res.status(201).json({ ok: true, user, token: signAuthToken(user.id, secret) });
    }),
  );

  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.email !== 'string' || typeof body.password !== 'string') {
        throw new StoreError('email and password are required', 400);
      }
      const normalizedEmail = body.email.trim().toLowerCase();
      if (normalizedEmail) {
        const acctQuota = loginAccountLimiter.consume(normalizedEmail);
        if (!acctQuota.allowed) {
          res.setHeader('Retry-After', String(Math.max(1, Math.ceil(acctQuota.retryAfterMs / 1000))));
          res.status(429).json({ ok: false, error: 'Too many login attempts for this account, try again later' });
          return;
        }
      }
      const user = await deps.store.loginUser({
        email: body.email,
        password: body.password,
      });
      res.json({ ok: true, user, token: signAuthToken(user.id, secret) });
    }),
  );

  router.get(
    '/profile/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const userId = assertSelf(req, req.params.id);
      const user = await deps.store.getUserById(userId, true);
      if (!user) throw new StoreError('User not found', 404);
      res.json({ ok: true, user });
    }),
  );

  const updateProfileHandler = asyncHandler(async (req, res) => {
    const userId = assertSelf(req, req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const user = await deps.store.updateProfile(userId, {
      username: typeof body.username === 'string' ? body.username : undefined,
      avatar: typeof body.avatar === 'string' ? body.avatar : undefined,
      country: typeof body.country === 'string' ? body.country : undefined,
      equippedTheme: body.equippedTheme as never,
      equippedDice: body.equippedDice as never,
    });
    res.json({ ok: true, user });
  });

  router.patch('/profile/:id', requireAuth, limitProfileByUser, updateProfileHandler);
  router.put('/profile/:id', requireAuth, limitProfileByUser, updateProfileHandler);

  router.post(
    '/rewards/daily',
    requireAuth,
    limitRewardsByUser,
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const userId = resolveBodySelfUserId(req, body);
      const result = await deps.store.claimDailyBonus(userId);
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/rewards/spin',
    requireAuth,
    limitRewardsByUser,
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const userId = resolveBodySelfUserId(req, body);
      const result = await deps.store.claimSpinWheel(userId);
      res.json({ ok: true, ...result });
    }),
  );

  router.get(
    '/leaderboard',
    asyncHandler(async (req, res) => {
      const limit = req.query.limit ? Number(req.query.limit) : 25;
      const leaderboard = await deps.store.getLeaderboard(Number.isFinite(limit) ? limit : 25);
      res.json({ ok: true, leaderboard });
    }),
  );

  router.get(
    '/matches',
    requireAuth,
    asyncHandler(async (req, res) => {
      const requested = typeof req.query.userId === 'string' ? req.query.userId.trim() : undefined;
      const userId = requested ? assertSelf(req, requested) : req.userId!;
      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const matches = await deps.store.getMatchHistory(userId, Number.isFinite(limit) ? limit : 30);
      res.json({ ok: true, matches });
    }),
  );

  router.post(
    '/matches/leave-penalty',
    requireAuth,
    limitRewardsByUser,
    asyncHandler(async (req, res) => {
      const userId = resolveBodySelfUserId(req, isRecord(req.body) ? req.body : {});
      const result = await deps.store.deductLeavePenalty(userId);
      res.json({ ok: true, ...result });
    }),
  );

  router.get(
    '/matches/:userId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const userId = assertSelf(req, req.params.userId);
      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const matches = await deps.store.getMatchHistory(userId, Number.isFinite(limit) ? limit : 30);
      res.json({ ok: true, matches });
    }),
  );

  router.get(
    '/friends/search',
    requireAuth,
    limitSearchByUser,
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const raw = await deps.store.searchUsers(req.userId!, q, 12);
      const players = raw.map((p) => ({
        ...p,
        online: deps.isUserOnline ? deps.isUserOnline(p.id) : false,
      }));
      res.json({ ok: true, players });
    }),
  );

  router.get(
    '/friends/:userId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const userId = assertSelf(req, req.params.userId);
      const rawFriends = await deps.store.getFriends(userId);
      const friends = rawFriends.map((f) => ({
        ...f,
        online: deps.isUserOnline ? deps.isUserOnline(f.id) : false,
      }));
      res.json({ ok: true, friends });
    }),
  );

  router.post(
    '/friends/add',
    requireAuth,
    limitSocialByUser,
    asyncHandler(async (req, res) => {
      const body = isRecord(req.body) ? req.body : {};
      const userId = resolveBodySelfUserId(req, body);
      const friendId =
        typeof body.friendId === 'string'
          ? body.friendId
          : typeof body.username === 'string'
            ? body.username
            : '';
      if (!friendId || friendId.trim().length > 64) {
        throw new StoreError('Valid friendId (max 64 chars) is required', 400);
      }
      const result = await deps.store.addFriend(userId, friendId);
      res.json({ ok: true, ...result });
    }),
  );

  router.get('/voice/ice-servers', requireAuth, (req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      {
        urls: [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
        ],
      },
    ];

    const rawTurnUrl = process.env.TURN_URL?.trim();
    if (rawTurnUrl) {
      const parsedUrls = rawTurnUrl.includes(',')
        ? rawTurnUrl.split(',').map((u) => u.trim()).filter(Boolean)
        : rawTurnUrl;
      if ((Array.isArray(parsedUrls) && parsedUrls.length > 0) || typeof parsedUrls === 'string') {
        const turnEntry: { urls: string | string[]; username?: string; credential?: string } = {
          urls: parsedUrls,
        };
        const turnSecret = process.env.TURN_SECRET?.trim();
        if (turnSecret) {
          const ttlSeconds = 3600;
          const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
          const username = `${exp}:${req.userId}`;
          const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
          turnEntry.username = username;
          turnEntry.credential = credential;
        } else {
          const username = process.env.TURN_USERNAME?.trim();
          const credential = process.env.TURN_CREDENTIAL?.trim();
          if (username) turnEntry.username = username;
          if (credential) turnEntry.credential = credential;
        }
        iceServers.push(turnEntry);
      }
    }

    res.json({ ok: true, iceServers, ttlSeconds: 3600 });
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof StoreError) {
      res.status(err.statusCode).json({ ok: false, error: err.message, ...(err.details ?? {}) });
      return;
    }
    console.error('[api] unexpected error:', err);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  });

  return router;
}
