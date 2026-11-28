import React, { useEffect, useState } from 'react';
import {
  PALETTE_LIST,
  type BoardTheme,
  type ColorIndex,
  type GameMode,
  type PlayerCount,
  type PlayerIdentityPayload,
} from '@ludo/shared';
import { Bot, Check, Cpu, Globe, Play, Shield, Trash2, Users, Volume2, X } from 'lucide-react';
import type {
  LocalComputerOptions,
  LocalPassNPlayOptions,
  PassNPlaySeatInput,
  SavedPassNPlayInfo,
} from '../../hooks/useGameState';
import { THEME_LIST } from '../../themes/themes';

export type ActiveModeModal = 'online' | 'friends' | 'computer' | 'passnplay' | null;

interface ModeModalsProps {
  activeModal: ActiveModeModal;
  initialJoinCode?: string | null;
  player: PlayerIdentityPayload;
  userCoins: number;
  defaultTheme: BoardTheme;
  savedPassNPlay: SavedPassNPlayInfo | null;
  onClose: () => void;
  onStartOnline: (opts: {
    mode: GameMode;
    playerCount: PlayerCount;
    entryFee: number;
    voiceEnabled: boolean;
  }) => void;
  onCreatePrivateRoom: (opts: {
    playerCount: PlayerCount;
    mode: GameMode;
    theme: BoardTheme;
    safePairs: boolean;
    quickWinCount: 1 | 2;
    fillBots: boolean;
    entryFee: number;
  }) => Promise<void>;
  onJoinPrivateRoom: (roomCode: string) => Promise<void>;
  onStartComputer: (opts: LocalComputerOptions) => void;
  onStartPassNPlay: (opts: LocalPassNPlayOptions) => void;
  onLoadPassNPlay: () => void;
  onDeleteSavedPassNPlay: () => void;
  onUiClick?: () => void;
}

const PLAYER_COUNTS: PlayerCount[] = [2, 3, 4, 5, 6, 7];
const TEAM_COUNTS: PlayerCount[] = [4, 6];
const ENTRY_TIERS = [0, 100, 500, 2000, 10000];
const SEAT_AVATARS = ['🦁', '👑', '🐯', '🦊', '🐼', '🐉', '🦅'];

function clampCountForMode(mode: GameMode, count: PlayerCount): PlayerCount {
  if (mode === 'teamup' && count !== 4 && count !== 6) return 4;
  return count;
}

