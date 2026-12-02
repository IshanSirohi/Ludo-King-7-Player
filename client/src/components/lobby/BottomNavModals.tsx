import React, { useEffect, useRef, useState } from 'react';
import { Check, Crown, History, Palette, Search, Trophy, User, UserPlus, Users, X } from 'lucide-react';
import type {
  BoardTheme,
  DiceSkin,
  LeaderboardEntry,
  MatchRecord,
  UserProfile,
} from '@ludo/shared';
import { DICE_SKINS, THEME_LIST } from '../../themes/themes';
import { AVATAR_CHOICES, COUNTRY_CHOICES, formatAvatarDisplay } from '../../hooks/useLocalProfile';
import type { BottomNavTab } from './HomeLobby';

interface BottomNavModalsProps {
  activeTab: BottomNavTab;
  user: UserProfile;
  onClose: () => void;
  onEquipTheme: (theme: BoardTheme) => Promise<UserProfile>;
  onEquipDice: (dice: DiceSkin) => Promise<UserProfile>;
  onUpdateProfile: (patch: Partial<Pick<UserProfile, 'username' | 'avatar' | 'country'>>) => Promise<UserProfile>;
  onFetchLeaderboard: () => Promise<LeaderboardEntry[]>;
  onFetchMatchHistory: () => Promise<MatchRecord[]>;
  onFetchFriends: () => Promise<LeaderboardEntry[]>;
  onSearchPlayers?: (query: string) => Promise<LeaderboardEntry[]>;
  onAddFriend: (friendQuery: string) => Promise<{ friend: LeaderboardEntry }>;
  onOpenAuth: () => void;
  onUiClick?: () => void;
}

