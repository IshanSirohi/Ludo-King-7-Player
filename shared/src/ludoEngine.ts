import { getArmAssignment, getBoardArmCount, isSafeGlobalTile } from './boardGeometry';
import type {
  CapturedTokenInfo,
  ColorIndex,
  GameState,
  LastMoveInfo,
  Player,
  RoomConfig,
} from './types';

export interface InitPlayerInput {
  id: string;
  name: string;
  avatar: string;
  country?: string;
  color: ColorIndex;
  isBot: boolean;
  ready?: boolean;
  connected?: boolean;
  autoMove?: boolean;
}

export interface RollResult {
  state: GameState;
  diceValue: number;
  legalMoves: number[];
  threeSixesForfeited: boolean;
  turnPassed: boolean;
}

export interface MoveResult {
  state: GameState;
  move: LastMoveInfo;
  matchFinished: boolean;
}

export function getTurnDurationMs(mode: RoomConfig['mode']): number {
  return mode === 'quick' || mode === 'rush' ? 12_000 : 18_000;
}

export function getGlobalTile(armIndex: number, progress: number, trackLength: number): number | null {
  if (progress < 0 || progress > trackLength - 2) return null;
  return (13 * armIndex + progress) % trackLength;
}

export function createGameState(
  roomCode: string,
  config: RoomConfig,
  playerInputs: InitPlayerInput[],
  nowMs = Date.now(),
): GameState {
  if (playerInputs.length < config.playerCount) {
    throw new Error(`Expected at least ${config.playerCount} players, received ${playerInputs.length}`);
  }
  if (config.mode === 'teamup' && config.playerCount !== 4 && config.playerCount !== 6) {
    throw new Error(`Team-Up mode requires 4 or 6 players, received ${config.playerCount}`);
  }

  const arms = getArmAssignment(config.playerCount);
  const armCount = getBoardArmCount(config.playerCount);
  const trackLength = 13 * armCount;
  const homeProgress = trackLength + 4;
  const turnDurationMs = getTurnDurationMs(config.mode);

  const players: Player[] = playerInputs.slice(0, config.playerCount).map((p, idx) => {
    const armIndex = arms[idx];
    const isQuick = config.mode === 'quick';
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      country: p.country,
      color: p.color,
      armIndex,
      seatIndex: idx,
      teamId: config.mode === 'teamup' ? ((armIndex % 2) as 0 | 1) : undefined,
      isBot: p.isBot,
      connected: p.connected ?? true,
      ready: p.ready ?? true,
      tokens: [0, 1, 2, 3].map((id) => ({
        id,
        progress: isQuick && id === 0 ? 0 : -1,
      })),
      hasCaptured: false,
      finishedTokens: 0,
      finishRank: null,
      afkLives: 3,
      autoMove: p.autoMove ?? false,
    };
  });

  return {
    roomCode,
    status: 'playing',
    config,
    trackLength,
    homeProgress,
    players,
    currentTurnIndex: 0,
    activeRollerIndex: 0,
    phase: 'rolling',
    diceValue: null,
    consecutiveSixes: 0,
    legalMoves: [],
    turnDeadline: nowMs + turnDurationMs,
    turnDurationMs,
    turnSeq: 0,
    finishOrder: [],
    winningTeam: null,
    lastMove: null,
  };
}

export function areAllies(a: Player, b: Player, mode: RoomConfig['mode']): boolean {
  if (a.id === b.id) return true;
  return mode === 'teamup' && a.teamId !== undefined && a.teamId === b.teamId;
}

/** Returns true if an opponent (non-ally) holds a safePairs blockade (2+ same-color tokens) on globalTile. */
export function isBlockadedTile(state: GameState, mover: Player, globalTile: number): boolean {
  if (!state.config.safePairs) return false;
  if (isSafeGlobalTile(globalTile)) return false;

  for (const other of state.players) {
    if (areAllies(mover, other, state.config.mode)) continue;
    let countOnTile = 0;
    for (const token of other.tokens) {
      const g = getGlobalTile(other.armIndex, token.progress, state.trackLength);
      if (g === globalTile) {
        countOnTile++;
        if (countOnTile >= 2) return true;
      }
    }
  }
  return false;
}

