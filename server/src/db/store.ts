import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import mongoose, { Schema, type Model } from 'mongoose';
import { stripControlChars } from '../utils/shared';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;
import {
  LEAVE_PENALTY_COINS,
  type BoardTheme,
  type DiceSkin,
  type LeaderboardEntry,
  type MatchRecord,
  type UserProfile,
  type UserStats,
} from '@ludo/shared';

export const VALID_THEMES: readonly BoardTheme[] = [
  'classic-royal',
  'night-disco',
  'nature-jungle',
  'egypt-gold',
];
export const VALID_DICE_SKINS: readonly DiceSkin[] = ['classic', 'gold', 'emerald', 'neon'];

export const DAILY_BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const SPIN_WHEEL_COOLDOWN_MS = 12 * 60 * 60 * 1000;
export const MAX_FRIENDS = 200;

export const SPIN_WHEEL_SEGMENTS: ReadonlyArray<{
  rewardType: 'coins' | 'gems';
  amount: number;
}> = [
  { rewardType: 'coins', amount: 150 },
  { rewardType: 'coins', amount: 300 },
  { rewardType: 'gems', amount: 10 },
  { rewardType: 'coins', amount: 500 },
  { rewardType: 'coins', amount: 1000 },
  { rewardType: 'gems', amount: 25 },
  { rewardType: 'coins', amount: 250 },
  { rewardType: 'coins', amount: 750 },
];

export interface StoredUser extends UserProfile {
  passwordHash?: string;
}

export interface MatchStatDelta {
  coinDelta: number;
  xpDelta: number;
  won: boolean;
  captures: number;
  sixes: number;
}