export const BottomNavModals: React.FC<BottomNavModalsProps> = ({
  activeTab,
  user,
  onClose,
  onEquipTheme,
  onEquipDice,
  onUpdateProfile,
  onFetchLeaderboard,
  onFetchMatchHistory,
  onFetchFriends,
  onSearchPlayers,
  onAddFriend,
  onOpenAuth,
  onUiClick,
}) => {
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [friends, setFriends] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);

  // Friends search + add
  const [friendQuery, setFriendQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LeaderboardEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [friendNotice, setFriendNotice] = useState<string | null>(null);

  // Profile editor
  const [editName, setEditName] = useState(user.username);
  const [editAvatar, setEditAvatar] = useState(formatAvatarDisplay(user.avatar));
  const [editCountry, setEditCountry] = useState(user.country);
  const [profileSaved, setProfileSaved] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    setEditName(user.username);
    setEditAvatar(formatAvatarDisplay(user.avatar));
    setEditCountry(user.country);
  }, [user.username, user.avatar, user.country]);

  useEffect(() => {
    if (activeTab === 'home') return;
    let cancelled = false;
    setLoading(true);
    setFriendNotice(null);

    const load = async () => {
      try {
        if (activeTab === 'leaderboard') {
          const rows = await onFetchLeaderboard();
          if (!cancelled) setLeaderboard(rows);
        } else if (activeTab === 'friends') {
          const rows = await onFetchFriends();
          if (!cancelled) setFriends(rows);
        } else if (activeTab === 'profile') {
          const rows = await onFetchMatchHistory();
          if (!cancelled) setMatches(rows);
        }
      } catch {
        // tolerate offline fallback gracefully
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [activeTab, onFetchLeaderboard, onFetchFriends, onFetchMatchHistory]);

  // Live prefix/substring player search while typing in Friends tab
  useEffect(() => {
    if (activeTab !== 'friends' || !onSearchPlayers) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const q = friendQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void onSearchPlayers(q)
        .then((rows) => {
          if (!cancelled) setSearchResults(rows);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, friendQuery, onSearchPlayers]);

  if (activeTab === 'home') return null;

  const headerMeta: Record<Exclude<BottomNavTab, 'home'>, { title: string; icon: React.ReactNode }> = {
    themes: { title: 'Themes & Dice Skins', icon: <Palette className="w-5 h-5 text-amber-300" /> },
    friends: { title: 'Royal Friends', icon: <Users className="w-5 h-5 text-amber-300" /> },
    leaderboard: { title: 'Global Leaderboard', icon: <Trophy className="w-5 h-5 text-amber-300" /> },
    profile: { title: 'Profile & Match History', icon: <User className="w-5 h-5 text-amber-300" /> },
  };

  const meta = headerMeta[activeTab];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="royal-panel w-full max-w-xl rounded-3xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-300/25 bg-gradient-to-r from-[#144CA3] to-[#0B2E6E]">
          <div className="flex items-center gap-2.5">
            {meta.icon}
            <h2 className="font-display text-xl sm:text-2xl text-amber-200 leading-none">
              {meta.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto royal-scroll space-y-5">
          {/* THEMES & DICE */}
          {activeTab === 'themes' && (
            <>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200 mb-2">
                  Select Board Theme
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {THEME_LIST.map((theme) => {
                    const equipped = user.equippedTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          onUiClick?.();
                          void onEquipTheme(theme.id);
                        }}
                        className={`rounded-2xl p-3 border-2 text-left transition cursor-pointer ${
                          equipped
                            ? 'border-amber-300 bg-amber-400/20 shadow-lg'
                            : 'border-white/15 bg-slate-900/55 hover:border-white/35'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="font-heading font-bold text-sm text-white">
                            {theme.name}
                          </span>
                          {equipped && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-300 text-amber-950 text-[10px] font-black flex items-center gap-1">
                              <Check className="w-3 h-3" /> EQUIPPED
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-sky-200/80 mb-2.5">{theme.subtitle}</p>
                        <div className="flex items-center gap-1.5">
                          {theme.previewSwatches.map((hex, i) => (
                            <span
                              key={i}
                              className="w-6 h-6 rounded-lg border border-white/40 shadow"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200 mb-2">
                  Select 3D Dice Style
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {Object.values(DICE_SKINS).map((skin) => {
                    const equipped = user.equippedDice === skin.id;
                    return (
                      <button
                        key={skin.id}
                        type="button"
                        onClick={() => {
                          onUiClick?.();
                          void onEquipDice(skin.id);
                        }}
                        className={`rounded-2xl p-3 border-2 flex flex-col items-center gap-2 transition cursor-pointer ${
                          equipped
                            ? 'border-amber-300 bg-amber-400/20'
                            : 'border-white/15 bg-slate-900/55 hover:border-white/35'
                        }`}
                      >
                        {/* Live Dice Pip-5 Preview */}
                        <div
                          className="w-11 h-11 rounded-xl p-1.5 grid grid-cols-3 grid-rows-3 place-items-center shadow-md"
                          style={{
                            background: skin.faceGradient,
                            border: `2px solid ${skin.faceBorder}`,
                          }}
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: skin.pipColor }} />
                          <span />
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: skin.pipColor }} />
                          <span />
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: skin.sixPipColor }} />
                          <span />
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: skin.pipColor }} />
                          <span />
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: skin.pipColor }} />
                        </div>
                        <span className="text-xs font-bold text-white text-center">{skin.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* FRIENDS */}
          {activeTab === 'friends' && (
            <>
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!friendQuery.trim()) return;
                  onUiClick?.();
                  setFriendNotice(null);
                  try {
                    const res = await onAddFriend(friendQuery.trim());
                    setFriends((prev) =>
                      prev.some((f) => f.id === res.friend.id) ? prev : [...prev, res.friend],
                    );
                    setFriendQuery('');
                    setFriendNotice(`Added ${res.friend.username} to your friends!`);
                  } catch (err) {
                    setFriendNotice(err instanceof Error ? err.message : 'Player not found');
                  }
                }}
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-sky-300 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    maxLength={64}
                    value={friendQuery}
                    onChange={(e) => setFriendQuery(e.target.value)}
                    placeholder="Search players by name (e.g. h...) or ID"
                    className="w-full rounded-xl bg-slate-950/70 border border-white/20 pl-9 pr-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-amber-300"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-3d btn-3d-emerald rounded-xl px-3.5 py-2 text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  Add
                </button>
              </form>

              {friendNotice && (
                <div className="rounded-xl bg-sky-500/20 border border-sky-300/40 px-3 py-2 text-xs font-bold text-sky-100">
                  {friendNotice}
                </div>
              )}

              {friendQuery.trim().length > 0 && (
                <div className="rounded-2xl bg-slate-950/60 border border-sky-400/25 p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    {searching ? 'Searching players...' : `Matches for "${friendQuery.trim()}"`}
                  </div>
                  {!searching && searchResults.length === 0 ? (
                    <div className="text-xs text-sky-200/75 py-1">
                      No matching players found.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto royal-scroll pr-1">
                      {searchResults.map((p) => {
                        const alreadyFriend = friends.some((f) => f.id === p.id);
                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between rounded-xl bg-slate-900/75 border border-white/10 px-3 py-2 gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-xl shrink-0">{formatAvatarDisplay(p.avatar)}</span>
                              <div className="min-w-0">
                                <div className="font-heading font-bold text-xs text-white flex items-center gap-1.5 truncate">
                                  <span className="truncate">{p.username}</span>
                                  {p.online && (
                                    <span
                                      className="inline-block w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                                      title="Online now"
                                    />
                                  )}
                                  <span className="text-[10px] opacity-70">{p.country}</span>
                                </div>
                                <div className="text-[10px] text-sky-200/75">
                                  Lvl {p.level} • {p.wins}W
                                </div>
                              </div>
                            </div>
                            {alreadyFriend ? (
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-bold text-emerald-200 shrink-0">
                                Friend ✓
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={async () => {
                                  onUiClick?.();
                                  setFriendNotice(null);
                                  try {
                                    const res = await onAddFriend(p.id);
                                    setFriends((prev) =>
                                      prev.some((f) => f.id === res.friend.id)
                                        ? prev
                                        : [...prev, res.friend],
                                    );
                                    setFriendNotice(`Added ${res.friend.username} to your friends!`);
                                  } catch (err) {
                                    setFriendNotice(
                                      err instanceof Error ? err.message : 'Could not add friend',
                                    );
                                  }
                                }}
                                className="btn-3d btn-3d-emerald rounded-lg px-2.5 py-1 text-[11px] font-extrabold cursor-pointer shrink-0"
                              >
                                + Add
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {loading ? (
                <div className="text-center py-6 text-xs text-sky-200">Loading friends...</div>
              ) : friends.length === 0 ? (
                <div className="rounded-2xl bg-slate-900/50 border border-white/10 p-6 text-center text-xs text-sky-200/80">
                  No friends added yet. Type a name above to search players or invite friends in a Private Room!
                </div>
              ) : (
                <div className="space-y-2">
                  {friends.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-2xl bg-slate-900/60 border border-white/15 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{formatAvatarDisplay(f.avatar)}</span>
                        <div>
                          <div className="font-heading font-bold text-sm text-white flex items-center gap-1.5">
                            <span>{f.username}</span>
                            {f.online && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-1.5 py-0.2 text-[9px] font-black text-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                Online
                              </span>
                            )}
                            <span className="text-xs opacity-70">{f.country}</span>
                          </div>
                          <div className="text-[11px] text-sky-200/80">
                            Lvl {f.level} • {f.wins} Wins
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-amber-300">
                        🪙 {f.coins.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* LEADERBOARD */}
          {activeTab === 'leaderboard' && (
            <div className="space-y-2">
              {loading ? (
                <div className="text-center py-6 text-xs text-sky-200">Loading rankings...</div>
              ) : leaderboard.length === 0 ? (
                <div className="text-center py-6 text-xs text-sky-200">
                  No ranked players yet — finish an online match to claim #1!
                </div>
              ) : (
                leaderboard.map((entry, idx) => {
                  const isMe = entry.id === user.id;
                  const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                  return (
                    <div
                      key={entry.id}
                      className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 ${
                        isMe
                          ? 'bg-amber-400/20 border-amber-300'
                          : 'bg-slate-900/60 border-white/12'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 text-center font-display text-sm text-amber-300 shrink-0">
                          {medal}
                        </span>
                        <span className="text-xl shrink-0">{formatAvatarDisplay(entry.avatar)}</span>
                        <div className="min-w-0">
                          <div className="font-heading font-bold text-sm text-white truncate">
                            {entry.username} {isMe ? '(You)' : ''}
                          </div>
                          <div className="text-[11px] text-sky-200/80">
                            Lvl {entry.level} • {entry.wins}W / {entry.gamesPlayed}G
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-extrabold text-amber-300">
                          🪙 {entry.coins.toLocaleString()}
                        </div>
                        <div className="text-[10px] text-sky-200/75">{entry.xp} XP</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* PROFILE & MATCH HISTORY */}
          {activeTab === 'profile' && (
            <>
              <div className="rounded-2xl bg-slate-900/60 border border-amber-300/30 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Crown className="w-4 h-4 text-amber-300" />
                    <span className="font-heading font-bold text-sm text-amber-200">
                      Level {user.level} • {user.xp} XP
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUiClick?.();
                      onClose();
                      onOpenAuth();
                    }}
                    className="text-xs font-bold text-sky-300 hover:text-amber-300 underline cursor-pointer"
                  >
                    {user.isGuest ? 'Link Email Account' : user.email}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                  <input
                    type="text"
                    maxLength={24}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="rounded-xl bg-slate-950/75 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-amber-300"
                    placeholder="Player Name"
                  />
                  <select
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                    className="rounded-xl bg-slate-950/75 border border-white/20 px-3 py-2 text-xs font-bold text-white"
                  >
                    {COUNTRY_CHOICES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex gap-1.5 flex-wrap">
                    {AVATAR_CHOICES.map((av) => (
                      <button
                        key={av}
                        type="button"
                        onClick={() => setEditAvatar(av)}
                        className={`w-8 h-8 rounded-xl text-base flex items-center justify-center border cursor-pointer ${
                          editAvatar === av
                            ? 'border-amber-300 bg-amber-400/25 scale-105'
                            : 'border-white/15 bg-slate-950/50'
                        }`}
                      >
                        {av}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      onUiClick?.();
                      if (editName.trim().length < 2) return;
                      await onUpdateProfile({
                        username: editName.trim(),
                        avatar: editAvatar,
                        country: editCountry,
                      });
                      setProfileSaved(true);
                      if (savedTimerRef.current !== null) {
                        window.clearTimeout(savedTimerRef.current);
                      }
                      savedTimerRef.current = window.setTimeout(() => {
                        savedTimerRef.current = null;
                        setProfileSaved(false);
                      }, 1800);
                    }}
                    className="btn-3d btn-3d-gold rounded-xl px-4 py-2 text-xs font-black cursor-pointer"
                  >
                    {profileSaved ? 'SAVED!' : 'SAVE PROFILE'}
                  </button>
                </div>
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-3 gap-2 text-center">
                {[
                  { label: 'Wins', val: user.stats.wins },
                  { label: 'Matches', val: user.stats.gamesPlayed },
                  { label: 'Captures', val: user.stats.captures },
                  { label: 'Sixes', val: user.stats.sixesRolled },
                  { label: 'Streak', val: user.stats.currentStreak },
                  { label: 'Best Streak', val: user.stats.bestStreak },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-xl bg-slate-900/55 border border-white/12 py-2 px-1"
                  >
                    <div className="font-display text-lg text-amber-200 leading-tight">{s.val}</div>
                    <div className="text-[11px] font-bold text-sky-200/75">{s.label}</div>
                  </div>
                ))}
              </div>

              {/* Match History */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200 mb-2 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-amber-300" />
                  Recent Matches
                </h3>
                {loading ? (
                  <div className="text-center py-4 text-xs text-sky-200">Loading history...</div>
                ) : matches.length === 0 ? (
                  <div className="rounded-xl bg-slate-900/45 border border-white/10 p-4 text-center text-xs text-sky-200/75">
                    No networked matches recorded yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {matches.map((m) => {
                      const me = m.players.find((p) => p.id === user.id);
                      return (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-xl bg-slate-900/60 border border-white/12 px-3 py-2 text-xs"
                        >
                          <div>
                            <div className="font-bold text-white">
                              {m.mode.toUpperCase()} • {m.playerCount}P ({m.roomCode})
                            </div>
                            <div className="text-[11px] text-sky-200/75">
                              {new Date(m.finishedAt).toLocaleString()} • {m.durationSec}s
                            </div>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-full font-extrabold ${
                              me?.rank === 1
                                ? 'bg-amber-400 text-amber-950'
                                : 'bg-white/10 text-sky-100'
                            }`}
                          >
                            Rank #{me?.rank ?? '-'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
