import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyMove,
  applyRollDice,
  chooseBotMove,
  createGameState,
  getDistinctLegalMoves,
  getGlobalTile,
  hasSingleDistinctLegalMove,
  isSafeGlobalTile,
  PALETTE_LIST,
  passTurn,
  type BoardTheme,
  type ChatMessage,
  type ColorIndex,
  type GameMode,
  type GameState,
  type MatchRecord,
  type PlayerCount,
  type PlayerIdentityPayload,
  type QueueStatus,
  type RoomConfig,
  type RoomInvitePayload,
  type RoomState,
} from '@ludo/shared';
import { useSocket } from './useSocket';

export type MatchSource = 'online' | 'friends' | 'computer' | 'passnplay';

export type GameSoundEvent =
  | 'diceRoll'
  | 'rolledSix'
  | 'threeSixes'
  | 'capture'
  | 'safeStar'
  | 'homeReached'
  | 'winner'
  | 'turnAlert'
  | 'emojiPop'
  | 'quickUnlock';

export interface LocalComputerOptions {
  player: PlayerIdentityPayload;
  playerCount: PlayerCount;
  mode: GameMode;
  theme: BoardTheme;
  playerColor: ColorIndex;
  safePairs: boolean;
  quickWinCount: 1 | 2;
}

export interface PassNPlaySeatInput {
  name: string;
  color: ColorIndex;
  isBot: boolean;
  avatar: string;
}

export interface LocalPassNPlayOptions {
  mode: GameMode;
  theme: BoardTheme;
  safePairs: boolean;
  quickWinCount: 1 | 2;
  seats: PassNPlaySeatInput[];
}

export interface SavedPassNPlayInfo {
  savedAt: number;
  state: GameState;
}

const PASS_N_PLAY_SAVE_KEY = 'ludo_saved_passnplay';

function randomDie(): number {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    const max = Math.floor(0xffffffff / 6) * 6;
    let x = 0;
    do {
      window.crypto.getRandomValues(arr);
      x = arr[0];
    } while (x >= max);
    return (x % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

function isValidSavedGameState(s: unknown): s is GameState {
  if (!s || typeof s !== 'object') return false;
  const g = s as Partial<GameState>;
  if (
    typeof g.roomCode !== 'string' ||
    g.status !== 'playing' ||
    typeof g.trackLength !== 'number' ||
    typeof g.homeProgress !== 'number' ||
    typeof g.turnSeq !== 'number' ||
    !g.config ||
    typeof g.config !== 'object' ||
    typeof g.config.playerCount !== 'number' ||
    g.config.playerCount < 2 ||
    g.config.playerCount > 7 ||
    typeof g.config.mode !== 'string' ||
    typeof g.config.theme !== 'string' ||
    !Array.isArray(g.players) ||
    g.players.length !== g.config.playerCount ||
    typeof g.currentTurnIndex !== 'number' ||
    g.currentTurnIndex < 0 ||
    g.currentTurnIndex >= g.players.length ||
    typeof g.activeRollerIndex !== 'number' ||
    g.activeRollerIndex < 0 ||
    g.activeRollerIndex >= g.players.length ||
    !Array.isArray(g.legalMoves) ||
    !Array.isArray(g.finishOrder)
  ) {
    return false;
  }
  return g.players.every(
    (p) =>
      p &&
      typeof p === 'object' &&
      typeof p.id === 'string' &&
      typeof p.name === 'string' &&
      typeof p.color === 'number' &&
      Array.isArray(p.tokens),
  );
}

function readSavedPassNPlay(): SavedPassNPlayInfo | null {
  try {
    const raw = localStorage.getItem(PASS_N_PLAY_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPassNPlayInfo>;
    if (typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) && isValidSavedGameState(parsed.state)) {
      return { savedAt: parsed.savedAt, state: parsed.state };
    }
    localStorage.removeItem(PASS_N_PLAY_SAVE_KEY);
  } catch {
    // ignore invalid save
  }
  return null;
}

function buildLocalMatchRecord(state: GameState, startedAtMs: number): MatchRecord {
  const sorted = [...state.players].sort((a, b) => (a.finishRank ?? 99) - (b.finishRank ?? 99));
  return {
    id: `local-${Date.now()}`,
    roomCode: state.roomCode,
    mode: state.config.mode,
    playerCount: state.config.playerCount,
    players: sorted.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      rank: p.finishRank ?? state.players.length,
      isBot: p.isBot,
      teamId: p.teamId,
    })),
    winnerId: sorted[0]?.id ?? state.finishOrder[0] ?? '',
    entryFee: 0,
    prizePool: 0,
    durationSec: Math.max(1, Math.round((Date.now() - startedAtMs) / 1000)),
    finishedAt: Date.now(),
  };
}