export function getLegalMoves(state: GameState, playerIndex: number, diceValue: number): number[] {
  const mover = state.players[playerIndex];
  if (!mover || mover.finishRank !== null) return [];
  if (diceValue < 1 || diceValue > 6) return [];

  const legal: number[] = [];
  const winThreshold = state.config.mode === 'quick' ? state.config.quickWinCount : 4;
  if (mover.finishedTokens >= winThreshold) return [];

  for (const token of mover.tokens) {
    if (token.progress >= state.homeProgress) continue;

    if (token.progress === -1) {
      if (diceValue === 6) {
        legal.push(token.id);
      }
      continue;
    }

    const toProgress = token.progress + diceValue;
    if (toProgress > state.homeProgress) continue;

    // Quick mode requires >=1 capture before entering home column
    if (state.config.mode === 'quick' && !mover.hasCaptured && toProgress >= state.trackLength - 1) {
      continue;
    }

    // Safe-pairs blockade prevents opponents from landing on or passing through a blockaded outer tile
    if (state.config.safePairs) {
      let blocked = false;
      const outerLimit = Math.min(toProgress, state.trackLength - 2);
      for (let step = token.progress + 1; step <= outerLimit; step++) {
        const g = getGlobalTile(mover.armIndex, step, state.trackLength);
        if (g !== null && isBlockadedTile(state, mover, g)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
    }

    legal.push(token.id);
  }

  return legal;
}

/** Returns tokenIds representing distinct board transitions (deduplicates tokens sharing identical progress). */
export function getDistinctLegalMoves(state: GameState): number[] {
  const mover = state.players[state.currentTurnIndex];
  if (!mover) return [];
  const seenProgress = new Set<number>();
  const distinct: number[] = [];
  for (const tokenId of state.legalMoves) {
    const token = mover.tokens.find((t) => t.id === tokenId);
    if (!token || seenProgress.has(token.progress)) continue;
    seenProgress.add(token.progress);
    distinct.push(tokenId);
  }
  return distinct;
}

export function hasSingleDistinctLegalMove(state: GameState): boolean {
  return getDistinctLegalMoves(state).length === 1;
}

function getWinThreshold(config: RoomConfig): number {
  return config.mode === 'quick' ? config.quickWinCount : 4;
}

function hasCompletedTokens(player: Player, config: RoomConfig): boolean {
  return player.finishRank !== null && player.finishedTokens >= getWinThreshold(config);
}

function findNextTurnIndices(
  players: Player[],
  fromRollerIndex: number,
  config: RoomConfig,
): { activeRollerIndex: number; currentTurnIndex: number } {
  const n = players.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromRollerIndex + offset) % n;
    const candidate = players[idx];
    if (candidate.finishRank === null) {
      return { activeRollerIndex: idx, currentTurnIndex: idx };
    }
    if (config.mode === 'teamup' && candidate.teamId !== undefined && hasCompletedTokens(candidate, config)) {
      // Finished teammate rolls for next active teammate in clockwise order
      for (let tOffset = 1; tOffset < n; tOffset++) {
        const tIdx = (idx + tOffset) % n;
        const mate = players[tIdx];
        if (mate.teamId === candidate.teamId && mate.finishRank === null) {
          return { activeRollerIndex: idx, currentTurnIndex: tIdx };
        }
      }
    }
  }
  return { activeRollerIndex: fromRollerIndex, currentTurnIndex: fromRollerIndex };
}

export function passTurn(state: GameState, nowMs = Date.now()): GameState {
  if (state.status !== 'playing') return state;
  const next = findNextTurnIndices(state.players, state.activeRollerIndex, state.config);
  return {
    ...state,
    activeRollerIndex: next.activeRollerIndex,
    currentTurnIndex: next.currentTurnIndex,
    phase: 'rolling',
    diceValue: null,
    consecutiveSixes: 0,
    legalMoves: [],
    turnDeadline: nowMs + state.turnDurationMs,
    turnSeq: state.turnSeq + 1,
    lastMove: null,
  };
}

