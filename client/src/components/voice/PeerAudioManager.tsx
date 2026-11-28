import React, { useEffect, useRef } from 'react';
import type { RemoteAudioStream } from '../../hooks/useVoiceMesh';

export interface PeerAudioManagerProps {
  streams: RemoteAudioStream[];
  deafened: boolean;
  audioContextRunning: boolean;
  localMutedByPlayerId: Record<string, boolean>;
  peerVolumeByPlayerId: Record<string, number>;
  blockedPlayerIds: string[];
  onAutoplayBlocked: () => void;
}

interface PeerAudioItemProps {
  item: RemoteAudioStream;
  muted: boolean;
  volume: number;
  onAutoplayBlocked: () => void;
}

const PeerAudioItem: React.FC<PeerAudioItemProps> = ({
  item,
  muted,
  volume,
  onAutoplayBlocked,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    return () => {
      if (el) {
        el.pause();
        el.srcObject = null;
      }
    };
  }, []);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.srcObject !== item.stream) {
      el.srcObject = item.stream;
    }
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, volume));
    const playPromise = el.play();
    if (playPromise) {
      playPromise.catch((err) => {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          onAutoplayBlocked();
        }
      });
    }
  }, [item.stream, muted, volume, onAutoplayBlocked]);

  return (
    <audio
      ref={audioRef}
      data-ludo-peer-audio="true"
      data-peer-id={item.peerId}
      data-player-id={item.playerId}
      autoPlay
      playsInline
      muted={muted}
      className="hidden"
    />
  );
};

export const PeerAudioManager: React.FC<PeerAudioManagerProps> = ({
  streams,
  deafened,
  audioContextRunning,
  localMutedByPlayerId,
  peerVolumeByPlayerId,
  blockedPlayerIds,
  onAutoplayBlocked,
}) => {
  if (streams.length === 0) return null;

  return (
    <div className="sr-only" aria-hidden="true">
      {streams.map((item) => {
        const isLocallyMuted = Boolean(localMutedByPlayerId[item.playerId]);
        const isBlocked = blockedPlayerIds.includes(item.playerId);
        const rawVol = peerVolumeByPlayerId[item.playerId] ?? 1;
        // When Web Audio GainNode is running, mute HTMLAudioElement to avoid double output while keeping decoder active.
        const htmlMuted = audioContextRunning || deafened || isLocallyMuted || isBlocked;
        return (
          <PeerAudioItem
            key={item.peerId}
            item={item}
            muted={htmlMuted}
            volume={Math.min(1, rawVol)}
            onAutoplayBlocked={onAutoplayBlocked}
          />
        );
      })}
    </div>
  );
};
