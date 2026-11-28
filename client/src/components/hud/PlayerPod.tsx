import React, { useEffect, useState } from 'react';
import { PALETTE, type DiceSkin, type GameState, type Player } from '@ludo/shared';
import { Ban, Bot, Crown, MicOff, VolumeX } from 'lucide-react';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';
import { Dice3D } from '../board/Dice3D';
import { SpeakingWaveRing } from '../voice/SpeakingWaveRing';
import { EmojiBurst, type ActiveBurst } from './EmojiBurst';
import { TimerRing } from './TimerRing';

export interface PlayerPodProps {
  player: Player;
  gameState: GameState;
  isLocalPlayer: boolean;
  canRoll: boolean;
  isWaitingRoll: boolean;
  diceSkin: DiceSkin;
  layout: 'desktop' | 'mobile';
  compactCount?: number;
  burstPosition?: 'above' | 'below';
  pointerPosition?: 'top' | 'bottom' | 'left' | 'right';
  speaking: boolean;
  audioLevel: number;
  isRemoteMuted: boolean;
  isLocallyMuted: boolean;
  isBlocked: boolean;
  bursts: ActiveBurst[];
  onRollDice: () => void;
  onSelectPlayer: (player: Player) => void;
}

export const PlayerPod: React.FC<PlayerPodProps> = ({
  player,
  gameState,
  isLocalPlayer,
  canRoll,
  isWaitingRoll,
  diceSkin,
  layout,
  compactCount = 4,
  burstPosition = 'above',
  pointerPosition = 'top',
  speaking,
  audioLevel,
  isRemoteMuted,
  isLocallyMuted,
  isBlocked,
  bursts,
  onRollDice,
  onSelectPlayer,
}) => {
  const pal = PALETTE[player.color];
  const isRollerTurn =
    gameState.status === 'playing' && player.seatIndex === gameState.activeRollerIndex;
  const isMoverTurn =
    gameState.status === 'playing' && player.seatIndex === gameState.currentTurnIndex;
  const isTurnActive = isRollerTurn || isMoverTurn;
  const isFinished = player.finishRank !== null;
  const winGoal = gameState.config.mode === 'quick' ? gameState.config.quickWinCount : 4;
  const isMobile = layout === 'mobile';
  const dense = isMobile && compactCount >= 4;

  // Briefly display face 6 (~900ms) on the forfeited roller's pod when 3 consecutive sixes occur
  const isThreeSixesForMe = Boolean(
    gameState.lastMove?.threeSixesForfeited && gameState.lastMove.playerId === player.id,
  );
  const [forfeitSixSeq, setForfeitSixSeq] = useState<number | null>(null);

  useEffect(() => {
    if (!isThreeSixesForMe) {
      setForfeitSixSeq(null);
      return;
    }
    const seq = gameState.turnSeq;
    setForfeitSixSeq(seq);
    const timer = window.setTimeout(() => {
      setForfeitSixSeq((cur) => (cur === seq ? null : cur));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [isThreeSixesForMe, gameState.turnSeq]);

  const showForfeitSix = forfeitSixSeq === gameState.turnSeq;
  const displayedDiceValue = showForfeitSix ? 6 : isRollerTurn ? gameState.diceValue : null;
  const showMutedBadge = !player.isBot && (isBlocked || isLocallyMuted || isRemoteMuted);
  const MutedBadgeIcon = isBlocked ? Ban : isLocallyMuted ? VolumeX : MicOff;

  const podBorderStyle: React.CSSProperties = isTurnActive
    ? {
        borderColor: pal.primary,
        boxShadow: `0 0 18px ${pal.glow}, inset 0 1px 0 rgba(255,255,255,0.28)`,
      }
    : { borderColor: 'rgba(255, 215, 0, 0.3)' };

  const handleOpenMenu = () => onSelectPlayer(player);
  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleOpenMenu();
    }
  };

  const ringSize = isMobile ? (dense ? 30 : 36) : 54;
  const strokeWidth = isMobile ? 2.5 : 3.5;
  const avatarDim = isMobile
    ? dense
      ? 'w-6 h-6 text-xs border'
      : 'w-7 h-7 text-sm border'
    : 'w-10 h-10 text-lg border-2 shadow-md group-hover:brightness-110 transition';
  const diceSize = isMobile ? (dense ? 20 : 24) : 38;
  const resolvedPointer = isMobile && pointerPosition === 'left' ? 'top' : pointerPosition;

  const avatarWithRings = (
    <div className="relative shrink-0">
      <TimerRing
        deadline={gameState.turnDeadline}
        durationMs={gameState.turnDurationMs}
        active={isTurnActive}
        size={ringSize}
        strokeWidth={strokeWidth}
        accentColor={pal.primary}
      >
        <SpeakingWaveRing
          speaking={speaking}
          level={audioLevel}
          variant="emerald"
          showBars={!isMobile}
        >
          <div
            className={`${avatarDim} rounded-full flex items-center justify-center font-black border-white/85 shadow`}
            style={{ backgroundColor: pal.primary, color: pal.textOnPrimary }}
          >
            {formatAvatarDisplay(player.avatar)}
          </div>
        </SpeakingWaveRing>
      </TimerRing>
      {showMutedBadge && (
        <span
          className={`absolute ${
            isMobile ? '-bottom-0.5 -right-0.5 p-0.5' : '-top-0.5 -right-0.5 p-1 shadow'
          } z-20 rounded-full bg-slate-950 border border-rose-400/75`}
          title={isBlocked ? 'Blocked & Muted' : isLocallyMuted ? 'Locally Muted' : 'Mic Muted'}
        >
          <MutedBadgeIcon className={isMobile ? 'w-2.5 h-2.5 text-rose-400' : 'w-3 h-3 text-rose-400'} />
        </span>
      )}
    </div>
  );

  const afkDots = (
    <div
      className={`flex items-center ${isMobile ? 'gap-0.5' : 'gap-1'}`}
      title={`AFK lives remaining: ${player.afkLives}/3`}
    >
      {[0, 1, 2].map((idx) => (
        <span
          key={idx}
          className={`rounded-full ${isMobile ? 'w-1.5 h-1.5' : 'w-2 h-2 border border-black/30'} ${
            idx < player.afkLives
              ? isMobile
                ? 'bg-emerald-400'
                : 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]'
              : 'bg-slate-600'
          }`}
        />
      ))}
    </div>
  );

  const diceBox = (
    <div className="shrink-0 flex items-center justify-center">
      <Dice3D
        value={displayedDiceValue}
        rolling={isRollerTurn && isWaitingRoll}
        canRoll={canRoll}
        onRoll={onRollDice}
        accentColor={pal.primary}
        glowColor={pal.glow}
        skin={diceSkin}
        size={diceSize}
        showPointer={canRoll && !(isMobile && compactCount >= 3)}
        pointerPosition={resolvedPointer}
        playRollSound={false}
        rollKey={gameState.turnSeq}
        className={isMobile ? '!p-0' : '!p-1'}
      />
    </div>
  );

  const statusTags = (
    <>
      {player.teamId !== undefined && (
        <span
          className={`shrink-0 rounded bg-white/15 px-1 font-bold text-amber-200 ${
            isMobile ? 'text-[8px]' : 'py-0.2 text-[9px] font-extrabold'
          }`}
        >
          T{player.teamId + 1}
        </span>
      )}
      {player.finishRank !== null && (
        <span
          className={`shrink-0 inline-flex items-center gap-0.5 rounded bg-amber-400 font-black text-slate-950 ${
            isMobile ? 'px-1 text-[9px]' : 'px-1.5 text-[9px]'
          }`}
        >
          {!isMobile && <Crown className="w-2.5 h-2.5" />}#{player.finishRank}
        </span>
      )}
    </>
  );

  return (
    <div
      data-testid={`player-pod-${player.seatIndex}`}
      data-player-pod="true"
      style={podBorderStyle}
      className={
        isMobile
          ? `relative w-full min-w-0 rounded-xl border-2 bg-[#071A46]/92 backdrop-blur-md px-1 py-1 text-white transition-all ${
              isTurnActive ? 'ring-1 ring-amber-300/80' : 'opacity-90'
            } ${isFinished ? 'opacity-75' : ''}`
          : `relative w-full rounded-2xl border-2 bg-gradient-to-b from-[#0E3175]/95 to-[#061842]/95 backdrop-blur-md p-2.5 text-white shadow-[0_10px_28px_rgba(0,0,0,0.48)] transition-all ${
              isTurnActive ? 'scale-[1.02]' : 'opacity-92 hover:opacity-100'
            } ${isFinished ? 'opacity-80' : ''}`
      }
    >
      <EmojiBurst bursts={bursts} position={burstPosition} />

      {isMobile ? (
        <>
          <div
            role="button"
            tabIndex={0}
            onClick={handleOpenMenu}
            onKeyDown={handleMenuKeyDown}
            className="flex items-center justify-between gap-0.5 mb-0.5 cursor-pointer"
          >
            <div className="flex items-center gap-1 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0 border border-white/60"
                style={{ backgroundColor: pal.primary }}
              />
              <span className="text-[10px] font-extrabold truncate leading-tight">{player.name}</span>
            </div>
            {statusTags}
          </div>

          <div className="flex items-center justify-between gap-0.5">
            <button
              type="button"
              onClick={handleOpenMenu}
              aria-label={`${player.name} options`}
              className="relative flex items-center justify-center rounded-full focus:outline-none cursor-pointer shrink-0"
            >
              {avatarWithRings}
            </button>
            {diceBox}
          </div>

          <div className="mt-0.5 flex items-center justify-between px-0.5">
            {afkDots}
            <span className="text-[9px] font-bold text-amber-200/85">
              {player.finishedTokens}/{winGoal}
            </span>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <div
            role="button"
            tabIndex={0}
            onClick={handleOpenMenu}
            onKeyDown={handleMenuKeyDown}
            className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer group focus:outline-none"
          >
            {avatarWithRings}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="text-xs font-extrabold truncate">{player.name}</span>
                {isLocalPlayer && (
                  <span className="rounded bg-amber-400/25 border border-amber-300/40 px-1 text-[9px] font-black text-amber-200 shrink-0">
                    YOU
                  </span>
                )}
                {player.isBot && (
                  <Bot className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-label="Bot" />
                )}
              </div>

              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-200/85">
                <span
                  className="inline-block w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: pal.primary }}
                />
                <span className="font-bold">{pal.name}</span>
                {statusTags}
              </div>

              <div className="mt-1 flex items-center gap-2">
                {afkDots}
                <span className="text-[10px] font-extrabold text-amber-200/90">
                  {player.finishedTokens}/{winGoal} Home
                </span>
              </div>
            </div>
          </div>

          {diceBox}
        </div>
      )}
    </div>
  );
};
