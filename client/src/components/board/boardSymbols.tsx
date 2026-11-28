import React from 'react';
import type { Point } from '@ludo/shared';
import type { BoardThemeConfig, ColorblindShape } from '../../themes/themes';

export function computeConvexHull(points: readonly Point[]): Point[] {
  if (points.length <= 3) return [...points];
  const sorted = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

export function starPoints(cx: number, cy: number, outerR: number, innerR: number, points = 5): string {
  const coords: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    coords.push(`${(cx + Math.cos(angle) * r).toFixed(2)},${(cy + Math.sin(angle) * r).toFixed(2)}`);
  }
  return coords.join(' ');
}

export interface ColorblindGlyphProps {
  shape: ColorblindShape;
  x: number;
  y: number;
  size: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}

export const ColorblindGlyph: React.FC<ColorblindGlyphProps> = ({
  shape,
  x,
  y,
  size,
  fill = '#FFFFFF',
  stroke = 'rgba(15, 23, 42, 0.85)',
  strokeWidth = 1.4,
  opacity = 1,
}) => {
  const r = size * 0.5;
  switch (shape) {
    case 'circle':
      return (
        <g opacity={opacity} pointerEvents="none">
          <circle cx={x} cy={y} r={r * 0.82} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
          <circle cx={x} cy={y} r={r * 0.3} fill={stroke} />
        </g>
      );
    case 'triangle': {
      const pts = [
        `${x},${y - r * 0.92}`,
        `${x + r * 0.86},${y + r * 0.68}`,
        `${x - r * 0.86},${y + r * 0.68}`,
      ].join(' ');
      return (
        <polygon
          points={pts}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          opacity={opacity}
          pointerEvents="none"
        />
      );
    }
    case 'square': {
      const side = r * 1.44;
      return (
        <rect
          x={x - side / 2}
          y={y - side / 2}
          width={side}
          height={side}
          rx={side * 0.16}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          pointerEvents="none"
        />
      );
    }
    case 'diamond': {
      const d = r * 0.94;
      const pts = `${x},${y - d} ${x + d * 0.85},${y} ${x},${y + d} ${x - d * 0.85},${y}`;
      return (
        <polygon
          points={pts}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          opacity={opacity}
          pointerEvents="none"
        />
      );
    }
    case 'star':
      return (
        <polygon
          points={starPoints(x, y, r * 0.98, r * 0.44, 5)}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          opacity={opacity}
          pointerEvents="none"
        />
      );
    case 'cross': {
      const a = r * 0.34;
      const b = r * 0.92;
      const d = [
        `M ${x - a} ${y - b}`,
        `L ${x + a} ${y - b}`,
        `L ${x + a} ${y - a}`,
        `L ${x + b} ${y - a}`,
        `L ${x + b} ${y + a}`,
        `L ${x + a} ${y + a}`,
        `L ${x + a} ${y + b}`,
        `L ${x - a} ${y + b}`,
        `L ${x - a} ${y + a}`,
        `L ${x - b} ${y + a}`,
        `L ${x - b} ${y - a}`,
        `L ${x - a} ${y - a} Z`,
      ].join(' ');
      return (
        <path
          d={d}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          opacity={opacity}
          pointerEvents="none"
        />
      );
    }
    case 'hexagon': {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const ang = -Math.PI / 6 + (i * Math.PI) / 3;
        return `${(x + Math.cos(ang) * r * 0.9).toFixed(2)},${(y + Math.sin(ang) * r * 0.9).toFixed(2)}`;
      }).join(' ');
      return (
        <polygon
          points={pts}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          opacity={opacity}
          pointerEvents="none"
        />
      );
    }
  }
};

export const StartArrow: React.FC<{
  x: number;
  y: number;
  angleDeg: number;
  size: number;
  fill?: string;
  stroke?: string;
}> = ({ x, y, angleDeg, size, fill = '#FFFFFF', stroke = 'rgba(0,0,0,0.28)' }) => {
  const s = size * 0.42;
  const path = `M 0 ${-s} L ${s * 0.85} ${s * 0.15} L ${s * 0.34} ${s * 0.15} L ${s * 0.34} ${s * 0.9} L ${-s * 0.34} ${s * 0.9} L ${-s * 0.34} ${s * 0.15} L ${-s * 0.85} ${s * 0.15} Z`;
  return (
    <g transform={`translate(${x.toFixed(2)}, ${y.toFixed(2)}) rotate(${angleDeg.toFixed(1)})`} pointerEvents="none">
      <path d={path} fill={fill} stroke={stroke} strokeWidth={1.2} strokeLinejoin="round" />
    </g>
  );
};

export const PadlockIcon: React.FC<{
  x: number;
  y: number;
  size: number;
  theme: BoardThemeConfig;
}> = ({ x, y, size, theme }) => {
  const w = size * 0.56;
  const h = size * 0.44;
  const shackleR = w * 0.31;
  return (
    <g transform={`translate(${x.toFixed(2)}, ${y.toFixed(2)})`} pointerEvents="none">
      <circle cx={0} cy={0} r={size * 0.44} fill="rgba(15, 23, 42, 0.55)" />
      <path
        d={`M ${-shackleR} ${-h * 0.1} V ${-h * 0.48} A ${shackleR} ${shackleR} 0 0 1 ${shackleR} ${-h * 0.48} V ${-h * 0.1}`}
        fill="none"
        stroke={theme.padlockColors.shackle}
        strokeWidth={size * 0.1}
        strokeLinecap="round"
      />
      <rect
        x={-w / 2}
        y={-h * 0.15}
        width={w}
        height={h}
        rx={w * 0.2}
        fill={theme.padlockColors.body}
        stroke={theme.padlockColors.stroke}
        strokeWidth={1.2}
      />
      <circle cx={0} cy={h * 0.25} r={w * 0.11} fill={theme.padlockColors.keyhole} />
      <rect
        x={-w * 0.055}
        y={h * 0.25}
        width={w * 0.11}
        height={h * 0.26}
        rx={1}
        fill={theme.padlockColors.keyhole}
      />
    </g>
  );
};
