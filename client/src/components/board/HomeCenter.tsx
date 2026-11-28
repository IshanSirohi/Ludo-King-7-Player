import React from 'react';
import { pointsToSvgPoints, type HomeTriangle, type Point } from '@ludo/shared';
import type { BoardThemeConfig, PlayerColorSpec } from '../../themes/themes';
import { ColorblindGlyph } from './boardSymbols';

export interface HomeCenterProps {
  triangles: readonly HomeTriangle[];
  apothem: number;
  tileSize: number;
  theme: BoardThemeConfig;
  armColors: ReadonlyMap<number, { spec: PlayerColorSpec; active: boolean }>;
  colorblindMode?: boolean;
  idPrefix: string;
}

function getPolygonPoints(triangles: readonly HomeTriangle[]): Point[] {
  const verts: Point[] = [];
  for (const tri of triangles) {
    verts.push(tri.vertices[1]);
  }
  return verts;
}

export const HomeCenter: React.FC<HomeCenterProps> = ({
  triangles,
  apothem,
  tileSize,
  theme,
  armColors,
  colorblindMode = false,
  idPrefix,
}) => {
  const polyPoints = getPolygonPoints(triangles);
  const crownRadius = Math.min(tileSize * 0.42, apothem * 0.28);

  return (
    <g>
      {/* Solid N-gon base */}
      <polygon
        points={pointsToSvgPoints(polyPoints)}
        fill={theme.centerBackdrop}
        stroke={theme.centerSeamStroke}
        strokeWidth={2}
        strokeLinejoin="round"
      />

      {/* Colored Home Triangles */}
      {triangles.map((tri) => {
        const entry = armColors.get(tri.armIndex);
        const active = entry?.active ?? false;
        const spec = entry?.spec;
        const fill = active
          ? `url(#${idPrefix}-home-grad-${tri.armIndex})`
          : spec?.mutedFill ?? '#94A3B8';

        // Inner highlight bevel triangle slightly inset toward centroid
        const insetVerts = tri.vertices.map((v) => ({
          x: v.x + (tri.center.x - v.x) * 0.14,
          y: v.y + (tri.center.y - v.y) * 0.14,
        }));

        // Subtle colorblind symbol near outer base edge (away from finished tokens at 2/3 apothem)
        const baseMid = {
          x: (tri.vertices[1].x + tri.vertices[2].x) * 0.5,
          y: (tri.vertices[1].y + tri.vertices[2].y) * 0.5,
        };
        const glyphPt = {
          x: baseMid.x * 0.86,
          y: baseMid.y * 0.86,
        };

        return (
          <g key={`home-tri-${tri.armIndex}`} opacity={active ? 1 : 0.42}>
            <polygon
              points={pointsToSvgPoints(tri.vertices)}
              fill={fill}
              stroke={theme.centerSeamStroke}
              strokeWidth={1.6}
              strokeLinejoin="round"
            />
            <polygon
              points={pointsToSvgPoints(insetVerts)}
              fill="none"
              stroke="rgba(255, 255, 255, 0.32)"
              strokeWidth={1}
              strokeLinejoin="round"
            />
            {colorblindMode && active && spec && (
              <ColorblindGlyph
                shape={spec.symbol}
                x={glyphPt.x}
                y={glyphPt.y}
                size={tileSize * 0.34}
                fill="#FFFFFF"
                stroke={spec.dark}
                strokeWidth={1.2}
                opacity={0.92}
              />
            )}
          </g>
        );
      })}

      {/* Central Royal Crown Medallion */}
      <g transform="translate(0, 0)" pointerEvents="none">
        <circle
          cx={0}
          cy={1.2}
          r={crownRadius}
          fill="rgba(0, 0, 0, 0.32)"
        />
        <circle
          cx={0}
          cy={0}
          r={crownRadius}
          fill={theme.isDark ? '#1A1438' : '#2C1808'}
          stroke={theme.crownColors.fill}
          strokeWidth={2.2}
        />
        <circle
          cx={0}
          cy={0}
          r={crownRadius * 0.82}
          fill="none"
          stroke={theme.crownColors.highlight}
          strokeWidth={0.9}
          opacity={0.7}
        />

        {/* Theme-styled crown icon */}
        {(() => {
          const s = crownRadius * 0.56;
          return (
            <g>
              <path
                d={`M ${-s} ${s * 0.55} L ${-s * 1.05} ${-s * 0.35} L ${-s * 0.45} ${s * 0.08} L 0 ${-s * 0.8} L ${s * 0.45} ${s * 0.08} L ${s * 1.05} ${-s * 0.35} L ${s} ${s * 0.55} Z`}
                fill={theme.crownColors.fill}
                stroke={theme.crownColors.stroke}
                strokeWidth={1.1}
                strokeLinejoin="round"
              />
              <rect
                x={-s * 0.96}
                y={s * 0.56}
                width={s * 1.92}
                height={s * 0.28}
                rx={s * 0.12}
                fill={theme.crownColors.highlight}
                stroke={theme.crownColors.stroke}
                strokeWidth={0.9}
              />
              <circle cx={0} cy={-s * 0.8} r={s * 0.14} fill={theme.crownColors.jewelA} />
              <circle cx={-s * 0.5} cy={s * 0.25} r={s * 0.11} fill={theme.crownColors.jewelB} />
              <circle cx={s * 0.5} cy={s * 0.25} r={s * 0.11} fill={theme.crownColors.jewelB} />
              <circle cx={0} cy={s * 0.22} r={s * 0.13} fill={theme.crownColors.jewelA} />
            </g>
          );
        })()}
      </g>
    </g>
  );
};
