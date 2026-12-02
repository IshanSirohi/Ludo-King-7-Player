import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  getStepPath,
  getTokenCoordinates,
  type GameState,
  type Player,
  type Point,
} from '@ludo/shared';
import { soundEngine } from '../../audio/soundEngine';
import { getPlayerColor } from '../../themes/themes';
import type { CaptureBurst } from './CaptureFX';
import { ColorblindGlyph } from './boardSymbols';

export interface TokenLayerProps {
  gameState: GameState;
  tileSize: number;
  colorblindMode?: boolean;
  localPlayerId?: string | null;
  onSelectToken?: (tokenId: number) => void;
  onTokenHop?: (stepIndex: number) => void;
  onCaptureImpact?: (burst: CaptureBurst) => void;
  muteBoardSfx?: boolean;
  idPrefix: string;
}

const STEP_MS = 100;
const REVERSE_GLIDE_MS = 300;

interface ForwardAnim {
  kind: 'forward';
  armIndex: number;
  waypointsPx: Point[];
  fromYard: boolean;
  fromScale: number;
  startTime: number;
  stepMs: number;
  lastSoundStep: number;
}

interface CaptureAnim {
  kind: 'capture';
  key: string;
  armIndex: number;
  fromPt: Point;
  startTime: number;
  delayMs: number;
  durationMs: number;
  impactFired: boolean;
  colorPrimary: string;
  colorLight: string;
}

type TokenAnim = ForwardAnim | CaptureAnim;

function formatCssPose(coord: Point, relScale: number): string {
  const x = coord.x.toFixed(2);
  const y = coord.y.toFixed(2);
  return Math.abs(relScale - 1) > 0.002
    ? `translate(${x}px, ${y}px) scale(${relScale.toFixed(3)})`
    : `translate(${x}px, ${y}px)`;
}

function clearTokenCssTransform(el: SVGGElement | undefined): void {
  if (!el) return;
  el.style.transform = '';
  el.style.willChange = '';
}

function tokenKey(playerId: string, tokenId: number): string {
  return `${playerId}:${tokenId}`;
}

function getStackGroupKey(player: Player, progress: number, tokenId: number, trackLength: number, homeProgress: number): string {
  if (progress < 0) return `yard:${player.armIndex}:${tokenId}`;
  if (progress <= trackLength - 2) {
    const globalTile = (13 * player.armIndex + progress) % trackLength;
    return `outer:${globalTile}`;
  }
  if (progress < homeProgress) return `homecol:${player.armIndex}:${progress}`;
  return `home:${player.armIndex}`;
}

function getYardPawnScale(playerCount: number): number {
  if (playerCount <= 4) return 0.96;
  if (playerCount === 5) return 0.88;
  if (playerCount === 6) return 0.82;
  return 0.76;
}