export function applyRollDice(state: GameState, diceValue: number, nowMs = Date.now()): RollResult {
  if (state.status !== 'playing') {
    throw new Error('Cannot roll dice when match is not playing');
  }
  if (state.phase !== 'rolling') {
    throw new Error(`Cannot roll dice in phase "${state.phase}"`);
  }
  if (!Number.isInteger(diceValue) || diceValue < 1 || diceValue > 6) {
    throw new Error(`Invalid dice value: ${diceValue}`);
  }

  const nextSixes = diceValue === 6 ? state.consecutiveSixes + 1 : 0;

  if (diceValue === 6 && nextSixes >= 3) {
    const forfeitedPlayer = state.players[state.activeRollerIndex];
    const next = findNextTurnIndices(state.players, state.activeRollerIndex, state.config);
    const forfeitMove: LastMoveInfo = {
      playerId: forfeitedPlayer.id,
      tokenId: -1,
      fromProgress: -1,
      toProgress: -1,
      diceValue: 6,
      captured: [],
      unlockedQuick: false,
      bonusRoll: false,
      finishedToken: false,
      finishedPlayerRank: null,
      threeSixesForfeited: true,
    };
    const nextState: GameState = {
      ...state,
      activeRollerIndex: next.activeRollerIndex,
      currentTurnIndex: next.currentTurnIndex,
      phase: 'rolling',
      diceValue: null,
      consecutiveSixes: 0,
      legalMoves: [],
      turnDeadline: nowMs + state.turnDurationMs,
      turnSeq: state.turnSeq + 1,
      lastMove: forfeitMove,
    };
    return {
      state: nextState,
      diceValue,
      legalMoves: [],
      threeSixesForfeited: true,
      turnPassed: true,
    };
  }

  const legalMoves = getLegalMoves(state, state.currentTurnIndex, diceValue);
  const nextState: GameState = {
    ...state,
    phase: 'moving',
    diceValue,
    consecutiveSixes: nextSixes,
    legalMoves,
    turnDeadline: nowMs + state.turnDurationMs,
    turnSeq: state.turnSeq + 1,
    lastMove: null,
  };

  return {
    state: nextState,
    diceValue,
    legalMoves,
    threeSixesForfeited: false,
    turnPassed: false,
  };
}

function finalizeRanks(players: Player[], finishOrder: string[]): void {
  for (const p of players) {
    if (p.finishRank === null) {
      p.finishRank = finishOrder.length + 1;
      finishOrder.push(p.id);
    }
  }
  const eliminated = players
    .filter((p) => !finishOrder.includes(p.id))
    .sort((a, b) => (a.finishRank ?? players.length) - (b.finishRank ?? players.length));
  for (const p of eliminated) {
    finishOrder.push(p.id);
  }
}

function resolveMatchCompletion(
  players: Player[],
  finishOrder: string[],
  config: RoomConfig,
  preferredWinnerTeam?: (0 | 1) | null,
): { matchFinished: boolean; winningTeam: (0 | 1) | null } {
  const remainingActive = players.filter((p) => p.finishRank === null);
  const anyHumanEver = players.some((p) => !p.isBot);
  const remainingHumans = remainingActive.filter((p) => !p.isBot);
  const onlyBotsRemain = anyHumanEver && remainingHumans.length === 0;

  if (config.mode === 'teamup') {
    for (const teamId of [0, 1] as const) {
      const members = players.filter((p) => p.teamId === teamId);
      if (members.length > 0 && members.every((p) => hasCompletedTokens(p, config))) {
        finalizeRanks(players, finishOrder);
        return { matchFinished: true, winningTeam: teamId };
      }
    }
    const active0 = remainingActive.some((p) => p.teamId === 0);
    const active1 = remainingActive.some((p) => p.teamId === 1);
    if (!active0 && active1 && !onlyBotsRemain) {
      finalizeRanks(players, finishOrder);
      return { matchFinished: true, winningTeam: 1 };
    }
    if (!active1 && active0 && !onlyBotsRemain) {
      finalizeRanks(players, finishOrder);
      return { matchFinished: true, winningTeam: 0 };
    }
    if (remainingActive.length === 0 || onlyBotsRemain) {
      const fallbackTeam: 0 | 1 =
        preferredWinnerTeam !== undefined && preferredWinnerTeam !== null
          ? preferredWinnerTeam
          : active0
            ? 0
            : 1;
      finalizeRanks(players, finishOrder);
      return { matchFinished: true, winningTeam: fallbackTeam };
    }
    return { matchFinished: false, winningTeam: null };
  }

  if (remainingActive.length <= 1 || onlyBotsRemain) {
    finalizeRanks(players, finishOrder);
    return { matchFinished: true, winningTeam: null };
  }
  return { matchFinished: false, winningTeam: null };
}

