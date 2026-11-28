import React from 'react';
import type { BoardThemeConfig } from '../../themes/themes';
import { starPoints } from './boardSymbols';

export interface SafeStarProps {
  x: number;
  y: number;
  size: number;
  theme: BoardThemeConfig;
}

export const SafeStar: React.FC<SafeStarProps> = ({ x, y, size, theme }) => {
  const outerR = size * 0.4;
  const innerR = size * 0.18;
  return (
    <g pointerEvents="none">
      <circle
        cx={x}
        cy={y}
        r={size * 0.42}
        fill={theme.isDark ? 'rgba(0, 245, 212, 0.12)' : 'rgba(255, 208, 0, 0.16)'}
      />
      <polygon
        points={starPoints(x, y + 0.8, outerR, innerR, 5)}
        fill="rgba(0, 0, 0, 0.2)"
        strokeLinejoin="round"
      />
      <polygon
        points={starPoints(x, y, outerR, innerR, 5)}
        fill={theme.starFill}
        stroke={theme.starStroke}
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      <polygon
        points={starPoints(x, y, outerR * 0.56, innerR * 0.56, 5)}
        fill={theme.starInnerFill}
        opacity={0.75}
      />
    </g>
  );
};
