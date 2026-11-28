import React from 'react';

export interface CaptureBurst {
  id: string;
  x: number;
  y: number;
  primaryColor: string;
  lightColor: string;
  tileSize: number;
}

export interface CaptureFXProps {
  bursts: readonly CaptureBurst[];
}

const PARTICLE_ANGLES = Array.from({ length: 10 }, (_, i) => (i * Math.PI * 2) / 10);

export const CaptureFX: React.FC<CaptureFXProps> = ({ bursts }) => {
  if (bursts.length === 0) return null;

  return (
    <g pointerEvents="none">
      {bursts.map((burst) => {
        const baseR = burst.tileSize * 0.42;
        const spread = burst.tileSize * 1.15;
        return (
          <g key={burst.id} transform={`translate(${burst.x.toFixed(2)}, ${burst.y.toFixed(2)})`}>
            {/* Expanding shockwave rings */}
            <circle
              cx={0}
              cy={0}
              r={baseR}
              fill="none"
              stroke={burst.primaryColor}
              className="ludo-capture-wave"
            />
            <circle
              cx={0}
              cy={0}
              r={baseR * 0.72}
              fill="none"
              stroke="#FFD000"
              className="ludo-capture-wave"
              style={{ animationDelay: '45ms' }}
            />

            {/* Radial spark particles */}
            {PARTICLE_ANGLES.map((angle, idx) => {
              const dist = idx % 2 === 0 ? spread : spread * 0.72;
              const tx = (Math.cos(angle) * dist).toFixed(2);
              const ty = (Math.sin(angle) * dist).toFixed(2);
              return (
                <circle
                  key={idx}
                  cx={0}
                  cy={0}
                  r={idx % 2 === 0 ? burst.tileSize * 0.11 : burst.tileSize * 0.08}
                  fill={idx % 2 === 0 ? '#FFD000' : burst.lightColor}
                  stroke={burst.primaryColor}
                  strokeWidth={0.9}
                  className="ludo-capture-spark"
                  style={
                    {
                      '--tx': `${tx}px`,
                      '--ty': `${ty}px`,
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </g>
        );
      })}
    </g>
  );
};
