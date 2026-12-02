import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Crown,
  Link2,
  Play,
  Send,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  PALETTE,
  PALETTE_LIST,
  type BoardTheme,
  type ChatMessage,
  type ColorIndex,
  type GameMode,
  type LeaderboardEntry,
  type PlayerCount,
  type RoomConfig,
  type RoomState,
} from '@ludo/shared';
import type { UseVoiceMeshReturn } from '../../hooks/useVoiceMesh';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';
import { THEME_LIST } from '../../themes/themes';
import { VoiceControlBar } from '../voice/VoiceControlBar';
import { SpeakingWaveRing } from '../voice/SpeakingWaveRing';

interface RoomLobbyProps {
  room: RoomState;
  myPlayerId: string;
  voice: UseVoiceMeshReturn;
  chatMessages: ChatMessage[];
  onLeave: () => void;
  onUpdateConfig: (patch: Partial<RoomConfig>) => void;
  onChooseColor: (color: ColorIndex) => void;
  onToggleReady: () => void;
  onKickPlayer: (targetPlayerId: string) => void;
  onStartMatch: () => Promise<{ ok: boolean; error?: string }>;
  onSendChat: (text: string) => void;
  onFetchFriends?: () => Promise<LeaderboardEntry[]>;
  onInviteFriend?: (roomCode: string, targetUserId: string) => Promise<{ ok: boolean; error?: string }>;
  onUiClick?: () => void;
}

