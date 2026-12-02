import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LEAVE_PENALTY_COINS,
  PALETTE,
  type BoardTheme,
  type ChatMessage,
  type DiceSkin,
  type GameState,
  type MatchRecord,
  type Player,
  type PlayerCount,
} from '@ludo/shared';
import {
  BookOpen,
  Eye,
  LogOut,
  Music,
  Save,
  Settings,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MatchSource } from '../../hooks/useGameState';
import type { UseVoiceMeshReturn } from '../../hooks/useVoiceMesh';
import { getThemeConfig } from '../../themes/themes';
import { SVGBoard } from '../board/SVGBoard';
import { StrangerModals } from '../voice/StrangerModals';
import { VoiceControlBar } from '../voice/VoiceControlBar';
import type { ActiveBurst } from './EmojiBurst';
import { PlayerPod } from './PlayerPod';
import { PodiumModal } from './PodiumModal';
import { QuickChatDrawer } from './QuickChatDrawer';

export interface MatchScreenProps {
  gameState: GameState;
  matchSource: MatchSource;
  myPlayerId: string;
  chatMessages: ChatMessage[];
  matchRecord: MatchRecord | null;
  bannerMessage: string | null;
  errorMessage: string | null;
  theme: BoardTheme;
  diceSkin: DiceSkin;
  colorblindMode: boolean;
  soundEnabled: boolean;
  musicEnabled: boolean;
  autoMoveEnabled: boolean;
  friendIds: string[];
  voice: UseVoiceMeshReturn;
  voiceEnabled: boolean;
  onRollDice: () => void;
  onMoveToken: (tokenId: number) => void;
  onSendChat: (text: string) => void;
  onSendQuickChat: (text: string) => void;
  onSendEmoji: (emoji: string) => void;
  onSavePassNPlay?: () => void;
  onToggleSound: () => void;
  onToggleMusic: () => void;
  onToggleColorblind: () => void;
  onToggleAutoMove: (autoMove: boolean) => void;
  onOpenSettings?: () => void;
  onAddFriend?: (playerId: string) => void;
  onPlayAgain: () => void;
  onLeaveMatch: () => void;
  onTokenHop?: (stepIndex: number) => void;
  onUiClick?: () => void;
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return isDesktop;
}

function mobileBandCols(count: number): string {
  if (count <= 1) return 'grid-cols-1 max-w-[140px]';
  if (count === 2) return 'grid-cols-2 max-w-[270px]';
  if (count === 3) return 'grid-cols-3 max-w-full';
  return 'grid-cols-4 max-w-full';
}

/**
 * Partition active players around the board perimeter matching their exact SVG arm/yard wedges:
 * - Desktop: Left sidebar vs Right sidebar (top-to-bottom per side)
 * - Mobile: Top band vs Bottom band (left-to-right per band)
 */
function partitionPerimeterPlayers(
  players: Player[],
  playerCount: PlayerCount,
): {
  desktopLeft: Player[];
  desktopRight: Player[];
  mobileTop: Player[];
  mobileBottom: Player[];
} {
  const byArm = new Map<number, Player>();
  for (const p of players) {
    byArm.set(p.armIndex, p);
  }
  const pick = (arms: number[]): Player[] =>
    arms.map((arm) => byArm.get(arm)).filter((p): p is Player => Boolean(p));

  switch (playerCount) {
    case 2:
      return {
        desktopLeft: pick([0]),
        desktopRight: pick([2]),
        mobileTop: pick([0]),
        mobileBottom: pick([2]),
      };
    case 3:
      return {
        desktopLeft: pick([0]),
        desktopRight: pick([1, 2]),
        mobileTop: pick([0, 1]),
        mobileBottom: pick([2]),
      };
    case 4:
      return {
        desktopLeft: pick([0, 3]),
        desktopRight: pick([1, 2]),
        mobileTop: pick([0, 1]),
        mobileBottom: pick([3, 2]),
      };
    case 5:
      return {
        desktopLeft: pick([0, 4]),
        desktopRight: pick([1, 2, 3]),
        mobileTop: pick([0, 1]),
        mobileBottom: pick([4, 3, 2]),
      };
    case 6:
      return {
        desktopLeft: pick([0, 5, 4]),
        desktopRight: pick([1, 2, 3]),
        mobileTop: pick([0, 1, 2]),
        mobileBottom: pick([5, 4, 3]),
      };
    case 7:
      return {
        desktopLeft: pick([0, 6, 5]),
        desktopRight: pick([1, 2, 3, 4]),
        mobileTop: pick([0, 1, 2]),
        mobileBottom: pick([6, 5, 4, 3]),
      };
  }
}

