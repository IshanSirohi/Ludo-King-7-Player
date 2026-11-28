import { isSafeGlobalTile } from './boardGeometry';
import { areAllies, getGlobalTile } from './ludoEngine';
import type { GameState, Player } from './types';

function isInDanger(state: GameState, mover: Player, progress: number): boolean {
  if (progress < 0 || progress > state.trackLength - 2) return false;
  const g = getGlobalTile(mover.armIndex, progress, state.trackLength);
  if (g === null || isSafeGlobalTile(g)) return false;

  for (const other of state.players) {
    if (areAllies(mover, other, state.config.mode)) continue;
    for (const enemy of other.tokens) {
      const eg = getGlobalTile(other.armIndex, enemy.progress, state.trackLength);
      if (eg === null) continue;
      const dist = (g - eg + state.trackLength) % state.trackLength;
      if (dist >= 1 && dist <= 6) return true;
    }
  }
  return false;
}

function countCapturesAt(state: GameState, mover: Player, globalTile: number): { count: number; maxVictimRatio: number } {
  if (isSafeGlobalTile(globalTile)) return { count: 0, maxVictimRatio: 0 };
  let count = 0;
  let maxVictimRatio = 0;
  for (const other of state.players) {
    if (areAllies(mover, other, state.config.mode)) continue;
    for (const enemy of other.tokens) {
      const eg = getGlobalTile(other.armIndex, enemy.progress, state.trackLength);
      if (eg === globalTile) {
        count++;
        const ratio = Math.max(0, enemy.progress) / state.homeProgress;
        if (ratio > maxVictimRatio) maxVictimRatio = ratio;
      }
    }
  }
  return { count, maxVictimRatio };
}

export function scoreMove(state: GameState, tokenId: number): number {
  const mover = state.players[state.currentTurnIndex];
  const diceValue = state.diceValue;
  if (!mover || diceValue === null) return -Infinity;

  const token = mover.tokens.find((t) => t.id === tokenId);
  if (!token) return -Infinity;

  const fromProgress = token.progress;
  const toProgress = fromProgress === -1 ? 0 : fromProgress + diceValue;
  let score = 0;

  // Exact finish
  if (toProgress === state.homeProgress) {
    score += 100;
  }

  // Exit yard on 6
  if (fromProgress === -1 && toProgress === 0) {
    score += 40;
  }

  // Entering safe home column
  if (fromProgress <= state.trackLength - 2 && toProgress >= state.trackLength - 1 && toProgress < state.homeProgress) {
    score += 55;
  }

  const wasInDanger = isInDanger(state, mover, fromProgress);
  const willBeInDanger = isInDanger(state, mover, toProgress);

  const destGlobal = getGlobalTile(mover.armIndex, toProgress, state.trackLength);
  if (destGlobal !== null) {
    const captures = countCapturesAt(state, mover, destGlobal);
    if (captures.count > 0) {
      score += 85 + captures.maxVictimRatio * 25;
      if (state.config.mode === 'quick' && !mover.hasCaptured) {
        score += 95;
      }
    }

    if (isSafeGlobalTile(destGlobal)) {
      score += 45;
    }

    // Safe-pairs synergy
    if (state.config.safePairs && !isSafeGlobalTile(destGlobal)) {
      const hasSameColorMate = mover.tokens.some(
        (t) =>
          t.id !== tokenId &&
          getGlobalTile(mover.armIndex, t.progress, state.trackLength) === destGlobal,
      );
      if (hasSameColorMate) score += 20;
    }
  }

  // Escape danger bonus / step into danger penalty
  if (wasInDanger && !willBeInDanger) {
    score += 60;
  } else if (!wasInDanger && willBeInDanger) {
    score -= 35;
  }

  // Advance furthest safe (+progress tie-breaker)
  score += (toProgress / state.homeProgress) * 20;

  return score;
}

export function chooseBotMove(state: GameState): number {
  if (state.legalMoves.length === 0) {
    throw new Error('No legal moves available for bot');
  }
  let bestId = state.legalMoves[0];
  let bestScore = -Infinity;
  for (const tokenId of state.legalMoves) {
    const s = scoreMove(state, tokenId);
    if (s > bestScore) {
      bestScore = s;
      bestId = tokenId;
    }
  }
  return bestId;
}