export interface EliminatePlayerResult {
  state: GameState;
  eliminatedRank: number | null;
  matchFinished: boolean;
  turnAdvanced: boolean;
}

/** Eliminates a player into the lowest open rank without converting their seat to a bot. */
export function eliminatePlayer(
  state: GameState,
  playerId: string,
  options?: { disconnect?: boolean },
  nowMs = Date.now(),
): EliminatePlayerResult {
  if (state.status !== 'playing') {
    return { state, eliminatedRank: null, matchFinished: false, turnAdvanced: false };
  }
  const players: Player[] = state.players.map((p) => ({
    ...p,
    tokens: p.tokens.map((t) => ({ ...t })),
  }));
  const targetIdx = players.findIndex((p) => p.id === playerId);
  if (targetIdx === -1 || players[targetIdx].finishRank !== null) {
    return { state, eliminatedRank: null, matchFinished: false, turnAdvanced: false };
  }

  const taken = new Set(players.map((p) => p.finishRank).filter((r): r is number => r !== null));
  let eliminatedRank = players.length;
  while (eliminatedRank > 1 && taken.has(eliminatedRank)) {
    eliminatedRank--;
  }

  const target = players[targetIdx];
  target.finishRank = eliminatedRank;
  target.afkLives = 0;
  target.finishedTokens = 0;
  target.hasCaptured = false;
  target.tokens = target.tokens.map((t) => ({ ...t, progress: -1 }));
  if (options?.disconnect) {
    target.connected = false;
  }

  const finishOrder = [...state.finishOrder];
  const preferredTeam: (0 | 1) | null =
    state.config.mode === 'teamup' && target.teamId !== undefined ? (target.teamId === 0 ? 1 : 0) : null;
  const completion = resolveMatchCompletion(players, finishOrder, state.config, preferredTeam);

  if (completion.matchFinished) {
    return {
      eliminatedRank,
      matchFinished: true,
      turnAdvanced: false,
      state: {
        ...state,
        status: 'finished',
        phase: 'finished',
        players,
        diceValue: null,
        consecutiveSixes: 0,
        legalMoves: [],
        finishOrder,
        winningTeam: completion.winningTeam,
        turnSeq: state.turnSeq + 1,
        lastMove: null,
      },
    };
  }

  const isCurrentActor = state.activeRollerIndex === targetIdx || state.currentTurnIndex === targetIdx;
  if (isCurrentActor) {
    const next = findNextTurnIndices(players, state.activeRollerIndex, state.config);
    return {
      eliminatedRank,
      matchFinished: false,
      turnAdvanced: true,
      state: {
        ...state,
        players,
        activeRollerIndex: next.activeRollerIndex,
        currentTurnIndex: next.currentTurnIndex,
        phase: 'rolling',
        diceValue: null,
        consecutiveSixes: 0,
        legalMoves: [],
        finishOrder,
        turnDeadline: nowMs + state.turnDurationMs,
        turnSeq: state.turnSeq + 1,
        lastMove: null,
      },
    };
  }

  return {
    eliminatedRank,
    matchFinished: false,
    turnAdvanced: false,
    state: {
      ...state,
      players,
      finishOrder,
    },
  };
}

