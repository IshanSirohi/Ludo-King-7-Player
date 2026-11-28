import React, { useEffect, useState } from 'react';

export interface TimerRingProps {
  deadline: number;
  durationMs: number;
  active: boolean;
  size?: number;
  strokeWidth?: number;
  accentColor?: string;
  className?: string;
  children?: React.ReactNode;
}

export const TimerRing: React.FC<TimerRingProps> = ({
  deadline,
  durationMs,
  active,
  size = 56,
  strokeWidth = 4,
  accentColor = '#34D399',
  className = '',
  children,
}) => {
  const [fraction, setFraction] = useState<number>(() => {
    if (!active || durationMs <= 0) return 1;
    return Math.max(0, Math.min(1, (deadline - Date.now()) / durationMs));
  });

  useEffect(() => {
    if (!active || durationMs <= 0) {
      setFraction(1);
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now());
      const next = Math.max(0, Math.min(1, remaining / durationMs));
      setFraction(next);
      return remaining > 0;
    };

    if (!tick()) return;
    const intervalId = window.setInterval(() => {
      if (!tick()) {
        window.clearInterval(intervalId);
      }
    }, 120);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [active, deadline, durationMs]);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - fraction);

  const ringColor = !active
    ? 'rgba(255,255,255,0.16)'
    : fraction <= 0.22
      ? '#FB7185'
      : fraction <= 0.45
        ? '#FBBF24'
        : accentColor;

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className={`absolute inset-0 -rotate-90 pointer-events-none ${
          active && fraction <= 0.22 ? 'animate-pulse' : ''
        }`}
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(15, 23, 42, 0.55)"
          strokeWidth={strokeWidth}
        />
        {active && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 120ms linear, stroke 150ms ease' }}
          />
        )}
      </svg>
      <div className="relative z-10 flex items-center justify-center">{children}</div>
    </div>
  );
};
