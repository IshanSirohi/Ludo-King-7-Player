import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  getBoardGeometry,
  pointsToSvgPoints,
  type BoardTheme,
  type ColorIndex,
  type GameState,
  type Point,
  type TileRect,
  type YardGeometry,
} from '@ludo/shared';
import { getPlayerColor, getThemeConfig } from '../../themes/themes';
import { CaptureFX, type CaptureBurst } from './CaptureFX';
import { HomeCenter } from './HomeCenter';
import { SafeStar } from './SafeStar';
import { TokenLayer } from './TokenLayer';
import {
  ColorblindGlyph,
  PadlockIcon,
  StartArrow,
  computeConvexHull,
} from './boardSymbols';

export interface SVGBoardProps {
  gameState: GameState;
  theme?: BoardTheme | string;
  colorblindMode?: boolean;
  localPlayerId?: string | null;
  onSelectToken?: (tokenId: number) => void;
  onTokenHop?: (stepIndex: number) => void;
  tileSize?: number;
  className?: string;
  muteBoardSfx?: boolean;
}

function getArmStartArrowDeg(armIndex: number, armCount: number): number {
  const theta = -Math.PI / 2 + (2 * Math.PI * armIndex) / armCount;
  return (theta * 180) / Math.PI + 180;
}

function formatOrdinalRank(rank: number): string {
  if (rank === 1) return '1st';
  if (rank === 2) return '2nd';
  if (rank === 3) return '3rd';
  return `${rank}th`;
}

function getRankBadgeStyle(rank: number): { fill: string; stroke: string; textFill: string; subFill: string } {
  if (rank === 1) return { fill: '#FFD000', stroke: '#7A4700', textFill: '#3E1D00', subFill: '#FFF3A1' };
  if (rank === 2) return { fill: '#E2E8F0', stroke: '#475569', textFill: '#0F172A', subFill: '#FFFFFF' };
  if (rank === 3) return { fill: '#F59E0B', stroke: '#7C2D12', textFill: '#FFFBEB', subFill: '#FDE68A' };
  return { fill: '#1E293B', stroke: '#FFD000', textFill: '#FEF3C7', subFill: '#334155' };
}

function getArmBackingRect(
  armIndex: number,
  armCount: number,
  apothem: number,
  tileSize: number,
): Point[] {
  const theta = -Math.PI / 2 + (2 * Math.PI * armIndex) / armCount;
  const u = { x: Math.sin(theta), y: -Math.cos(theta) };
  const v = { x: Math.cos(theta), y: Math.sin(theta) };
  const r0 = apothem;
  const r1 = apothem + 6 * tileSize;
  const hw = 1.5 * tileSize;
  const pt = (r: number, s: number): Point => ({
    x: u.x * r + v.x * s,
    y: u.y * r + v.y * s,
  });
  return [pt(r0, -hw), pt(r1, -hw), pt(r1, hw), pt(r0, hw)];
}

interface BoardStaticSurfaceProps {
  geometry: ReturnType<typeof getBoardGeometry>;
  theme: ReturnType<typeof getThemeConfig>;
  armColors: Map<number, { spec: ReturnType<typeof getPlayerColor>; active: boolean }>;
  quickLockedArms: ReadonlySet<number>;
  nGonHullPoints: string | null;
  colorblindMode: boolean;
  tileSize: number;
  idPrefix: string;
}