export function applyMove(state: GameState, tokenId: number, nowMs = Date.now()): MoveResult {
  if (state.status !== 'playing') {
    throw new Error('Cannot move token when match is not playing');
  }
  if (state.phase !== 'moving' || state.diceValue === null) {
    throw new Error(`Cannot move token in phase "${state.phase}"`);
  }
  if (!state.legalMoves.includes(tokenId)) {
    throw new Error(`Token ${tokenId} is not a legal move`);
  }

  const diceValue = state.diceValue;
  const players: Player[] = state.players.map((p) => ({
    ...p,
    tokens: p.tokens.map((t) => ({ ...t })),
  }));
  const mover = players[state.currentTurnIndex];
  const token = mover.tokens.find((t) => t.id === tokenId);
  if (!token) {
    throw new Error(`Token ${tokenId} not found for player "${mover.id}"`);
  }
  const fromProgress = token.progress;
  const toProgress = fromProgress === -1 ? 0 : fromProgress + diceValue;
  token.progress = toProgress;

  // Capture resolution on non-safe outer track tiles
  const captured: CapturedTokenInfo[] = [];
  const wasHasCaptured = mover.hasCaptured;
  const destGlobal = getGlobalTile(mover.armIndex, toProgress, state.trackLength);
  if (destGlobal !== null && !isSafeGlobalTile(destGlobal)) {
    for (const other of players) {
      if (areAllies(mover, other, state.config.mode)) continue;
      for (const otherToken of other.tokens) {
        const otherGlobal = getGlobalTile(other.armIndex, otherToken.progress, state.trackLength);
        if (otherGlobal === destGlobal) {
          captured.push({
            playerId: other.id,
            tokenId: otherToken.id,
            fromProgress: otherToken.progress,
          });
          otherToken.progress = -1;
        }
      }
    }
  }

  if (captured.length > 0) {
    mover.hasCaptured = true;
  }
  const unlockedQuick = state.config.mode === 'quick' && !wasHasCaptured && mover.hasCaptured;

  const finishedToken = toProgress === state.homeProgress;
  mover.finishedTokens = mover.tokens.filter((t) => t.progress === state.homeProgress).length;

  const finishOrder = [...state.finishOrder];
  const winThreshold = state.config.mode === 'quick' ? state.config.quickWinCount : 4;
  let finishedPlayerRank: number | null = null;
  if (mover.finishedTokens >= winThreshold && mover.finishRank === null) {
    finishedPlayerRank = finishOrder.length + 1;
    mover.finishRank = finishedPlayerRank;
    finishOrder.push(mover.id);
  }

  // Check match completion
  const completion = resolveMatchCompletion(players, finishOrder, state.config, mover.teamId ?? null);
  const matchFinished = completion.matchFinished;
  const winningTeam = completion.winningTeam ?? state.winningTeam;

  const bonusRoll =
    !matchFinished &&
    mover.finishRank === null &&
    (diceValue === 6 || captured.length > 0 || finishedToken);

  const move: LastMoveInfo = {
    playerId: mover.id,
    tokenId,
    fromProgress,
    toProgress,
    diceValue,
    captured,
    unlockedQuick,
    bonusRoll,
    finishedToken,
    finishedPlayerRank,
  };

  if (matchFinished) {
    return {
      matchFinished: true,
      move,
      state: {
        ...state,
        status: 'finished',
        phase: 'finished',
        players,
        diceValue: null,
        consecutiveSixes: 0,
        legalMoves: [],
        finishOrder,
        winningTeam,
        turnSeq: state.turnSeq + 1,
        lastMove: move,
      },
    };
  }

  if (bonusRoll) {
    return {
      matchFinished: false,
      move,
      state: {
        ...state,
        players,
        phase: 'rolling',
        diceValue: null,
        legalMoves: [],
        finishOrder,
        turnDeadline: nowMs + state.turnDurationMs,
        turnSeq: state.turnSeq + 1,
        lastMove: move,
      },
    };
  }

  const next = findNextTurnIndices(players, state.activeRollerIndex, state.config);
  return {
    matchFinished: false,
    move,
    state: {
      ...state,
      players,
      activeRollerIndex: next.activeRollerIndex,
      currentTurnIndex: next.currentTurnIndex,
      phase: 'rolling',
      diceValue: null,
      consecutiveSixes: 0,
      legalMoves: [],
      finishOrder,
      turnDeadline: nowMs + state.turnDurationMs,
      turnSeq: state.turnSeq + 1,
      lastMove: move,
    },
  };
}