export const RoomLobby: React.FC<RoomLobbyProps> = ({
  room,
  myPlayerId,
  voice,
  chatMessages,
  onLeave,
  onUpdateConfig,
  onChooseColor,
  onToggleReady,
  onKickPlayer,
  onStartMatch,
  onSendChat,
  onFetchFriends,
  onInviteFriend,
  onUiClick,
}) => {
  const [copiedType, setCopiedType] = useState<'code' | 'url' | null>(null);
  const [chatText, setChatText] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [friends, setFriends] = useState<LeaderboardEntry[]>([]);
  const [invitedIds, setInvitedIds] = useState<Set<string>>(() => new Set());
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!onFetchFriends) return;
    let cancelled = false;
    void onFetchFriends()
      .then((rows) => {
        if (!cancelled) setFriends(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [onFetchFriends, room.code]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const isHost = room.hostId === myPlayerId;
  const me = room.players.find((p) => p.id === myPlayerId);
  const inviteUrl = `${window.location.origin}/?join=${room.code}`;
  const isTeamUpValid =
    room.config.mode !== 'teamup' ||
    room.players.length === 4 ||
    room.players.length === 6 ||
    (room.config.fillBots && (room.config.playerCount === 4 || room.config.playerCount === 6));
  const canStart = room.players.length >= 2 && isTeamUpValid;

  const copyValue = async (text: string, type: 'code' | 'url') => {
    onUiClick?.();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedType(null);
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleStart = async () => {
    onUiClick?.();
    setStarting(true);
    setStartError(null);
    const res = await onStartMatch();
    setStarting(false);
    if (!res.ok) {
      setStartError(res.error ?? 'Could not start match');
    }
  };

  const allowedCounts: PlayerCount[] =
    room.config.mode === 'teamup' ? [4, 6] : [2, 3, 4, 5, 6, 7];

  return (
    <div className="relative min-h-[100dvh] w-full bg-royal-backdrop flex flex-col overflow-x-clip">
      <div className="pointer-events-none absolute inset-0 overflow-clip" aria-hidden="true">
        <div className="royal-sunburst" />
        <div className="royal-crown-watermark" />
      </div>

      {/* Top Bar with Voice Chat */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            onUiClick?.();
            onLeave();
          }}
          className="btn-3d btn-3d-royal rounded-xl px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Leave Room
        </button>

        <VoiceControlBar voice={voice} onUiClick={onUiClick} />
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 pb-5 grid grid-cols-1 lg:grid-cols-[1.35fr_0.95fr] gap-4 items-start">
        {/* Left: Room Code, Seats, Color Picker */}
        <section className="royal-panel rounded-3xl p-4 sm:p-5 space-y-4">
          {/* Room Code Banner */}
          <div className="rounded-2xl bg-slate-950/60 border border-amber-300/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-sky-200">
                Private Room Code
              </div>
              <div className="font-display text-3xl sm:text-4xl tracking-[0.2em] text-amber-300 leading-none mt-1">
                {room.code}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void copyValue(room.code, 'code')}
                className="btn-3d btn-3d-gold rounded-xl px-3 py-2 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedType === 'code' ? 'Copied!' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={() => void copyValue(inviteUrl, 'url')}
                className="btn-3d btn-3d-royal rounded-xl px-3 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                {copiedType === 'url' ? 'Link Copied!' : 'Invite URL'}
              </button>
            </div>
          </div>

          {startError && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-xs font-bold text-rose-100">
              {startError}
            </div>
          )}

          {/* Player Seat Cards */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200">
                Seated Players ({room.players.length}/{room.config.playerCount})
              </h3>
              <span className="text-[11px] font-bold text-amber-200/85">
                {room.config.fillBots ? 'Bots fill empty slots' : 'Humans only (no forced bots)'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {Array.from({ length: room.config.playerCount }).map((_, idx) => {
                const slot = room.players[idx];
                if (!slot) {
                  return (
                    <div
                      key={`empty-${idx}`}
                      className="rounded-2xl border-2 border-dashed border-white/15 bg-slate-950/35 px-3.5 py-3 flex items-center justify-between text-sky-200/55"
                    >
                      <span className="text-xs font-bold">
                        Seat {idx + 1} — {room.config.fillBots ? 'Bot on Start' : 'Waiting for Friend...'}
                      </span>
                      {room.config.fillBots && <Bot className="w-4 h-4 text-amber-300/60" />}
                    </div>
                  );
                }

                const palette = PALETTE[slot.color];
                const isMe = slot.id === myPlayerId;
                const speaking = isMe
                  ? voice.localSpeaking && !voice.muted
                  : Boolean(voice.speakingByPlayerId[slot.id]);

                return (
                  <div
                    key={slot.id}
                    className="rounded-2xl border-2 bg-slate-900/70 px-3 py-2.5 flex items-center justify-between gap-2"
                    style={{ borderColor: palette.primary }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SpeakingWaveRing speaking={speaking} variant="emerald" showBars={false}>
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center text-xl border-2 border-white/60 shadow"
                          style={{ backgroundColor: palette.primary }}
                        >
                          {formatAvatarDisplay(slot.avatar)}
                        </div>
                      </SpeakingWaveRing>
                      <div className="min-w-0">
                        <div className="font-heading font-bold text-sm text-white flex items-center gap-1 truncate">
                          <span className="truncate">{slot.name}</span>
                          {slot.isHost && (
                            <Crown className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
                          )}
                          {isMe && <span className="text-[10px] text-amber-300">(You)</span>}
                        </div>
                        <div className="text-[11px] font-bold" style={{ color: palette.light }}>
                          {palette.name} • {slot.ready || slot.isHost ? 'Ready' : 'Not Ready'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(slot.ready || slot.isHost) && (
                        <span className="w-6 h-6 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-300 flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                      {isHost && !isMe && (
                        <button
                          type="button"
                          onClick={() => {
                            onUiClick?.();
                            onKickPlayer(slot.id);
                          }}
                          className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 cursor-pointer"
                          title="Kick player"
                          aria-label={`Kick ${slot.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Color Picker */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-sky-200 mb-1.5">
              Pick Your Pawn Color
            </label>
            <div className="flex flex-wrap gap-2">
              {PALETTE_LIST.map((entry) => {
                const takenByOther = room.players.some(
                  (p) => p.id !== myPlayerId && p.color === entry.index,
                );
                const selected = me?.color === entry.index;
                return (
                  <button
                    key={entry.index}
                    type="button"
                    disabled={takenByOther}
                    onClick={() => {
                      onUiClick?.();
                      onChooseColor(entry.index);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 text-xs font-bold transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      selected
                        ? 'border-white bg-white/20 scale-105'
                        : 'border-white/15 bg-slate-950/55 hover:border-white/40'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-white/60"
                      style={{ backgroundColor: entry.primary }}
                    />
                    <span>{entry.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {!isHost && (
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onToggleReady();
                }}
                className={`flex-1 btn-3d rounded-2xl py-3 font-display text-lg tracking-wide cursor-pointer ${
                  me?.ready ? 'btn-3d-emerald' : 'btn-3d-gold'
                }`}
              >
                {me?.ready ? 'READY ✓ (CLICK TO UNREADY)' : 'MARK READY'}
              </button>
            )}

            {isHost && (
              <button
                type="button"
                disabled={!canStart || starting}
                onClick={handleStart}
                className="flex-1 btn-3d btn-3d-emerald rounded-2xl py-3 font-display text-lg tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Play className="w-5 h-5 fill-current" />
                {starting
                  ? 'STARTING...'
                  : canStart
                    ? `START MATCH (${room.players.length}P)`
                    : room.players.length < 2
                      ? 'WAIT FOR 2ND PLAYER'
                      : 'TEAM-UP NEEDS 4P OR 6P'}
              </button>
            )}
          </div>
          {!isTeamUpValid && (
            <p className="text-xs font-bold text-amber-200/90">
              Team-Up requires 4 or 6 players (or enable Fill Bots on a 4P/6P table).
            </p>
          )}

          {onInviteFriend && friends.length > 0 && room.players.length < room.config.playerCount && (
            <div className="rounded-2xl bg-slate-950/45 border border-sky-300/20 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-sky-200">
                  Invite Added Friends
                </span>
                {onFetchFriends && (
                  <button
                    type="button"
                    onClick={() => {
                      onUiClick?.();
                      void onFetchFriends().then(setFriends).catch(() => {});
                    }}
                    className="text-[11px] font-bold text-amber-300 hover:underline cursor-pointer"
                  >
                    Refresh
                  </button>
                )}
              </div>
              {inviteNotice && (
                <div className="rounded-lg bg-sky-500/20 border border-sky-300/35 px-2.5 py-1 text-[11px] font-bold text-sky-100">
                  {inviteNotice}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {friends.map((f) => {
                  const inRoom = room.players.some((p) => p.id === f.id);
                  const sent = invitedIds.has(f.id);
                  return (
                    <div
                      key={f.id}
                      className="flex items-center gap-2 rounded-xl bg-slate-900/75 border border-white/15 px-2.5 py-1.5 text-xs"
                    >
                      <span>{formatAvatarDisplay(f.avatar)}</span>
                      <span className="font-bold text-white flex items-center gap-1">
                        {f.username}
                        {f.online && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Online now" />
                        )}
                      </span>
                      {inRoom ? (
                        <span className="text-[10px] font-bold text-emerald-300">Joined</span>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            onUiClick?.();
                            setInviteNotice(null);
                            const res = await onInviteFriend(room.code, f.id);
                            if (res.ok) {
                              setInvitedIds((prev) => new Set(prev).add(f.id));
                              setInviteNotice(`Invite sent to ${f.username}!`);
                            } else {
                              setInviteNotice(res.error || 'Could not send invite');
                            }
                          }}
                          className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold cursor-pointer ${
                            sent
                              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                              : 'btn-3d btn-3d-gold'
                          }`}
                        >
                          {sent ? 'Sent ✓' : 'Invite'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Right: Host Settings + Live Room Chat */}
        <section className="space-y-4">
          <div className="royal-panel rounded-3xl p-4 space-y-3">
            <h3 className="font-heading font-bold text-sm text-amber-200 flex items-center justify-between">
              <span>Room Rules</span>
              {!isHost && (
                <span className="text-[11px] text-sky-200/75 font-normal">Host controlled</span>
              )}
            </h3>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-sky-200/75 block mb-1">Mode</span>
                <select
                  disabled={!isHost}
                  value={room.config.mode}
                  onChange={(e) => {
                    const nextMode = e.target.value as GameMode;
                    const nextCount =
                      nextMode === 'teamup' &&
                      room.config.playerCount !== 4 &&
                      room.config.playerCount !== 6
                        ? 4
                        : room.config.playerCount;
                    onUpdateConfig({ mode: nextMode, playerCount: nextCount });
                  }}
                  className="w-full rounded-xl bg-slate-950/75 border border-white/20 px-2.5 py-2 font-bold text-white disabled:opacity-65"
                >
                  <option value="classic">Classic</option>
                  <option value="quick">Quick</option>
                  <option value="rush">Rush (12s)</option>
                  <option value="teamup">Team-Up</option>
                </select>
              </div>

              <div>
                <span className="text-sky-200/75 block mb-1">Max Players</span>
                <select
                  disabled={!isHost}
                  value={room.config.playerCount}
                  onChange={(e) =>
                    onUpdateConfig({ playerCount: Number(e.target.value) as PlayerCount })
                  }
                  className="w-full rounded-xl bg-slate-950/75 border border-white/20 px-2.5 py-2 font-bold text-white disabled:opacity-65"
                >
                  {allowedCounts.map((c) => (
                    <option key={c} value={c}>
                      {c} Players
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="text-sky-200/75 block mb-1">Theme</span>
                <select
                  disabled={!isHost}
                  value={room.config.theme}
                  onChange={(e) => onUpdateConfig({ theme: e.target.value as BoardTheme })}
                  className="w-full rounded-xl bg-slate-950/75 border border-white/20 px-2.5 py-2 font-bold text-white disabled:opacity-65"
                >
                  {THEME_LIST.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="text-sky-200/75 block mb-1">Quick Win Tokens</span>
                <select
                  disabled={!isHost || room.config.mode !== 'quick'}
                  value={room.config.quickWinCount}
                  onChange={(e) =>
                    onUpdateConfig({ quickWinCount: Number(e.target.value) as 1 | 2 })
                  }
                  className="w-full rounded-xl bg-slate-950/75 border border-white/20 px-2.5 py-2 font-bold text-white disabled:opacity-50"
                >
                  <option value={1}>1 Token</option>
                  <option value={2}>2 Tokens</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => onUpdateConfig({ safePairs: !room.config.safePairs })}
                className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer disabled:cursor-default ${
                  room.config.safePairs
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/15 bg-slate-950/55 text-sky-200'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" /> Safe-Pairs
                </span>
                <span>{room.config.safePairs ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                disabled={!isHost}
                onClick={() => onUpdateConfig({ fillBots: !room.config.fillBots })}
                className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer disabled:cursor-default ${
                  room.config.fillBots
                    ? 'border-amber-300 bg-amber-400/20 text-amber-100'
                    : 'border-white/15 bg-slate-950/55 text-sky-200'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5" /> Fill Bots
                </span>
                <span>{room.config.fillBots ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Live Room Chat */}
          <div className="royal-panel rounded-3xl p-4 flex flex-col h-64">
            <h3 className="font-heading font-bold text-sm text-amber-200 mb-2">
              Waiting Room Chat
            </h3>
            <div className="flex-1 overflow-y-auto royal-scroll space-y-1.5 pr-1 text-xs">
              {chatMessages.length === 0 ? (
                <div className="text-sky-200/60 italic py-4 text-center">
                  Say hello or coordinate rules before starting!
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div key={msg.id} className="rounded-lg bg-slate-950/50 px-2.5 py-1.5">
                    <span
                      className="font-extrabold mr-1.5"
                      style={{ color: PALETTE[msg.senderColor]?.light ?? '#FFD000' }}
                    >
                      {msg.senderName}:
                    </span>
                    <span className="text-white">{msg.text}</span>
                  </div>
                ))
              )}
            </div>

            <form
              className="mt-2.5 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                onSendChat(chatText.trim());
                setChatText('');
              }}
            >
              <input
                type="text"
                maxLength={200}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Type message..."
                className="flex-1 rounded-xl bg-slate-950/75 border border-white/20 px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                className="btn-3d btn-3d-gold rounded-xl px-3 py-2 flex items-center justify-center cursor-pointer"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
};
