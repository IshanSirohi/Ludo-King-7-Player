import React from 'react';

export interface SpeakingWaveRingProps {
  speaking: boolean;
  /** Normalized RMS voice level between 0 and 1. */
  level?: number;
  variant?: 'emerald' | 'gold';
  showBars?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export const SpeakingWaveRing: React.FC<SpeakingWaveRingProps> = ({
  speaking,
  level = 0.5,
  variant = 'emerald',
  showBars = true,
  className = '',
  children,
}) => {
  const clampedLevel = Math.max(0, Math.min(1, level));
  const ringBorder =
    variant === 'gold'
      ? 'border-amber-300 shadow-[0_0_16px_rgba(255,215,0,0.85)]'
      : 'border-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.85)]';
  const pulseBg = variant === 'gold' ? 'bg-amber-400/35' : 'bg-emerald-400/35';
  const barColor = variant === 'gold' ? 'bg-amber-300' : 'bg-emerald-300';

  const bar1H = speaking ? Math.round(4 + clampedLevel * 7) : 3;
  const bar2H = speaking ? Math.round(6 + clampedLevel * 9) : 3;
  const bar3H = speaking ? Math.round(4 + clampedLevel * 6) : 3;

  return (
    <div className={`relative inline-flex items-center justify-center ${className}`}>
      {speaking && (
        <>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-1.5 rounded-full ${pulseBg} animate-ping`}
            style={{ animationDuration: '1.35s' }}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-1 rounded-full border-2 ${ringBorder} transition-transform duration-100`}
            style={{ transform: `scale(${1 + clampedLevel * 0.08})` }}
          />
        </>
      )}

      {children}

      {speaking && showBars && (
        <span
          aria-label="Speaking"
          className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 flex items-end gap-[2px] rounded-full bg-slate-950/90 px-1.5 py-0.5 border border-emerald-400/60 shadow-md z-20"
        >
          <span
            className={`w-[2.5px] rounded-full ${barColor} transition-all duration-75`}
            style={{ height: `${bar1H}px` }}
          />
          <span
            className={`w-[2.5px] rounded-full ${barColor} transition-all duration-75`}
            style={{ height: `${bar2H}px` }}
          />
          <span
            className={`w-[2.5px] rounded-full ${barColor} transition-all duration-75`}
            style={{ height: `${bar3H}px` }}
          />
        </span>
      )}
    </div>
  );
};
