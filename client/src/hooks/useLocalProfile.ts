import { useCallback, useEffect, useState } from 'react';
import {
  LEAVE_PENALTY_COINS,
  type BoardTheme,
  type DiceSkin,
  type LeaderboardEntry,
  type MatchRecord,
  type UserProfile,
} from '@ludo/shared';
import { getThemeConfig } from '../themes/themes';
import { getApiUrl, getAuthHeaders, readAuthToken, saveAuthToken } from './useSocket';

const PROFILE_STORAGE_KEY = 'ludo_user_profile_v1';

export const AVATAR_CHOICES = ['👑', '🦁', '🐯', '🐉', '🦅', '💎', '🦊', '🐼'] as const;
export const COUNTRY_CHOICES = ['IN', 'US', 'GB', 'AE', 'CA', 'SG', 'DE', 'JP'] as const;

const AVATAR_MAP: Record<string, string> = {
  crown: '👑',
  gem: '💎',
  lion: '🦁',
  tiger: '🐯',
  king: '🤴',
  queen: '👸',
  dragon: '🐉',
  eagle: '🦅',
  shield: '🛡️',
  star: '⭐',
};

export function formatAvatarDisplay(avatar: string | undefined): string {
  if (!avatar) return '👑';
  return AVATAR_MAP[avatar] ?? avatar;
}

function makeFallbackGuest(): UserProfile {
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return {
    id: `guest-${Date.now().toString(36)}-${suffix.toLowerCase()}`,
    username: `Royal_${suffix}`,
    avatar: '👑',
    country: 'IN',
    isGuest: true,
    coins: 5000,
    gems: 50,
    xp: 0,
    level: 1,
    stats: {
      gamesPlayed: 0,
      wins: 0,
      captures: 0,
      sixesRolled: 0,
      currentStreak: 0,
      bestStreak: 0,
    },
    unlockedThemes: ['classic-royal', 'night-disco', 'nature-jungle', 'egypt-gold'],
    unlockedDice: ['classic', 'gold', 'emerald', 'neon'],
    equippedTheme: 'classic-royal',
    equippedDice: 'classic',
    friends: [],
    lastDailyBonusAt: null,
    lastSpinWheelAt: null,
  };
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidCachedProfile(v: unknown): v is UserProfile {
  if (!v || typeof v !== 'object') return false;
  const u = v as Partial<UserProfile>;
  if (
    typeof u.id !== 'string' ||
    !u.id.trim() ||
    typeof u.username !== 'string' ||
    !u.username.trim() ||
    typeof u.isGuest !== 'boolean' ||
    !isFiniteNum(u.coins) ||
    !isFiniteNum(u.gems) ||
    !isFiniteNum(u.xp) ||
    !isFiniteNum(u.level)
  ) {
    return false;
  }
  const s = u.stats;
  if (
    !s ||
    typeof s !== 'object' ||
    !isFiniteNum(s.gamesPlayed) ||
    !isFiniteNum(s.wins) ||
    !isFiniteNum(s.captures) ||
    !isFiniteNum(s.sixesRolled) ||
    !isFiniteNum(s.currentStreak) ||
    !isFiniteNum(s.bestStreak)
  ) {
    return false;
  }
  return Array.isArray(u.unlockedThemes) && Array.isArray(u.unlockedDice) && Array.isArray(u.friends);
}

function normalizeUserTheme(user: UserProfile): UserProfile {
  return {
    ...user,
    avatar: user.avatar || '👑',
    country: user.country || 'IN',
    equippedTheme: getThemeConfig(user.equippedTheme).id,
    unlockedThemes: ['classic-royal', 'night-disco', 'nature-jungle', 'egypt-gold'],
  };
}

function readCachedProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidCachedProfile(parsed)) {
        return normalizeUserTheme(parsed);
      }
      localStorage.removeItem(PROFILE_STORAGE_KEY);
    }
  } catch {
    // ignore corrupted cache
  }
  const fresh = makeFallbackGuest();
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // ignore storage quota
  }
  return fresh;
}