export interface UseGameStateOptions {
  playerId: string;
  autoMovePreference: boolean;
  onSoundEvent?: (event: GameSoundEvent) => void;
}

export function useGameState({ playerId, autoMovePreference, onSoundEvent }: UseGameStateOptions) {
  const { socket, connected, activeSession, saveSession, clearSession } = useSocket();

  const [gameState, setGameState] = useState<GameState | null>(null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [matchSource, setMatchSource] = useState<MatchSource | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [matchRecord, setMatchRecord] = useState<MatchRecord | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingInvites, setPendingInvites] = useState<RoomInvitePayload[]>([]);
  const [savedPassNPlay, setSavedPassNPlay] = useState<SavedPassNPlayInfo | null>(() =>
    readSavedPassNPlay(),
  );

  const lastAutoSyncRef = useRef<string | null>(null);

  const localStartTimeRef = useRef<number>(Date.now());
  const lastLocalRollAtRef = useRef<number>(0);
  const lastSavedSeqRef = useRef<number>(-1);
  const localMsgSeqRef = useRef<number>(0);
  const localEpochRef = useRef<number>(0);
  const localTimerRef = useRef<number | null>(null);
  const wasConnectedRef = useRef<boolean>(false);
  const onSoundRef = useRef(onSoundEvent);
  onSoundRef.current = onSoundEvent;

  const isLocalMode = matchSource === 'computer' || matchSource === 'passnplay';
  const matchSourceRef = useRef(matchSource);
  matchSourceRef.current = matchSource;
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;
  const roomStateRef = useRef(roomState);
  roomStateRef.current = roomState;
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;
  const playerIdRef = useRef(playerId);
  playerIdRef.current = playerId;

  const showBanner = useCallback((msg: string) => {
    setBannerMessage(msg);
  }, []);

  const clearBanner = useCallback(() => setBannerMessage(null), []);
  const clearError = useCallback(() => setErrorMessage(null), []);

  const clearLocalTimer = useCallback(() => {
    localEpochRef.current += 1;
    if (localTimerRef.current !== null) {
      window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
    }
  }, []);

  const resetArenaState = useCallback(() => {
    setRoomState(null);
    setQueueStatus(null);
    setMatchRecord(null);
    setChatMessages([]);
  }, []);

  const playDiceOutcomeSfx = useCallback(
    (threeSixes: boolean, diceValue: number, skipNormalDiceSfx = false) => {
      if (threeSixes) {
        onSoundRef.current?.('threeSixes');
        showBanner('3 Sixes! Turn Skipped');
      } else if (diceValue === 6) {
        onSoundRef.current?.('rolledSix');
      } else if (!skipNormalDiceSfx) {
        onSoundRef.current?.('diceRoll');
      }
    },
    [showBanner],
  );

  // Auto-dismiss transient banner
  useEffect(() => {
    if (!bannerMessage) return;
    const timer = window.setTimeout(() => setBannerMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [bannerMessage]);

  const emitSoundForMove = useCallback((state: GameState, capturedCount: number, unlockedQuick: boolean, finishedToken: boolean, toProgress: number, moverArm: number) => {
    if (capturedCount > 0) {
      onSoundRef.current?.('capture');
    } else if (finishedToken) {
      onSoundRef.current?.('homeReached');
    } else {
      const g = getGlobalTile(moverArm, toProgress, state.trackLength);
      if (g !== null && isSafeGlobalTile(g)) {
        onSoundRef.current?.('safeStar');
      }
    }
    if (unlockedQuick) {
      onSoundRef.current?.('quickUnlock');
    }
  }, []);

  // Socket event subscriptions
  useEffect(() => {
    const onRoomState = (room: RoomState) => {
      setRoomState(room);
      if (room.status === 'waiting') {
        setMatchSource('friends');
      }
    };

    const onRoomError = (payload: { message: string }) => {
      setErrorMessage(payload.message);
    };

    const onRoomClosed = (payload: { roomCode: string; reason: string }) => {
      setRoomState(null);
      setGameState(null);
      setMatchSource(null);
      clearSession();
      setBannerMessage(payload.reason || 'Room closed');
    };

    const onQueueStatus = (status: QueueStatus) => {
      setQueueStatus(status);
      setMatchSource('online');
    };

    const onQueueMatched = (payload: {
      roomCode: string;
      gameState: GameState;
      sessionToken: string;
    }) => {
      setQueueStatus(null);
      setRoomState(null);
      setMatchRecord(null);
      setChatMessages([]);
      setMatchSource('online');
      setGameState(payload.gameState);
      saveSession({
        roomCode: payload.roomCode,
        sessionToken: payload.sessionToken,
        playerId: playerIdRef.current,
      });
      onSoundRef.current?.('turnAlert');
    };

    const onQueueError = (payload: { message: string }) => {
      setErrorMessage(payload.message);
      setQueueStatus(null);
      if (!gameStateRef.current) {
        setMatchSource(null);
      }
    };

    const onGameState = (state: GameState) => {
      if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') return;
      setGameState(state);
      if (!matchSourceRef.current) {
        setMatchSource(state.config.isPrivate ? 'friends' : 'online');
      }
      if (state.status === 'playing' && state.phase === 'rolling') {
        const roller = state.players[state.activeRollerIndex];
        if (roller?.id === playerIdRef.current) {
          onSoundRef.current?.('turnAlert');
        }
      }
    };

    const onDiceRolled = (payload: {
      roomCode: string;
      playerId: string;
      rollerId: string;
      diceValue: number;
      legalMoves: number[];
      threeSixesForfeited: boolean;
      state: GameState;
    }) => {
      if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') return;
      setGameState(payload.state);
      const recentLocalRoll =
        payload.rollerId === playerIdRef.current && Date.now() - lastLocalRollAtRef.current < 1500;
      playDiceOutcomeSfx(payload.threeSixesForfeited, payload.diceValue, recentLocalRoll);
    };

    const onTokenMoved = (payload: {
      roomCode: string;
      move: GameState['lastMove'];
      state: GameState;
    }) => {
      if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') return;
      setGameState(payload.state);
      if (payload.move) {
        const mover = payload.state.players.find((p) => p.id === payload.move!.playerId);
        emitSoundForMove(
          payload.state,
          payload.move.captured.length,
          payload.move.unlockedQuick,
          payload.move.finishedToken,
          payload.move.toProgress,
          mover?.armIndex ?? 0,
        );
        if (payload.move.unlockedQuick) {
          showBanner(`${mover?.name ?? 'Player'} unlocked Home Column!`);
        }
      }
    };

    const onTurnSkipped = (payload: {
      roomCode: string;
      playerId: string;
      reason: 'no-moves' | 'three-sixes' | 'timeout';
      state: GameState;
    }) => {
      if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') return;
      setGameState(payload.state);
      if (payload.reason === 'three-sixes') {
        showBanner('3 Sixes! Turn Skipped');
      } else if (payload.reason === 'timeout') {
        const p = payload.state.players.find((pl) => pl.id === payload.playerId);
        showBanner(`${p?.name ?? 'Player'} timed out!`);
      }
    };

    const onAfkWarning = (payload: {
      roomCode: string;
      playerId: string;
      afkLivesRemaining: number;
      convertedToBot: boolean;
      eliminatedRank?: number | null;
    }) => {
      const target = gameStateRef.current?.players.find((pl) => pl.id === payload.playerId);
      if (payload.eliminatedRank != null) {
        if (payload.playerId === playerIdRef.current) {
          showBanner(`3 timeouts — Finished #${payload.eliminatedRank}. Watching match until it ends.`);
        } else {
          showBanner(`${target?.name ?? 'Player'} out (#${payload.eliminatedRank})`);
        }
        return;
      }
      if (payload.playerId === playerIdRef.current) {
        showBanner(
          payload.convertedToBot
            ? '3 AFK strikes — seat converted to Bot'
            : `AFK Warning: ${payload.afkLivesRemaining} lives left`,
        );
      }
    };

    const onGameFinished = (payload: {
      roomCode: string;
      record: MatchRecord;
      state: GameState;
    }) => {
      if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') return;
      setGameState(payload.state);
      setMatchRecord(payload.record);
      clearSession();
      onSoundRef.current?.('winner');
    };

    const onGameError = (payload: { message: string }) => {
      setErrorMessage(payload.message);
    };

    const onChatMessage = (message: ChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-79), message]);
      if (message.kind === 'emoji') {
        onSoundRef.current?.('emojiPop');
      }
    };

    const onRoomInvited = (invite: RoomInvitePayload) => {
      setPendingInvites((prev) => [invite, ...prev.filter((i) => i.roomCode !== invite.roomCode)].slice(0, 3));
      onSoundRef.current?.('turnAlert');
    };

    socket.on('room:state', onRoomState);
    socket.on('room:error', onRoomError);
    socket.on('room:closed', onRoomClosed);
    socket.on('room:invited', onRoomInvited);
    socket.on('queue:status', onQueueStatus);
    socket.on('queue:matched', onQueueMatched);
    socket.on('queue:error', onQueueError);
    socket.on('game:state', onGameState);
    socket.on('game:dice-rolled', onDiceRolled);
    socket.on('game:token-moved', onTokenMoved);
    socket.on('game:turn-skipped', onTurnSkipped);
    socket.on('game:afk-warning', onAfkWarning);
    socket.on('game:finished', onGameFinished);
    socket.on('game:error', onGameError);
    socket.on('chat:message', onChatMessage);

    return () => {
      socket.off('room:state', onRoomState);
      socket.off('room:error', onRoomError);
      socket.off('room:closed', onRoomClosed);
      socket.off('room:invited', onRoomInvited);
      socket.off('queue:status', onQueueStatus);
      socket.off('queue:matched', onQueueMatched);
      socket.off('queue:error', onQueueError);
      socket.off('game:state', onGameState);
      socket.off('game:dice-rolled', onDiceRolled);
      socket.off('game:token-moved', onTokenMoved);
      socket.off('game:turn-skipped', onTurnSkipped);
      socket.off('game:afk-warning', onAfkWarning);
      socket.off('game:finished', onGameFinished);
      socket.off('game:error', onGameError);
      socket.off('chat:message', onChatMessage);
    };
  }, [socket, clearSession, saveSession, showBanner, emitSoundForMove, playDiceOutcomeSfx]);

  // Automatic session rejoin on initial/re-established connect (never re-fires on saveSession)
  useEffect(() => {
    const wasConnected = wasConnectedRef.current;
    wasConnectedRef.current = connected;
    if (!connected || wasConnected) return;
    const session = activeSessionRef.current;
    if (!session) return;
    if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') return;
    if (gameStateRef.current || roomStateRef.current) return;
    if (typeof window !== 'undefined' && window.location.search.includes('join=')) return;

    socket.emit(
      'game:reconnect',
      { roomCode: session.roomCode, sessionToken: session.sessionToken },
      (res) => {
        if (res.ok) {
          if (res.room) setRoomState(res.room);
          if (res.gameState) {
            setGameState(res.gameState);
            setMatchSource(res.gameState.config.isPrivate ? 'friends' : 'online');
          }
        } else {
          clearSession();
        }
      },
    );
  }, [connected, socket, clearSession]);

  // Helper to apply a local roll
  const performLocalRoll = useCallback(
    (state: GameState) => {
      const dice = randomDie();
      const res = applyRollDice(state, dice, Date.now());
      setGameState(res.state);
      playDiceOutcomeSfx(res.threeSixesForfeited, dice);
    },
    [playDiceOutcomeSfx],
  );

  // Helper to apply a local move
  const performLocalMove = useCallback(
    (state: GameState, tokenId: number) => {
      const mover = state.players[state.currentTurnIndex];
      const res = applyMove(state, tokenId, Date.now());
      setGameState(res.state);
      emitSoundForMove(
        res.state,
        res.move.captured.length,
        res.move.unlockedQuick,
        res.move.finishedToken,
        res.move.toProgress,
        mover?.armIndex ?? 0,
      );
      if (res.move.unlockedQuick) {
        showBanner(`${mover?.name ?? 'Player'} unlocked Home Column!`);
      }
      if (res.matchFinished) {
        setMatchRecord(buildLocalMatchRecord(res.state, localStartTimeRef.current));
        onSoundRef.current?.('winner');
        if (matchSourceRef.current === 'passnplay') {
          lastSavedSeqRef.current = -1;
          try {
            localStorage.removeItem(PASS_N_PLAY_SAVE_KEY);
          } catch {
            // ignore
          }
          setSavedPassNPlay(null);
        }
      }
    },
    [emitSoundForMove, showBanner],
  );

  // Local deterministic automation: Bot turns, 0 legal moves auto-skip, single distinct auto-move, Pass N Play auto-save
  useEffect(() => {
    if (!isLocalMode || !gameState) return;

    if (
      matchSource === 'passnplay' &&
      gameState.status === 'playing' &&
      gameState.turnSeq !== lastSavedSeqRef.current
    ) {
      lastSavedSeqRef.current = gameState.turnSeq;
      const savePayload: SavedPassNPlayInfo = { savedAt: Date.now(), state: gameState };
      try {
        localStorage.setItem(PASS_N_PLAY_SAVE_KEY, JSON.stringify(savePayload));
        setSavedPassNPlay(savePayload);
      } catch {
        // ignore storage errors
      }
    }

    if (gameState.status !== 'playing') return;

    const epoch = localEpochRef.current;
    const roller = gameState.players[gameState.activeRollerIndex];
    const mover = gameState.players[gameState.currentTurnIndex];

    const scheduleLocal = (delayMs: number, fn: () => void) => {
      if (localTimerRef.current !== null) {
        window.clearTimeout(localTimerRef.current);
      }
      localTimerRef.current = window.setTimeout(() => {
        localTimerRef.current = null;
        if (localEpochRef.current !== epoch || !gameStateRef.current) return;
        fn();
      }, delayMs);
      return () => {
        if (localTimerRef.current !== null) {
          window.clearTimeout(localTimerRef.current);
          localTimerRef.current = null;
        }
      };
    };

    if (gameState.phase === 'rolling' && roller?.isBot) {
      return scheduleLocal(550, () => {
        if (gameStateRef.current) performLocalRoll(gameStateRef.current);
      });
    }

    if (gameState.phase === 'moving') {
      if (gameState.legalMoves.length === 0) {
        return scheduleLocal(700, () => {
          if (gameStateRef.current) {
            setGameState(passTurn(gameStateRef.current, Date.now()));
          }
        });
      }

      if (mover?.isBot) {
        return scheduleLocal(620, () => {
          const cur = gameStateRef.current;
          if (!cur || cur.phase !== 'moving' || cur.legalMoves.length === 0) return;
          const chosen = chooseBotMove(cur);
          performLocalMove(cur, chosen);
        });
      }

      if (autoMovePreference && mover && !mover.isBot && hasSingleDistinctLegalMove(gameState)) {
        const singleToken = getDistinctLegalMoves(gameState)[0];
        if (singleToken !== undefined) {
          return scheduleLocal(320, () => {
            const cur = gameStateRef.current;
            if (!cur || cur.phase !== 'moving' || cur.legalMoves.length === 0) return;
            performLocalMove(cur, singleToken);
          });
        }
      }
    }
  }, [isLocalMode, matchSource, gameState, autoMovePreference, performLocalRoll, performLocalMove]);

  // Keep server player.autoMove aligned with local setting when networked match starts or preference changes
  useEffect(() => {
    if (isLocalMode || !gameState || gameState.status !== 'playing') return;
    const syncKey = `${gameState.roomCode}:${autoMovePreference}`;
    if (lastAutoSyncRef.current === syncKey) return;
    const me = gameState.players.find((p) => p.id === playerId);
    if (!me || me.isBot) return;
    lastAutoSyncRef.current = syncKey;
    if (me.autoMove !== autoMovePreference) {
      socket.emit('game:toggle-auto-move', { roomCode: gameState.roomCode, autoMove: autoMovePreference });
    }
  }, [isLocalMode, gameState, playerId, autoMovePreference, socket]);

  // Networked Room Actions
  const createRoom = useCallback(
    (player: PlayerIdentityPayload, config: Partial<RoomConfig>) =>
      new Promise<{ ok: boolean; error?: string; room?: RoomState }>((resolve) => {
        setErrorMessage(null);
        socket.emit('room:create', { player, config }, (res) => {
          if (res.ok) {
            setRoomState(res.room);
            setGameState(null);
            setMatchRecord(null);
            setChatMessages([]);
            setMatchSource('friends');
            saveSession({
              roomCode: res.room.code,
              sessionToken: res.sessionToken,
              playerId: player.id,
            });
            resolve({ ok: true, room: res.room });
          } else {
            setErrorMessage(res.error);
            resolve({ ok: false, error: res.error });
          }
        });
      }),
    [socket, saveSession],
  );

  const joinRoom = useCallback(
    (roomCode: string, player: PlayerIdentityPayload) =>
      new Promise<{ ok: boolean; error?: string; room?: RoomState; gameState?: GameState }>(
        (resolve) => {
          setErrorMessage(null);
          const cleanCode = roomCode.trim().toUpperCase();
          socket.emit('room:join', { roomCode: cleanCode, player }, (res) => {
            if (res.ok) {
              setRoomState(res.room);
              setChatMessages([]);
              setMatchRecord(null);
              setMatchSource('friends');
              if (res.gameState) {
                setGameState(res.gameState);
              } else {
                setGameState(null);
              }
              saveSession({
                roomCode: res.room.code,
                sessionToken: res.sessionToken,
                playerId: player.id,
              });
              resolve({ ok: true, room: res.room, gameState: res.gameState });
            } else {
              setErrorMessage(res.error);
              resolve({ ok: false, error: res.error });
            }
          });
        },
      ),
    [socket, saveSession],
  );

  const leaveRoom = useCallback(() => {
    const code = roomState?.code ?? gameState?.roomCode;
    if (code) {
      socket.emit('room:leave', { roomCode: code });
    }
    setRoomState(null);
    setGameState(null);
    setMatchSource(null);
    setChatMessages([]);
    clearSession();
  }, [roomState?.code, gameState?.roomCode, socket, clearSession]);

  const updateRoomConfig = useCallback(
    (config: Partial<RoomConfig>) => {
      if (!roomState) return;
      socket.emit('room:update-config', { roomCode: roomState.code, config });
    },
    [roomState, socket],
  );

  const chooseRoomColor = useCallback(
    (color: ColorIndex) => {
      if (!roomState) return;
      socket.emit('room:choose-color', { roomCode: roomState.code, color });
    },
    [roomState, socket],
  );

  const toggleRoomReady = useCallback(
    (ready?: boolean) => {
      if (!roomState) return;
      socket.emit('room:toggle-ready', { roomCode: roomState.code, ready });
    },
    [roomState, socket],
  );

  const kickRoomPlayer = useCallback(
    (targetPlayerId: string) => {
      if (!roomState) return;
      socket.emit('room:kick', { roomCode: roomState.code, targetPlayerId });
    },
    [roomState, socket],
  );

  const startRoomMatch = useCallback(
    () =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        if (!roomState) {
          resolve({ ok: false, error: 'No active room' });
          return;
        }
        socket.emit('room:start', { roomCode: roomState.code }, (res) => {
          if (res.ok) {
            setGameState(res.gameState);
            setMatchRecord(null);
            onSoundRef.current?.('turnAlert');
            resolve({ ok: true });
          } else {
            setErrorMessage(res.error);
            resolve({ ok: false, error: res.error });
          }
        });
      }),
    [roomState, socket],
  );

  // Matchmaking Queue Actions
  const joinQueue = useCallback(
    (player: PlayerIdentityPayload, mode: GameMode, playerCount: PlayerCount, entryFee: number) => {
      setErrorMessage(null);
      setMatchSource('online');
      setQueueStatus({
        mode,
        playerCount,
        entryFee,
        playersFound: 1,
        playersNeeded: playerCount,
        previews: [{ id: player.id, name: player.name, avatar: player.avatar }],
      });
      socket.emit('queue:join', { player, mode, playerCount, entryFee });
    },
    [socket],
  );

  const leaveQueue = useCallback(() => {
    socket.emit('queue:leave');
    setQueueStatus(null);
    if (!gameState) {
      setMatchSource(null);
    }
  }, [socket, gameState]);

  const demoFillBots = useCallback(() => {
    socket.emit('queue:demo-fill-bots');
  }, [socket]);

  // Local Computer & Pass N Play Starters
  const startLocalComputerMatch = useCallback(
    (opts: LocalComputerOptions) => {
      clearSession();
      const botPalette = PALETTE_LIST.filter((c) => c.index !== opts.playerColor);
      const botNames = ['King Arthur', 'Cleopatra', 'Maharaja', 'Athena', 'Caesar', 'Valkyrie'];
      const botAvatars = ['🤖', '👑', '🦁', '🐉', '🦅', '🦊'];

      const players = [
        {
          id: opts.player.id,
          name: opts.player.name,
          avatar: opts.player.avatar,
          country: opts.player.country,
          color: opts.playerColor,
          isBot: false,
          autoMove: autoMovePreference,
        },
      ];

      for (let i = 1; i < opts.playerCount; i++) {
        const c = botPalette[(i - 1) % botPalette.length]?.index ?? ((i % 7) as ColorIndex);
        players.push({
          id: `bot-${i}`,
          name: botNames[(i - 1) % botNames.length],
          avatar: botAvatars[(i - 1) % botAvatars.length],
          country: 'BOT',
          color: c,
          isBot: true,
          autoMove: false,
        });
      }

      const config: RoomConfig = {
        playerCount: opts.playerCount,
        mode: opts.mode,
        theme: opts.theme,
        entryFee: 0,
        prizePool: 0,
        safePairs: opts.safePairs,
        quickWinCount: opts.quickWinCount,
        fillBots: true,
        isPrivate: true,
      };

      clearLocalTimer();
      localStartTimeRef.current = Date.now();
      resetArenaState();
      setMatchSource('computer');
      setGameState(createGameState(`CPU-${Date.now().toString(36).slice(-4).toUpperCase()}`, config, players));
      onSoundRef.current?.('turnAlert');
    },
    [autoMovePreference, clearSession, clearLocalTimer, resetArenaState],
  );

  const startLocalPassNPlayMatch = useCallback(
    (opts: LocalPassNPlayOptions) => {
      clearLocalTimer();
      clearSession();
      lastSavedSeqRef.current = -1;
      const playerCount = opts.seats.length as PlayerCount;
      const config: RoomConfig = {
        playerCount,
        mode: opts.mode,
        theme: opts.theme,
        entryFee: 0,
        prizePool: 0,
        safePairs: opts.safePairs,
        quickWinCount: opts.quickWinCount,
        fillBots: opts.seats.some((s) => s.isBot),
        isPrivate: true,
      };

      const players = opts.seats.map((seat, idx) => ({
        id: seat.isBot ? `pnp-bot-${idx}` : `pnp-human-${idx}`,
        name: seat.name.trim() || `Player ${idx + 1}`,
        avatar: seat.avatar,
        country: seat.isBot ? 'BOT' : 'LOCAL',
        color: seat.color,
        isBot: seat.isBot,
        autoMove: autoMovePreference,
      }));

      localStartTimeRef.current = Date.now();
      resetArenaState();
      setMatchSource('passnplay');
      setGameState(createGameState(`PNP-${Date.now().toString(36).slice(-4).toUpperCase()}`, config, players));
      onSoundRef.current?.('turnAlert');
    },
    [autoMovePreference, clearSession, resetArenaState],
  );

  const savePassNPlayGame = useCallback(() => {
    if (matchSource !== 'passnplay' || !gameState) return false;
    try {
      const payload: SavedPassNPlayInfo = { savedAt: Date.now(), state: gameState };
      localStorage.setItem(PASS_N_PLAY_SAVE_KEY, JSON.stringify(payload));
      lastSavedSeqRef.current = gameState.turnSeq;
      setSavedPassNPlay(payload);
      showBanner('Pass N Play Game Saved!');
      return true;
    } catch {
      return false;
    }
  }, [matchSource, gameState, showBanner]);

  const loadSavedPassNPlayGame = useCallback(() => {
    const saved = readSavedPassNPlay();
    if (!saved) return false;
    clearLocalTimer();
    clearSession();
    lastSavedSeqRef.current = saved.state.turnSeq;
    localStartTimeRef.current = Date.now();
    resetArenaState();
    setMatchSource('passnplay');
    setGameState(saved.state);
    onSoundRef.current?.('turnAlert');
    return true;
  }, [clearSession, clearLocalTimer, resetArenaState]);

  const deleteSavedPassNPlayGame = useCallback(() => {
    lastSavedSeqRef.current = -1;
    try {
      localStorage.removeItem(PASS_N_PLAY_SAVE_KEY);
    } catch {
      // ignore
    }
    setSavedPassNPlay(null);
  }, []);

  // Unified In-Match Actions
  const rollDice = useCallback(() => {
    const cur = gameStateRef.current;
    if (!cur || cur.status !== 'playing' || cur.phase !== 'rolling') return;

    if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') {
      const roller = cur.players[cur.activeRollerIndex];
      if (!roller || roller.isBot) return;
      if (matchSourceRef.current === 'computer' && roller.id !== playerIdRef.current) return;
      performLocalRoll(cur);
      return;
    }

    lastLocalRollAtRef.current = Date.now();
    onSoundRef.current?.('diceRoll');
    socket.emit('game:roll-dice', { roomCode: cur.roomCode });
  }, [socket, performLocalRoll]);

  const moveToken = useCallback(
    (tokenId: number) => {
      const cur = gameStateRef.current;
      if (!cur || cur.status !== 'playing' || cur.phase !== 'moving') return;
      if (!cur.legalMoves.includes(tokenId)) return;

      if (matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay') {
        const mover = cur.players[cur.currentTurnIndex];
        if (!mover || mover.isBot) return;
        if (matchSourceRef.current === 'computer') {
          const roller = cur.players[cur.activeRollerIndex];
          const pid = playerIdRef.current;
          const authorized =
            mover.id === pid ||
            (roller?.id === pid && mover.teamId !== undefined && roller.teamId === mover.teamId);
          if (!authorized) return;
        }
        performLocalMove(cur, tokenId);
        return;
      }

      socket.emit('game:move-token', { roomCode: cur.roomCode, tokenId });
    },
    [socket, performLocalMove],
  );

  const toggleAutoMove = useCallback(
    (autoMove: boolean) => {
      const cur = gameStateRef.current;
      if (!cur) return;
      if (isLocalMode) {
        setGameState((prev) =>
          prev
            ? {
                ...prev,
                players: prev.players.map((p) => (p.isBot ? p : { ...p, autoMove })),
              }
            : prev,
        );
        return;
      }
      lastAutoSyncRef.current = `${cur.roomCode}:${autoMove}`;
      socket.emit('game:toggle-auto-move', { roomCode: cur.roomCode, autoMove });
    },
    [isLocalMode, socket],
  );

  const inviteFriendToRoom = useCallback(
    (roomCode: string, targetUserId: string) =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        socket.emit('room:invite', { roomCode, targetUserId }, (res) => {
          resolve(res.ok ? { ok: true } : { ok: false, error: res.error });
        });
      }),
    [socket],
  );

  const dismissInvite = useCallback((roomCode: string) => {
    const clean = roomCode.trim().toUpperCase();
    setPendingInvites((prev) => prev.filter((i) => i.roomCode !== clean));
  }, []);

  const resignOrLeaveMatch = useCallback(() => {
    clearLocalTimer();
    const cur = gameStateRef.current;
    const wasLocal =
      matchSourceRef.current === 'computer' || matchSourceRef.current === 'passnplay';
    gameStateRef.current = null;
    matchSourceRef.current = null;
    roomStateRef.current = null;
    if (cur && !wasLocal && cur.status === 'playing') {
      socket.emit('game:resign', { roomCode: cur.roomCode });
    }
    if (cur && !wasLocal) {
      socket.emit('room:leave', { roomCode: cur.roomCode });
    } else if (roomState) {
      socket.emit('room:leave', { roomCode: roomState.code });
    }
    setGameState(null);
    resetArenaState();
    setMatchSource(null);
    clearSession();
  }, [clearLocalTimer, roomState, socket, clearSession, resetArenaState]);

  const clearFinishedMatch = useCallback(() => {
    clearLocalTimer();
    gameStateRef.current = null;
    matchSourceRef.current = null;
    roomStateRef.current = null;
    setGameState(null);
    resetArenaState();
    setMatchSource(null);
    clearSession();
  }, [clearLocalTimer, clearSession, resetArenaState]);

  // Chat Actions
  const sendMessage = useCallback(
    (kind: ChatMessage['kind'], rawText: string) => {
      const cur = gameStateRef.current;
      const code = cur?.roomCode ?? roomState?.code;
      const text = kind === 'text' ? rawText.trim() : rawText;
      if (!code || !text) return;
      if (isLocalMode) {
        const sender = cur?.players[cur.currentTurnIndex];
        if (kind === 'emoji') onSoundRef.current?.('emojiPop');
        setChatMessages((prev) => [
          ...prev.slice(-79),
          {
            id: `local-${Date.now()}-${++localMsgSeqRef.current}`,
            roomCode: code,
            senderId: sender?.id ?? playerId,
            senderName: sender?.name ?? 'Player',
            senderColor: sender?.color ?? 0,
            text,
            kind,
            timestamp: Date.now(),
          },
        ]);
        return;
      }
      if (kind === 'text') socket.emit('chat:send', { roomCode: code, text });
      else if (kind === 'quick') socket.emit('chat:quick', { roomCode: code, text });
      else socket.emit('chat:emoji', { roomCode: code, emoji: text });
    },
    [roomState?.code, isLocalMode, playerId, socket],
  );

  const sendChat = useCallback((text: string) => sendMessage('text', text), [sendMessage]);
  const sendQuickChat = useCallback((text: string) => sendMessage('quick', text), [sendMessage]);
  const sendEmoji = useCallback((emoji: string) => sendMessage('emoji', emoji), [sendMessage]);

  return {
    socket,
    connected,
    gameState,
    roomState,
    queueStatus,
    matchSource,
    isLocalMode,
    myPlayerId:
      matchSource === 'passnplay' && gameState
        ? (gameState.phase === 'rolling'
            ? gameState.players[gameState.activeRollerIndex]?.id
            : gameState.players[gameState.currentTurnIndex]?.id) ?? playerId
        : playerId,
    chatMessages,
    matchRecord,
    bannerMessage,
    showBanner,
    clearBanner,
    errorMessage,
    clearError,
    pendingInvites,
    inviteFriendToRoom,
    dismissInvite,
    savedPassNPlay,
    createRoom,
    joinRoom,
    leaveRoom,
    updateRoomConfig,
    chooseRoomColor,
    toggleRoomReady,
    kickRoomPlayer,
    startRoomMatch,
    joinQueue,
    leaveQueue,
    demoFillBots,
    startLocalComputerMatch,
    startLocalPassNPlayMatch,
    savePassNPlayGame,
    loadSavedPassNPlayGame,
    deleteSavedPassNPlayGame,
    rollDice,
    moveToken,
    toggleAutoMove,
    resignOrLeaveMatch,
    clearFinishedMatch,
    sendChat,
    sendQuickChat,
    sendEmoji,
  };
}

export type UseGameStateResult = ReturnType<typeof useGameState>;
