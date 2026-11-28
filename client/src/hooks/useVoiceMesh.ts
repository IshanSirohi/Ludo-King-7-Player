import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  IceCandidatePayload,
  SdpPayload,
  ServerToClientEvents,
  VoiceParticipant,
} from '@ludo/shared';
import { getApiUrl, getAuthHeaders } from './useSocket';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface RemoteAudioStream {
  peerId: string;
  playerId: string;
  name: string;
  stream: MediaStream;
}

export interface UseVoiceMeshOptions {
  socket: GameSocket | null;
  roomCode: string | null;
  playerId: string;
  playerName: string;
  /** False in offline Computer / Pass N Play modes so voice is cleanly disabled. */
  enabled: boolean;
  /** Default Push-to-Talk preference from Settings. */
  pttDefault?: boolean;
}

export type MicStatus = 'pending' | 'active' | 'denied' | 'unavailable' | 'off';

export interface UseVoiceMeshReturn {
  isSupported: boolean;
  joined: boolean;
  listenOnly: boolean;
  micStatus: MicStatus;
  micError: string | null;
  muted: boolean;
  manualMuted: boolean;
  deafened: boolean;
  pttEnabled: boolean;
  pttActive: boolean;
  needsAudioUnlock: boolean;
  audioContextRunning: boolean;
  localSpeaking: boolean;
  localAudioLevel: number;
  participants: VoiceParticipant[];
  remoteStreams: RemoteAudioStream[];
  speakingByPlayerId: Record<string, boolean>;
  audioLevelByPlayerId: Record<string, number>;
  remoteMutedByPlayerId: Record<string, boolean>;
  localMutedByPlayerId: Record<string, boolean>;
  peerVolumeByPlayerId: Record<string, number>;
  blockedPlayerIds: string[];
  toggleMute: () => void;
  toggleDeafen: () => void;
  setPttEnabled: (enabled: boolean) => void;
  startPtt: () => void;
  stopPtt: () => void;
  enableMic: () => Promise<boolean>;
  unlockAudio: () => Promise<void>;
  notifyAutoplayBlocked: () => void;
  togglePeerLocalMute: (targetPlayerId: string) => void;
  setPeerVolume: (targetPlayerId: string, volume: number) => void;
  blockPlayer: (targetPlayerId: string) => void;
  unblockPlayer: (targetPlayerId: string) => void;
  isPlayerBlocked: (targetPlayerId: string) => boolean;
}

interface PeerEntry {
  peerId: string;
  playerId: string;
  name: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  pendingIceCandidates: IceCandidatePayload[];
  remoteStream: MediaStream | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  analyser: AnalyserNode | null;
  gainNode: GainNode | null;
  lastSpeaking: boolean;
  lastSpeakingAt: number;
}

const BLOCKED_STORAGE_KEY = 'myludo_blocked_players';
const VAD_INTERVAL_MS = 66; // ~15fps throttled rAF
const VAD_RMS_THRESHOLD = 0.022;
const VAD_HOLD_MS = 260;
const MAX_PENDING_ICE_CANDIDATES = 100;

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
    ],
  },
];

