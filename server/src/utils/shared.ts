import crypto from 'node:crypto';
import type {
  BoardTheme,
  ChatMessage,
  ColorIndex,
  GameMode,
  PlayerIdentityPayload,
} from '@ludo/shared';

export const AUTH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const VALID_MODES = new Set<GameMode>(['classic', 'quick', 'rush', 'teamup']);
export const VALID_THEMES = new Set<BoardTheme>(['classic-royal', 'night-disco', 'nature-jungle', 'egypt-gold']);
export const BOT_NAMES = ['Sir Arthur', 'Baroness', 'Duke Leo', 'Duchess', 'Lord Max', 'Lady Maya', 'Knight Ray'];
export const BOT_AVATARS = ['crown', 'lion', 'gem', 'tiger', 'shield', 'star'];

export function resolveJwtSecret(explicit?: string): string {
  const configured = (explicit ?? process.env.JWT_SECRET ?? '').trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be configured when NODE_ENV is production');
  }
  return crypto.randomBytes(32).toString('hex');
}

export function extractBearerToken(headerValue: unknown): string | null {
  if (typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function signAuthToken(userId: string, secret: string, ttlMs = AUTH_TOKEN_TTL_MS): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, iat: now, exp: now + ttlMs }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string, secret: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.sub !== 'string' || parsed.sub.length === 0) return null;
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

export function sanitizeIdentity(
  player: Partial<PlayerIdentityPayload> | null | undefined,
): PlayerIdentityPayload | null {
  if (!player || typeof player.id !== 'string' || typeof player.name !== 'string') return null;
  const id = player.id.trim().slice(0, 64);
  const name = player.name.trim().slice(0, 24);
  const avatar =
    typeof player.avatar === 'string' && player.avatar.trim()
      ? player.avatar.trim().slice(0, 32)
      : 'crown';
  const country = typeof player.country === 'string' ? player.country.trim().slice(0, 8) : undefined;
  if (!id || !name) return null;
  return { id, name, avatar, country };
}

export function buildChatMessage(params: {
  roomCode: string;
  senderId: string;
  senderName: string;
  senderColor: ColorIndex;
  kind: ChatMessage['kind'];
  rawText: string;
}): ChatMessage | null {
  const maxLen = params.kind === 'emoji' ? 16 : params.kind === 'quick' ? 120 : 200;
  const text = params.rawText.trim().slice(0, maxLen);
  if (!text) return null;

  return {
    id: crypto.randomUUID(),
    roomCode: params.roomCode,
    senderId: params.senderId,
    senderName: params.senderName,
    senderColor: params.senderColor,
    text,
    kind: params.kind,
    timestamp: Date.now(),
  };
}

export function normalizeRoomCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private ops = 0;

  constructor(
    private readonly maxHits: number,
    private readonly windowMs: number,
  ) {}

  consume(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const cutoff = now - this.windowMs;
    const timestamps = this.hits.get(key) ?? [];
    let validStart = 0;
    while (validStart < timestamps.length && timestamps[validStart] <= cutoff) {
      validStart++;
    }
    const active = validStart > 0 ? timestamps.slice(validStart) : timestamps;

    this.ops++;
    if (this.ops % 500 === 0) {
      for (const [k, list] of this.hits.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.hits.delete(k);
        }
      }
    }

    if (active.length >= this.maxHits) {
      this.hits.set(key, active);
      return { allowed: false, retryAfterMs: Math.max(1, active[0] + this.windowMs - now) };
    }

    active.push(now);
    this.hits.set(key, active);
    return { allowed: true, retryAfterMs: 0 };
  }

  clear(): void {
    this.hits.clear();
  }
}