export const ModeModals: React.FC<ModeModalsProps> = ({
  activeModal,
  initialJoinCode,
  player,
  userCoins,
  defaultTheme,
  savedPassNPlay,
  onClose,
  onStartOnline,
  onCreatePrivateRoom,
  onJoinPrivateRoom,
  onStartComputer,
  onStartPassNPlay,
  onLoadPassNPlay,
  onDeleteSavedPassNPlay,
  onUiClick,
}) => {
  // Shared configurator states
  const [mode, setMode] = useState<GameMode>('classic');
  const [playerCount, setPlayerCount] = useState<PlayerCount>(4);
  const [entryFee, setEntryFee] = useState<number>(0);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [theme, setTheme] = useState<BoardTheme>(defaultTheme);
  const [safePairs, setSafePairs] = useState<boolean>(false);
  const [quickWinCount, setQuickWinCount] = useState<1 | 2>(1);
  const [fillBots, setFillBots] = useState<boolean>(false);

  // Friends modal tab & join code
  const [friendsTab, setFriendsTab] = useState<'create' | 'join'>(initialJoinCode ? 'join' : 'create');
  const [joinCode, setJoinCode] = useState<string>(initialJoinCode ?? '');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Computer color
  const [playerColor, setPlayerColor] = useState<ColorIndex>(0);

  // Pass N Play seats
  const [seat0Customized, setSeat0Customized] = useState<boolean>(false);
  const [seats, setSeats] = useState<PassNPlaySeatInput[]>(() =>
    PALETTE_LIST.map((p, idx) => ({
      name: idx === 0 ? player.name : `Player ${idx + 1}`,
      color: p.index,
      isBot: false,
      avatar: SEAT_AVATARS[idx % SEAT_AVATARS.length],
    })),
  );

  useEffect(() => {
    setTheme(defaultTheme);
  }, [defaultTheme]);

  useEffect(() => {
    if (seat0Customized) return;
    setSeats((prev) => prev.map((s, i) => (i === 0 ? { ...s, name: player.name } : s)));
  }, [player.name, seat0Customized]);

  useEffect(() => {
    if (entryFee > userCoins) {
      setEntryFee(0);
    }
  }, [activeModal, userCoins, entryFee]);

  useEffect(() => {
    if (initialJoinCode) {
      setFriendsTab('join');
      setJoinCode(initialJoinCode.toUpperCase());
    }
  }, [initialJoinCode]);

  useEffect(() => {
    setLocalError(null);
    if (activeModal === 'online' && mode === 'teamup') {
      setMode('classic');
    }
  }, [activeModal, mode]);

  if (!activeModal) return null;

  const allowedCounts = mode === 'teamup' ? TEAM_COUNTS : PLAYER_COUNTS;

  const handleModeChange = (nextMode: GameMode) => {
    onUiClick?.();
    setMode(nextMode);
    setPlayerCount((c) => clampCountForMode(nextMode, c));
  };

  const handleSeatColorChange = (seatIdx: number, newColor: ColorIndex) => {
    onUiClick?.();
    setSeats((prev) => {
      const next = [...prev];
      const existingHolderIdx = next.findIndex((s, i) => i !== seatIdx && s.color === newColor);
      if (existingHolderIdx !== -1) {
        next[existingHolderIdx] = { ...next[existingHolderIdx], color: next[seatIdx].color };
      }
      next[seatIdx] = { ...next[seatIdx], color: newColor };
      return next;
    });
  };

  const titles: Record<Exclude<ActiveModeModal, null>, { title: string; subtitle: string; icon: React.ReactNode }> = {
    online: {
      title: 'Play Online',
      subtitle: 'Global royal matchmaking with live voice chat',
      icon: <Globe className="w-6 h-6 text-amber-300" />,
    },
    friends: {
      title: 'Play with Friends',
      subtitle: 'Create a private 6-char room or join an invite code',
      icon: <Users className="w-6 h-6 text-amber-300" />,
    },
    computer: {
      title: 'vs Computer',
      subtitle: 'Practice offline against tactical AI kings',
      icon: <Cpu className="w-6 h-6 text-amber-300" />,
    },
    passnplay: {
      title: 'Pass N Play',
      subtitle: 'Shared device multiplayer for 2–7 players',
      icon: <Users className="w-6 h-6 text-amber-300" />,
    },
  };

  const meta = titles[activeModal];

  const renderModeButtons = (options: GameMode[]) => (
    <div>
      <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
        Game Mode
      </label>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {options.map((m) => {
          const active = mode === m;
          const labels: Record<GameMode, { title: string; desc: string }> = {
            classic: { title: 'Classic', desc: 'All 4 home' },
            quick: { title: 'Quick', desc: 'Capture + 1–2' },
            rush: { title: 'Rush', desc: '12s fast turns' },
            teamup: { title: 'Team-Up', desc: '2v2 / 3v3' },
          };
          return (
            <button
              key={m}
              type="button"
              onClick={() => handleModeChange(m)}
              className={`rounded-xl px-2.5 py-2 text-left transition border-2 cursor-pointer ${
                active
                  ? 'bg-amber-400/20 border-amber-300 text-amber-100 shadow-inner'
                  : 'bg-slate-900/50 border-white/15 text-sky-100 hover:border-white/35'
              }`}
            >
              <div className="font-heading font-bold text-sm leading-tight">{labels[m].title}</div>
              <div className="text-[11px] text-sky-200/80">{labels[m].desc}</div>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderPlayerCountPicker = () => (
    <div>
      <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
        Players {mode === 'teamup' ? '(Team-Up uses 4P 2v2 or 6P 3v3)' : '(2P – 7P)'}
      </label>
      <div className="flex flex-wrap gap-2">
        {allowedCounts.map((cnt) => {
          const active = playerCount === cnt;
          return (
            <button
              key={cnt}
              type="button"
              onClick={() => {
                onUiClick?.();
                setPlayerCount(cnt);
              }}
              className={`flex-1 min-w-[44px] py-2 rounded-xl font-heading font-bold text-sm border-2 transition cursor-pointer ${
                active
                  ? 'gold-chrome text-amber-950 border-amber-100'
                  : 'bg-slate-900/55 border-white/15 text-white hover:border-amber-300/50'
              }`}
            >
              {cnt}P
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderFillBotsToggle = (fullWidth: boolean) => (
    <button
      type="button"
      onClick={() => {
        onUiClick?.();
        setFillBots((v) => !v);
      }}
      className={`${fullWidth ? 'w-full ' : ''}flex items-center justify-between px-3 py-2.5 rounded-xl border-2 text-left transition cursor-pointer ${
        fillBots
          ? 'border-amber-300 bg-amber-400/20 text-amber-100'
          : 'border-white/15 bg-slate-900/45 text-sky-100'
      }`}
    >
      <div className="flex items-center gap-2">
        <Bot className="w-4 h-4 text-amber-300 shrink-0" />
        <div>
          <div className="text-xs font-bold">
            {fullWidth ? 'Fill Empty Slots with Bots' : 'Fill Empty Slots w/ Bots'}
          </div>
          <div className="text-[11px] opacity-75">
            {fullWidth ? 'Default OFF — start with joined friends' : 'Off = humans only'}
          </div>
        </div>
      </div>
      <span
        className={`w-5 h-5 rounded-md flex items-center justify-center text-xs font-bold ${
          fillBots ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-transparent'
        }`}
      >
        <Check className="w-3.5 h-3.5" />
      </span>
    </button>
  );

  const renderThemeAndRules = (showFillBots: boolean) => (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
          Board Theme
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {THEME_LIST.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onUiClick?.();
                setTheme(t.id);
              }}
              className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border-2 text-xs font-bold transition cursor-pointer ${
                theme === t.id
                  ? 'border-amber-300 bg-amber-400/20 text-amber-100'
                  : 'border-white/15 bg-slate-900/50 text-sky-100 hover:border-white/30'
              }`}
            >
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: t.accentHex }}
              />
              <span className="truncate">{t.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            onUiClick?.();
            setSafePairs((v) => !v);
          }}
          className={`flex items-center justify-between px-3 py-2.5 rounded-xl border-2 text-left transition cursor-pointer ${
            safePairs
              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
              : 'border-white/15 bg-slate-900/45 text-sky-100'
          }`}
        >
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-300 shrink-0" />
            <div>
              <div className="text-xs font-bold">Safe-Pairs Blockade</div>
              <div className="text-[11px] opacity-75">2 stacked allies block path</div>
            </div>
          </div>
          <span
            className={`w-5 h-5 rounded-md flex items-center justify-center text-xs font-bold ${
              safePairs ? 'bg-emerald-400 text-slate-950' : 'bg-white/10 text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
          </span>
        </button>

        {mode === 'quick' ? (
          <div className="flex items-center justify-between px-3 py-2 rounded-xl border-2 border-white/15 bg-slate-900/45">
            <div>
              <div className="text-xs font-bold text-amber-200">Quick Win Tokens</div>
              <div className="text-[11px] text-sky-200/75">Tokens needed home</div>
            </div>
            <div className="flex gap-1.5">
              {([1, 2] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    setQuickWinCount(n);
                  }}
                  className={`px-3 py-1 rounded-lg font-bold text-xs cursor-pointer ${
                    quickWinCount === n
                      ? 'bg-amber-400 text-amber-950'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ) : showFillBots ? (
          renderFillBotsToggle(false)
        ) : null}
      </div>

      {mode === 'quick' && showFillBots && renderFillBotsToggle(true)}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="royal-panel w-full max-w-xl rounded-3xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-300/25 bg-gradient-to-r from-[#144CA3] to-[#0B2E6E]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/15 border border-amber-300/40 flex items-center justify-center">
              {meta.icon}
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl text-amber-200 leading-none">
                {meta.title}
              </h2>
              <p className="text-xs text-sky-200 mt-0.5">{meta.subtitle}</p>
            </div>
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

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto royal-scroll space-y-4">
          {localError && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-xs font-bold text-rose-100">
              {localError}
            </div>
          )}

          {/* PLAY ONLINE */}
          {activeModal === 'online' && (
            <>
              {renderModeButtons(['classic', 'quick', 'rush'])}
              {renderPlayerCountPicker()}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
                  Entry Fee Tier (Your Coins: {userCoins.toLocaleString()})
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {ENTRY_TIERS.map((fee) => {
                    const affordable = fee <= userCoins;
                    const active = entryFee === fee;
                    return (
                      <button
                        key={fee}
                        type="button"
                        disabled={!affordable}
                        onClick={() => {
                          onUiClick?.();
                          setEntryFee(fee);
                        }}
                        className={`py-2 px-1 rounded-xl font-heading font-bold text-xs border-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          active
                            ? 'gold-chrome text-amber-950 border-amber-100'
                            : 'bg-slate-900/55 border-white/15 text-amber-200 hover:border-amber-300/50'
                        }`}
                      >
                        {fee === 0 ? 'Free' : `🪙 ${fee >= 1000 ? `${fee / 1000}K` : fee}`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setVoiceEnabled((v) => !v);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border-2 transition cursor-pointer ${
                  voiceEnabled
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/15 bg-slate-900/50 text-sky-100'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Volume2 className="w-5 h-5 text-emerald-300" />
                  <div className="text-left">
                    <div className="text-sm font-bold">Live Voice Chat</div>
                    <div className="text-xs opacity-75">
                      Talk &amp; listen with table players via WebRTC
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-extrabold ${
                    voiceEnabled ? 'bg-emerald-400 text-slate-950' : 'bg-white/15 text-white'
                  }`}
                >
                  {voiceEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onStartOnline({ mode, playerCount, entryFee, voiceEnabled });
                }}
                className="w-full btn-3d btn-3d-gold rounded-2xl py-3.5 font-display text-lg tracking-wide flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
                FIND GLOBAL MATCH
              </button>
            </>
          )}

          {/* PLAY WITH FRIENDS */}
          {activeModal === 'friends' && (
            <>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-950/55 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    setFriendsTab('create');
                  }}
                  className={`py-2 rounded-xl font-heading font-bold text-sm transition cursor-pointer ${
                    friendsTab === 'create'
                      ? 'gold-chrome text-amber-950'
                      : 'text-sky-200 hover:text-white'
                  }`}
                >
                  Create Private Room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    setFriendsTab('join');
                  }}
                  className={`py-2 rounded-xl font-heading font-bold text-sm transition cursor-pointer ${
                    friendsTab === 'join'
                      ? 'gold-chrome text-amber-950'
                      : 'text-sky-200 hover:text-white'
                  }`}
                >
                  Join with Code
                </button>
              </div>

              {friendsTab === 'create' ? (
                <div className="space-y-4">
                  {renderModeButtons(['classic', 'quick', 'rush', 'teamup'])}
                  {renderPlayerCountPicker()}
                  {renderThemeAndRules(true)}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      onUiClick?.();
                      setSubmitting(true);
                      setLocalError(null);
                      try {
                        await onCreatePrivateRoom({
                          playerCount,
                          mode,
                          theme,
                          safePairs,
                          quickWinCount,
                          fillBots,
                          entryFee: 0,
                        });
                      } catch (err) {
                        setLocalError(err instanceof Error ? err.message : 'Failed to create room');
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="w-full btn-3d btn-3d-gold rounded-2xl py-3.5 font-display text-lg tracking-wide cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? 'CREATING ROOM...' : 'CREATE PRIVATE ROOM'}
                  </button>
                </div>
              ) : (
                <form
                  className="space-y-4 py-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const code = joinCode.trim().toUpperCase();
                    if (code.length < 4) {
                      setLocalError('Enter the 6-character room code');
                      return;
                    }
                    onUiClick?.();
                    setSubmitting(true);
                    setLocalError(null);
                    try {
                      await onJoinPrivateRoom(code);
                    } catch (err) {
                      setLocalError(err instanceof Error ? err.message : 'Unable to join room');
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                >
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-2">
                      Enter 6-Character Room Code
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      placeholder="KING7X"
                      className="w-full text-center font-display text-3xl tracking-[0.28em] uppercase rounded-2xl bg-slate-950/70 border-2 border-amber-300/45 px-4 py-4 text-amber-200 placeholder:text-white/20 focus:outline-none focus:border-amber-300"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || joinCode.trim().length < 4}
                    className="w-full btn-3d btn-3d-emerald rounded-2xl py-3.5 font-display text-lg tracking-wide cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? 'JOINING...' : 'JOIN ROOM NOW'}
                  </button>
                </form>
              )}
            </>
          )}

          {/* VS COMPUTER */}
          {activeModal === 'computer' && (
            <>
              {renderModeButtons(['classic', 'quick', 'rush', 'teamup'])}
              {renderPlayerCountPicker()}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
                  Choose Your Pawn Color
                </label>
                <div className="flex flex-wrap gap-2">
                  {PALETTE_LIST.map((entry) => {
                    const selected = playerColor === entry.index;
                    return (
                      <button
                        key={entry.index}
                        type="button"
                        onClick={() => {
                          onUiClick?.();
                          setPlayerColor(entry.index);
                        }}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border-2 text-xs font-bold transition cursor-pointer ${
                          selected
                            ? 'border-white bg-white/20 scale-105'
                            : 'border-white/15 bg-slate-900/50 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-white/60 shadow"
                          style={{ backgroundColor: entry.primary }}
                        />
                        <span>{entry.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {renderThemeAndRules(false)}

              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onStartComputer({
                    player,
                    playerCount,
                    mode,
                    theme,
                    playerColor,
                    safePairs,
                    quickWinCount,
                  });
                }}
                className="w-full btn-3d btn-3d-gold rounded-2xl py-3.5 font-display text-lg tracking-wide cursor-pointer"
              >
                PLAY VS COMPUTER ({playerCount}P)
              </button>
            </>
          )}

          {/* PASS N PLAY */}
          {activeModal === 'passnplay' && (
            <>
              {savedPassNPlay && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-emerald-400/60 bg-emerald-500/15 p-3">
                  <div>
                    <div className="font-heading font-bold text-sm text-emerald-200">
                      Saved Match Available ({savedPassNPlay.state.config.playerCount}P{' '}
                      {savedPassNPlay.state.config.mode.toUpperCase()})
                    </div>
                    <div className="text-xs text-emerald-100/80">
                      Saved {new Date(savedPassNPlay.savedAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        onLoadPassNPlay();
                      }}
                      className="btn-3d btn-3d-emerald rounded-xl px-3.5 py-2 text-xs font-extrabold cursor-pointer"
                    >
                      LOAD GAME
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        onDeleteSavedPassNPlay();
                      }}
                      className="p-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                      aria-label="Delete saved game"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {renderModeButtons(['classic', 'quick', 'rush', 'teamup'])}
              {renderPlayerCountPicker()}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
                  Configure Seats ({playerCount} Players)
                </label>
                <div className="space-y-2 max-h-52 overflow-y-auto royal-scroll pr-1">
                  {seats.slice(0, playerCount).map((seat, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 rounded-xl bg-slate-900/60 border border-white/15 px-2.5 py-2"
                    >
                      <span className="text-lg shrink-0">{seat.avatar}</span>
                      <input
                        type="text"
                        maxLength={16}
                        value={seat.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (idx === 0) setSeat0Customized(true);
                          setSeats((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, name: val } : s)),
                          );
                        }}
                        className="flex-1 min-w-0 bg-slate-950/60 border border-white/15 rounded-lg px-2.5 py-1 text-xs font-bold text-white focus:outline-none focus:border-amber-300"
                      />
                      <div className="flex items-center gap-1">
                        {PALETTE_LIST.map((entry) => (
                          <button
                            key={entry.index}
                            type="button"
                            onClick={() => handleSeatColorChange(idx, entry.index)}
                            className={`w-4 h-4 rounded-full border transition cursor-pointer ${
                              seat.color === entry.index
                                ? 'border-white scale-125 ring-2 ring-amber-300'
                                : 'border-white/30 opacity-65 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: entry.primary }}
                            aria-label={`Seat ${idx + 1} color ${entry.name}`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onUiClick?.();
                          setSeats((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, isBot: !s.isBot } : s)),
                          );
                        }}
                        className={`px-2 py-1 rounded-lg text-[11px] font-extrabold shrink-0 cursor-pointer ${
                          seat.isBot
                            ? 'bg-purple-500/30 text-purple-200 border border-purple-400/40'
                            : 'bg-sky-500/25 text-sky-100 border border-sky-400/35'
                        }`}
                      >
                        {seat.isBot ? 'BOT' : 'HUMAN'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {renderThemeAndRules(false)}

              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onStartPassNPlay({
                    mode,
                    theme,
                    safePairs,
                    quickWinCount,
                    seats: seats.slice(0, playerCount),
                  });
                }}
                className="w-full btn-3d btn-3d-gold rounded-2xl py-3.5 font-display text-lg tracking-wide cursor-pointer"
              >
                START PASS N PLAY ({playerCount}P)
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