function readBlockedPlayers(): string[] {
  try {
    const raw = localStorage.getItem(BLOCKED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeBlockedPlayers(ids: string[]): void {
  try {
    localStorage.setItem(BLOCKED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

function buildIceConfig(iceServers?: RTCIceServer[]): RTCConfiguration {
  return {
    iceServers: iceServers && iceServers.length > 0 ? iceServers : DEFAULT_ICE_SERVERS,
    iceCandidatePoolSize: 2,
  };
}

/** Tune Opus SDP for low-bandwidth mono speech (20kbps + DTX silence suppression + inband FEC). */
function optimizeOpusSdp(sdp?: string): string | undefined {
  if (!sdp) return sdp;
  const rtpmapMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!rtpmapMatch) return sdp;
  const pt = rtpmapMatch[1];
  const fmtpRegex = new RegExp(`(a=fmtp:${pt}\\s+[^\\r\\n]+)`, 'i');
  const desired = ['maxaveragebitrate=20000', 'usedtx=1', 'stereo=0', 'sprop-stereo=0', 'useinbandfec=1'];
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, (line) => {
      let next = line;
      for (const param of desired) {
        const key = param.split('=')[0];
        if (!new RegExp(`(?:\\s|;)${key}=`).test(next)) {
          next += `;${param}`;
        }
      }
      return next;
    });
  }
  return sdp.replace(rtpmapMatch[0], `${rtpmapMatch[0]}\r\na=fmtp:${pt} minptime=10;${desired.join(';')}`);
}

function tuneAudioSender(sender: RTCRtpSender): void {
  try {
    const params = sender.getParameters();
    const encodings = params.encodings && params.encodings.length > 0 ? [...params.encodings] : [{}];
    encodings[0] = { ...encodings[0], maxBitrate: 20_000 };
    params.encodings = encodings;
    void sender.setParameters(params).catch(() => {});
  } catch {
    // Ignore browsers blocking early sender parameter updates
  }
}

function clampVolume(vol: number): number {
  if (!Number.isFinite(vol)) return 1;
  return Math.max(0, Math.min(1.5, vol));
}

function computeRms(analyser: AnalyserNode, buffer: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const sample = (buffer[i] - 128) / 128;
    sum += sample * sample;
  }
  return Math.sqrt(sum / buffer.length);
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function shouldIgnorePttTarget(target: EventTarget | null): boolean {
  if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) {
    return true;
  }
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A' ||
    target.isContentEditable ||
    target.getAttribute('role') === 'button'
  ) {
    return true;
  }
  return Boolean(target.closest('button, a, [role="button"], [role="dialog"], [contenteditable="true"]'));
}

export function useVoiceMesh({
  socket,
  roomCode,
  playerId,
  playerName,
  enabled,
  pttDefault = false,
}: UseVoiceMeshOptions): UseVoiceMeshReturn {
  const isSupported = typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined';

  const [joined, setJoined] = useState(false);
  const [micStatus, setMicStatus] = useState<MicStatus>(enabled ? 'pending' : 'off');
  const [micError, setMicError] = useState<string | null>(null);
  const [manualMuted, setManualMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [pttEnabled, setPttEnabledState] = useState(pttDefault);
  const [pttActive, setPttActive] = useState(false);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [audioContextRunning, setAudioContextRunning] = useState(false);

  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<RemoteAudioStream[]>([]);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [localAudioLevel, setLocalAudioLevel] = useState(0);
  const [vadSpeakingByPlayerId, setVadSpeakingByPlayerId] = useState<Record<string, boolean>>({});
  const [audioLevelByPlayerId, setAudioLevelByPlayerId] = useState<Record<string, number>>({});
  const [localMutedByPlayerId, setLocalMutedByPlayerId] = useState<Record<string, boolean>>({});
  const [peerVolumeByPlayerId, setPeerVolumeByPlayerId] = useState<Record<string, number>>({});
  const [blockedPlayerIds, setBlockedPlayerIds] = useState<string[]>(() => readBlockedPlayers());

  // Refs for synchronous access inside WebRTC callbacks & rAF loop
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const peerToPlayerRef = useRef<Map<string, string>>(new Map());
  const participantsRef = useRef<VoiceParticipant[]>([]);
  const iceConfigRef = useRef<RTCConfiguration>(buildIceConfig());
  const hasAuthIceRef = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const localLastSpeakingRef = useRef(false);
  const localLastSpeakingAtRef = useRef(0);
  const activeRoomCodeRef = useRef<string | null>(null);
  const socketRef = useRef<GameSocket | null>(socket);
  socketRef.current = socket;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;

  const deafenedRef = useRef(deafened);
  deafenedRef.current = deafened;
  const localMutedRef = useRef(localMutedByPlayerId);
  localMutedRef.current = localMutedByPlayerId;
  const peerVolumeRef = useRef(peerVolumeByPlayerId);
  peerVolumeRef.current = peerVolumeByPlayerId;
  const blockedRef = useRef(blockedPlayerIds);
  blockedRef.current = blockedPlayerIds;
  const needsAudioUnlockRef = useRef(needsAudioUnlock);
  needsAudioUnlockRef.current = needsAudioUnlock;

  const listenOnly = micStatus === 'denied' || micStatus === 'unavailable';
  const effectiveMuted = !enabled || listenOnly || micStatus !== 'active' || (pttEnabled ? !pttActive : manualMuted);
  const effectiveMutedRef = useRef(effectiveMuted);
  effectiveMutedRef.current = effectiveMuted;

  const updateParticipants = useCallback(
    (updater: VoiceParticipant[] | ((prev: VoiceParticipant[]) => VoiceParticipant[])) => {
      setParticipants((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        participantsRef.current = next;
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    setPttEnabledState(pttDefault);
    if (!pttDefault) setPttActive(false);
  }, [pttDefault]);

  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      return audioCtxRef.current;
    }
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      audioCtxRef.current = ctx;
      setAudioContextRunning(ctx.state === 'running');
      ctx.onstatechange = () => {
        setAudioContextRunning(ctx.state === 'running');
      };
      return ctx;
    } catch {
      return null;
    }
  }, []);

  // Close AudioContext when voice is disabled or on hook unmount
  useEffect(() => {
    if (!enabled) {
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
      setAudioContextRunning(false);
    }
  }, [enabled]);

  useEffect(() => {
    return () => {
      try {
        localSourceRef.current?.disconnect();
        localAnalyserRef.current?.disconnect();
      } catch {
        // ignore
      }
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
    };
  }, []);

  const fetchIceConfig = useCallback(async (): Promise<RTCConfiguration> => {
    try {
      const headers = getAuthHeaders();
      if (!headers.Authorization) {
        hasAuthIceRef.current = false;
        const fallback = buildIceConfig();
        iceConfigRef.current = fallback;
        return fallback;
      }
      const res = await fetch(getApiUrl('/api/voice/ice-servers'), { headers });
      if (!res.ok) throw new Error(`ICE fetch failed (${res.status})`);
      hasAuthIceRef.current = true;
      const data = (await res.json()) as { ok?: boolean; iceServers?: RTCIceServer[] };
      if (data.ok !== false && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        const cfg = buildIceConfig(data.iceServers);
        iceConfigRef.current = cfg;
        return cfg;
      }
    } catch {
      // Fall back safely to default Google STUN servers offline or on error
    }
    const fallback = buildIceConfig();
    iceConfigRef.current = fallback;
    return fallback;
  }, []);

  const applyGainForEntry = useCallback((entry: PeerEntry) => {
    if (!entry.gainNode) return;
    const isBlocked = blockedRef.current.includes(entry.playerId);
    const isLocallyMuted = Boolean(localMutedRef.current[entry.playerId]);
    const vol = clampVolume(peerVolumeRef.current[entry.playerId] ?? 1);
    const targetGain = deafenedRef.current || isBlocked || isLocallyMuted ? 0 : vol;
    entry.gainNode.gain.value = targetGain;
  }, []);

  // Re-apply GainNode levels whenever deafen / local mute / volume / block changes
  useEffect(() => {
    for (const entry of peersRef.current.values()) {
      applyGainForEntry(entry);
    }
  }, [deafened, localMutedByPlayerId, peerVolumeByPlayerId, blockedPlayerIds, applyGainForEntry]);

  const attachLocalAnalyser = useCallback(
    (stream: MediaStream) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      try {
        localSourceRef.current?.disconnect();
        localAnalyserRef.current?.disconnect();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.5;
        source.connect(analyser);
        localSourceRef.current = source;
        localAnalyserRef.current = analyser;
      } catch {
        // Ignore Web Audio attach errors on dummy tracks
      }
    },
    [ensureAudioContext],
  );

  const attachRemoteAudioGraph = useCallback(
    (entry: PeerEntry, stream: MediaStream) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      try {
        entry.sourceNode?.disconnect();
        entry.analyser?.disconnect();
        entry.gainNode?.disconnect();

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.5;

        const gainNode = ctx.createGain();
        source.connect(analyser);
        source.connect(gainNode);
        gainNode.connect(ctx.destination);

        entry.sourceNode = source;
        entry.analyser = analyser;
        entry.gainNode = gainNode;
        applyGainForEntry(entry);
      } catch {
        // Fallback to HTML <audio> element in PeerAudioManager
      }
    },
    [applyGainForEntry, ensureAudioContext],
  );

  const syncRemoteStreamsState = useCallback(() => {
    const next: RemoteAudioStream[] = [];
    for (const entry of peersRef.current.values()) {
      if (entry.remoteStream && !blockedRef.current.includes(entry.playerId)) {
        next.push({
          peerId: entry.peerId,
          playerId: entry.playerId,
          name: entry.name,
          stream: entry.remoteStream,
        });
      }
    }
    setRemoteStreams(next);
  }, []);

  const resolvePeerPlayerId = useCallback((peerId: string): string | undefined => {
    return (
      peersRef.current.get(peerId)?.playerId ??
      peerToPlayerRef.current.get(peerId) ??
      participantsRef.current.find((p) => p.peerId === peerId)?.playerId
    );
  }, []);

  const clearVadKeysForPlayer = useCallback((pid: string) => {
    setVadSpeakingByPlayerId((prev) => {
      if (!(pid in prev)) return prev;
      const copy = { ...prev };
      delete copy[pid];
      return copy;
    });
    setAudioLevelByPlayerId((prev) => {
      if (!(pid in prev)) return prev;
      const copy = { ...prev };
      delete copy[pid];
      return copy;
    });
  }, []);

  const cleanupPeer = useCallback(
    (peerId: string) => {
      const entry = peersRef.current.get(peerId);
      if (!entry) return;
      peersRef.current.delete(peerId);
      try {
        entry.sourceNode?.disconnect();
        entry.analyser?.disconnect();
        entry.gainNode?.disconnect();
      } catch {
        // ignore
      }
      try {
        entry.pc.onnegotiationneeded = null;
        entry.pc.onicecandidate = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.ontrack = null;
        entry.pc.close();
      } catch {
        // ignore
      }
      clearVadKeysForPlayer(entry.playerId);
      syncRemoteStreamsState();
    },
    [clearVadKeysForPlayer, syncRemoteStreamsState],
  );

  const cleanupAllPeers = useCallback(() => {
    for (const peerId of Array.from(peersRef.current.keys())) {
      cleanupPeer(peerId);
    }
    peerToPlayerRef.current.clear();
    updateParticipants([]);
    setRemoteStreams([]);
    setVadSpeakingByPlayerId({});
    setAudioLevelByPlayerId({});
  }, [cleanupPeer, updateParticipants]);

  const stopLocalMic = useCallback(() => {
    try {
      localSourceRef.current?.disconnect();
      localAnalyserRef.current?.disconnect();
    } catch {
      // ignore
    }
    localSourceRef.current = null;
    localAnalyserRef.current = null;
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    localLastSpeakingRef.current = false;
    setLocalSpeaking(false);
    setLocalAudioLevel(0);
  }, []);

  const acquireMicrophone = useCallback(async (): Promise<MediaStream | null> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicStatus('unavailable');
      setMicError('Microphone API unavailable in this browser');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: 24000,
        },
      });
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) t.stop();
      }
      localStreamRef.current = stream;
      for (const track of stream.getAudioTracks()) {
        track.enabled = !effectiveMutedRef.current;
      }
      attachLocalAnalyser(stream);
      setMicStatus('active');
      setMicError(null);
      return stream;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const message = err instanceof Error ? err.message : 'Microphone access denied';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicStatus('denied');
      } else {
        setMicStatus('unavailable');
      }
      setMicError(message);
      return null;
    }
  }, [attachLocalAnalyser]);

  const flushIceCandidates = useCallback(async (entry: PeerEntry) => {
    if (!entry.pc.remoteDescription || entry.pendingIceCandidates.length === 0) return;
    const queued = entry.pendingIceCandidates.splice(0, entry.pendingIceCandidates.length);
    for (const candidate of queued) {
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        if (!entry.ignoreOffer) {
          console.warn('[voice] failed flushing ICE candidate', err);
        }
      }
    }
  }, []);

  const ensurePeerConnection = useCallback(
    (peerId: string, participantMeta?: { playerId: string; name: string }): PeerEntry | null => {
      if (!isSupported) return null;
      const sock = socketRef.current;
      const mySocketId = sock?.id;
      if (!sock || !mySocketId || peerId === mySocketId) return null;

      const resolvedPlayerId = participantMeta?.playerId ?? resolvePeerPlayerId(peerId) ?? peerId;
      if (participantMeta?.playerId || resolvedPlayerId !== peerId) {
        peerToPlayerRef.current.set(peerId, resolvedPlayerId);
      }

      if (blockedRef.current.includes(resolvedPlayerId)) {
        cleanupPeer(peerId);
        return null;
      }

      const existing = peersRef.current.get(peerId);
      if (existing) {
        if (participantMeta) {
          const prevPlayerId = existing.playerId;
          const metaChanged =
            prevPlayerId !== participantMeta.playerId || existing.name !== participantMeta.name;
          existing.playerId = participantMeta.playerId;
          existing.name = participantMeta.name;
          if (prevPlayerId !== participantMeta.playerId) {
            clearVadKeysForPlayer(prevPlayerId);
          }
          if (metaChanged) {
            applyGainForEntry(existing);
            syncRemoteStreamsState();
          }
        }
        return existing;
      }

      const pc = new RTCPeerConnection(iceConfigRef.current);
      const polite = mySocketId < peerId;
      const entry: PeerEntry = {
        peerId,
        playerId: resolvedPlayerId,
        name: participantMeta?.name ?? 'Player',
        pc,
        polite,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingIceCandidates: [],
        remoteStream: null,
        sourceNode: null,
        analyser: null,
        gainNode: null,
        lastSpeaking: false,
        lastSpeakingAt: 0,
      };
      peersRef.current.set(peerId, entry);

      // Attach local audio track if we have mic access
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          tuneAudioSender(pc.addTrack(track, localStreamRef.current));
        }
      }

      pc.onnegotiationneeded = async () => {
        const currentRoom = activeRoomCodeRef.current;
        const activeSocket = socketRef.current;
        if (!currentRoom || !activeSocket || blockedRef.current.includes(entry.playerId)) return;
        try {
          entry.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription && !blockedRef.current.includes(entry.playerId)) {
            activeSocket.emit('voice:offer', {
              roomCode: currentRoom,
              targetPeerId: peerId,
              sdp: {
                type: pc.localDescription.type,
                sdp: optimizeOpusSdp(pc.localDescription.sdp),
              },
            });
          }
        } catch (err) {
          console.warn('[voice] onnegotiationneeded error', err);
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.onicecandidate = (event) => {
        const currentRoom = activeRoomCodeRef.current;
        const activeSocket = socketRef.current;
        if (!event.candidate || !currentRoom || !activeSocket) return;
        if (blockedRef.current.includes(entry.playerId)) return;
        activeSocket.emit('voice:ice-candidate', {
          roomCode: currentRoom,
          targetPeerId: peerId,
          candidate: {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
            usernameFragment: event.candidate.usernameFragment,
          },
        });
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          try {
            pc.restartIce();
          } catch (err) {
            console.warn('[voice] restartIce error', err);
          }
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      pc.ontrack = (event) => {
        if (blockedRef.current.includes(entry.playerId)) return;
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        entry.remoteStream = stream;
        attachRemoteAudioGraph(entry, stream);
        syncRemoteStreamsState();
      };

      return entry;
    },
    [
      applyGainForEntry,
      attachRemoteAudioGraph,
      cleanupPeer,
      clearVadKeysForPlayer,
      isSupported,
      resolvePeerPlayerId,
      syncRemoteStreamsState,
    ],
  );

  // Sync local audio track enabled state & emit mute/deafen changes (speaking edges handled by VAD rAF)
  useEffect(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !effectiveMuted;
      }
    }
    const speakingNow = effectiveMuted ? false : localLastSpeakingRef.current;
    if (effectiveMuted && localLastSpeakingRef.current) {
      localLastSpeakingRef.current = false;
      setLocalSpeaking(false);
      setLocalAudioLevel(0);
    }
    if (joined && socket?.connected && roomCode && enabled) {
      socket.emit('voice:mute-state', {
        roomCode,
        muted: effectiveMuted,
        deafened,
        speaking: speakingNow,
      });
    }
  }, [effectiveMuted, deafened, joined, socket, roomCode, enabled]);

  // Main voice room lifecycle: mic acquisition + ICE fetch + Socket.IO signaling
  useEffect(() => {
    if (!enabled || !roomCode || !socket || !playerId) {
      activeRoomCodeRef.current = null;
      setJoined(false);
      setMicStatus(enabled ? 'pending' : 'off');
      cleanupAllPeers();
      stopLocalMic();
      return;
    }

    let cancelled = false;
    activeRoomCodeRef.current = roomCode;
    let hasJoinedRoom = false;
    let micDone = false;

    const joinSignaling = () => {
      if (cancelled || !socket.connected || !socket.id || hasJoinedRoom) return;
      hasJoinedRoom = true;
      setJoined(true);
      socket.emit('voice:join', {
        roomCode,
        playerId,
        name: playerNameRef.current || 'Player',
      });
    };

    const startVoice = async () => {
      setMicStatus('pending');
      await Promise.all([acquireMicrophone(), fetchIceConfig()]);
      micDone = true;
      if (cancelled) {
        stopLocalMic();
        return;
      }
      if (socket.connected && socket.id) {
        if (!hasAuthIceRef.current && getAuthHeaders().Authorization) {
          await fetchIceConfig();
        }
        if (!cancelled && socket.connected && socket.id) {
          joinSignaling();
        }
      }
    };

    const handleConnect = () => {
      cleanupAllPeers();
      hasJoinedRoom = false;
      if (micDone) {
        void fetchIceConfig().then(() => {
          if (!cancelled && socket.connected && socket.id) {
            joinSignaling();
          }
        });
      }
    };

    const handleDisconnect = () => {
      hasJoinedRoom = false;
      setJoined(false);
      cleanupAllPeers();
    };

    const handleParticipants = (payload: {
      roomCode: string;
      participants: VoiceParticipant[];
    }) => {
      if (payload.roomCode !== roomCode) return;
      const myId = socket.id;
      const remotes = payload.participants.filter((p) => p.peerId !== myId);
      for (const p of remotes) {
        peerToPlayerRef.current.set(p.peerId, p.playerId);
      }
      updateParticipants(remotes);
      for (const p of remotes) {
        ensurePeerConnection(p.peerId, { playerId: p.playerId, name: p.name });
      }
    };

    const handlePeerJoined = (payload: {
      roomCode: string;
      participant: VoiceParticipant;
    }) => {
      if (payload.roomCode !== roomCode) return;
      const p = payload.participant;
      if (p.peerId === socket.id) return;
      peerToPlayerRef.current.set(p.peerId, p.playerId);
      updateParticipants((prev) => {
        const filtered = prev.filter((item) => item.peerId !== p.peerId);
        return [...filtered, p];
      });
      ensurePeerConnection(p.peerId, { playerId: p.playerId, name: p.name });
    };

    const handlePeerLeft = (payload: {
      roomCode: string;
      peerId: string;
      playerId: string;
    }) => {
      if (payload.roomCode !== roomCode) return;
      updateParticipants((prev) => prev.filter((p) => p.peerId !== payload.peerId));
      cleanupPeer(payload.peerId);
      peerToPlayerRef.current.delete(payload.peerId);
    };

    const isBlockedPeer = (fromPeerId: string): boolean => {
      const knownPlayerId = resolvePeerPlayerId(fromPeerId);
      if (knownPlayerId && blockedRef.current.includes(knownPlayerId)) {
        cleanupPeer(fromPeerId);
        return true;
      }
      return false;
    };

    const handleOffer = async (payload: {
      roomCode: string;
      fromPeerId: string;
      sdp: SdpPayload;
    }) => {
      if (payload.roomCode !== roomCode || isBlockedPeer(payload.fromPeerId)) return;
      const entry = ensurePeerConnection(payload.fromPeerId);
      if (!entry) return;
      const { pc } = entry;
      try {
        const readyForOffer =
          !entry.makingOffer &&
          (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
        const offerCollision = !readyForOffer;
        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) return;

        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: payload.sdp.type, sdp: optimizeOpusSdp(payload.sdp.sdp) }),
        );
        await flushIceCandidates(entry);
        await pc.setLocalDescription();
        if (pc.localDescription && !blockedRef.current.includes(entry.playerId)) {
          socket.emit('voice:answer', {
            roomCode,
            targetPeerId: payload.fromPeerId,
            sdp: {
              type: pc.localDescription.type,
              sdp: optimizeOpusSdp(pc.localDescription.sdp),
            },
          });
        }
      } catch (err) {
        console.warn('[voice] handleOffer failed', err);
      }
    };

    const handleAnswer = async (payload: {
      roomCode: string;
      fromPeerId: string;
      sdp: SdpPayload;
    }) => {
      if (payload.roomCode !== roomCode || isBlockedPeer(payload.fromPeerId)) return;
      const entry = peersRef.current.get(payload.fromPeerId);
      if (!entry) return;
      const { pc } = entry;
      if (pc.signalingState !== 'have-local-offer') return;
      entry.isSettingRemoteAnswerPending = true;
      try {
        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: payload.sdp.type, sdp: optimizeOpusSdp(payload.sdp.sdp) }),
        );
        await flushIceCandidates(entry);
      } catch (err) {
        console.warn('[voice] handleAnswer failed', err);
      } finally {
        entry.isSettingRemoteAnswerPending = false;
      }
    };

    const handleIceCandidate = async (payload: {
      roomCode: string;
      fromPeerId: string;
      candidate: IceCandidatePayload;
    }) => {
      if (payload.roomCode !== roomCode || isBlockedPeer(payload.fromPeerId)) return;
      const entry = ensurePeerConnection(payload.fromPeerId);
      if (!entry) return;
      if (!entry.pc.remoteDescription) {
        if (entry.pendingIceCandidates.length < MAX_PENDING_ICE_CANDIDATES) {
          entry.pendingIceCandidates.push(payload.candidate);
        }
        return;
      }
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch (err) {
        if (!entry.ignoreOffer) {
          console.warn('[voice] addIceCandidate failed', err);
        }
      }
    };

    const handleMuteState = (payload: {
      roomCode: string;
      peerId: string;
      playerId: string;
      muted: boolean;
      deafened: boolean;
      speaking: boolean;
    }) => {
      if (payload.roomCode !== roomCode) return;
      updateParticipants((prev) =>
        prev.map((p) =>
          p.peerId === payload.peerId
            ? {
                ...p,
                muted: payload.muted,
                deafened: payload.deafened,
                speaking: payload.speaking,
              }
            : p,
        ),
      );
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('voice:participants', handleParticipants);
    socket.on('voice:peer-joined', handlePeerJoined);
    socket.on('voice:peer-left', handlePeerLeft);
    socket.on('voice:offer', handleOffer);
    socket.on('voice:answer', handleAnswer);
    socket.on('voice:ice-candidate', handleIceCandidate);
    socket.on('voice:mute-state', handleMuteState);

    void startVoice();

    return () => {
      cancelled = true;
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('voice:participants', handleParticipants);
      socket.off('voice:peer-joined', handlePeerJoined);
      socket.off('voice:peer-left', handlePeerLeft);
      socket.off('voice:offer', handleOffer);
      socket.off('voice:answer', handleAnswer);
      socket.off('voice:ice-candidate', handleIceCandidate);
      socket.off('voice:mute-state', handleMuteState);

      if (hasJoinedRoom && socket.connected) {
        socket.emit('voice:leave', { roomCode });
      }
      activeRoomCodeRef.current = null;
      setJoined(false);
      cleanupAllPeers();
      stopLocalMic();
    };
  }, [
    enabled,
    roomCode,
    socket,
    playerId,
    acquireMicrophone,
    fetchIceConfig,
    cleanupAllPeers,
    cleanupPeer,
    ensurePeerConnection,
    flushIceCandidates,
    resolvePeerPlayerId,
    stopLocalMic,
    updateParticipants,
  ]);

  // Real-Time VAD rAF loop (~15fps)
  useEffect(() => {
    if (!enabled || !joined) return;
    let rafId = 0;
    let lastTick = 0;
    const buffer = new Uint8Array(256) as Uint8Array<ArrayBuffer>;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (now - lastTick < VAD_INTERVAL_MS) return;
      lastTick = now;

      // Local VAD
      if (localAnalyserRef.current && !effectiveMutedRef.current) {
        const rms = computeRms(localAnalyserRef.current, buffer);
        if (rms > VAD_RMS_THRESHOLD) {
          localLastSpeakingAtRef.current = now;
        }
        const speaking = rms > VAD_RMS_THRESHOLD || now - localLastSpeakingAtRef.current < VAD_HOLD_MS;
        const level = speaking ? Math.min(1, Math.max(0.12, (rms - 0.01) / 0.14)) : 0;

        if (speaking !== localLastSpeakingRef.current) {
          localLastSpeakingRef.current = speaking;
          setLocalSpeaking(speaking);
          if (activeRoomCodeRef.current && socketRef.current?.connected) {
            socketRef.current.emit('voice:mute-state', {
              roomCode: activeRoomCodeRef.current,
              muted: effectiveMutedRef.current,
              deafened: deafenedRef.current,
              speaking,
            });
          }
        }
        setLocalAudioLevel((prev) => (Math.abs(prev - level) > 0.05 || (level === 0 && prev !== 0) ? level : prev));
      } else if (localLastSpeakingRef.current) {
        localLastSpeakingRef.current = false;
        setLocalSpeaking(false);
        setLocalAudioLevel(0);
      }

      // Remote VAD
      let speakingChanged = false;
      let levelsChanged = false;
      const nextSpeaking: Record<string, boolean> = {};
      const nextLevels: Record<string, number> = {};

      for (const entry of peersRef.current.values()) {
        const isBlocked = blockedRef.current.includes(entry.playerId);
        const isLocMuted = Boolean(localMutedRef.current[entry.playerId]);
        if (!entry.analyser || deafenedRef.current || isBlocked || isLocMuted) {
          if (entry.lastSpeaking) {
            entry.lastSpeaking = false;
            speakingChanged = true;
          }
          nextSpeaking[entry.playerId] = false;
          nextLevels[entry.playerId] = 0;
          continue;
        }

        const rms = computeRms(entry.analyser, buffer);
        if (rms > VAD_RMS_THRESHOLD) {
          entry.lastSpeakingAt = now;
        }
        const speaking = rms > VAD_RMS_THRESHOLD || now - entry.lastSpeakingAt < VAD_HOLD_MS;
        const level = speaking ? Math.min(1, Math.max(0.12, (rms - 0.01) / 0.14)) : 0;
        if (speaking !== entry.lastSpeaking) {
          entry.lastSpeaking = speaking;
          speakingChanged = true;
        }
        nextSpeaking[entry.playerId] = speaking;
        nextLevels[entry.playerId] = level;
      }

      if (speakingChanged) {
        setVadSpeakingByPlayerId(nextSpeaking);
      }
      setAudioLevelByPlayerId((prev) => {
        for (const [k, v] of Object.entries(nextLevels)) {
          if (Math.abs((prev[k] ?? 0) - v) > 0.05 || (v === 0 && (prev[k] ?? 0) !== 0)) {
            levelsChanged = true;
            break;
          }
        }
        if (!levelsChanged && Object.keys(prev).length === Object.keys(nextLevels).length) {
          return prev;
        }
        return nextLevels;
      });
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [enabled, joined]);

  // Desktop Spacebar Push-to-Talk listener (guarded against open modals & interactive controls)
  useEffect(() => {
    if (!enabled || !pttEnabled) {
      setPttActive(false);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || shouldIgnorePttTarget(e.target)) return;
      e.preventDefault();
      setPttActive(true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      setPttActive(false);
    };

    const onBlur = () => setPttActive(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [enabled, pttEnabled]);

  const unlockAudio = useCallback(async () => {
    const ctx = ensureAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Wait for next user gesture
        }
      }
      setAudioContextRunning((ctx.state as AudioContextState) === 'running');
    }
    const audioEls = document.querySelectorAll<HTMLAudioElement>('audio[data-ludo-peer-audio="true"]');
    let stillBlocked = false;
    await Promise.all(
      Array.from(audioEls).map(async (el) => {
        try {
          await el.play();
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            stillBlocked = true;
          }
        }
      }),
    );
    needsAudioUnlockRef.current = stillBlocked;
    setNeedsAudioUnlock(stillBlocked);
  }, [ensureAudioContext]);

  // Auto-unlock Web Audio + <audio> elements on first user gesture; detach once unlocked
  useEffect(() => {
    if (!enabled) return;
    if (!needsAudioUnlock && audioCtxRef.current?.state === 'running') return;

    const detach = () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };

    const onFirstGesture = () => {
      if (!needsAudioUnlockRef.current && audioCtxRef.current?.state === 'running') {
        detach();
        return;
      }
      void unlockAudio().then(() => {
        if (!needsAudioUnlockRef.current && audioCtxRef.current?.state === 'running') {
          detach();
        }
      });
    };

    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    return detach;
  }, [enabled, unlockAudio, needsAudioUnlock, audioContextRunning]);

  const enableMic = useCallback(async (): Promise<boolean> => {
    const stream = await acquireMicrophone();
    if (!stream) return false;
    const audioTracks = stream.getAudioTracks();
    const track = audioTracks[0];
    if (!track) return false;

    for (const entry of peersRef.current.values()) {
      const { pc } = entry;
      const existingTransceiver = pc
        .getTransceivers()
        .find((t) => t.receiver.track?.kind === 'audio' && (!t.sender.track || t.sender.track.readyState === 'ended'));
      try {
        if (existingTransceiver) {
          existingTransceiver.direction = 'sendrecv';
          await existingTransceiver.sender.replaceTrack(track);
          tuneAudioSender(existingTransceiver.sender);
        } else {
          tuneAudioSender(pc.addTrack(track, stream));
        }
      } catch (err) {
        console.warn('[voice] attach track on enableMic failed', err);
      }
    }
    setManualMuted(false);
    return true;
  }, [acquireMicrophone]);

  const toggleMute = useCallback(() => {
    if (listenOnly) {
      void enableMic();
      return;
    }
    setManualMuted((prev) => !prev);
  }, [listenOnly, enableMic]);

  const toggleDeafen = useCallback(() => {
    setDeafened((prev) => !prev);
  }, []);

  const setPttEnabled = useCallback((next: boolean) => {
    setPttEnabledState(next);
    if (!next) setPttActive(false);
  }, []);

  const startPtt = useCallback(() => {
    if (pttEnabled) setPttActive(true);
  }, [pttEnabled]);

  const stopPtt = useCallback(() => {
    setPttActive(false);
  }, []);

  const notifyAutoplayBlocked = useCallback(() => {
    needsAudioUnlockRef.current = true;
    setNeedsAudioUnlock(true);
  }, []);

  const togglePeerLocalMute = useCallback((targetPlayerId: string) => {
    setLocalMutedByPlayerId((prev) => ({
      ...prev,
      [targetPlayerId]: !prev[targetPlayerId],
    }));
  }, []);

  const setPeerVolume = useCallback((targetPlayerId: string, volume: number) => {
    const clamped = clampVolume(volume);
    setPeerVolumeByPlayerId((prev) => ({
      ...prev,
      [targetPlayerId]: clamped,
    }));
  }, []);

  const blockPlayer = useCallback(
    (targetPlayerId: string) => {
      if (!blockedRef.current.includes(targetPlayerId)) {
        const next = [...blockedRef.current, targetPlayerId];
        blockedRef.current = next;
        writeBlockedPlayers(next);
        setBlockedPlayerIds(next);
      }
      for (const entry of Array.from(peersRef.current.values())) {
        if (entry.playerId === targetPlayerId) {
          cleanupPeer(entry.peerId);
        }
      }
    },
    [cleanupPeer],
  );

  const unblockPlayer = useCallback(
    (targetPlayerId: string) => {
      const next = blockedRef.current.filter((id) => id !== targetPlayerId);
      blockedRef.current = next;
      writeBlockedPlayers(next);
      setBlockedPlayerIds(next);

      if (!enabled || !activeRoomCodeRef.current || !socketRef.current?.connected) return;
      for (const p of participantsRef.current) {
        if (p.playerId !== targetPlayerId) continue;
        const entry = ensurePeerConnection(p.peerId, { playerId: p.playerId, name: p.name });
        if (entry && !localStreamRef.current && entry.pc.getTransceivers().length === 0) {
          try {
            entry.pc.addTransceiver('audio', { direction: 'recvonly' });
          } catch {
            // ignore
          }
        }
      }
    },
    [enabled, ensurePeerConnection],
  );

  const isPlayerBlocked = useCallback(
    (targetPlayerId: string) => blockedPlayerIds.includes(targetPlayerId),
    [blockedPlayerIds],
  );

  // Merge local + remote speaking / mute states keyed by playerId
  const speakingByPlayerId = useMemo(() => {
    if (!enabled) return {};
    const map: Record<string, boolean> = {};
    if (playerId) {
      map[playerId] = localSpeaking && !effectiveMuted;
    }
    for (const p of participants) {
      const isBlocked = blockedPlayerIds.includes(p.playerId);
      const isLocMuted = Boolean(localMutedByPlayerId[p.playerId]);
      if (deafened || isBlocked || isLocMuted) {
        map[p.playerId] = false;
      } else {
        map[p.playerId] = Boolean(vadSpeakingByPlayerId[p.playerId] || (p.speaking && !p.muted));
      }
    }
    return map;
  }, [
    enabled,
    playerId,
    localSpeaking,
    effectiveMuted,
    participants,
    blockedPlayerIds,
    localMutedByPlayerId,
    deafened,
    vadSpeakingByPlayerId,
  ]);

  const mergedAudioLevelByPlayerId = useMemo(() => {
    if (!enabled) return {};
    const map: Record<string, number> = { ...audioLevelByPlayerId };
    if (playerId) {
      map[playerId] = effectiveMuted ? 0 : localAudioLevel;
    }
    return map;
  }, [enabled, audioLevelByPlayerId, playerId, effectiveMuted, localAudioLevel]);

  const remoteMutedByPlayerId = useMemo(() => {
    if (!enabled) return {};
    const map: Record<string, boolean> = {};
    if (playerId) {
      map[playerId] = effectiveMuted;
    }
    for (const p of participants) {
      map[p.playerId] = p.muted;
    }
    return map;
  }, [enabled, playerId, effectiveMuted, participants]);

  return {
    isSupported,
    joined,
    listenOnly,
    micStatus,
    micError,
    muted: effectiveMuted,
    manualMuted,
    deafened,
    pttEnabled,
    pttActive,
    needsAudioUnlock,
    audioContextRunning,
    localSpeaking,
    localAudioLevel,
    participants,
    remoteStreams,
    speakingByPlayerId,
    audioLevelByPlayerId: mergedAudioLevelByPlayerId,
    remoteMutedByPlayerId,
    localMutedByPlayerId,
    peerVolumeByPlayerId,
    blockedPlayerIds,
    toggleMute,
    toggleDeafen,
    setPttEnabled,
    startPtt,
    stopPtt,
    enableMic,
    unlockAudio,
    notifyAutoplayBlocked,
    togglePeerLocalMute,
    setPeerVolume,
    blockPlayer,
    unblockPlayer,
    isPlayerBlocked,
  };
}
