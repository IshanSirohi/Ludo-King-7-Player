import React, { useEffect, useRef, useState } from 'react';
import type { DiceSkin } from '@ludo/shared';
import { soundEngine } from '../../audio/soundEngine';
import { getDiceSkinConfig } from '../../themes/themes';

export interface Dice3DProps {
  /** Current face 1..6 (defaults to 1 when null/idle) */
  value: number | null;
  /** True while dice is tumbling (either awaiting server or mid-roll animation) */
  rolling?: boolean;
  /** True if the user can currently click this dice to roll */
  canRoll?: boolean;
  /** Callback invoked when user clicks the dice while canRoll is true */
  onRoll?: () => void;
  /** Accent color hex (typically the player's primary color) */
  accentColor?: string;
  /** Glow color CSS value */
  glowColor?: string;
  /** Visual dice skin */
  skin?: DiceSkin;
  /** Cube width/height in pixels (default 56) */
  size?: number;
  /** Show bouncing pointer arrow & active-turn frame when canRoll is true (default true) */
  showPointer?: boolean;
  /** Monotonic key/turnSeq to force a fresh 3D tumble even on consecutive identical values */
  rollKey?: string | number;
  /** Direction of pointer arrow relative to dice (default 'top') */
  pointerPosition?: 'top' | 'bottom' | 'left' | 'right';
  /** Play diceRoll SFX automatically when rolling begins or clicked (default true) */
  playRollSound?: boolean;
  /** Optional className */
  className?: string;
  /** Aria label override */
  ariaLabel?: string;
}

const TARGET_ROTATIONS: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  2: { x: 0, y: -90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 },
  5: { x: 0, y: 90 },
  6: { x: 0, y: 180 },
};

const PIP_GRID_POSITIONS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function clampFace(v: number | null | undefined): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return 1;
  return Math.min(6, Math.max(1, Math.round(v)));
}

