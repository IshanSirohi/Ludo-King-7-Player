import { describe, expect, it } from 'vitest';
import {
  getArmAssignment,
  getBoardArmCount,
  getBoardGeometry,
  getBoardViewBox,
  getStepPath,
  getTokenCoordinates,
  isSafeGlobalTile,
  type Point,
} from '../src/boardGeometry';
import type { PlayerCount } from '../src/types';

function pointInPolygon(pt: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function projectPolygon(poly: readonly Point[], axis: Point): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const p of poly) {
    const d = p.x * axis.x + p.y * axis.y;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

function polygonsOverlap(a: readonly Point[], b: readonly Point[], eps = 1e-4): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const edge = { x: p2.x - p1.x, y: p2.y - p1.y };
      const axis = { x: -edge.y, y: edge.x };
      const pa = projectPolygon(a, axis);
      const pb = projectPolygon(b, axis);
      if (pa.max <= pb.min + eps || pb.max <= pa.min + eps) {
        return false;
      }
    }
  }
  return true;
}

describe('boardGeometry', () => {
  it('maps playerCount 2..7 to exact board arm counts and arm assignments', () => {
    expect(getBoardArmCount(2)).toBe(4);
    expect(getBoardArmCount(3)).toBe(4);
    expect(getBoardArmCount(4)).toBe(4);
    expect(getBoardArmCount(5)).toBe(5);
    expect(getBoardArmCount(6)).toBe(6);
    expect(getBoardArmCount(7)).toBe(7);

    expect(getArmAssignment(2)).toEqual([0, 2]);
    expect(getArmAssignment(3)).toEqual([0, 1, 2]);
    expect(getArmAssignment(4)).toEqual([0, 1, 2, 3]);
    expect(getArmAssignment(5)).toEqual([0, 1, 2, 3, 4]);
    expect(getArmAssignment(6)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(getArmAssignment(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('produces exact 15x15 classic geometry for N=4 (52 outer tiles, 20 home tiles, 6x6 yards)', () => {
    const t = 40;
    const geom = getBoardGeometry(4, t);
    expect(geom.armCount).toBe(4);
    expect(geom.trackLength).toBe(52);
    expect(geom.homeProgress).toBe(56);
    expect(geom.outerTrackTiles).toHaveLength(52);
    expect(geom.homeColumnTiles).toHaveLength(20);
    expect(geom.allTiles).toHaveLength(72);
    expect(geom.apothem).toBeCloseTo(60, 6);

    // Raw board bounds without padding are exact [-300, 300] => 600x600 (15*t x 15*t)
    const rawBox = getBoardViewBox(4, t, 0);
    expect(rawBox.minX).toBeCloseTo(-300, 5);
    expect(rawBox.minY).toBeCloseTo(-300, 5);
    expect(rawBox.width).toBeCloseTo(600, 5);
    expect(rawBox.height).toBeCloseTo(600, 5);

    // Yards are exact 6x6 corner squares
    for (const yard of geom.yards) {
      expect(yard.isSquare).toBe(true);
      expect(yard.polygon).toHaveLength(4);
      const xs = yard.polygon.map((p) => p.x);
      const ys = yard.polygon.map((p) => p.y);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6 * t, 5);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(6 * t, 5);
    }

    // Arm 0 start tile (col=2, r=4) matches classic 15x15 cell (1, 6) => center (-240, -40)
    const start0 = geom.outerTrackTiles[0];
    expect(start0.isSafe).toBe(true);
    expect(start0.startForArm).toBe(0);
    expect(start0.center.x).toBeCloseTo(-240, 5);
    expect(start0.center.y).toBeCloseTo(-40, 5);

    // Arm 0 star offset 8 matches classic 15x15 cell (6, 2) => center (-40, -200)
    const star0 = geom.outerTrackTiles[8];
    expect(star0.isSafe).toBe(true);
    expect(star0.isStar).toBe(true);
    expect(star0.center.x).toBeCloseTo(-40, 5);
    expect(star0.center.y).toBeCloseTo(-200, 5);

    // Home entry arrow for arm 1 is offset 11 => (7, 0) => center (0, -280)
    const entry1 = geom.outerTrackTiles[11];
    expect(entry1.homeEntryForArm).toBe(1);
    expect(entry1.center.x).toBeCloseTo(0, 5);
    expect(entry1.center.y).toBeCloseTo(-280, 5);
  });

  it.each<[PlayerCount, number]>([
    [4, 52],
    [5, 65],
    [6, 78],
    [7, 91],
  ])('builds valid non-overlapping geometry for %iP (L=%i)', (playerCount, expectedLen) => {
    const geom = getBoardGeometry(playerCount, 40);
    expect(geom.trackLength).toBe(expectedLen);
    expect(geom.outerTrackTiles).toHaveLength(expectedLen);
    expect(geom.homeColumnTiles).toHaveLength(5 * geom.armCount);
    expect(geom.homeTriangles).toHaveLength(geom.armCount);
    expect(geom.yards).toHaveLength(geom.armCount);

    // No NaNs anywhere in viewBox, tiles, triangles, yards, or spawn points
    expect(Number.isFinite(geom.viewBox.width)).toBe(true);
    expect(Number.isFinite(geom.viewBox.height)).toBe(true);

    for (const tile of geom.allTiles) {
      expect(Number.isFinite(tile.center.x)).toBe(true);
      expect(Number.isFinite(tile.center.y)).toBe(true);
      for (const c of tile.corners) {
        expect(Number.isFinite(c.x)).toBe(true);
        expect(Number.isFinite(c.y)).toBe(true);
      }
    }

    // Yards do not overlap each other and do not overlap any track/home tile
    for (let i = 0; i < geom.yards.length; i++) {
      const yard = geom.yards[i];
      for (const pt of yard.polygon) {
        expect(Number.isFinite(pt.x)).toBe(true);
        expect(Number.isFinite(pt.y)).toBe(true);
      }
      for (const sp of yard.spawnPoints) {
        expect(pointInPolygon(sp, yard.polygon)).toBe(true);
      }
      for (let j = i + 1; j < geom.yards.length; j++) {
        expect(polygonsOverlap(yard.polygon, geom.yards[j].polygon)).toBe(false);
      }
      for (const tile of geom.allTiles) {
        expect(polygonsOverlap(yard.polygon, tile.corners)).toBe(false);
      }
    }

    // Track and home tiles do not overlap each other
    for (let i = 0; i < geom.allTiles.length; i++) {
      for (let j = i + 1; j < geom.allTiles.length; j++) {
        expect(polygonsOverlap(geom.allTiles[i].corners, geom.allTiles[j].corners)).toBe(false);
      }
    }
  });

  it('marks Start (mod 0) and Star (mod 8) tiles as safe across all N', () => {
    for (let g = 0; g < 91; g++) {
      const expected = g % 13 === 0 || g % 13 === 8;
      expect(isSafeGlobalTile(g)).toBe(expected);
    }
  });

  it('computes token coordinates across yard, outer track, home column, home triangle, and stacks', () => {
    const yard0 = getTokenCoordinates(4, 0, -1, 0, 1, 40);
    const yard1 = getTokenCoordinates(4, 0, -1, 1, 1, 40);
    expect(yard0).not.toEqual(yard1);

    const start = getTokenCoordinates(4, 0, 0, 0, 1, 40);
    expect(start.x).toBeCloseTo(-240, 5);
    expect(start.y).toBeCloseTo(-40, 5);

    const stackA = getTokenCoordinates(4, 0, 0, 0, 2, 40);
    const stackB = getTokenCoordinates(4, 0, 0, 1, 2, 40);
    expect(stackA.x).toBeLessThan(stackB.x);

    const homeColFirst = getTokenCoordinates(4, 0, 51, 0, 1, 40);
    expect(homeColFirst.x).toBeCloseTo(-240, 5);
    expect(homeColFirst.y).toBeCloseTo(0, 5);

    const finished = getTokenCoordinates(4, 0, 56, 0, 1, 40);
    expect(finished.x).toBeCloseTo(-40, 5);
    expect(finished.y).toBeCloseTo(0, 5);

    // 7-player token coordinates remain finite through entire track and finish
    const p7Track = getTokenCoordinates(7, 6, 89, 0, 1, 40);
    const p7Finish = getTokenCoordinates(7, 6, 95, 2, 4, 40);
    expect(Number.isFinite(p7Track.x)).toBe(true);
    expect(Number.isFinite(p7Finish.y)).toBe(true);
  });

  it('returns exact tile-by-tile hop paths from getStepPath', () => {
    expect(getStepPath(-1, 0)).toEqual([0]);
    expect(getStepPath(10, 14)).toEqual([11, 12, 13, 14]);
    expect(getStepPath(5, 5)).toEqual([]);
    expect(getStepPath(-2, 1)).toEqual([]);
    expect(getStepPath(-1, 3)).toEqual([]);
    expect(getStepPath(8, 3)).toEqual([]);
  });

  it('memoizes yard geometry per (armCount, tileSize)', () => {
    const first = getBoardGeometry(5, 40);
    const second = getBoardGeometry(5, 40);
    expect(first.yards[0]).toBe(second.yards[0]);
  });
});
