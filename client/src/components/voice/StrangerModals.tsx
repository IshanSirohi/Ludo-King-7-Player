import React from 'react';
import { PALETTE, type Player } from '@ludo/shared';
import {
  Ban,
  Check,
  ShieldAlert,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';

export interface StrangerModalsProps {
  player: Player | null;
  isLocalPlayer: boolean;
  isFriend: boolean;
  isVoiceEnabled: boolean;
  isLocallyMuted: boolean;
  isRemoteMuted: boolean;
  isBlocked: boolean;
  volume: number; // 0 .. 1.5
  onClose: () => void;
  onToggleMute: (playerId: string) => void;
  onChangeVolume: (playerId: string, volume: number) => void;
  onAddFriend?: (playerId: string) => void;
  onToggleBlock: (playerId: string) => void;
}

export const StrangerModals: React.FC<StrangerModalsProps> = ({
  player,
  isLocalPlayer,
  isFriend,
  isVoiceEnabled,
  isLocallyMuted,
  isRemoteMuted,
  isBlocked,
  volume,
  onClose,
  onToggleMute,
  onChangeVolume,
  onAddFriend,
  onToggleBlock,
}) => {
  if (!player) return null;

  const palette = PALETTE[player.color];
  const volumePercent = Math.round(volume * 100);
  const canModerateRemote = !isLocalPlayer && !player.isBot;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Player options for ${player.name}`}
    >
      <div
        className="w-full max-w-xs rounded-3xl bg-gradient-to-b from-[#0E337B] to-[#061840] border-2 border-amber-400/75 p-4 text-white shadow-[0_18px_48px_rgba(0,0,0,0.65)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center text-xl font-black border-2 shadow-inner shrink-0"
              style={{
                backgroundColor: palette.primary,
                borderColor: '#FFD700',
                color: palette.textOnPrimary,
              }}
            >
              {formatAvatarDisplay(player.avatar)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="font-extrabold text-sm truncate">{player.name}</h3>
                {player.country && (
                  <span className="text-[11px] opacity-80">{player.country}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-amber-200/80">
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: palette.primary }}
                />
                <span>{palette.name}</span>
                {player.teamId !== undefined && (
                  <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold">
                    Team {player.teamId + 1}
                  </span>
                )}
                {player.isBot && (
                  <span className="rounded bg-sky-500/30 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                    BOT
                  </span>
                )}
                {isLocalPlayer && (
                  <span className="rounded bg-amber-400/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                    YOU
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close player menu"
            onClick={onClose}
            className="rounded-xl p-1.5 bg-white/10 hover:bg-white/20 text-white/80 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-3 space-y-3">
          {!canModerateRemote ? (
            <p className="text-xs text-slate-300 text-center py-2">
              {isLocalPlayer
                ? 'Use the top-right Voice Bar to manage your microphone and Push-to-Talk.'
                : 'AI Bot player — voice and friend actions are unavailable.'}
            </p>
          ) : (
            <>
              {/* Voice Controls */}
              {isVoiceEnabled && (
                <div className="rounded-2xl bg-slate-950/50 border border-white/10 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-100">
                      Voice Audio
                      {isRemoteMuted && (
                        <span className="ml-1.5 text-[10px] text-rose-300">(Mic muted)</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleMute(player.id)}
                      className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-extrabold border transition active:translate-y-0.5 cursor-pointer ${
                        isLocallyMuted || isBlocked
                          ? 'bg-rose-600/85 border-rose-300/60 text-white'
                          : 'bg-emerald-600/85 border-emerald-300/60 text-white'
                      }`}
                    >
                      {isLocallyMuted || isBlocked ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          <span>Muted</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Active</span>
                        </>
                      )}
                    </button>
                  </div>

                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span>Volume</span>
                      <span className="font-bold text-amber-300">{volumePercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      step={5}
                      value={volumePercent}
                      disabled={isBlocked || isLocallyMuted}
                      onChange={(e) => onChangeVolume(player.id, Number(e.target.value) / 100)}
                      className="w-full accent-amber-400 cursor-pointer disabled:opacity-40"
                    />
                  </label>
                </div>
              )}

              {/* Friend & Block Actions */}
              <div className="grid grid-cols-2 gap-2">
                {onAddFriend && (
                  <button
                    type="button"
                    disabled={isFriend}
                    onClick={() => onAddFriend(player.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold border transition active:translate-y-0.5 ${
                      isFriend
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 cursor-default'
                        : 'bg-gradient-to-b from-amber-300 to-amber-500 border-amber-200 text-slate-950 hover:brightness-105 cursor-pointer'
                    }`}
                  >
                    {isFriend ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Friend</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add Friend</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleBlock(player.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold border transition active:translate-y-0.5 cursor-pointer ${
                    !onAddFriend ? 'col-span-2' : ''
                  } ${
                    isBlocked
                      ? 'bg-amber-500/20 border-amber-300/60 text-amber-200 hover:bg-amber-500/30'
                      : 'bg-rose-600/85 hover:bg-rose-500 border-rose-300/60 text-white'
                  }`}
                >
                  {isBlocked ? (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Unblock</span>
                    </>
                  ) : (
                    <>
                      <Ban className="w-3.5 h-3.5" />
                      <span>Block &amp; Mute</span>
                    </>
                  )}
                </button>
              </div>
              {isBlocked && (
                <p className="text-[11px] text-rose-200/90 text-center">
                  Voice, text chat, and emoji bursts from this player are hidden.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