function saveCachedProfile(user: UserProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(getApiUrl(url), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

interface SyncResult {
  user: UserProfile;
  sessionExpired: boolean;
}

let inFlightMountSync: Promise<SyncResult | null> | null = null;

export function useLocalProfile() {
  const [user, setUser] = useState<UserProfile>(() => readCachedProfile());
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const commitUser = useCallback((next: UserProfile, token?: string) => {
    const normalized = normalizeUserTheme(next);
    setUser(normalized);
    saveCachedProfile(normalized);
    if (token) {
      saveAuthToken(token);
    }
    return normalized;
  }, []);

  const fetchOrCreateGuest = useCallback(async (current: UserProfile): Promise<SyncResult> => {
    const hasToken = Boolean(readAuthToken());

    if (hasToken) {
      try {
        const res = await apiJson<{ user: UserProfile }>(
          `/api/profile/${encodeURIComponent(current.id)}`,
        );
        return { user: res.user, sessionExpired: false };
      } catch (err) {
        if (!current.isGuest) {
          const expired =
            err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404);
          return { user: current, sessionExpired: expired };
        }
        // Guest profile missing/expired on server -> fall through to POST /api/auth/guest
      }
    } else if (!current.isGuest) {
      return { user: current, sessionExpired: true };
    }

    const guest = await apiJson<{ user: UserProfile; token: string }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({
        username: current.username,
        avatar: current.avatar,
        country: current.country,
      }),
    });
    const normalized = normalizeUserTheme(guest.user);
    saveCachedProfile(normalized);
    saveAuthToken(guest.token);
    return { user: normalized, sessionExpired: false };
  }, []);

  const syncWithServer = useCallback(async () => {
    try {
      const current = readCachedProfile();
      const synced = await fetchOrCreateGuest(current);
      setSessionExpired(synced.sessionExpired);
      if (synced.user !== current) {
        commitUser(synced.user);
      }
    } catch {
      // Keep local fallback profile usable offline
    }
  }, [commitUser, fetchOrCreateGuest]);

  useEffect(() => {
    let cancelled = false;
    if (!inFlightMountSync) {
      const current = readCachedProfile();
      inFlightMountSync = fetchOrCreateGuest(current)
        .catch(() => null)
        .finally(() => {
          inFlightMountSync = null;
        });
    }
    void inFlightMountSync.then((synced) => {
      if (cancelled || !synced) return;
      setSessionExpired(synced.sessionExpired);
      commitUser(synced.user);
    });
    return () => {
      cancelled = true;
    };
  }, [commitUser, fetchOrCreateGuest]);

  const dismissSessionExpired = useCallback(() => setSessionExpired(false), []);

  const updateProfile = useCallback(
    async (
      patch: Partial<
        Pick<UserProfile, 'username' | 'avatar' | 'country' | 'equippedTheme' | 'equippedDice'>
      >,
    ): Promise<UserProfile> => {
      const optimistic = commitUser({
        ...user,
        ...patch,
      });

      try {
        const res = await apiJson<{ user: UserProfile }>(
          `/api/profile/${encodeURIComponent(user.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(patch),
          },
        );
        return commitUser({
          ...res.user,
          equippedTheme: patch.equippedTheme ?? getThemeConfig(res.user.equippedTheme).id,
        });
      } catch {
        return optimistic;
      }
    },
    [user, commitUser],
  );

  const registerAccount = useCallback(
    async (input: {
      email: string;
      password: string;
      username: string;
      avatar?: string;
      country?: string;
    }): Promise<UserProfile> => {
      const res = await apiJson<{ user: UserProfile; token: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setSessionExpired(false);
      return commitUser(res.user, res.token);
    },
    [commitUser],
  );

  const loginAccount = useCallback(
    async (input: { email: string; password: string }): Promise<UserProfile> => {
      const res = await apiJson<{ user: UserProfile; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setSessionExpired(false);
      return commitUser(res.user, res.token);
    },
    [commitUser],
  );

  const switchToGuest = useCallback(async (): Promise<UserProfile> => {
    const res = await apiJson<{ user: UserProfile; token: string }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setSessionExpired(false);
    return commitUser(res.user, res.token);
  }, [commitUser]);

  const claimDailyBonus = useCallback(async () => {
    const res = await apiJson<{ user: UserProfile; coinsAwarded: number; gemsAwarded: number }>(
      '/api/rewards/daily',
      {
        method: 'POST',
        body: JSON.stringify({ userId: user.id }),
      },
    );
    const updated = commitUser(res.user);
    return { user: updated, coinsAwarded: res.coinsAwarded, gemsAwarded: res.gemsAwarded };
  }, [user.id, commitUser]);

  const claimSpinWheel = useCallback(async () => {
    const res = await apiJson<{
      user: UserProfile;
      rewardType: 'coins' | 'gems';
      amount: number;
      segmentIndex: number;
    }>('/api/rewards/spin', {
      method: 'POST',
      body: JSON.stringify({ userId: user.id }),
    });
    const updated = commitUser(res.user);
    return {
      user: updated,
      rewardType: res.rewardType,
      amount: res.amount,
      segmentIndex: res.segmentIndex,
    };
  }, [user.id, commitUser]);

  const fetchLeaderboard = useCallback(async (): Promise<LeaderboardEntry[]> => {
    const res = await apiJson<{ leaderboard: LeaderboardEntry[] }>('/api/leaderboard?limit=25');
    return res.leaderboard;
  }, []);

  const fetchMatchHistory = useCallback(async (): Promise<MatchRecord[]> => {
    const res = await apiJson<{ matches: MatchRecord[] }>(
      `/api/matches/${encodeURIComponent(user.id)}?limit=25`,
    );
    return res.matches;
  }, [user.id]);

  const fetchFriends = useCallback(async (): Promise<LeaderboardEntry[]> => {
    const res = await apiJson<{ friends: LeaderboardEntry[] }>(
      `/api/friends/${encodeURIComponent(user.id)}`,
    );
    return res.friends;
  }, [user.id]);

  const searchPlayers = useCallback(async (query: string): Promise<LeaderboardEntry[]> => {
    const clean = query.trim();
    if (!clean) return [];
    const res = await apiJson<{ players: LeaderboardEntry[] }>(
      `/api/friends/search?q=${encodeURIComponent(clean)}`,
    );
    return res.players;
  }, []);

  const addFriend = useCallback(
    async (friendQuery: string) => {
      const res = await apiJson<{ user: UserProfile; friend: LeaderboardEntry }>(
        '/api/friends/add',
        {
          method: 'POST',
          body: JSON.stringify({ userId: user.id, friendId: friendQuery.trim() }),
        },
      );
      const updated = commitUser(res.user);
      return { user: updated, friend: res.friend };
    },
    [user.id, commitUser],
  );

  const equipTheme = useCallback(
    (theme: BoardTheme) => updateProfile({ equippedTheme: theme }),
    [updateProfile],
  );

  const equipDice = useCallback(
    (dice: DiceSkin) => updateProfile({ equippedDice: dice }),
    [updateProfile],
  );

  const applyLeavePenalty = useCallback(async (): Promise<number> => {
    const current = readCachedProfile();
    const optimisticDeduct = Math.min(Math.max(0, current.coins), LEAVE_PENALTY_COINS);
    if (optimisticDeduct > 0) {
      commitUser({ ...current, coins: current.coins - optimisticDeduct });
    }
    try {
      const res = await apiJson<{ user: UserProfile; deducted: number }>(
        '/api/matches/leave-penalty',
        {
          method: 'POST',
          body: JSON.stringify({ userId: current.id }),
        },
      );
      commitUser(res.user);
      return res.deducted;
    } catch {
      return optimisticDeduct;
    }
  }, [commitUser]);

  return {
    user,
    sessionExpired,
    dismissSessionExpired,
    refreshProfile: syncWithServer,
    updateProfile,
    equipTheme,
    equipDice,
    applyLeavePenalty,
    registerAccount,
    loginAccount,
    switchToGuest,
    claimDailyBonus,
    claimSpinWheel,
    fetchLeaderboard,
    fetchMatchHistory,
    fetchFriends,
    searchPlayers,
    addFriend,
  };
}
