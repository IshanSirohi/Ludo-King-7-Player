import type { PlayerCount } from './types';

export interface Point {
  x: number;
  y: number;
}

export interface TileRect {
  id: string;
  armIndex: number;
  col: number;
  r: number;
  center: Point;
  corners: [Point, Point, Point, Point];
  globalTile: number | null;
  isSafe: boolean;
  isStar: boolean;
  startForArm: number | null;
  homeEntryForArm: number | null;
  homeColumnForArm: number | null;
}

export interface HomeTriangle {
  armIndex: number;
  vertices: [Point, Point, Point];
  center: Point;
}

export interface YardGeometry {
  armIndex: number;
  polygon: Point[];
  center: Point;
  innerBox: Point[];
  spawnPoints: [Point, Point, Point, Point];
  isSquare: boolean;
  angleRad: number;
}

export interface BoardViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
  viewBox: string;
}

export interface BoardGeometry {
  playerCount: PlayerCount;
  armCount: 4 | 5 | 6 | 7;
  activeArms: number[];
  tileSize: number;
  apothem: number;
  centerRadius: number;
  trackLength: number;
  homeProgress: number;
  outerTrackTiles: TileRect[];
  homeColumnTiles: TileRect[];
  homeTriangles: HomeTriangle[];
  yards: YardGeometry[];
  allTiles: TileRect[];
  viewBox: BoardViewBox;
}

export function getBoardArmCount(playerCount: PlayerCount): 4 | 5 | 6 | 7 {
  if (playerCount <= 4) return 4;
  return playerCount as 5 | 6 | 7;
}

export function getArmAssignment(playerCount: PlayerCount): number[] {
  switch (playerCount) {
    case 2:
      return [0, 2];
    case 3:
      return [0, 1, 2];
    case 4:
      return [0, 1, 2, 3];
    case 5:
      return [0, 1, 2, 3, 4];
    case 6:
      return [0, 1, 2, 3, 4, 5];
    case 7:
      return [0, 1, 2, 3, 4, 5, 6];
  }
}

export function isSafeGlobalTile(globalTile: number): boolean {
  const mod = ((globalTile % 13) + 13) % 13;
  return mod === 0 || mod === 8;
}

export function pointsToSvgPoints(points: readonly Point[]): string {
  return points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
}

function armBasis(armIndex: number, armCount: number): { theta: number; u: Point; v: Point } {
  const theta = -Math.PI / 2 + (2 * Math.PI * armIndex) / armCount;
  return {
    theta,
    u: { x: Math.sin(theta), y: -Math.cos(theta) },
    v: { x: Math.cos(theta), y: Math.sin(theta) },
  };
}

function wedgeBasis(thetaStart: number, armCount: number): { psi: number; u: Point; v: Point } {
  const psi = thetaStart + Math.PI / armCount;
  return {
    psi,
    u: { x: Math.sin(psi), y: -Math.cos(psi) },
    v: { x: Math.cos(psi), y: Math.sin(psi) },
  };
}