export class StoreError extends Error {
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(message: string, statusCode = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'StoreError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function computeLevel(xp: number): number {
  return Math.max(1, Math.floor(xp / 250) + 1);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)).toString('hex');
  return `${salt}:${derived}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = await scryptAsync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function sanitizeUser(user: StoredUser, includeEmail = false): UserProfile {
  const { passwordHash: _ignored, email, ...profile } = user;
  return {
    ...profile,
    ...(includeEmail && email !== undefined ? { email } : {}),
    stats: { ...profile.stats },
    unlockedThemes: [...profile.unlockedThemes],
    unlockedDice: [...profile.unlockedDice],
    friends: [...profile.friends],
  };
}

export function toLeaderboardEntry(user: UserProfile): LeaderboardEntry {
  return {
    id: user.id,
    username: user.username,
    avatar: user.avatar,
    country: user.country,
    level: user.level,
    xp: user.xp,
    wins: user.stats.wins,
    gamesPlayed: user.stats.gamesPlayed,
    coins: user.coins,
  };
}

function defaultStats(): UserStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    captures: 0,
    sixesRolled: 0,
    currentStreak: 0,
    bestStreak: 0,
  };
}

function makeDefaultUser(input: {
  id: string;
  username: string;
  avatar?: string;
  country?: string;
  isGuest: boolean;
  email?: string;
  passwordHash?: string;
}): StoredUser {
  const avatar = input.avatar !== undefined ? validateAvatar(String(input.avatar)) : 'crown';
  const country = input.country !== undefined ? validateCountry(String(input.country)) : 'IN';
  return {
    id: input.id,
    username: input.username,
    avatar,
    country,
    isGuest: input.isGuest,
    email: input.email,
    passwordHash: input.passwordHash,
    coins: 5000,
    gems: 50,
    xp: 0,
    level: 1,
    stats: defaultStats(),
    unlockedThemes: [...VALID_THEMES],
    unlockedDice: [...VALID_DICE_SKINS],
    equippedTheme: 'classic-royal',
    equippedDice: 'classic',
    friends: [],
    lastDailyBonusAt: null,
    lastSpinWheelAt: null,
  };
}

function isRealLeaderboardUser(u: StoredUser): boolean {
  return !u.id.startsWith('champ-') && u.stats.gamesPlayed > 0;
}

export interface DataStore {
  readonly backend: 'memory' | 'mongo';
  init(): Promise<void>;
  close(): Promise<void>;
  createGuestUser(input?: { id?: string; username?: string; avatar?: string; country?: string }): Promise<UserProfile>;
  registerUser(input: {
    email: string;
    password: string;
    username: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile>;
  loginUser(input: { email: string; password: string }): Promise<UserProfile>;
  getUserById(id: string, includeEmail?: boolean): Promise<UserProfile | null>;
  ensureUser(identity: { id: string; name?: string; avatar?: string; country?: string }): Promise<UserProfile>;
  updateProfile(
    userId: string,
    patch: Partial<Pick<UserProfile, 'username' | 'avatar' | 'country' | 'equippedTheme' | 'equippedDice'>>,
  ): Promise<UserProfile>;
  claimDailyBonus(
    userId: string,
    nowMs?: number,
  ): Promise<{ user: UserProfile; coinsAwarded: number; gemsAwarded: number }>;
  claimSpinWheel(
    userId: string,
    nowMs?: number,
  ): Promise<{ user: UserProfile; rewardType: 'coins' | 'gems'; amount: number; segmentIndex: number }>;
  addFriend(userId: string, friendQuery: string): Promise<{ user: UserProfile; friend: LeaderboardEntry }>;
  getFriends(userId: string): Promise<LeaderboardEntry[]>;
  searchUsers(excludeUserId: string, query: string, limit?: number): Promise<LeaderboardEntry[]>;
  adjustCoins(userId: string, delta: number): Promise<UserProfile | null>;
  deductLeavePenalty(userId: string): Promise<{ user: UserProfile; deducted: number }>;
  recordMatch(record: MatchRecord, deltas: Map<string, MatchStatDelta>): Promise<void>;
  getLeaderboard(limit?: number): Promise<LeaderboardEntry[]>;
  getMatchHistory(userId?: string, limit?: number): Promise<MatchRecord[]>;
}

function validateUsername(raw: string): string {
  const cleaned = stripControlChars(raw).trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 24) {
    throw new StoreError('Username must be 2 to 24 characters', 400);
  }
  return cleaned;
}

function validateEmail(raw: string): string {
  const email = stripControlChars(raw).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    throw new StoreError('Invalid email address', 400);
  }
  return email;
}

function validateAvatar(raw: string): string {
  const av = stripControlChars(raw).trim();
  if (av.length === 0 || av.length > 32) {
    throw new StoreError('Invalid avatar value', 400);
  }
  return av;
}

function validateCountry(raw: string): string {
  const c = stripControlChars(raw).trim().toUpperCase();
  if (c.length < 2 || c.length > 8) {
    throw new StoreError('Invalid country code', 400);
  }
  return c;
}

function applyProfilePatch(
  user: StoredUser,
  patch: Partial<Pick<UserProfile, 'username' | 'avatar' | 'country' | 'equippedTheme' | 'equippedDice'>>,
): void {
  if (patch.username !== undefined) {
    user.username = validateUsername(String(patch.username));
  }
  if (patch.avatar !== undefined) {
    user.avatar = validateAvatar(String(patch.avatar));
  }
  if (patch.country !== undefined) {
    user.country = validateCountry(String(patch.country));
  }
  if (patch.equippedTheme !== undefined) {
    if (!VALID_THEMES.includes(patch.equippedTheme)) {
      throw new StoreError('Invalid theme', 400);
    }
    if (!user.unlockedThemes.includes(patch.equippedTheme)) {
      user.unlockedThemes.push(patch.equippedTheme);
    }
    user.equippedTheme = patch.equippedTheme;
  }
  if (patch.equippedDice !== undefined) {
    if (!VALID_DICE_SKINS.includes(patch.equippedDice)) {
      throw new StoreError('Invalid dice skin', 400);
    }
    if (!user.unlockedDice.includes(patch.equippedDice)) {
      user.unlockedDice.push(patch.equippedDice);
    }
    user.equippedDice = patch.equippedDice;
  }
}

function applyDailyBonus(user: StoredUser, nowMs: number): { coinsAwarded: number; gemsAwarded: number } {
  if (user.lastDailyBonusAt !== null) {
    const elapsed = nowMs - user.lastDailyBonusAt;
    if (elapsed < DAILY_BONUS_COOLDOWN_MS) {
      const nextClaimAt = user.lastDailyBonusAt + DAILY_BONUS_COOLDOWN_MS;
      throw new StoreError('Daily bonus already claimed', 429, { nextClaimAt });
    }
  }
  const coinsAwarded = 500;
  const gemsAwarded = 5;
  user.coins += coinsAwarded;
  user.gems += gemsAwarded;
  user.lastDailyBonusAt = nowMs;
  return { coinsAwarded, gemsAwarded };
}

function applySpinWheel(
  user: StoredUser,
  nowMs: number,
): { rewardType: 'coins' | 'gems'; amount: number; segmentIndex: number } {
  if (user.lastSpinWheelAt !== null) {
    const elapsed = nowMs - user.lastSpinWheelAt;
    if (elapsed < SPIN_WHEEL_COOLDOWN_MS) {
      const nextClaimAt = user.lastSpinWheelAt + SPIN_WHEEL_COOLDOWN_MS;
      throw new StoreError('Spin wheel cooldown active', 429, { nextClaimAt });
    }
  }
  const segmentIndex = crypto.randomInt(0, SPIN_WHEEL_SEGMENTS.length);
  const reward = SPIN_WHEEL_SEGMENTS[segmentIndex];
  if (reward.rewardType === 'coins') {
    user.coins += reward.amount;
  } else {
    user.gems += reward.amount;
  }
  user.lastSpinWheelAt = nowMs;
  return { ...reward, segmentIndex };
}

function applyMatchStatDelta(user: StoredUser, delta: MatchStatDelta): void {
  user.coins = Math.max(0, user.coins + delta.coinDelta);
  user.xp = Math.max(0, user.xp + delta.xpDelta);
  user.level = computeLevel(user.xp);
  user.stats.gamesPlayed += 1;
  user.stats.captures += delta.captures;
  user.stats.sixesRolled += delta.sixes;
  if (delta.won) {
    user.stats.wins += 1;
    user.stats.currentStreak += 1;
    if (user.stats.currentStreak > user.stats.bestStreak) {
      user.stats.bestStreak = user.stats.currentStreak;
    }
  } else {
    user.stats.currentStreak = 0;
  }
}

interface PersistedJsonSnapshot {
  users: StoredUser[];
  matches: MatchRecord[];
}

class MemoryJsonStore implements DataStore {
  readonly backend = 'memory' as const;
  private readonly users = new Map<string, StoredUser>();
  private readonly matches: MatchRecord[] = [];
  private readonly jsonPath: string | null;
  private persistTimer: NodeJS.Timeout | null = null;
  private writeInFlight: Promise<void> = Promise.resolve();
  private dirty = false;

  constructor(jsonPath: string | null) {
    this.jsonPath = jsonPath;
  }

  async init(): Promise<void> {
    if (this.jsonPath && fs.existsSync(this.jsonPath)) {
      try {
        const raw = fs.readFileSync(this.jsonPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedJsonSnapshot>;
        if (Array.isArray(parsed.users)) {
          for (const u of parsed.users) {
            if (u && typeof u.id === 'string') {
              this.users.set(u.id, u);
            }
          }
        }
        if (Array.isArray(parsed.matches)) {
          this.matches.push(...parsed.matches);
        }
      } catch {
        // Ignore corrupt cache file and start clean
      }
    }

    // Production start: no seeded NPC rankings on leaderboard
  }

  async close(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.dirty) {
      await this.flushToDisk();
    } else {
      await this.writeInFlight;
    }
  }

  private persist(): void {
    if (!this.jsonPath) return;
    this.dirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushToDisk();
    }, 100);
    this.persistTimer.unref?.();
  }

  private flushToDisk(): Promise<void> {
    if (!this.jsonPath || !this.dirty) return this.writeInFlight;
    const targetPath = this.jsonPath;
    this.dirty = false;
    const payload = JSON.stringify({
      users: Array.from(this.users.values()),
      matches: this.matches.slice(0, 500),
    });
    this.writeInFlight = this.writeInFlight
      .then(async () => {
        await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.promises.writeFile(targetPath, payload, { encoding: 'utf8', mode: 0o600 });
      })
      .catch(() => {
        // Non-fatal persistence failure
      });
    return this.writeInFlight;
  }

  async createGuestUser(input?: {
    id?: string;
    username?: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile> {
    const requestedId = input?.id?.trim();
    if (requestedId) {
      const existing = this.users.get(requestedId);
      if (existing) {
        if (!existing.isGuest) {
          throw new StoreError('Cannot claim a non-guest account as guest', 403);
        }
        return sanitizeUser(existing);
      }
    }
    const id = requestedId || `guest-${crypto.randomUUID().slice(0, 12)}`;
    const suffix = id.slice(-4).toUpperCase();
    const username = input?.username ? validateUsername(input.username) : `Guest_${suffix}`;
    const user = makeDefaultUser({
      id,
      username,
      avatar: input?.avatar,
      country: input?.country,
      isGuest: true,
    });
    this.users.set(user.id, user);
    this.persist();
    return sanitizeUser(user);
  }

  async registerUser(input: {
    email: string;
    password: string;
    username: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile> {
    const email = validateEmail(input.email);
    const username = validateUsername(input.username);
    if (!input.password || input.password.length < 6 || input.password.length > 128) {
      throw new StoreError('Password must be 6 to 128 characters', 400);
    }

    for (const existing of this.users.values()) {
      if (existing.email === email) {
        throw new StoreError('An account with this email already exists', 409);
      }
    }

    const user = makeDefaultUser({
      id: `user-${crypto.randomUUID().slice(0, 12)}`,
      username,
      avatar: input.avatar,
      country: input.country,
      isGuest: false,
      email,
      passwordHash: await hashPassword(input.password),
    });
    this.users.set(user.id, user);
    this.persist();
    return sanitizeUser(user, true);
  }

  async loginUser(input: { email: string; password: string }): Promise<UserProfile> {
    const email = validateEmail(input.email);
    const user = Array.from(this.users.values()).find((u) => u.email === email);
    if (!user || !user.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new StoreError('Invalid email or password', 401);
    }
    return sanitizeUser(user, true);
  }

  async getUserById(id: string, includeEmail = false): Promise<UserProfile | null> {
    const user = this.users.get(id);
    return user ? sanitizeUser(user, includeEmail) : null;
  }

  async ensureUser(identity: {
    id: string;
    name?: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile> {
    const existing = this.users.get(identity.id);
    if (existing) return sanitizeUser(existing);
    return this.createGuestUser({
      id: identity.id,
      username: identity.name,
      avatar: identity.avatar,
      country: identity.country,
    });
  }

  async updateProfile(
    userId: string,
    patch: Partial<Pick<UserProfile, 'username' | 'avatar' | 'country' | 'equippedTheme' | 'equippedDice'>>,
  ): Promise<UserProfile> {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('User not found', 404);
    applyProfilePatch(user, patch);
    this.persist();
    return sanitizeUser(user);
  }

  async claimDailyBonus(
    userId: string,
    nowMs = Date.now(),
  ): Promise<{ user: UserProfile; coinsAwarded: number; gemsAwarded: number }> {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('User not found', 404);
    const res = applyDailyBonus(user, nowMs);
    this.persist();
    return { user: sanitizeUser(user), ...res };
  }

  async claimSpinWheel(
    userId: string,
    nowMs = Date.now(),
  ): Promise<{ user: UserProfile; rewardType: 'coins' | 'gems'; amount: number; segmentIndex: number }> {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('User not found', 404);
    const res = applySpinWheel(user, nowMs);
    this.persist();
    return { user: sanitizeUser(user), ...res };
  }

  async addFriend(userId: string, friendQuery: string): Promise<{ user: UserProfile; friend: LeaderboardEntry }> {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('User not found', 404);
    const query = friendQuery.trim();
    if (!query || query.length > 64) throw new StoreError('Valid friend ID or username is required', 400);

    const target =
      this.users.get(query) ||
      Array.from(this.users.values()).find((u) => u.username.toLowerCase() === query.toLowerCase());
    if (!target) throw new StoreError('Player not found', 404);
    if (target.id === user.id) throw new StoreError('Cannot add yourself as a friend', 400);

    if (!user.friends.includes(target.id)) {
      if (user.friends.length >= MAX_FRIENDS) {
        throw new StoreError(`Friend limit (${MAX_FRIENDS}) reached`, 400);
      }
      user.friends.push(target.id);
      this.persist();
    }
    return { user: sanitizeUser(user), friend: toLeaderboardEntry(target) };
  }

  async getFriends(userId: string): Promise<LeaderboardEntry[]> {
    const user = this.users.get(userId);
    if (!user) return [];
    const list: LeaderboardEntry[] = [];
    for (const fid of user.friends) {
      const friend = this.users.get(fid);
      if (friend) list.push(toLeaderboardEntry(friend));
    }
    return list;
  }

  async searchUsers(excludeUserId: string, rawQuery: string, limit = 10): Promise<LeaderboardEntry[]> {
    const query = rawQuery.trim().slice(0, 24);
    if (!query) return [];
    const qLower = query.toLowerCase();
    const capped = Math.max(1, Math.min(20, limit));
    return Array.from(this.users.values())
      .filter(
        (u) =>
          u.id !== excludeUserId &&
          !u.id.startsWith('champ-') &&
          (u.username.toLowerCase().includes(qLower) || u.id.toLowerCase() === qLower),
      )
      .sort((a, b) => {
        const aPre = a.username.toLowerCase().startsWith(qLower) ? 1 : 0;
        const bPre = b.username.toLowerCase().startsWith(qLower) ? 1 : 0;
        if (aPre !== bPre) return bPre - aPre;
        return b.stats.wins - a.stats.wins || b.xp - a.xp;
      })
      .slice(0, capped)
      .map(toLeaderboardEntry);
  }

  async adjustCoins(userId: string, delta: number): Promise<UserProfile | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    if (user.coins + delta < 0) {
      throw new StoreError('Insufficient coins', 400);
    }
    user.coins += delta;
    this.persist();
    return sanitizeUser(user);
  }

  async deductLeavePenalty(userId: string): Promise<{ user: UserProfile; deducted: number }> {
    const user = this.users.get(userId);
    if (!user) throw new StoreError('User not found', 404);
    const deducted = Math.min(Math.max(0, user.coins), LEAVE_PENALTY_COINS);
    if (deducted > 0) {
      user.coins -= deducted;
      this.persist();
    }
    return { user: sanitizeUser(user, true), deducted };
  }

  async recordMatch(record: MatchRecord, deltas: Map<string, MatchStatDelta>): Promise<void> {
    this.matches.unshift(record);
    if (this.matches.length > 500) {
      this.matches.length = 500;
    }
    for (const [uid, delta] of deltas.entries()) {
      const user = this.users.get(uid);
      if (user) {
        applyMatchStatDelta(user, delta);
      }
    }
    this.persist();
  }

  async getLeaderboard(limit = 25): Promise<LeaderboardEntry[]> {
    const capped = Math.max(1, Math.min(100, limit));
    return Array.from(this.users.values())
      .filter(isRealLeaderboardUser)
      .sort((a, b) => b.stats.wins - a.stats.wins || b.xp - a.xp || b.coins - a.coins)
      .slice(0, capped)
      .map(toLeaderboardEntry);
  }

  async getMatchHistory(userId?: string, limit = 30): Promise<MatchRecord[]> {
    const capped = Math.max(1, Math.min(100, limit));
    const filtered = userId
      ? this.matches.filter((m) => m.players.some((p) => p.id === userId))
      : this.matches;
    return filtered.slice(0, capped);
  }
}

const UserSchema = new Schema<StoredUser>(
  {
    id: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true, index: true },
    avatar: { type: String, required: true },
    country: { type: String, required: true },
    isGuest: { type: Boolean, required: true },
    email: { type: String, unique: true, sparse: true },
    passwordHash: { type: String },
    coins: { type: Number, required: true },
    gems: { type: Number, required: true },
    xp: { type: Number, required: true },
    level: { type: Number, required: true },
    stats: {
      gamesPlayed: { type: Number, default: 0 },
      wins: { type: Number, default: 0 },
      captures: { type: Number, default: 0 },
      sixesRolled: { type: Number, default: 0 },
      currentStreak: { type: Number, default: 0 },
      bestStreak: { type: Number, default: 0 },
    },
    unlockedThemes: [{ type: String }],
    unlockedDice: [{ type: String }],
    equippedTheme: { type: String, default: 'classic-royal' },
    equippedDice: { type: String, default: 'classic' },
    friends: [{ type: String }],
    lastDailyBonusAt: { type: Number, default: null },
    lastSpinWheelAt: { type: Number, default: null },
  },
  { versionKey: false },
);

const MatchRecordSchema = new Schema<MatchRecord>(
  {
    id: { type: String, required: true, unique: true, index: true },
    roomCode: { type: String, required: true },
    mode: { type: String, required: true },
    playerCount: { type: Number, required: true },
    players: [
      {
        id: String,
        name: String,
        avatar: String,
        color: Number,
        rank: Number,
        isBot: Boolean,
        teamId: Number,
      },
    ],
    winnerId: { type: String, required: true },
    entryFee: { type: Number, required: true },
    prizePool: { type: Number, required: true },
    durationSec: { type: Number, required: true },
    finishedAt: { type: Number, required: true, index: true },
  },
  { versionKey: false },
);

class MongoStore implements DataStore {
  readonly backend = 'mongo' as const;
  private readonly mongoUri: string;
  private UserModel!: Model<StoredUser>;
  private MatchModel!: Model<MatchRecord>;

  constructor(mongoUri: string) {
    this.mongoUri = mongoUri;
  }

  async init(): Promise<void> {
    await mongoose.connect(this.mongoUri);
    this.UserModel =
      (mongoose.models.LudoUser as Model<StoredUser> | undefined) ||
      mongoose.model<StoredUser>('LudoUser', UserSchema);
    this.MatchModel =
      (mongoose.models.LudoMatchRecord as Model<MatchRecord> | undefined) ||
      mongoose.model<MatchRecord>('LudoMatchRecord', MatchRecordSchema);

    // No seeded NPC champions; rankings populate exclusively from real played matches.
  }

  async close(): Promise<void> {
    await mongoose.disconnect();
  }

  async createGuestUser(input?: {
    id?: string;
    username?: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile> {
    const requestedId = input?.id?.trim();
    if (requestedId) {
      const existing = await this.UserModel.findOne({ id: requestedId }).lean<StoredUser>();
      if (existing) {
        if (!existing.isGuest) {
          throw new StoreError('Cannot claim a non-guest account as guest', 403);
        }
        return sanitizeUser(existing);
      }
    }
    const id = requestedId || `guest-${crypto.randomUUID().slice(0, 12)}`;
    const suffix = id.slice(-4).toUpperCase();
    const username = input?.username ? validateUsername(input.username) : `Guest_${suffix}`;
    const doc = await this.UserModel.create(
      makeDefaultUser({ id, username, avatar: input?.avatar, country: input?.country, isGuest: true }),
    );
    return sanitizeUser(doc.toObject());
  }

  async registerUser(input: {
    email: string;
    password: string;
    username: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile> {
    const email = validateEmail(input.email);
    const username = validateUsername(input.username);
    if (!input.password || input.password.length < 6 || input.password.length > 128) {
      throw new StoreError('Password must be 6 to 128 characters', 400);
    }
    const existing = await this.UserModel.findOne({ email }).lean();
    if (existing) {
      throw new StoreError('An account with this email already exists', 409);
    }
    try {
      const doc = await this.UserModel.create(
        makeDefaultUser({
          id: `user-${crypto.randomUUID().slice(0, 12)}`,
          username,
          avatar: input.avatar,
          country: input.country,
          isGuest: false,
          email,
          passwordHash: await hashPassword(input.password),
        }),
      );
      return sanitizeUser(doc.toObject(), true);
    } catch (err) {
      if (err && typeof err === 'object' && (err as { code?: unknown }).code === 11000) {
        throw new StoreError('An account with this email already exists', 409);
      }
      throw err;
    }
  }

  async loginUser(input: { email: string; password: string }): Promise<UserProfile> {
    const email = validateEmail(input.email);
    const user = await this.UserModel.findOne({ email }).lean<StoredUser>();
    if (!user || !user.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new StoreError('Invalid email or password', 401);
    }
    return sanitizeUser(user, true);
  }

  async getUserById(id: string, includeEmail = false): Promise<UserProfile | null> {
    const user = await this.UserModel.findOne({ id }).lean<StoredUser>();
    return user ? sanitizeUser(user, includeEmail) : null;
  }

  async ensureUser(identity: {
    id: string;
    name?: string;
    avatar?: string;
    country?: string;
  }): Promise<UserProfile> {
    const existing = await this.getUserById(identity.id);
    if (existing) return existing;
    return this.createGuestUser({
      id: identity.id,
      username: identity.name,
      avatar: identity.avatar,
      country: identity.country,
    });
  }

  async updateProfile(
    userId: string,
    patch: Partial<Pick<UserProfile, 'username' | 'avatar' | 'country' | 'equippedTheme' | 'equippedDice'>>,
  ): Promise<UserProfile> {
    const doc = await this.UserModel.findOne({ id: userId });
    if (!doc) throw new StoreError('User not found', 404);
    applyProfilePatch(doc, patch);
    await doc.save();
    return sanitizeUser(doc.toObject());
  }

  async claimDailyBonus(
    userId: string,
    nowMs = Date.now(),
  ): Promise<{ user: UserProfile; coinsAwarded: number; gemsAwarded: number }> {
    const cutoff = nowMs - DAILY_BONUS_COOLDOWN_MS;
    const coinsAwarded = 500;
    const gemsAwarded = 5;
    const updated = await this.UserModel.findOneAndUpdate(
      {
        id: userId,
        $or: [{ lastDailyBonusAt: null }, { lastDailyBonusAt: { $lte: cutoff } }],
      },
      {
        $inc: { coins: coinsAwarded, gems: gemsAwarded },
        $set: { lastDailyBonusAt: nowMs },
      },
      { new: true },
    ).lean<StoredUser>();

    if (updated) {
      return { user: sanitizeUser(updated), coinsAwarded, gemsAwarded };
    }

    const existing = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
    if (!existing) throw new StoreError('User not found', 404);
    const nextClaimAt = (existing.lastDailyBonusAt ?? nowMs) + DAILY_BONUS_COOLDOWN_MS;
    throw new StoreError('Daily bonus already claimed', 429, { nextClaimAt });
  }

  async claimSpinWheel(
    userId: string,
    nowMs = Date.now(),
  ): Promise<{ user: UserProfile; rewardType: 'coins' | 'gems'; amount: number; segmentIndex: number }> {
    const cutoff = nowMs - SPIN_WHEEL_COOLDOWN_MS;
    const segmentIndex = crypto.randomInt(0, SPIN_WHEEL_SEGMENTS.length);
    const reward = SPIN_WHEEL_SEGMENTS[segmentIndex];
    const inc = reward.rewardType === 'coins' ? { coins: reward.amount } : { gems: reward.amount };

    const updated = await this.UserModel.findOneAndUpdate(
      {
        id: userId,
        $or: [{ lastSpinWheelAt: null }, { lastSpinWheelAt: { $lte: cutoff } }],
      },
      {
        $inc: inc,
        $set: { lastSpinWheelAt: nowMs },
      },
      { new: true },
    ).lean<StoredUser>();

    if (updated) {
      return { user: sanitizeUser(updated), ...reward, segmentIndex };
    }

    const existing = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
    if (!existing) throw new StoreError('User not found', 404);
    const nextClaimAt = (existing.lastSpinWheelAt ?? nowMs) + SPIN_WHEEL_COOLDOWN_MS;
    throw new StoreError('Spin wheel cooldown active', 429, { nextClaimAt });
  }

  async addFriend(userId: string, friendQuery: string): Promise<{ user: UserProfile; friend: LeaderboardEntry }> {
    const query = friendQuery.trim();
    if (!query || query.length > 64) throw new StoreError('Valid friend ID or username is required', 400);

    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const target = await this.UserModel.findOne({
      $or: [{ id: query }, { username: { $regex: new RegExp(`^${escaped}$`, 'i') } }],
    }).lean<StoredUser>();
    if (!target) throw new StoreError('Player not found', 404);
    if (target.id === userId) throw new StoreError('Cannot add yourself as a friend', 400);

    const updated = await this.UserModel.findOneAndUpdate(
      {
        id: userId,
        $or: [{ friends: target.id }, { [`friends.${MAX_FRIENDS - 1}`]: { $exists: false } }],
      },
      { $addToSet: { friends: target.id } },
      { new: true },
    ).lean<StoredUser>();
    if (!updated) {
      const existingUser = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
      if (!existingUser) throw new StoreError('User not found', 404);
      throw new StoreError(`Friend limit (${MAX_FRIENDS}) reached`, 400);
    }

    return { user: sanitizeUser(updated), friend: toLeaderboardEntry(target) };
  }

  async getFriends(userId: string): Promise<LeaderboardEntry[]> {
    const user = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
    if (!user || user.friends.length === 0) return [];
    const friends = await this.UserModel.find({ id: { $in: user.friends } }).lean<StoredUser[]>();
    return friends.map(toLeaderboardEntry);
  }

  async searchUsers(excludeUserId: string, rawQuery: string, limit = 10): Promise<LeaderboardEntry[]> {
    const query = rawQuery.trim().slice(0, 24);
    if (!query) return [];
    const capped = Math.max(1, Math.min(20, limit));
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const qLower = query.toLowerCase();
    const candidates = await this.UserModel.find({
      id: { $ne: excludeUserId, $not: /^champ-/ },
      $or: [{ id: query }, { username: { $regex: new RegExp(escaped, 'i') } }],
    })
      .sort({ 'stats.wins': -1, xp: -1 })
      .limit(capped * 3)
      .lean<StoredUser[]>();

    return candidates
      .sort((a, b) => {
        const aPre = a.username.toLowerCase().startsWith(qLower) ? 1 : 0;
        const bPre = b.username.toLowerCase().startsWith(qLower) ? 1 : 0;
        if (aPre !== bPre) return bPre - aPre;
        return b.stats.wins - a.stats.wins || b.xp - a.xp;
      })
      .slice(0, capped)
      .map(toLeaderboardEntry);
  }

  async adjustCoins(userId: string, delta: number): Promise<UserProfile | null> {
    if (!Number.isFinite(delta)) {
      throw new StoreError('Invalid coin delta', 400);
    }
    const filter = delta < 0 ? { id: userId, coins: { $gte: -delta } } : { id: userId };
    const updated = await this.UserModel.findOneAndUpdate(
      filter,
      { $inc: { coins: delta } },
      { new: true },
    ).lean<StoredUser>();
    if (updated) {
      return sanitizeUser(updated);
    }

    const existing = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
    if (!existing) return null;
    throw new StoreError('Insufficient coins', 400);
  }

  async deductLeavePenalty(userId: string): Promise<{ user: UserProfile; deducted: number }> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const updated = await this.UserModel.findOneAndUpdate(
        { id: userId, coins: { $gte: LEAVE_PENALTY_COINS } },
        { $inc: { coins: -LEAVE_PENALTY_COINS } },
        { new: true },
      ).lean<StoredUser>();
      if (updated) {
        return { user: sanitizeUser(updated, true), deducted: LEAVE_PENALTY_COINS };
      }

      const existing = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
      if (!existing) throw new StoreError('User not found', 404);
      const deducted = Math.max(0, existing.coins);
      if (deducted === 0) {
        return { user: sanitizeUser(existing, true), deducted: 0 };
      }

      const zeroed = await this.UserModel.findOneAndUpdate(
        { id: userId, coins: existing.coins },
        { $set: { coins: 0 } },
        { new: true },
      ).lean<StoredUser>();
      if (zeroed) {
        return { user: sanitizeUser(zeroed, true), deducted };
      }
    }
    const finalDoc = await this.UserModel.findOne({ id: userId }).lean<StoredUser>();
    if (!finalDoc) throw new StoreError('User not found', 404);
    return { user: sanitizeUser(finalDoc, true), deducted: 0 };
  }

  async recordMatch(record: MatchRecord, deltas: Map<string, MatchStatDelta>): Promise<void> {
    await this.MatchModel.create(record);
    for (const [uid, delta] of deltas.entries()) {
      const doc = await this.UserModel.findOne({ id: uid }).lean<StoredUser>();
      if (!doc) continue;
      const nextXp = Math.max(0, doc.xp + delta.xpDelta);
      const nextLevel = computeLevel(nextXp);
      const nextStreak = delta.won ? doc.stats.currentStreak + 1 : 0;
      const nextBest = Math.max(doc.stats.bestStreak, nextStreak);
      await this.UserModel.findOneAndUpdate(
        { id: uid },
        {
          $inc: {
            coins: delta.coinDelta,
            'stats.gamesPlayed': 1,
            'stats.wins': delta.won ? 1 : 0,
            'stats.captures': delta.captures,
            'stats.sixesRolled': delta.sixes,
          },
          $set: {
            xp: nextXp,
            level: nextLevel,
            'stats.currentStreak': nextStreak,
            'stats.bestStreak': nextBest,
          },
        },
      );
    }
  }

  async getLeaderboard(limit = 25): Promise<LeaderboardEntry[]> {
    const capped = Math.max(1, Math.min(100, limit));
    const users = await this.UserModel.find({
      id: { $not: /^champ-/ },
      'stats.gamesPlayed': { $gt: 0 },
    })
      .sort({ 'stats.wins': -1, xp: -1, coins: -1 })
      .limit(capped)
      .lean<StoredUser[]>();
    return users.map(toLeaderboardEntry);
  }

  async getMatchHistory(userId?: string, limit = 30): Promise<MatchRecord[]> {
    const capped = Math.max(1, Math.min(100, limit));
    const filter = userId ? { 'players.id': userId } : {};
    return this.MatchModel.find(filter).sort({ finishedAt: -1 }).limit(capped).lean<MatchRecord[]>();
  }
}

export function createStore(options?: { mongoUri?: string; jsonPath?: string | null }): DataStore {
  const uri = (options?.mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (uri.length > 0) {
    return new MongoStore(uri);
  }
  const defaultJsonPath = process.env.VITEST ? null : path.join(os.tmpdir(), 'myludo-store.json');
  const jsonPath = options?.jsonPath !== undefined ? options.jsonPath : defaultJsonPath;
  return new MemoryJsonStore(jsonPath);
}
