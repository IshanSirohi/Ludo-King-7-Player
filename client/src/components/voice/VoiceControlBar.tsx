import React from 'react';
import {
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  Radio,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import type { UseVoiceMeshReturn } from '../../hooks/useVoiceMesh';
import { PeerAudioManager } from './PeerAudioManager';

export interface VoiceControlBarProps {
  voice: UseVoiceMeshReturn;
  compact?: boolean;
  mountAudioManager?: boolean;
  className?: string;
  onUiClick?: () => void;
}

export const VoiceControlBar: React.FC<VoiceControlBarProps> = ({
  voice,
  compact = false,
  mountAudioManager = true,
  className = '',
  onUiClick,
}) => {
  const activeSpeakers = voice.participants.filter(
    (p) => voice.speakingByPlayerId[p.playerId],
  );
  const anySpeaking = voice.localSpeaking && !voice.muted ? true : activeSpeakers.length > 0;
  const activeSpeakerText =
    voice.localSpeaking && !voice.muted
      ? 'You'
      : activeSpeakers.length === 1
        ? activeSpeakers[0].name
        : activeSpeakers.length > 1
          ? `${activeSpeakers.length} speaking`
          : null;

  return (
    <div
      className={`flex flex-wrap items-center justify-end gap-1.5 rounded-2xl bg-[#071A46]/90 backdrop-blur-md border border-amber-400/40 px-2 py-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.45)] ${className}`}
      onClick={() => {
        if (voice.needsAudioUnlock) {
          void voice.unlockAudio();
        }
      }}
    >
      {mountAudioManager && (
        <PeerAudioManager
          streams={voice.remoteStreams}
          deafened={voice.deafened}
          audioContextRunning={voice.audioContextRunning}
          localMutedByPlayerId={voice.localMutedByPlayerId}
          peerVolumeByPlayerId={voice.peerVolumeByPlayerId}
          blockedPlayerIds={voice.blockedPlayerIds}
          onAutoplayBlocked={voice.notifyAutoplayBlocked}
        />
      )}

      {/* Audio Autoplay Unlock Pill */}
      {voice.needsAudioUnlock && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onUiClick?.();
            void voice.unlockAudio();
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 shadow active:translate-y-0.5 cursor-pointer animate-pulse"
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Enable Audio</span>
        </button>
      )}

      {/* Listen-Only Mode -> One-click retry Mic */}
      {voice.listenOnly ? (
        <button
          type="button"
          onClick={() => {
            onUiClick?.();
            void voice.enableMic();
          }}
          title={voice.micError || 'Listen-Only mode. Click to enable microphone.'}
          className="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 px-2.5 py-1 text-[11px] font-bold text-amber-200 transition active:translate-y-0.5 cursor-pointer"
        >
          <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>{compact ? 'Enable Mic' : 'Listen-Only · Enable Mic'}</span>
        </button>
      ) : (
        /* Mic Toggle */
        <button
          type="button"
          aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
          title={
            voice.pttEnabled
              ? 'Push-to-Talk active (use Space or Hold PTT)'
              : voice.muted
                ? 'Unmute Mic'
                : 'Mute Mic'
          }
          onClick={() => {
            onUiClick?.();
            if (voice.pttEnabled) {
              voice.setPttEnabled(false);
            } else {
              voice.toggleMute();
            }
          }}
          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-extrabold border transition active:translate-y-0.5 cursor-pointer ${
            voice.muted
              ? 'bg-rose-600/85 hover:bg-rose-500 border-rose-300/60 text-white'
              : 'bg-emerald-600/90 hover:bg-emerald-500 border-emerald-300/70 text-white shadow-[0_0_12px_rgba(16,185,129,0.45)]'
          }`}
        >
          {voice.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          {!compact && <span>{voice.muted ? 'Muted' : 'Mic On'}</span>}
        </button>
      )}

      {/* PTT Mode Toggle */}
      {!voice.listenOnly && (
        <button
          type="button"
          aria-pressed={voice.pttEnabled}
          title={voice.pttEnabled ? 'Disable Push-to-Talk' : 'Enable Push-to-Talk'}
          onClick={() => {
            onUiClick?.();
            voice.setPttEnabled(!voice.pttEnabled);
          }}
          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-extrabold border transition active:translate-y-0.5 cursor-pointer ${
            voice.pttEnabled
              ? 'bg-sky-500/85 border-sky-200/70 text-slate-950'
              : 'bg-slate-800/80 hover:bg-slate-700/80 border-white/15 text-slate-200'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>PTT</span>
        </button>
      )}

      {/* Hold-to-Talk Pill (desktop Space or touch hold) */}
      {!voice.listenOnly && voice.pttEnabled && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            voice.startPtt();
          }}
          onPointerUp={() => voice.stopPtt()}
          onPointerLeave={() => voice.stopPtt()}
          onPointerCancel={() => voice.stopPtt()}
          className={`select-none touch-none inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-black border transition cursor-pointer ${
            voice.pttActive
              ? 'bg-emerald-400 border-white text-slate-950 scale-95 shadow-[0_0_14px_rgba(52,211,153,0.85)]'
              : 'bg-amber-400/90 hover:bg-amber-300 border-amber-200 text-slate-950'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          <span>{voice.pttActive ? 'Talking…' : 'Hold / Space'}</span>
        </button>
      )}

      {/* Deafen / Mute All Incoming Toggle */}
      <button
        type="button"
        aria-label={voice.deafened ? 'Undeafen incoming audio' : 'Deafen all incoming audio'}
        title={voice.deafened ? 'Unmute All Voices' : 'Deafen (Mute All Voices)'}
        onClick={() => {
          onUiClick?.();
          voice.toggleDeafen();
        }}
        className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-extrabold border transition active:translate-y-0.5 cursor-pointer ${
          voice.deafened
            ? 'bg-rose-700/90 border-rose-300/60 text-white'
            : 'bg-slate-800/80 hover:bg-slate-700/80 border-white/15 text-slate-200'
        }`}
      >
        {voice.deafened ? (
          <HeadphoneOff className="w-3.5 h-3.5" />
        ) : (
          <Headphones className="w-3.5 h-3.5" />
        )}
      </button>

      {/* Active Speaker Indicator */}
      {activeSpeakerText && !voice.deafened && (
        <div
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-950/90 border border-emerald-400/50 px-2 py-1 text-[11px] font-bold text-emerald-200"
          title="Currently speaking"
        >
          <span className="flex items-end gap-[2px] h-3">
            <span className="w-[2px] h-2 bg-emerald-400 rounded-full animate-pulse" />
            <span className="w-[2px] h-3 bg-emerald-300 rounded-full animate-pulse" />
            <span className="w-[2px] h-1.5 bg-emerald-400 rounded-full animate-pulse" />
          </span>
          <span className="max-w-[84px] truncate">{activeSpeakerText}</span>
        </div>
      )}

      {/* Subtle Voice Peer Count Indicator when silent */}
      {!anySpeaking && voice.joined && !compact && (
        <span className="text-[10px] font-bold text-amber-200/75 px-1">
          {voice.participants.length + 1} in voice
        </span>
      )}
    </div>
  );
};