const BoardStaticSurface: React.FC<BoardStaticSurfaceProps> = React.memo(({
  geometry,
  theme,
  armColors,
  quickLockedArms,
  nGonHullPoints,
  colorblindMode,
  tileSize,
  idPrefix,
}) => {
  const squareBoardSpan = 15 * tileSize;
  const squareHalf = squareBoardSpan / 2;

  const renderTile = (tile: TileRect) => {
    let fill = tile.isStar ? theme.tileSafeFill : theme.tileFill;
    let stroke = theme.tileStroke;
    let activeStartSpec: ReturnType<typeof getPlayerColor> | null = null;
    let activeStart = false;

    if (tile.startForArm !== null) {
      const armEntry = armColors.get(tile.startForArm);
      if (armEntry) {
        activeStartSpec = armEntry.spec;
        activeStart = armEntry.active;
        fill = armEntry.active ? armEntry.spec.primary : armEntry.spec.mutedFill;
        stroke = armEntry.active ? armEntry.spec.dark : theme.tileStroke;
      }
    } else if (tile.homeColumnForArm !== null) {
      const armEntry = armColors.get(tile.homeColumnForArm);
      if (armEntry) {
        fill = armEntry.active ? armEntry.spec.primary : armEntry.spec.mutedFill;
        stroke = armEntry.active ? armEntry.spec.dark : theme.tileStroke;
      }
    }

    const isQuickEntranceLock =
      tile.homeColumnForArm !== null &&
      tile.r === 4 &&
      quickLockedArms.has(tile.homeColumnForArm);

    const homeEntryEntry = tile.homeEntryForArm !== null ? armColors.get(tile.homeEntryForArm) : undefined;

    return (
      <g key={tile.id}>
        <polygon
          points={pointsToSvgPoints(tile.corners)}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.15}
          strokeLinejoin="round"
          opacity={
            (tile.startForArm !== null && !activeStart) ||
            (tile.homeColumnForArm !== null && !armColors.get(tile.homeColumnForArm)?.active)
              ? 0.55
              : 1
          }
        />

        {/* Subtle glossy inner bevel on colored tiles */}
        {(tile.startForArm !== null || tile.homeColumnForArm !== null) && (
          <polygon
            points={pointsToSvgPoints(
              tile.corners.map((c) => ({
                x: c.x + (tile.center.x - c.x) * 0.14,
                y: c.y + (tile.center.y - c.y) * 0.14,
              })),
            )}
            fill="none"
            stroke="rgba(255, 255, 255, 0.35)"
            strokeWidth={0.8}
          />
        )}

        {/* Start tile directional arrow + optional colorblind glyph */}
        {tile.startForArm !== null && activeStartSpec && (
          <>
            <StartArrow
              x={tile.center.x}
              y={tile.center.y}
              angleDeg={getArmStartArrowDeg(tile.startForArm, geometry.armCount)}
              size={tileSize * 0.85}
              fill="#FFFFFF"
              stroke={activeStartSpec.dark}
            />
            {colorblindMode && activeStart && (
              <ColorblindGlyph
                shape={activeStartSpec.symbol}
                x={tile.center.x}
                y={tile.center.y}
                size={tileSize * 0.34}
                fill={activeStartSpec.dark}
                stroke="#FFFFFF"
                strokeWidth={0.9}
              />
            )}
          </>
        )}

        {/* Safe Star tile */}
        {tile.isStar && <SafeStar x={tile.center.x} y={tile.center.y} size={tileSize} theme={theme} />}

        {/* Home column entry arrow indicator on outer tile (col=1, r=5) */}
        {tile.homeEntryForArm !== null && homeEntryEntry && (
          <StartArrow
            x={tile.center.x}
            y={tile.center.y}
            angleDeg={getArmStartArrowDeg(tile.homeEntryForArm, geometry.armCount)}
            size={tileSize * 0.56}
            fill={homeEntryEntry.active ? homeEntryEntry.spec.primary : homeEntryEntry.spec.mutedFill}
            stroke={homeEntryEntry.active ? homeEntryEntry.spec.dark : theme.tileStroke}
          />
        )}

        {/* Quick Mode padlock on home column entrance until player captures */}
        {isQuickEntranceLock && (
          <PadlockIcon x={tile.center.x} y={tile.center.y} size={tileSize * 0.78} theme={theme} />
        )}
      </g>
    );
  };

  const renderYard = (yard: YardGeometry) => {
    const armEntry = armColors.get(yard.armIndex);
    const spec = armEntry?.spec ?? getPlayerColor(0);
    const active = armEntry?.active ?? false;
    const fill = active ? `url(#${idPrefix}-yard-grad-${yard.armIndex})` : spec.mutedFill;

    const spawnDist =
      geometry.armCount === 4
        ? tileSize * 0.9
        : Math.hypot(
            yard.spawnPoints[0].x - yard.spawnPoints[1].x,
            yard.spawnPoints[0].y - yard.spawnPoints[1].y,
          );
    const slotRadius =
      geometry.armCount === 4
        ? tileSize * 0.58
        : Math.min(tileSize * 0.44, spawnDist * 0.37);

    const angleDeg = (yard.angleRad * 180) / Math.PI;

    return (
      <g key={`yard-${yard.armIndex}`} opacity={active ? 1 : 0.48}>
        {yard.isSquare ? (
          <rect
            x={yard.center.x - 3 * tileSize}
            y={yard.center.y - 3 * tileSize}
            width={6 * tileSize}
            height={6 * tileSize}
            rx={tileSize * 0.32}
            fill={fill}
            stroke={active ? spec.dark : theme.tileStroke}
            strokeWidth={2}
          />
        ) : (
          <polygon
            points={pointsToSvgPoints(yard.polygon)}
            fill={fill}
            stroke={active ? spec.dark : theme.tileStroke}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}

        {/* Inner white/themed card holding the 4 spawn slots */}
        {yard.isSquare ? (
          <rect
            x={yard.center.x - 2 * tileSize}
            y={yard.center.y - 2 * tileSize}
            width={4 * tileSize}
            height={4 * tileSize}
            rx={tileSize * 0.36}
            fill={theme.yardCardFill}
            stroke={active ? spec.dark : theme.yardSlotStroke}
            strokeWidth={1.6}
          />
        ) : (
          <polygon
            points={pointsToSvgPoints(yard.innerBox)}
            fill={theme.yardCardFill}
            stroke={active ? spec.dark : theme.yardSlotStroke}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        )}

        {colorblindMode && active && (
          <g transform={`rotate(${geometry.armCount === 4 ? 0 : angleDeg.toFixed(1)} ${yard.center.x.toFixed(2)} ${yard.center.y.toFixed(2)})`}>
            <ColorblindGlyph
              shape={spec.symbol}
              x={yard.center.x}
              y={yard.center.y}
              size={slotRadius * 0.72}
              fill={spec.primary}
              stroke={spec.dark}
              strokeWidth={1.1}
              opacity={0.42}
            />
          </g>
        )}

        {/* 4 Circular Spawn Slots */}
        {yard.spawnPoints.map((sp, idx) => (
          <g key={`spawn-${yard.armIndex}-${idx}`}>
            <circle
              cx={sp.x}
              cy={sp.y}
              r={slotRadius}
              fill={theme.yardSlotFill}
              stroke={active ? spec.primary : theme.yardSlotStroke}
              strokeWidth={2.2}
            />
            <circle
              cx={sp.x}
              cy={sp.y}
              r={slotRadius * 0.74}
              fill={active ? spec.light : theme.yardSlotFill}
              opacity={active ? 0.52 : 0.35}
            />
            {colorblindMode && active && (
              <ColorblindGlyph
                shape={spec.symbol}
                x={sp.x}
                y={sp.y}
                size={slotRadius * 0.75}
                fill={spec.primary}
                stroke={spec.dark}
                strokeWidth={0.9}
                opacity={0.35}
              />
            )}
          </g>
        ))}
      </g>
    );
  };

  return (
    <>
      <defs>
        <linearGradient id={`${idPrefix}-outer-frame`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={theme.outerFrameStops[0]} />
          <stop offset="50%" stopColor={theme.outerFrameStops[1]} />
          <stop offset="100%" stopColor={theme.outerFrameStops[2]} />
        </linearGradient>

        <linearGradient id={`${idPrefix}-gold-rim`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={theme.goldRimStops[0]} />
          <stop offset="32%" stopColor={theme.goldRimStops[1]} />
          <stop offset="72%" stopColor={theme.goldRimStops[2]} />
          <stop offset="100%" stopColor={theme.goldRimStops[3]} />
        </linearGradient>

        {Array.from({ length: geometry.armCount }, (_, k) => {
          const entry = armColors.get(k);
          const spec = entry?.spec ?? getPlayerColor(0);
          return (
            <React.Fragment key={`defs-arm-${k}`}>
              <linearGradient id={`${idPrefix}-yard-grad-${k}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={spec.highlight} />
                <stop offset="55%" stopColor={spec.primary} />
                <stop offset="100%" stopColor={spec.rim} />
              </linearGradient>
              <linearGradient id={`${idPrefix}-home-grad-${k}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={spec.highlight} />
                <stop offset="52%" stopColor={spec.primary} />
                <stop offset="100%" stopColor={spec.dark} />
              </linearGradient>
            </React.Fragment>
          );
        })}

        {([0, 1, 2, 3, 4, 5, 6] as ColorIndex[]).map((colorIdx) => {
          const spec = getPlayerColor(colorIdx);
          return (
            <React.Fragment key={`defs-color-${colorIdx}`}>
              <linearGradient id={`${idPrefix}-pawn-body-${colorIdx}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={spec.highlight} />
                <stop offset="48%" stopColor={spec.primary} />
                <stop offset="100%" stopColor={spec.dark} />
              </linearGradient>
              <radialGradient id={`${idPrefix}-pawn-head-${colorIdx}`} cx="35%" cy="30%" r="68%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.55} />
                <stop offset="28%" stopColor={spec.highlight} />
                <stop offset="70%" stopColor={spec.primary} />
                <stop offset="100%" stopColor={spec.dark} />
              </radialGradient>
            </React.Fragment>
          );
        })}
      </defs>

      {geometry.armCount === 4 ? (
        <g>
          <rect
            x={-squareHalf - tileSize * 0.56}
            y={-squareHalf - tileSize * 0.56}
            width={squareBoardSpan + tileSize * 1.12}
            height={squareBoardSpan + tileSize * 1.12}
            rx={tileSize * 0.72}
            fill={`url(#${idPrefix}-gold-rim)`}
            stroke={theme.goldRimStroke}
            strokeWidth={2}
          />
          <rect
            x={-squareHalf - tileSize * 0.4}
            y={-squareHalf - tileSize * 0.4}
            width={squareBoardSpan + tileSize * 0.8}
            height={squareBoardSpan + tileSize * 0.8}
            rx={tileSize * 0.58}
            fill={`url(#${idPrefix}-outer-frame)`}
            stroke={theme.outerFrameStroke}
            strokeWidth={1.6}
          />
          <rect
            x={-squareHalf - tileSize * 0.14}
            y={-squareHalf - tileSize * 0.14}
            width={squareBoardSpan + tileSize * 0.28}
            height={squareBoardSpan + tileSize * 0.28}
            rx={tileSize * 0.36}
            fill={theme.boardBedFill}
            stroke={`url(#${idPrefix}-gold-rim)`}
            strokeWidth={tileSize * 0.12}
          />
        </g>
      ) : (
        nGonHullPoints && (
          <g>
            <polygon
              points={nGonHullPoints}
              fill={`url(#${idPrefix}-gold-rim)`}
              stroke={`url(#${idPrefix}-gold-rim)`}
              strokeWidth={tileSize * 1.12}
              strokeLinejoin="round"
            />
            <polygon
              points={nGonHullPoints}
              fill={`url(#${idPrefix}-outer-frame)`}
              stroke={`url(#${idPrefix}-outer-frame)`}
              strokeWidth={tileSize * 0.8}
              strokeLinejoin="round"
            />
            <polygon
              points={nGonHullPoints}
              fill={theme.boardBedFill}
              stroke={`url(#${idPrefix}-gold-rim)`}
              strokeWidth={tileSize * 0.24}
              strokeLinejoin="round"
            />
            <polygon
              points={nGonHullPoints}
              fill={theme.boardBedFill}
              stroke={theme.boardBedStroke}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          </g>
        )
      )}

      {Array.from({ length: geometry.armCount }, (_, k) => (
        <polygon
          key={`arm-back-${k}`}
          points={pointsToSvgPoints(getArmBackingRect(k, geometry.armCount, geometry.apothem, tileSize))}
          fill={theme.boardBedFill}
          stroke={theme.boardBedStroke}
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      ))}

      {geometry.yards.map(renderYard)}
      {geometry.outerTrackTiles.map(renderTile)}
      {geometry.homeColumnTiles.map(renderTile)}

      <HomeCenter
        triangles={geometry.homeTriangles}
        apothem={geometry.apothem}
        tileSize={tileSize}
        theme={theme}
        armColors={armColors}
        colorblindMode={colorblindMode}
        idPrefix={idPrefix}
      />
    </>
  );
});

export const SVGBoard: React.FC<SVGBoardProps> = ({
  gameState,
  theme: themeProp,
  colorblindMode = false,
  localPlayerId,
  onSelectToken,
  onTokenHop,
  tileSize = 40,
  className = '',
  muteBoardSfx = false,
}) => {
  const rawId = useId();
  const idPrefix = useMemo(() => `lb-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [rawId]);
  const theme = useMemo(() => getThemeConfig(themeProp ?? gameState.config.theme), [themeProp, gameState.config.theme]);
  const geometry = useMemo(
    () => getBoardGeometry(gameState.config.playerCount, tileSize),
    [gameState.config.playerCount, tileSize],
  );

  const [bursts, setBursts] = useState<CaptureBurst[]>([]);
  const [shaking, setShaking] = useState(false);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = burstTimersRef.current;
    return () => {
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const handleCaptureImpact = useCallback((burst: CaptureBurst) => {
    setBursts((prev) => [...prev, burst]);
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = setTimeout(() => setShaking(false), 360);
    const burstTimer = setTimeout(() => {
      burstTimersRef.current.delete(burstTimer);
      setBursts((prev) => prev.filter((b) => b.id !== burst.id));
    }, 620);
    burstTimersRef.current.add(burstTimer);
  }, []);

  // Stabilize arm layout key so board geometry doesn't re-render on every dice roll or token hop
  const armLayoutKey = gameState.players.map((p) => `${p.armIndex}:${p.color}`).join('|');
  const quickLockedKey =
    gameState.config.mode === 'quick'
      ? gameState.players
          .filter((p) => !p.hasCaptured)
          .map((p) => p.armIndex)
          .join(',')
      : '';

  const armColors = useMemo(() => {
    const colorMap = new Map<number, { spec: ReturnType<typeof getPlayerColor>; active: boolean }>();
    const usedColors = new Set<ColorIndex>();

    if (armLayoutKey) {
      for (const pair of armLayoutKey.split('|')) {
        const [armStr, colStr] = pair.split(':');
        const armIndex = Number(armStr);
        const color = Number(colStr) as ColorIndex;
        usedColors.add(color);
        colorMap.set(armIndex, { spec: getPlayerColor(color), active: true });
      }
    }

    for (let k = 0; k < geometry.armCount; k++) {
      if (!colorMap.has(k)) {
        const fallback =
          ([0, 1, 2, 3, 4, 5, 6] as ColorIndex[]).find((c) => !usedColors.has(c)) ??
          ((k % 7) as ColorIndex);
        usedColors.add(fallback);
        colorMap.set(k, { spec: getPlayerColor(fallback), active: false });
      }
    }

    return colorMap;
  }, [armLayoutKey, geometry.armCount]);

  const quickLockedArms = useMemo(
    () => new Set(quickLockedKey ? quickLockedKey.split(',').map(Number) : []),
    [quickLockedKey],
  );

  const armPlayers = useMemo(() => {
    const playerMap = new Map<number, GameState['players'][number]>();
    for (const p of gameState.players) {
      playerMap.set(p.armIndex, p);
    }
    return playerMap;
  }, [gameState.players]);

  // Expand viewBox cleanly to fit metallic gold & wooden frame + hop headroom with zero clipping
  const framePad = tileSize * 0.72;
  const fullViewBox = useMemo(() => {
    const minX = geometry.viewBox.minX - framePad;
    const minY = geometry.viewBox.minY - framePad;
    const width = geometry.viewBox.width + framePad * 2;
    const height = geometry.viewBox.height + framePad * 2;
    return `${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`;
  }, [geometry.viewBox, framePad]);

  // Outer frame hull for N in {5,6,7}; for N=4 we use exact classic square frame
  const nGonHullPoints = useMemo(() => {
    if (geometry.armCount === 4) return null;
    const pts: Point[] = [];
    for (let k = 0; k < geometry.armCount; k++) {
      const rect = getArmBackingRect(k, geometry.armCount, geometry.apothem, tileSize);
      pts.push(rect[1], rect[2]);
    }
    for (const yard of geometry.yards) {
      pts.push(...yard.polygon);
    }
    return pointsToSvgPoints(computeConvexHull(pts));
  }, [geometry, tileSize]);

  const renderYardRankBadge = (yard: YardGeometry) => {
    const player = armPlayers.get(yard.armIndex);
    if (!player || player.finishRank === null) return null;

    const spawnDist =
      geometry.armCount === 4
        ? tileSize * 0.9
        : Math.hypot(
            yard.spawnPoints[0].x - yard.spawnPoints[1].x,
            yard.spawnPoints[0].y - yard.spawnPoints[1].y,
          );
    const badgeW =
      geometry.armCount === 4
        ? tileSize * 2.55
        : Math.min(tileSize * 2.15, Math.max(tileSize * 1.45, spawnDist * 1.18));
    const badgeH = badgeW * 0.48;
    const style = getRankBadgeStyle(player.finishRank);
    const label = formatOrdinalRank(player.finishRank);
    const cx = yard.center.x;
    const cy = yard.center.y;

    return (
      <g
        key={`yard-rank-${yard.armIndex}`}
        transform={`translate(${cx.toFixed(2)}, ${cy.toFixed(2)})`}
        pointerEvents="none"
        data-testid={`yard-rank-${player.id}`}
      >
        <rect
          x={-badgeW / 2}
          y={-badgeH / 2 + 2}
          width={badgeW}
          height={badgeH}
          rx={badgeH / 2}
          fill="rgba(0, 0, 0, 0.35)"
        />
        <rect
          x={-badgeW / 2}
          y={-badgeH / 2}
          width={badgeW}
          height={badgeH}
          rx={badgeH / 2}
          fill={style.fill}
          stroke={style.stroke}
          strokeWidth={2}
        />
        <rect
          x={-badgeW / 2 + 3}
          y={-badgeH / 2 + 2.5}
          width={badgeW - 6}
          height={badgeH * 0.4}
          rx={badgeH * 0.2}
          fill={style.subFill}
          opacity={0.42}
        />
        <text
          x={0}
          y={1}
          textAnchor="middle"
          dominantBaseline="central"
          fill={style.textFill}
          fontSize={badgeH * 0.62}
          fontWeight={900}
          fontFamily="var(--font-display, system-ui, sans-serif)"
          letterSpacing="0.03em"
        >
          {player.finishRank === 1 ? `👑 ${label}` : label}
        </text>
      </g>
    );
  };

  return (
    <div
      className={`relative flex items-center justify-center w-full h-full ${shaking ? 'ludo-board-shake' : ''} ${className}`}
      data-testid="ludo-svg-board-container"
    >
      <svg
        viewBox={fullViewBox}
        className="w-full h-full max-w-full max-h-full select-none"
        role="img"
        aria-label={`Ludo ${gameState.config.playerCount}-player board`}
        data-testid="ludo-svg-board"
      >
        <BoardStaticSurface
          geometry={geometry}
          theme={theme}
          armColors={armColors}
          quickLockedArms={quickLockedArms}
          nGonHullPoints={nGonHullPoints}
          colorblindMode={colorblindMode}
          tileSize={tileSize}
          idPrefix={idPrefix}
        />

        {/* Animated 3D Pawns Layer */}
        <TokenLayer
          gameState={gameState}
          tileSize={tileSize}
          colorblindMode={colorblindMode}
          localPlayerId={localPlayerId}
          onSelectToken={onSelectToken}
          onTokenHop={onTokenHop}
          onCaptureImpact={handleCaptureImpact}
          muteBoardSfx={muteBoardSfx}
          idPrefix={idPrefix}
        />

        {/* Home Rank Badges for Finished Players (1st, 2nd, 3rd...) */}
        {geometry.yards.map(renderYardRankBadge)}

        {/* Capture BurstFX Overlay */}
        <CaptureFX bursts={bursts} />
      </svg>
    </div>
  );
};