export const MatchScreen: React.FC<MatchScreenProps> = ({
  gameState,
  matchSource,
  myPlayerId,
  chatMessages,
  matchRecord,
  bannerMessage,
  errorMessage,
  theme,
  diceSkin,
  colorblindMode,
  soundEnabled,
  musicEnabled,
  autoMoveEnabled,
  friendIds,
  voice,
  voiceEnabled,
  onRollDice,
  onMoveToken,
  onSendChat,
  onSendQuickChat,
  onSendEmoji,
  onSavePassNPlay,
  onToggleSound,
  onToggleMusic,
  onToggleColorblind,
  onToggleAutoMove,
  onOpenSettings,
  onAddFriend,
  onPlayAgain,
  onLeaveMatch,
  onTokenHop,
  onUiClick,
}) => {
  const isDesktop = useIsDesktop();
  const themeConfig = getThemeConfig(theme ?? gameState.config.theme);

  const [awaitingRollSeq, setAwaitingRollSeq] = useState<number | null>(null);
  const [selectedStrangerId, setSelectedStrangerId] = useState<string | null>(null);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showQuickSettings, setShowQuickSettings] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [activeBursts, setActiveBursts] = useState<ActiveBurst[]>([]);
  const [derivedToast, setDerivedToast] = useState<string | null>(null);

  const seenChatIdsRef = useRef<Set<string>>(new Set());
  const burstTimersRef = useRef<Set<number>>(new Set());
  const lastTurnToastSeqRef = useRef<number>(-1);

  const selectedStranger = useMemo(
    () => (selectedStrangerId ? gameState.players.find((p) => p.id === selectedStrangerId) ?? null : null),
    [selectedStrangerId, gameState.players],
  );

  useEffect(() => {
    const timers = burstTimersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  // Clear awaiting roll spin when server/local turnSeq advances or phase leaves 'rolling'
  useEffect(() => {
    if (gameState.phase !== 'rolling' || awaitingRollSeq !== gameState.turnSeq) {
      setAwaitingRollSeq(null);
    }
  }, [gameState.phase, gameState.turnSeq, awaitingRollSeq]);

  useEffect(() => {
    setShowExitConfirm(false);
  }, [gameState.roomCode]);

  // Remove any active bursts from newly blocked players immediately
  useEffect(() => {
    if (voice.blockedPlayerIds.length === 0) return;
    const blockedSet = new Set(voice.blockedPlayerIds);
    setActiveBursts((prev) => prev.filter((b) => !blockedSet.has(b.senderId)));
  }, [voice.blockedPlayerIds]);

  // Spawn floating Emoji / Speech bubbles over sender's PlayerPod
  useEffect(() => {
    const blockedSet = new Set(voice.blockedPlayerIds);
    const newlyAdded: ActiveBurst[] = [];
    for (const msg of chatMessages) {
      if (seenChatIdsRef.current.has(msg.id)) continue;
      seenChatIdsRef.current.add(msg.id);
      if (blockedSet.has(msg.senderId)) continue;
      newlyAdded.push({
        id: msg.id,
        senderId: msg.senderId,
        kind: msg.kind,
        content: msg.text,
        timestamp: msg.timestamp,
      });
    }
    if (newlyAdded.length === 0) return;

    setActiveBursts((prev) => [...prev.slice(-12), ...newlyAdded]);
    const expiredIds = new Set(newlyAdded.map((b) => b.id));
    const timer = window.setTimeout(() => {
      burstTimersRef.current.delete(timer);
      setActiveBursts((prev) => prev.filter((b) => !expiredIds.has(b.id)));
    }, 2400);
    burstTimersRef.current.add(timer);
  }, [chatMessages, voice.blockedPlayerIds]);

  // Derived toasts for 3-sixes forfeit & Quick mode capture unlock
  useEffect(() => {
    if (!gameState.lastMove || lastTurnToastSeqRef.current === gameState.turnSeq) return;
    lastTurnToastSeqRef.current = gameState.turnSeq;
    if (gameState.lastMove.threeSixesForfeited) {
      setDerivedToast('🎲 6-6-6! 3 Sixes — Turn Skipped');
    } else if (gameState.lastMove.unlockedQuick) {
      const moverPlayer = gameState.players.find((p) => p.id === gameState.lastMove?.playerId);
      setDerivedToast(`${moverPlayer?.name ?? 'Player'} unlocked Home Column!`);
    }
  }, [gameState.lastMove, gameState.turnSeq, gameState.players]);

  useEffect(() => {
    if (!derivedToast) return;
    const t = window.setTimeout(() => setDerivedToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [derivedToast]);

  const isLocalOffline = matchSource === 'computer' || matchSource === 'passnplay';
  const activeToast = errorMessage ?? bannerMessage ?? derivedToast;

  const roller = gameState.players[gameState.activeRollerIndex];
  const mover = gameState.players[gameState.currentTurnIndex];

  const canRollForPlayer = (p: Player): boolean => {
    if (gameState.status !== 'playing' || gameState.phase !== 'rolling') return false;
    if (p.seatIndex !== gameState.activeRollerIndex || p.isBot) return false;
    if (matchSource === 'passnplay') return true;
    return p.id === myPlayerId;
  };

  const handleTriggerRoll = () => {
    onUiClick?.();
    if (!isLocalOffline) {
      setAwaitingRollSeq(gameState.turnSeq);
    }
    onRollDice();
  };

  const { desktopLeft, desktopRight, mobileTop, mobileBottom } = useMemo(
    () => partitionPerimeterPlayers(gameState.players, gameState.config.playerCount),
    [gameState.players, gameState.config.playerCount],
  );

  const renderPod = (
    player: Player,
    opts: {
      layout: 'desktop' | 'mobile';
      compactCount?: number;
      burstPosition?: 'above' | 'below';
      pointerPosition?: 'top' | 'bottom' | 'left' | 'right';
    },
  ) => {
    const isLocalPlayer =
      matchSource === 'passnplay' ? !player.isBot : player.id === myPlayerId;
    return (
      <PlayerPod
        key={player.id}
        player={player}
        gameState={gameState}
        isLocalPlayer={isLocalPlayer}
        canRoll={canRollForPlayer(player)}
        isWaitingRoll={awaitingRollSeq === gameState.turnSeq}
        diceSkin={diceSkin}
        layout={opts.layout}
        compactCount={opts.compactCount}
        burstPosition={opts.burstPosition}
        pointerPosition={opts.pointerPosition}
        speaking={voiceEnabled && Boolean(voice.speakingByPlayerId[player.id])}
        audioLevel={voiceEnabled ? (voice.audioLevelByPlayerId[player.id] ?? 0) : 0}
        isRemoteMuted={voiceEnabled && Boolean(voice.remoteMutedByPlayerId[player.id])}
        isLocallyMuted={voiceEnabled && Boolean(voice.localMutedByPlayerId[player.id])}
        isBlocked={voiceEnabled && voice.blockedPlayerIds.includes(player.id)}
        bursts={activeBursts.filter((b) => b.senderId === player.id)}
        onRollDice={handleTriggerRoll}
        onSelectPlayer={(pl) => {
          onUiClick?.();
          setSelectedStrangerId(pl.id);
        }}
      />
    );
  };

  const turnStatusLabel = useMemo(() => {
    if (gameState.status === 'finished') return 'Match Complete!';
    if (!roller || !mover) return '';
    const isTeamAssist = roller.id !== mover.id;
    if (gameState.phase === 'rolling') {
      return isTeamAssist
        ? `${roller.name} rolls for ${mover.name}`
        : `${roller.name}'s turn to roll`;
    }
    if (gameState.phase === 'moving') {
      return `${mover.name} rolled ${gameState.diceValue ?? ''} — pick a token`;
    }
    return `${mover.name}'s turn`;
  }, [gameState.status, gameState.phase, gameState.diceValue, roller, mover]);

  return (
    <div
      data-testid="match-screen"
      className="relative h-[100dvh] w-full overflow-clip flex flex-col justify-between text-white select-none"
      style={{ background: themeConfig.backdropCss }}
    >
      <div className="pointer-events-none absolute inset-0 overflow-clip" aria-hidden="true">
        <div className="royal-sunburst" />
        <div className="royal-crown-watermark" />
      </div>

      {/* Top HUD Bar */}
      <header className="relative z-30 shrink-0 flex items-center justify-between gap-1.5 px-2 sm:px-4 py-1.5 sm:py-2 bg-[#04102C]/92 md:bg-[#04102C]/65 md:backdrop-blur-md border-b border-amber-400/25">
        {/* Top-Left: Exit / Settings / Rules / Save */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            aria-label="Exit match"
            title="Exit Match"
            onClick={() => {
              onUiClick?.();
              if (gameState.status === 'finished') {
                onLeaveMatch();
              } else {
                setShowExitConfirm(true);
              }
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-rose-600/85 hover:bg-rose-500 border border-rose-300/60 px-2.5 py-1.5 text-xs font-extrabold text-white shadow transition active:translate-y-0.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>

          <button
            type="button"
            aria-label="Match settings"
            title="Settings"
            onClick={() => {
              onUiClick?.();
              if (onOpenSettings) {
                onOpenSettings();
              } else {
                setShowQuickSettings(true);
              }
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-[#10327D]/90 hover:bg-[#1947AD] border border-amber-300/40 px-2.5 py-1.5 text-xs font-extrabold text-amber-100 shadow transition active:translate-y-0.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          <button
            type="button"
            aria-label="Match rules"
            title="Rules"
            onClick={() => {
              onUiClick?.();
              setShowRulesModal(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-[#10327D]/90 hover:bg-[#1947AD] border border-amber-300/40 px-2.5 py-1.5 text-xs font-extrabold text-amber-100 shadow transition active:translate-y-0.5 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Rules</span>
          </button>

          {matchSource === 'passnplay' && onSavePassNPlay && (
            <button
              type="button"
              aria-label="Save Pass N Play match"
              title="Save Game"
              onClick={() => {
                onUiClick?.();
                onSavePassNPlay();
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-300/60 px-2.5 py-1.5 text-xs font-extrabold text-white shadow transition active:translate-y-0.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Save</span>
            </button>
          )}

          <div className="hidden lg:flex items-center gap-1.5 ml-2 rounded-xl bg-slate-950/55 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-amber-200">
            <span className="uppercase tracking-wider">{gameState.config.mode}</span>
            <span className="opacity-40">•</span>
            <span>{gameState.config.playerCount}P</span>
            {!isLocalOffline && (
              <>
                <span className="opacity-40">•</span>
                <span className="font-mono text-amber-300">{gameState.roomCode}</span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right: Voice Bar (online/friends) OR Offline Quick Audio Controls */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {voiceEnabled ? (
            <VoiceControlBar
              voice={voice}
              compact={!isDesktop}
              onUiClick={onUiClick}
            />
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={soundEnabled ? 'Mute SFX' : 'Enable SFX'}
                onClick={() => {
                  onUiClick?.();
                  onToggleSound();
                }}
                className={`rounded-xl p-1.5 border text-xs transition active:translate-y-0.5 cursor-pointer ${
                  soundEnabled
                    ? 'bg-emerald-600/80 border-emerald-300/60 text-white'
                    : 'bg-slate-800/80 border-white/20 text-slate-300'
                }`}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                aria-label={musicEnabled ? 'Mute Music' : 'Enable Music'}
                onClick={() => {
                  onUiClick?.();
                  onToggleMusic();
                }}
                className={`rounded-xl p-1.5 border text-xs transition active:translate-y-0.5 cursor-pointer ${
                  musicEnabled
                    ? 'bg-amber-500/85 border-amber-200 text-slate-950'
                    : 'bg-slate-800/80 border-white/20 text-slate-300'
                }`}
              >
                <Music className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Transient Royal Banner / Toast */}
      <AnimatePresence>
        {activeToast && (
          <motion.div
            key={activeToast}
            initial={{ opacity: 0, y: -16, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.95 }}
            className={`pointer-events-none fixed top-14 left-1/2 -translate-x-1/2 z-40 rounded-full px-4 py-1.5 text-xs sm:text-sm font-black shadow-[0_8px_24px_rgba(0,0,0,0.6)] border-2 whitespace-nowrap ${
              errorMessage
                ? 'bg-rose-600/95 border-rose-200 text-white'
                : 'bg-gradient-to-b from-[#FFF3A1] to-[#FFD000] border-amber-100 text-slate-950'
            }`}
          >
            {activeToast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Arena: Single shared <SVGBoard /> kept mounted across 768px breakpoint */}
      <main className="relative z-10 flex-1 min-h-0 w-full flex flex-col md:flex-row items-center justify-between md:justify-center gap-1 md:gap-3 lg:gap-5 px-1.5 md:px-3 lg:px-6 py-1 md:py-2 overflow-clip">
        {isDesktop ? (
          <aside className="w-[212px] lg:w-[236px] shrink-0 h-full flex flex-col justify-around py-2 gap-2.5">
            {desktopLeft.map((p, idx) =>
              renderPod(p, {
                layout: 'desktop',
                burstPosition: idx === 0 ? 'below' : 'above',
                pointerPosition: 'top',
              }),
            )}
          </aside>
        ) : (
          <div className={`w-full mx-auto grid ${mobileBandCols(mobileTop.length)} gap-1 shrink-0`}>
            {mobileTop.map((p) =>
              renderPod(p, {
                layout: 'mobile',
                compactCount: mobileTop.length,
                burstPosition: 'below',
                pointerPosition: 'top',
              }),
            )}
          </div>
        )}

        <section className="w-full md:w-auto flex-1 min-w-0 min-h-0 md:h-full flex items-center justify-center py-0.5 md:p-1">
          <SVGBoard
            gameState={gameState}
            theme={theme}
            colorblindMode={colorblindMode}
            localPlayerId={matchSource === 'passnplay' ? null : myPlayerId}
            onSelectToken={onMoveToken}
            onTokenHop={onTokenHop}
            muteBoardSfx={!soundEnabled}
          />
        </section>

        {isDesktop ? (
          <aside className="w-[212px] lg:w-[236px] shrink-0 h-full flex flex-col justify-around py-2 gap-2.5">
            {desktopRight.map((p, idx) =>
              renderPod(p, {
                layout: 'desktop',
                burstPosition: idx === 0 ? 'below' : 'above',
                pointerPosition: 'top',
              }),
            )}
          </aside>
        ) : (
          <div className={`w-full mx-auto grid ${mobileBandCols(mobileBottom.length)} gap-1 shrink-0`}>
            {mobileBottom.map((p) =>
              renderPod(p, {
                layout: 'mobile',
                compactCount: mobileBottom.length,
                burstPosition: 'above',
                pointerPosition: 'top',
              }),
            )}
          </div>
        )}
      </main>

      {/* Bottom HUD Footer: Turn Status Pill + QuickChatDrawer */}
      <footer className="relative z-30 shrink-0 flex items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2 bg-[#04102C]/92 md:bg-[#04102C]/65 md:backdrop-blur-md border-t border-amber-400/25">
        <div className="flex items-center gap-2 min-w-0">
          {roller && (
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-white/80 shadow"
              style={{ backgroundColor: PALETTE[roller.color].primary }}
            />
          )}
          <span className="text-xs sm:text-sm font-extrabold text-amber-100 truncate">
            {turnStatusLabel}
          </span>
          {gameState.config.mode === 'quick' && mover && (
            <span
              className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black border ${
                mover.hasCaptured
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-amber-500/20 border-amber-400/60 text-amber-200'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              {mover.hasCaptured ? 'Home Unlocked' : 'Capture 1 token to unlock Home'}
            </span>
          )}
        </div>

        <QuickChatDrawer
          messages={chatMessages}
          blockedPlayerIds={voice.blockedPlayerIds}
          disabled={isLocalOffline && gameState.status !== 'playing'}
          onSendText={onSendChat}
          onSendQuick={onSendQuickChat}
          onSendEmoji={onSendEmoji}
          onUiClick={onUiClick}
        />
      </footer>

      {/* Stranger / Player Inspection Popover */}
      <StrangerModals
        player={selectedStranger}
        isLocalPlayer={
          selectedStranger
            ? matchSource === 'passnplay'
              ? !selectedStranger.isBot
              : selectedStranger.id === myPlayerId
            : false
        }
        isFriend={selectedStranger ? friendIds.includes(selectedStranger.id) : false}
        isVoiceEnabled={voiceEnabled}
        isLocallyMuted={
          selectedStranger ? Boolean(voice.localMutedByPlayerId[selectedStranger.id]) : false
        }
        isRemoteMuted={
          selectedStranger ? Boolean(voice.remoteMutedByPlayerId[selectedStranger.id]) : false
        }
        isBlocked={
          selectedStranger ? voice.isPlayerBlocked(selectedStranger.id) : false
        }
        volume={
          selectedStranger ? (voice.peerVolumeByPlayerId[selectedStranger.id] ?? 1) : 1
        }
        onClose={() => setSelectedStrangerId(null)}
        onToggleMute={voice.togglePeerLocalMute}
        onChangeVolume={voice.setPeerVolume}
        onAddFriend={onAddFriend}
        onToggleBlock={(pid) => {
          if (voice.isPlayerBlocked(pid)) {
            voice.unblockPlayer(pid);
          } else {
            voice.blockPlayer(pid);
          }
        }}
      />

      {/* In-Match Settings Modal */}
      {showQuickSettings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setShowQuickSettings(false)}
          role="dialog"
          aria-modal="true"
          aria-label="In-match settings"
        >
          <div
            className="w-full max-w-sm rounded-3xl royal-panel p-5 text-white space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <h3 className="font-heading text-lg font-extrabold text-amber-300">
                Match Settings
              </h3>
              <button
                type="button"
                aria-label="Close settings"
                onClick={() => setShowQuickSettings(false)}
                className="rounded-xl p-1.5 bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-sm">
              <label className="flex items-center justify-between rounded-xl bg-slate-950/45 px-3 py-2.5 cursor-pointer">
                <span className="font-bold">Sound Effects</span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={onToggleSound}
                  className="w-4 h-4 accent-amber-400"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl bg-slate-950/45 px-3 py-2.5 cursor-pointer">
                <span className="font-bold">Royal Music</span>
                <input
                  type="checkbox"
                  checked={musicEnabled}
                  onChange={onToggleMusic}
                  className="w-4 h-4 accent-amber-400"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl bg-slate-950/45 px-3 py-2.5 cursor-pointer">
                <span className="font-bold">Auto-Move Single Choice</span>
                <input
                  type="checkbox"
                  checked={autoMoveEnabled}
                  onChange={(e) => onToggleAutoMove(e.target.checked)}
                  className="w-4 h-4 accent-amber-400"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl bg-slate-950/45 px-3 py-2.5 cursor-pointer">
                <span className="font-bold flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-amber-300" />
                  Colorblind Symbols
                </span>
                <input
                  type="checkbox"
                  checked={colorblindMode}
                  onChange={onToggleColorblind}
                  className="w-4 h-4 accent-amber-400"
                />
              </label>

              {voiceEnabled && !voice.listenOnly && (
                <label className="flex items-center justify-between rounded-xl bg-slate-950/45 px-3 py-2.5 cursor-pointer">
                  <span className="font-bold">Push-to-Talk (Space)</span>
                  <input
                    type="checkbox"
                    checked={voice.pttEnabled}
                    onChange={(e) => voice.setPttEnabled(e.target.checked)}
                    className="w-4 h-4 accent-amber-400"
                  />
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rules Modal */}
      {showRulesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setShowRulesModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Ludo rules"
        >
          <div
            className="w-full max-w-md rounded-3xl royal-panel p-5 text-white space-y-3 max-h-[85dvh] overflow-y-auto royal-scroll"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <h3 className="font-heading text-lg font-extrabold text-amber-300">
                Ludo King Rules ({gameState.config.mode.toUpperCase()})
              </h3>
              <button
                type="button"
                aria-label="Close rules"
                onClick={() => setShowRulesModal(false)}
                className="rounded-xl p-1.5 bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ul className="space-y-2 text-xs sm:text-sm text-slate-100 leading-relaxed">
              <li>
                <strong className="text-amber-300">Leaving Yard:</strong> Roll a{' '}
                <strong>6</strong> to move a pawn out onto your colored Start square.
              </li>
              <li>
                <strong className="text-amber-300">Bonus Rolls:</strong> Rolling a{' '}
                <strong>6</strong>, capturing an opponent pawn, or reaching Home grants
                an extra roll.
              </li>
              <li>
                <strong className="text-amber-300">3 Sixes Penalty:</strong> Rolling
                three consecutive 6s forfeits your roll and passes the turn.
              </li>
              <li>
                <strong className="text-amber-300">Safe Squares:</strong> Colored Start
                squares and Star tiles protect all pawns from capture.
              </li>
              {gameState.config.mode === 'quick' && (
                <li>
                  <strong className="text-emerald-300">Quick Mode:</strong> Starts with 1
                  pawn on your Start tile. Capture at least 1 opponent pawn to unlock your
                  Home Column! First to {gameState.config.quickWinCount} pawn(s) wins.
                </li>
              )}
              {gameState.config.mode === 'rush' && (
                <li>
                  <strong className="text-orange-300">Rush Mode:</strong> Fast 12-second
                  turn clock!
                </li>
              )}
              {gameState.config.mode === 'teamup' && (
                <li>
                  <strong className="text-sky-300">Team-Up Mode:</strong> Opposite players
                  form teams. Teammates never capture each other, and finished teammates
                  roll for their partner!
                </li>
              )}
              {gameState.config.safePairs && (
                <li>
                  <strong className="text-amber-300">Safe-Pairs Active:</strong> 2+
                  same-color pawns on a non-safe tile form a blockade opponents cannot pass.
                </li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal */}
      {showExitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
          onClick={() => setShowExitConfirm(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm exit match"
        >
          <div
            className="w-full max-w-xs rounded-3xl royal-panel p-5 text-white space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-heading text-lg font-extrabold text-amber-300">
              Leave Match?
            </h3>
            <p className="text-xs text-slate-200">
              {matchSource === 'passnplay'
                ? `Leaving an active match deducts ${LEAVE_PENALTY_COINS} coins. Save progress or leave now.`
                : `Leaving an active match deducts ${LEAVE_PENALTY_COINS} coins and forfeits your seat.`}
            </p>
            <div className="flex flex-col gap-2">
              {matchSource === 'passnplay' && onSavePassNPlay && (
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onSavePassNPlay();
                    setShowExitConfirm(false);
                    onLeaveMatch();
                  }}
                  className="btn-3d btn-3d-emerald rounded-xl py-2.5 text-sm font-black cursor-pointer"
                >
                  Save &amp; Exit
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setShowExitConfirm(false);
                  onLeaveMatch();
                }}
                className="btn-3d btn-3d-crimson rounded-xl py-2.5 text-sm font-black cursor-pointer"
              >
                Leave Match
              </button>
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setShowExitConfirm(false);
                }}
                className="rounded-xl bg-white/10 hover:bg-white/20 py-2 text-xs font-bold cursor-pointer"
              >
                Keep Playing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Post-Match Podium */}
      {gameState.status === 'finished' && (
        <PodiumModal
          gameState={gameState}
          matchRecord={matchRecord}
          localPlayerId={myPlayerId}
          showRewards={!isLocalOffline}
          onPlayAgain={onPlayAgain}
          onBackToLobby={onLeaveMatch}
          onUiClick={onUiClick}
        />
      )}
    </div>
  );
};