function getStackScale(stackCount: number, progress: number, playerCount: number): number {
  if (progress < 0) return getYardPawnScale(playerCount);
  if (stackCount <= 1) return 1;
  if (stackCount <= 4) return 0.72;
  return 0.58;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function evaluateAnimPose(
  anim: TokenAnim,
  restCoord: Point,
  restScale: number,
  tileSize: number,
  frameNow: number,
): { coord: Point; relScale: number } {
  if (anim.kind === 'forward') {
    const totalSteps = anim.waypointsPx.length - 1;
    const elapsed = anim.startTime < 0 ? 0 : Math.max(0, frameNow - anim.startTime);
    const rawStep = Math.min(totalSteps - 0.0001, elapsed / anim.stepMs);
    const stepIdx = Math.floor(rawStep);
    const u = rawStep - stepIdx;
    // Blended cosine ease softens corners while preserving brisk hop cadence
    const moveU = 0.65 * u + 0.35 * (0.5 - 0.5 * Math.cos(Math.PI * u));

    const p0 = anim.waypointsPx[stepIdx];
    const p1 = stepIdx === totalSteps - 1 ? restCoord : anim.waypointsPx[stepIdx + 1];

    const hopWave = Math.sin(Math.PI * u);
    const hopHeight = tileSize * 0.42 * hopWave;
    const startScale = anim.fromYard && stepIdx === 0 ? anim.fromScale : restScale;
    const baseScale = lerp(startScale, restScale, u);
    const scale = baseScale * (1 + 0.22 * hopWave);
    return {
      coord: {
        x: lerp(p0.x, p1.x, moveU),
        y: lerp(p0.y, p1.y, moveU) - hopHeight,
      },
      relScale: restScale > 0 ? scale / restScale : 1,
    };
  }

  const elapsed = anim.startTime < 0 ? 0 : Math.max(0, frameNow - anim.startTime);
  const fromPt = anim.fromPt;
  if (elapsed < anim.delayMs) {
    return {
      coord: fromPt,
      relScale: restScale > 0 ? 1 / restScale : 1,
    };
  }
  const u = Math.min(1, (elapsed - anim.delayMs) / anim.durationMs);
  const eased = easeOutCubic(u);
  const arc = Math.sin(Math.PI * u) * tileSize * 0.52;
  const scale = lerp(1, restScale, eased) * (1 + 0.14 * Math.sin(Math.PI * u));
  return {
    coord: {
      x: lerp(fromPt.x, restCoord.x, eased),
      y: lerp(fromPt.y, restCoord.y, eased) - arc,
    },
    relScale: restScale > 0 ? scale / restScale : 1,
  };
}

export const TokenLayer: React.FC<TokenLayerProps> = React.memo(({
  gameState,
  tileSize,
  colorblindMode = false,
  localPlayerId,
  onSelectToken,
  onTokenHop,
  onCaptureImpact,
  muteBoardSfx = false,
  idPrefix,
}) => {
  const animMapRef = useRef<Map<string, TokenAnim>>(new Map());
  const tokenGroupRefs = useRef<Map<string, SVGGElement>>(new Map());
  const tokenRestRef = useRef<Map<string, { coord: Point; scale: number }>>(new Map());
  const prevSnapshotRef = useRef<{
    roomCode: string;
    turnSeq: number;
    positions: Map<string, number>;
  } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [animTick, setAnimTick] = useState(0);

  const onTokenHopRef = useRef(onTokenHop);
  onTokenHopRef.current = onTokenHop;
  const onCaptureImpactRef = useRef(onCaptureImpact);
  onCaptureImpactRef.current = onCaptureImpact;
  const muteSfxRef = useRef(muteBoardSfx);
  muteSfxRef.current = muteBoardSfx;
  const tileSizeRef = useRef(tileSize);
  tileSizeRef.current = tileSize;

  // Detect progress transitions before browser paint to prevent a 1-frame teleport flash
  useLayoutEffect(() => {
    const nextPositions = new Map<string, number>();
    for (const p of gameState.players) {
      for (const t of p.tokens) {
        nextPositions.set(tokenKey(p.id, t.id), t.progress);
      }
    }

    const prev = prevSnapshotRef.current;
    if (
      !prev ||
      prev.roomCode !== gameState.roomCode ||
      gameState.turnSeq < prev.turnSeq ||
      gameState.turnSeq - prev.turnSeq > 2
    ) {
      const hadAnims = animMapRef.current.size > 0;
      for (const key of animMapRef.current.keys()) {
        clearTokenCssTransform(tokenGroupRefs.current.get(key));
      }
      animMapRef.current.clear();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      prevSnapshotRef.current = {
        roomCode: gameState.roomCode,
        turnSeq: gameState.turnSeq,
        positions: nextPositions,
      };
      if (hadAnims) {
        setAnimTick((n) => (n + 1) % 1_000_000);
      }
      return;
    }

    const playerCount = gameState.config.playerCount;
    let maxForwardMs = 0;
    let addedAnim = false;
    const pendingCaptures: Array<{ player: Player; tokenId: number; fromProgress: number }> = [];

    for (const p of gameState.players) {
      for (const t of p.tokens) {
        const key = tokenKey(p.id, t.id);
        const prevProg = prev.positions.get(key);
        if (prevProg === undefined || prevProg === t.progress) continue;

        if (t.progress > prevProg) {
          const steps = getStepPath(prevProg, t.progress);
          if (steps.length > 0 && steps.length <= 18) {
            const totalMs = steps.length * STEP_MS;
            if (totalMs > maxForwardMs) maxForwardMs = totalMs;
            const waypointsPx = [prevProg, ...steps].map((wp, idx) =>
              getTokenCoordinates(
                playerCount,
                p.armIndex,
                wp,
                idx === 0 && wp < 0 ? t.id : 0,
                1,
                tileSize,
              ),
            );
            animMapRef.current.set(key, {
              kind: 'forward',
              armIndex: p.armIndex,
              waypointsPx,
              fromYard: prevProg < 0,
              fromScale: prevProg < 0 ? getYardPawnScale(playerCount) : 1,
              startTime: -1,
              stepMs: STEP_MS,
              lastSoundStep: -1,
            });
            addedAnim = true;
          }
        } else if (prevProg >= 0 && t.progress === -1) {
          pendingCaptures.push({ player: p, tokenId: t.id, fromProgress: prevProg });
        }
      }
    }

    for (const cap of pendingCaptures) {
      const key = tokenKey(cap.player.id, cap.tokenId);
      const spec = getPlayerColor(cap.player.color);
      animMapRef.current.set(key, {
        kind: 'capture',
        key,
        armIndex: cap.player.armIndex,
        fromPt: getTokenCoordinates(playerCount, cap.player.armIndex, cap.fromProgress, 0, 1, tileSize),
        startTime: -1,
        delayMs: maxForwardMs,
        durationMs: REVERSE_GLIDE_MS,
        impactFired: false,
        colorPrimary: spec.primary,
        colorLight: spec.light,
      });
      addedAnim = true;
    }

    prevSnapshotRef.current = {
      roomCode: gameState.roomCode,
      turnSeq: gameState.turnSeq,
      positions: nextPositions,
    };

    if (addedAnim) {
      // Paint frame-0 pose on GPU layer before first browser composite so pawns never flash at restCoord
      for (const [key, anim] of animMapRef.current.entries()) {
        if (anim.startTime >= 0) continue;
        const el = tokenGroupRefs.current.get(key);
        const rest = tokenRestRef.current.get(key);
        if (el && rest) {
          const pose = evaluateAnimPose(anim, rest.coord, rest.scale, tileSize, 0);
          el.style.willChange = 'transform';
          el.style.transform = formatCssPose(pose.coord, pose.relScale);
        }
      }
      setAnimTick((n) => (n + 1) % 1_000_000);
    }

    if (animMapRef.current.size > 0 && rafRef.current === null) {
      const loop = (frameNow: number) => {
        let activeCount = 0;
        let finishedAny = false;
        const ts = tileSizeRef.current;

        for (const [key, anim] of animMapRef.current.entries()) {
          if (anim.startTime < 0) {
            anim.startTime = frameNow;
          }

          if (anim.kind === 'forward') {
            const totalSteps = anim.waypointsPx.length - 1;
            const elapsed = frameNow - anim.startTime;
            const stepIdx = Math.min(totalSteps - 1, Math.max(0, Math.floor(elapsed / anim.stepMs)));

            if (elapsed >= 0 && stepIdx > anim.lastSoundStep && !muteSfxRef.current) {
              anim.lastSoundStep = stepIdx;
              if (onTokenHopRef.current) {
                onTokenHopRef.current(stepIdx);
              } else {
                soundEngine.tokenHop(stepIdx);
              }
            }

            if (elapsed >= totalSteps * anim.stepMs) {
              animMapRef.current.delete(key);
              finishedAny = true;
            } else {
              activeCount++;
            }
          } else {
            const elapsed = frameNow - anim.startTime;
            if (elapsed >= anim.delayMs && !anim.impactFired) {
              anim.impactFired = true;
              onCaptureImpactRef.current?.({
                id: `${anim.key}-${Math.round(frameNow)}`,
                x: anim.fromPt.x,
                y: anim.fromPt.y,
                primaryColor: anim.colorPrimary,
                lightColor: anim.colorLight,
                tileSize: ts,
              });
            }
            if (elapsed >= anim.delayMs + anim.durationMs) {
              animMapRef.current.delete(key);
              finishedAny = true;
            } else {
              activeCount++;
            }
          }

          // Drive active pawn via GPU-composited CSS transform (zero per-frame SVG attr re-rasterization)
          const el = tokenGroupRefs.current.get(key);
          const rest = tokenRestRef.current.get(key);
          if (el) {
            if (animMapRef.current.has(key) && rest) {
              const pose = evaluateAnimPose(anim, rest.coord, rest.scale, ts, frameNow);
              el.style.willChange = 'transform';
              el.style.transform = formatCssPose(pose.coord, pose.relScale);
            } else {
              clearTokenCssTransform(el);
            }
          }
        }

        if (activeCount > 0) {
          rafRef.current = requestAnimationFrame(loop);
        } else {
          rafRef.current = null;
          if (finishedAny) {
            setAnimTick((n) => (n + 1) % 1_000_000);
          }
        }
      };

      rafRef.current = requestAnimationFrame(loop);
    }
  }, [gameState, tileSize]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const currentMover = gameState.players[gameState.currentTurnIndex];
  const activeRoller = gameState.players[gameState.activeRollerIndex];
  const isMovingPhase = gameState.status === 'playing' && gameState.phase === 'moving';
  const legalSet = useMemo(() => new Set(gameState.legalMoves), [gameState.legalMoves]);
  const isLocalInteractiveTurn =
    isMovingPhase &&
    Boolean(currentMover) &&
    !currentMover.isBot &&
    (localPlayerId == null ||
      currentMover.id === localPlayerId ||
      (activeRoller?.id === localPlayerId &&
        currentMover.teamId !== undefined &&
        activeRoller.teamId === currentMover.teamId));

  // Count legal tokens sharing identical progress for the `x2` stack badge
  const legalProgressStats = useMemo(() => {
    const counts = new Map<number, number>();
    const lastTokenId = new Map<number, number>();
    if (!isMovingPhase || !currentMover) return { counts, lastTokenId };
    for (const t of currentMover.tokens) {
      if (!legalSet.has(t.id)) continue;
      counts.set(t.progress, (counts.get(t.progress) ?? 0) + 1);
      lastTokenId.set(t.progress, t.id);
    }
    return { counts, lastTokenId };
  }, [currentMover, isMovingPhase, legalSet]);

  // Build stacked token descriptors
  const renderedTokens = useMemo(() => {
    const groups = new Map<
      string,
      Array<{ player: Player; tokenId: number; progress: number; isLegal: boolean }>
    >();

    for (const player of gameState.players) {
      const isMover = currentMover?.id === player.id;
      for (const token of player.tokens) {
        const isLegal = isMovingPhase && isMover && legalSet.has(token.id);
        const gKey = getStackGroupKey(
          player,
          token.progress,
          token.id,
          gameState.trackLength,
          gameState.homeProgress,
        );
        const list = groups.get(gKey) ?? [];
        list.push({ player, tokenId: token.id, progress: token.progress, isLegal });
        groups.set(gKey, list);
      }
    }

    const items: Array<{
      key: string;
      player: Player;
      tokenId: number;
      progress: number;
      isLegal: boolean;
      isInteractive: boolean;
      x: number;
      y: number;
      scale: number;
      relScale: number;
      liftProgress: number;
      stackCountBadge: number | null;
      zRank: number;
    }> = [];

    const now = performance.now();
    const nextRest = new Map<string, { coord: Point; scale: number }>();

    for (const list of groups.values()) {
      // Non-legal tokens paint first; legal tokens paint on top
      list.sort((a, b) => {
        if (a.isLegal !== b.isLegal) return a.isLegal ? 1 : -1;
        if (a.player.seatIndex !== b.player.seatIndex) return a.player.seatIndex - b.player.seatIndex;
        return a.tokenId - b.tokenId;
      });

      const stackCount = list.length;
      list.forEach((entry, stackIdx) => {
        const key = tokenKey(entry.player.id, entry.tokenId);
        const anim = animMapRef.current.get(key);
        const baseScale = getStackScale(stackCount, entry.progress, gameState.config.playerCount);

        const restCoord: Point = getTokenCoordinates(
          gameState.config.playerCount,
          entry.player.armIndex,
          entry.progress,
          entry.progress < 0 ? entry.tokenId : stackIdx,
          entry.progress < 0 ? 1 : stackCount,
          tileSize,
        );
        nextRest.set(key, { coord: restCoord, scale: baseScale });

        let coord = restCoord;
        let relScale = 1;
        const liftProgress = 0;

        if (anim) {
          const pose = evaluateAnimPose(
            anim,
            restCoord,
            baseScale,
            tileSize,
            now,
          );
          coord = pose.coord;
          relScale = pose.relScale;
        }

        const legalCount = entry.isLegal ? legalProgressStats.counts.get(entry.progress) ?? 1 : 0;
        const isTopLegal =
          entry.isLegal &&
          legalCount >= 2 &&
          legalProgressStats.lastTokenId.get(entry.progress) === entry.tokenId;

        const isAnimating = Boolean(anim);
        items.push({
          key,
          player: entry.player,
          tokenId: entry.tokenId,
          progress: entry.progress,
          isLegal: entry.isLegal,
          isInteractive: entry.isLegal && isLocalInteractiveTurn && !isAnimating,
          x: coord.x,
          y: coord.y,
          scale: baseScale,
          relScale,
          liftProgress,
          stackCountBadge: isTopLegal ? legalCount : null,
          zRank: isAnimating ? 3 : entry.isLegal ? 2 : 1,
        });
      });
    }

    tokenRestRef.current = nextRest;
    items.sort((a, b) => a.zRank - b.zRank || a.y - b.y);
    return items;
  }, [
    gameState,
    tileSize,
    currentMover,
    isMovingPhase,
    legalSet,
    isLocalInteractiveTurn,
    legalProgressStats,
    animTick,
  ]);

  const pawnRadius = tileSize * 0.4;

  return (
    <g>
      {renderedTokens.map((item) => {
        const spec = getPlayerColor(item.player.color);
        const r = pawnRadius * item.scale;
        const shadowScale = Math.max(0.55, 1 - item.liftProgress * 0.38);
        const shadowOpacity = Math.max(0.18, 0.36 - item.liftProgress * 0.16);
        const showHalo = item.isLegal;

        return (
          <g
            key={item.key}
            ref={(el) => {
              if (el) tokenGroupRefs.current.set(item.key, el);
              else tokenGroupRefs.current.delete(item.key);
            }}
            transform={
              item.relScale !== 1
                ? `translate(${item.x.toFixed(2)}, ${item.y.toFixed(2)}) scale(${item.relScale.toFixed(3)})`
                : `translate(${item.x.toFixed(2)}, ${item.y.toFixed(2)})`
            }
            onClick={
              item.isInteractive && onSelectToken
                ? (e) => {
                    e.stopPropagation();
                    onSelectToken(item.tokenId);
                  }
                : undefined
            }
            style={{
              cursor: item.isInteractive ? 'pointer' : 'default',
              transformBox: 'fill-box',
              transformOrigin: '50% 62%',
            }}
            data-testid={`token-${item.player.id}-${item.tokenId}`}
            data-legal={item.isLegal ? 'true' : 'false'}
          >
            {/* Pulsing rotating concentric halo for legal movable tokens */}
            {showHalo && (
              <g pointerEvents="none">
                <circle
                  cx={0}
                  cy={r * 0.14}
                  r={r * 1.28}
                  fill={spec.glow}
                  opacity={0.48}
                />
                <g transform={`translate(0, ${(r * 0.14).toFixed(2)})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={r * 1.18}
                    fill="none"
                    stroke="#FFD000"
                    strokeWidth={2.2}
                    strokeDasharray={`${(r * 0.55).toFixed(1)} ${(r * 0.35).toFixed(1)}`}
                    className="ludo-halo-spin"
                  />
                </g>
              </g>
            )}

            {/* Ground shadow */}
            <ellipse
              cx={0}
              cy={r * 0.36 + item.liftProgress * tileSize * 0.32}
              rx={r * 0.88 * shadowScale}
              ry={r * 0.4 * shadowScale}
              fill={`rgba(0, 0, 0, ${shadowOpacity.toFixed(2)})`}
              pointerEvents="none"
            />

            {/* Pawn body group (bounces gently when legal) */}
            <g className={item.isInteractive ? 'ludo-token-bob' : undefined}>
              {/* Flared 3D pawn pedestal base */}
              <ellipse
                cx={0}
                cy={r * 0.24}
                rx={r * 0.82}
                ry={r * 0.38}
                fill={spec.dark}
                stroke="#FFFFFF"
                strokeWidth={Math.max(1.2, r * 0.09)}
              />
              <path
                d={`M ${-r * 0.72} ${r * 0.2} Q ${-r * 0.56} ${-r * 0.12} ${-r * 0.32} ${-r * 0.38} L ${r * 0.32} ${-r * 0.38} Q ${r * 0.56} ${-r * 0.12} ${r * 0.72} ${r * 0.2} A ${r * 0.72} ${r * 0.3} 0 0 1 ${-r * 0.72} ${r * 0.2} Z`}
                fill={`url(#${idPrefix}-pawn-body-${item.player.color})`}
                stroke={spec.dark}
                strokeWidth={1.1}
              />

              {/* Collar rim */}
              <ellipse
                cx={0}
                cy={-r * 0.36}
                rx={r * 0.42}
                ry={r * 0.16}
                fill={spec.highlight}
                stroke={spec.dark}
                strokeWidth={0.9}
              />

              {/* Glossy spherical pawn head */}
              <circle
                cx={0}
                cy={-r * 0.68}
                r={r * 0.58}
                fill={`url(#${idPrefix}-pawn-head-${item.player.color})`}
                stroke="#FFFFFF"
                strokeWidth={Math.max(1.2, r * 0.08)}
              />

              {/* Specular highlight glint */}
              <ellipse
                cx={-r * 0.2}
                cy={-r * 0.88}
                rx={r * 0.2}
                ry={r * 0.11}
                transform={`rotate(-28 ${(-r * 0.2).toFixed(2)} ${(-r * 0.88).toFixed(2)})`}
                fill="rgba(255, 255, 255, 0.68)"
                pointerEvents="none"
              />

              {/* Colorblind symbol inside pawn head */}
              {colorblindMode && (
                <ColorblindGlyph
                  shape={spec.symbol}
                  x={0}
                  y={-r * 0.67}
                  size={r * 0.72}
                  fill="#FFFFFF"
                  stroke={spec.dark}
                  strokeWidth={1.15}
                />
              )}
            </g>

            {/* Stacked same-player legal count badge (`x2`, `x3`, `x4`) */}
            {item.stackCountBadge !== null && (
              <g transform={`translate(${(r * 0.78).toFixed(2)}, ${(-r * 1.05).toFixed(2)})`} pointerEvents="none">
                <rect
                  x={-11}
                  y={-8.5}
                  width={22}
                  height={17}
                  rx={8.5}
                  fill="#0F172A"
                  stroke="#FFD000"
                  strokeWidth={1.5}
                />
                <text
                  x={0}
                  y={3.8}
                  textAnchor="middle"
                  fill="#FFF3A1"
                  fontSize="10.5"
                  fontWeight="800"
                  fontFamily="system-ui, sans-serif"
                >
                  x{item.stackCountBadge}
                </text>
              </g>
            )}

            {/* Generous invisible hit circle for mobile & desktop touch ergonomics */}
            {item.isInteractive && (
              <circle cx={0} cy={-r * 0.25} r={Math.max(r * 1.45, tileSize * 0.5)} fill="transparent" />
            )}
          </g>
        );
      })}
    </g>
  );
});