function addVec(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scaleVec(p: Point, s: number): Point {
  return { x: p.x * s, y: p.y * s };
}

function makeArmTile(
  armIndex: number,
  armCount: number,
  col: number,
  r: number,
  apothem: number,
  tileSize: number,
  meta: {
    id: string;
    globalTile: number | null;
    isSafe: boolean;
    isStar: boolean;
    startForArm: number | null;
    homeEntryForArm: number | null;
    homeColumnForArm: number | null;
  },
): TileRect {
  const { u, v } = armBasis(armIndex, armCount);
  const center = addVec(scaleVec(u, apothem + (r + 0.5) * tileSize), scaleVec(v, (col - 1) * tileSize));
  const corners: [Point, Point, Point, Point] = [
    addVec(scaleVec(u, apothem + r * tileSize), scaleVec(v, (col - 1.5) * tileSize)),
    addVec(scaleVec(u, apothem + (r + 1) * tileSize), scaleVec(v, (col - 1.5) * tileSize)),
    addVec(scaleVec(u, apothem + (r + 1) * tileSize), scaleVec(v, (col - 0.5) * tileSize)),
    addVec(scaleVec(u, apothem + r * tileSize), scaleVec(v, (col - 0.5) * tileSize)),
  ];
  return {
    id: meta.id,
    armIndex,
    col,
    r,
    center,
    corners,
    globalTile: meta.globalTile,
    isSafe: meta.isSafe,
    isStar: meta.isStar,
    startForArm: meta.startForArm,
    homeEntryForArm: meta.homeEntryForArm,
    homeColumnForArm: meta.homeColumnForArm,
  };
}

function buildYard(armIndex: number, armCount: number, apothem: number, tileSize: number): YardGeometry {
  const { theta } = armBasis(armIndex, armCount);
  const { psi, u: uw, v: vw } = wedgeBasis(theta, armCount);

  if (armCount === 4) {
    // Exact 6x6 corner square in the wedge adjacent to armIndex's start tile (col=2, r=4)
    const signX = Math.sin(psi) >= 0 ? 1 : -1;
    const signY = -Math.cos(psi) >= 0 ? 1 : -1;
    const center: Point = { x: 4.5 * tileSize * signX, y: 4.5 * tileSize * signY };
    const half = 3 * tileSize;
    const innerHalf = 2 * tileSize;
    const polygon: Point[] = [
      { x: center.x - half, y: center.y - half },
      { x: center.x + half, y: center.y - half },
      { x: center.x + half, y: center.y + half },
      { x: center.x - half, y: center.y + half },
    ];
    const innerBox: Point[] = [
      { x: center.x - innerHalf, y: center.y - innerHalf },
      { x: center.x + innerHalf, y: center.y - innerHalf },
      { x: center.x + innerHalf, y: center.y + innerHalf },
      { x: center.x - innerHalf, y: center.y + innerHalf },
    ];
    const spawnPoints: [Point, Point, Point, Point] = [
      { x: center.x - tileSize, y: center.y - tileSize },
      { x: center.x + tileSize, y: center.y - tileSize },
      { x: center.x - tileSize, y: center.y + tileSize },
      { x: center.x + tileSize, y: center.y + tileSize },
    ];
    return {
      armIndex,
      polygon,
      center,
      innerBox,
      spawnPoints,
      isSquare: true,
      angleRad: psi,
    };
  }

  // N in {5, 6, 7}: non-overlapping beveled house polygon strictly inside padded wedge
  const halfAngle = Math.PI / armCount;
  const sinH = Math.sin(halfAngle);
  const cosH = Math.cos(halfAngle);
  const armOuterR = apothem + 6 * tileSize;
  const armClearance = 1.5 * tileSize + 0.22 * tileSize;

  const rApex = armClearance / sinH;
  const rChord = armOuterR * cosH + armClearance * sinH;
  const rIn = rApex + 0.9 * tileSize;
  const rOuter = rChord - 0.35 * tileSize;
  const rCrown = armOuterR - 0.15 * tileSize;

  const maxHalfWidthAt = (r: number) => Math.max(0.2 * tileSize, (r * sinH - armClearance) / cosH);
  const wIn = maxHalfWidthAt(rIn) * 0.85;
  const wOuter = maxHalfWidthAt(rOuter);
  const wCrown = Math.max(0.55 * tileSize, wOuter * 0.55);

  const fromWedge = (r: number, s: number): Point => addVec(scaleVec(uw, r), scaleVec(vw, s));

  const polygon: Point[] = [
    fromWedge(rIn, -wIn),
    fromWedge(rIn, wIn),
    fromWedge(rOuter, wOuter),
    fromWedge(rCrown, wCrown),
    fromWedge(rCrown, -wCrown),
    fromWedge(rOuter, -wOuter),
  ];

  // Largest inscribed circle inside [rIn..rOuter] and the two padded arm edges
  const rCenter = (rOuter + armClearance) / (1 + sinH);
  const rInscribed = Math.min(rOuter - rCenter, rCenter - rIn * 0.95);
  const center = fromWedge(rCenter, 0);

  const boxHalf = 0.68 * rInscribed;
  const innerBox: Point[] = [
    fromWedge(rCenter - boxHalf, -boxHalf),
    fromWedge(rCenter - boxHalf, boxHalf),
    fromWedge(rCenter + boxHalf, boxHalf),
    fromWedge(rCenter + boxHalf, -boxHalf),
  ];

  const spawnDelta = 0.36 * rInscribed;
  const spawnPoints: [Point, Point, Point, Point] = [
    fromWedge(rCenter - spawnDelta, -spawnDelta),
    fromWedge(rCenter - spawnDelta, spawnDelta),
    fromWedge(rCenter + spawnDelta, -spawnDelta),
    fromWedge(rCenter + spawnDelta, spawnDelta),
  ];

  return {
    armIndex,
    polygon,
    center,
    innerBox,
    spawnPoints,
    isSquare: false,
    angleRad: psi,
  };
}

function getApothem(armCount: number, tileSize: number): number {
  return (3 * tileSize) / (2 * Math.tan(Math.PI / armCount));
}

interface OuterTileCoords {
  baseArm: number;
  offset: number;
  nextArm: number;
  armIndex: number;
  col: number;
  r: number;
}

function getOuterTileCoords(globalTile: number, armCount: number): OuterTileCoords {
  const baseArm = Math.floor(globalTile / 13);
  const offset = globalTile % 13;
  const nextArm = (baseArm + 1) % armCount;
  if (offset <= 4) {
    return { baseArm, offset, nextArm, armIndex: baseArm, col: 2, r: 4 - offset };
  }
  if (offset <= 10) {
    return { baseArm, offset, nextArm, armIndex: nextArm, col: 0, r: offset - 5 };
  }
  if (offset === 11) {
    return { baseArm, offset, nextArm, armIndex: nextArm, col: 1, r: 5 };
  }
  return { baseArm, offset, nextArm, armIndex: nextArm, col: 2, r: 5 };
}

const yardListCache = new Map<string, readonly YardGeometry[]>();

function getYards(armCount: number, tileSize: number): readonly YardGeometry[] {
  const key = `${armCount}:${tileSize}`;
  let cached = yardListCache.get(key);
  if (!cached) {
    const apothem = getApothem(armCount, tileSize);
    const list: YardGeometry[] = [];
    for (let k = 0; k < armCount; k++) {
      list.push(buildYard(k, armCount, apothem, tileSize));
    }
    if (yardListCache.size >= 64) {
      yardListCache.clear();
    }
    yardListCache.set(key, list);
    cached = list;
  }
  return cached;
}

export function getBoardViewBox(
  playerCount: PlayerCount,
  tileSize = 40,
  padding = tileSize * 0.25,
): BoardViewBox {
  const armCount = getBoardArmCount(playerCount);
  const apothem = getApothem(armCount, tileSize);
  const yards = getYards(armCount, tileSize);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePoint = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  for (let k = 0; k < armCount; k++) {
    const { u, v } = armBasis(k, armCount);
    const outerR = apothem + 6 * tileSize;
    includePoint(addVec(scaleVec(u, outerR), scaleVec(v, -1.5 * tileSize)));
    includePoint(addVec(scaleVec(u, outerR), scaleVec(v, 1.5 * tileSize)));
    for (const pt of yards[k].polygon) includePoint(pt);
  }

  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;

  const width = maxX - minX;
  const height = maxY - minY;
  return {
    minX,
    minY,
    width,
    height,
    viewBox: `${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`,
  };
}

export function getBoardGeometry(playerCount: PlayerCount, tileSize = 40): BoardGeometry {
  const armCount = getBoardArmCount(playerCount);
  const activeArms = getArmAssignment(playerCount);
  const apothem = getApothem(armCount, tileSize);
  const centerRadius = (3 * tileSize) / (2 * Math.sin(Math.PI / armCount));
  const trackLength = 13 * armCount;
  const homeProgress = trackLength + 4;

  const outerTrackTiles: TileRect[] = [];
  for (let g = 0; g < trackLength; g++) {
    const { baseArm, offset, nextArm, armIndex, col, r } = getOuterTileCoords(g, armCount);
    const startForArm = offset === 0 ? baseArm : null;
    const isStar = offset === 8;
    const homeEntryForArm = offset === 11 ? nextArm : null;

    outerTrackTiles.push(
      makeArmTile(armIndex, armCount, col, r, apothem, tileSize, {
        id: `track-${g}`,
        globalTile: g,
        isSafe: offset === 0 || offset === 8,
        isStar,
        startForArm,
        homeEntryForArm,
        homeColumnForArm: null,
      }),
    );
  }

  const homeColumnTiles: TileRect[] = [];
  for (let k = 0; k < armCount; k++) {
    for (let r = 4; r >= 0; r--) {
      homeColumnTiles.push(
        makeArmTile(k, armCount, 1, r, apothem, tileSize, {
          id: `home-${k}-${4 - r}`,
          globalTile: null,
          isSafe: true,
          isStar: false,
          startForArm: null,
          homeEntryForArm: null,
          homeColumnForArm: k,
        }),
      );
    }
  }

  const homeTriangles: HomeTriangle[] = [];
  for (let k = 0; k < armCount; k++) {
    const { u, v } = armBasis(k, armCount);
    const vLeft = addVec(scaleVec(u, apothem), scaleVec(v, -1.5 * tileSize));
    const vRight = addVec(scaleVec(u, apothem), scaleVec(v, 1.5 * tileSize));
    const center = scaleVec(u, (2 / 3) * apothem);
    homeTriangles.push({
      armIndex: k,
      vertices: [{ x: 0, y: 0 }, vLeft, vRight],
      center,
    });
  }

  const yards = [...getYards(armCount, tileSize)];
  const viewBox = getBoardViewBox(playerCount, tileSize);

  return {
    playerCount,
    armCount,
    activeArms,
    tileSize,
    apothem,
    centerRadius,
    trackLength,
    homeProgress,
    outerTrackTiles,
    homeColumnTiles,
    homeTriangles,
    yards,
    allTiles: [...outerTrackTiles, ...homeColumnTiles],
    viewBox,
  };
}

function getStackOffset(stackIndex: number, stackCount: number, radius: number): Point {
  if (stackCount <= 1) return { x: 0, y: 0 };
  if (stackCount === 2) {
    const dx = stackIndex === 0 ? -radius * 0.75 : radius * 0.75;
    return { x: dx, y: 0 };
  }
  const angle = -Math.PI / 2 + (2 * Math.PI * stackIndex) / stackCount;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

export function getTokenCoordinates(
  playerCount: PlayerCount,
  armIndex: number,
  progress: number,
  stackIndex = 0,
  stackCount = 1,
  tileSize = 40,
): Point {
  const armCount = getBoardArmCount(playerCount);
  const apothem = getApothem(armCount, tileSize);
  const trackLength = 13 * armCount;
  const homeProgress = trackLength + 4;

  if (progress < 0) {
    const yard = getYards(armCount, tileSize)[armIndex] ?? buildYard(armIndex, armCount, apothem, tileSize);
    return yard.spawnPoints[((stackIndex % 4) + 4) % 4];
  }

  if (progress >= homeProgress) {
    const { u } = armBasis(armIndex, armCount);
    const center = scaleVec(u, (2 / 3) * apothem);
    const offset = getStackOffset(stackIndex, stackCount, 0.24 * tileSize);
    return addVec(center, offset);
  }

  let baseCenter: Point;
  if (progress <= trackLength - 2) {
    const globalTile = (13 * armIndex + progress) % trackLength;
    const { armIndex: targetArm, col, r } = getOuterTileCoords(globalTile, armCount);
    const { u, v } = armBasis(targetArm, armCount);
    baseCenter = addVec(scaleVec(u, apothem + (r + 0.5) * tileSize), scaleVec(v, (col - 1) * tileSize));
  } else {
    // Home column: progress in [L-1 .. L+3] -> r = 4..0 at col=1
    const homeStep = progress - (trackLength - 1);
    const r = 4 - homeStep;
    const { u } = armBasis(armIndex, armCount);
    baseCenter = scaleVec(u, apothem + (r + 0.5) * tileSize);
  }

  const stackOffset = getStackOffset(stackIndex, stackCount, 0.19 * tileSize);
  return addVec(baseCenter, stackOffset);
}

export function getStepPath(fromProgress: number, toProgress: number): number[] {
  if (fromProgress < -1) return [];
  if (fromProgress === -1) return toProgress === 0 ? [0] : [];
  if (toProgress <= fromProgress) return [];
  const path: number[] = [];
  for (let p = fromProgress + 1; p <= toProgress; p++) {
    path.push(p);
  }
  return path;
}