export const Dice3D: React.FC<Dice3DProps> = React.memo(({
  value,
  rolling = false,
  canRoll = false,
  onRoll,
  accentColor = '#FFD000',
  glowColor = 'rgba(255, 208, 0, 0.55)',
  skin = 'classic',
  size = 56,
  showPointer = true,
  rollKey,
  pointerPosition = 'top',
  playRollSound = true,
  className = '',
  ariaLabel,
}) => {
  const skinCfg = getDiceSkinConfig(skin);
  const resolvedFace = clampFace(value);
  const half = size / 2;

  const [rot, setRot] = useState<{ x: number; y: number }>(() => TARGET_ROTATIONS[resolvedFace]);
  const [bounceKey, setBounceKey] = useState(0);
  const spinTickRef = useRef(0);
  const prevRollingRef = useRef(rolling);
  const wasRollingInEffectRef = useRef(rolling);
  const prevValueRef = useRef<number | null>(value);
  const prevRollKeyRef = useRef<string | number | undefined>(rollKey);
  const soundPlayedForTurnRef = useRef<string | number | undefined>(undefined);

  // Spin into rapid tumble while `rolling` is true
  useEffect(() => {
    if (!rolling) {
      prevRollingRef.current = false;
      return;
    }

    if (!prevRollingRef.current && playRollSound && soundPlayedForTurnRef.current !== rollKey) {
      soundPlayedForTurnRef.current = rollKey;
      soundEngine.diceRoll();
    }
    prevRollingRef.current = true;

    const spinStep = () => {
      spinTickRef.current += 1;
      setRot((prev) => ({
        x: prev.x + 270,
        y: prev.y + 360,
      }));
    };

    spinStep();
    const interval = setInterval(spinStep, 180);
    return () => clearInterval(interval);
  }, [rolling, playRollSound, rollKey]);

  // Resolve cleanly onto the exact server-rolled face whenever value/rollKey updates or rolling ends
  useEffect(() => {
    if (rolling) {
      wasRollingInEffectRef.current = true;
      return;
    }

    const valueChanged = prevValueRef.current !== value;
    const keyChanged = prevRollKeyRef.current !== rollKey;
    const justFinishedRolling = wasRollingInEffectRef.current;

    if (!valueChanged && !keyChanged && !justFinishedRolling) return;
    wasRollingInEffectRef.current = false;
    prevValueRef.current = value;
    prevRollKeyRef.current = rollKey;

    if (value === null && !justFinishedRolling) {
      return;
    }

    const target = TARGET_ROTATIONS[resolvedFace];
    spinTickRef.current += 1;
    const extraTurnsX = 1 + (spinTickRef.current % 2);
    const extraTurnsY = 1 + ((spinTickRef.current >> 1) % 2);

    setRot((prev) => ({
      x: Math.ceil((prev.x + 360 * extraTurnsX) / 360) * 360 + target.x,
      y: Math.ceil((prev.y + 360 * extraTurnsY) / 360) * 360 + target.y,
    }));
    setBounceKey((k) => k + 1);
  }, [value, rolling, resolvedFace, rollKey]);

  const handleClick = () => {
    if (!canRoll || rolling) return;
    if (playRollSound) {
      soundPlayedForTurnRef.current = rollKey;
      soundEngine.diceRoll();
    }
    onRoll?.();
  };

  const renderFace = (face: number, transform: string) => {
    const activePips = new Set(PIP_GRID_POSITIONS[face]);
    const pipSize = Math.max(2.5, Number((size * 0.17).toFixed(1)));
    const facePadding = Math.max(2, Math.round(size * 0.12));
    const faceRadius = Math.max(4, Math.round(size * 0.2));
    const isSix = face === 6;

    return (
      <div
        key={face}
        className="absolute inset-0 grid grid-cols-3 grid-rows-3 place-items-center"
        style={{
          padding: facePadding,
          borderRadius: faceRadius,
          background: skinCfg.faceGradient,
          border: `${size < 30 ? 1 : 1.5}px solid ${skinCfg.faceBorder}`,
          boxShadow: `inset 0 2px 4px ${skinCfg.innerSheen}, inset 0 -2px 4px rgba(0, 0, 0, 0.16)`,
          transform,
          backfaceVisibility: 'hidden',
        }}
      >
        {Array.from({ length: 9 }, (_, cell) => (
          <span
            key={cell}
            style={{
              width: pipSize,
              height: pipSize,
              borderRadius: '9999px',
              backgroundColor: activePips.has(cell)
                ? isSix
                  ? skinCfg.sixPipColor
                  : skinCfg.pipColor
                : 'transparent',
              boxShadow: activePips.has(cell) ? skinCfg.pipShadow : 'none',
              transform: activePips.has(cell) ? 'scale(1)' : 'scale(0)',
            }}
          />
        ))}
      </div>
    );
  };

  const isCompact = size < 30;
  const pointerElement = canRoll && showPointer && (
    <div
      className={`pointer-events-none absolute z-20 flex items-center justify-center ludo-pointer-bob ${
        pointerPosition === 'top'
          ? `${isCompact ? '-top-4' : '-top-6'} left-1/2 -translate-x-1/2`
          : pointerPosition === 'bottom'
            ? `${isCompact ? '-bottom-4' : '-bottom-6'} left-1/2 -translate-x-1/2`
            : pointerPosition === 'left'
              ? `top-1/2 ${isCompact ? '-left-4' : '-left-6'} -translate-y-1/2`
              : `top-1/2 ${isCompact ? '-right-4' : '-right-6'} -translate-y-1/2`
      }`}
    >
      <span
        className="inline-flex items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-slate-950 shadow-md"
        style={{
          background: 'linear-gradient(180deg, #FFF3A1 0%, #FFD000 100%)',
          border: '1px solid #92400E',
        }}
      >
        {pointerPosition === 'top'
          ? '▼'
          : pointerPosition === 'bottom'
            ? '▲'
            : pointerPosition === 'left'
              ? '▶'
              : '◀'}
      </span>
    </div>
  );

  return (
    <div
      className={`relative inline-flex flex-col items-center justify-center select-none ${className}`}
      style={{ padding: Math.max(6, Math.round(size * 0.14)) }}
    >
      {pointerElement}

      <button
        type="button"
        onClick={handleClick}
        disabled={!canRoll || rolling}
        aria-label={ariaLabel ?? (canRoll ? 'Roll dice' : `Dice showing ${resolvedFace}`)}
        data-testid="ludo-dice-3d"
        data-value={value ?? ''}
        className={`relative flex items-center justify-center rounded-2xl transition-transform duration-150 focus:outline-none ${
          canRoll && !rolling
            ? 'cursor-pointer hover:scale-105 active:scale-95'
            : 'cursor-default'
        }`}
        style={{
          width: size + 14,
          height: size + 14,
          background: canRoll
            ? `radial-gradient(circle, ${glowColor} 0%, rgba(15, 23, 42, 0.55) 75%)`
            : 'rgba(15, 23, 42, 0.35)',
          border: canRoll ? `2px solid ${accentColor}` : '1.5px solid rgba(255, 255, 255, 0.18)',
          boxShadow: canRoll
            ? `0 0 18px ${glowColor}, inset 0 1px 4px rgba(255,255,255,0.28)`
            : 'inset 0 2px 6px rgba(0,0,0,0.35)',
        }}
      >
        {/* Ground shadow with squash-and-stretch (radial gradient avoids mobile GPU blur passes) */}
        <div
          key={`shadow-${bounceKey}`}
          className={bounceKey > 0 ? 'ludo-dice-shadow' : ''}
          style={{
            position: 'absolute',
            bottom: 4,
            width: size * 0.82,
            height: Math.max(6, size * 0.16),
            borderRadius: '9999px',
            background: 'radial-gradient(ellipse, rgba(0, 0, 0, 0.46) 0%, rgba(0, 0, 0, 0) 72%)',
            willChange: 'transform, opacity',
          }}
        />

        {/* Perspective stage + bounce wrapper */}
        <div
          key={`bounce-${bounceKey}`}
          className={bounceKey > 0 ? 'ludo-dice-bounce' : ''}
          style={{
            width: size,
            height: size,
            perspective: size * 4.5,
            willChange: 'transform',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              position: 'relative',
              transformStyle: 'preserve-3d',
              transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`,
              willChange: 'transform',
              transition: rolling
                ? 'transform 180ms linear'
                : 'transform 430ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {renderFace(1, `rotateY(0deg) translateZ(${half}px)`)}
            {renderFace(6, `rotateY(180deg) translateZ(${half}px)`)}
            {renderFace(2, `rotateY(90deg) translateZ(${half}px)`)}
            {renderFace(5, `rotateY(-90deg) translateZ(${half}px)`)}
            {renderFace(3, `rotateX(90deg) translateZ(${half}px)`)}
            {renderFace(4, `rotateX(-90deg) translateZ(${half}px)`)}
          </div>
        </div>
      </button>
    </div>
  );
});
