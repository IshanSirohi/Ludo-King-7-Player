import { describe, expect, it } from 'vitest';
import {
  applyMove,
  applyRollDice,
  createGameState,
  eliminatePlayer,
  getDistinctLegalMoves,
  getGlobalTile,
  getLegalMoves,
  hasSingleDistinctLegalMove,
  passTurn,
} from '../src/ludoEngine';
import type { ColorIndex, GameMode, PlayerCount, RoomConfig } from '../src/types';

function makeConfig(overrides: Partial<RoomConfig> = {}): RoomConfig {
  return {
    playerCount: 4,
    mode: 'classic',
    theme: 'classic-royal',
    entryFee: 100,
    prizePool: 360,
    safePairs: false,
    quickWinCount: 1,
    fillBots: false,
    isPrivate: true,
    ...overrides,
  };
}

function makePlayers(count: PlayerCount) {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `Player ${i}`,
    avatar: '🦁',
    color: i as ColorIndex,
    isBot: false,
  }));
}

describe('ludoEngine', () => {
  it('initializes Classic vs Quick tokens and turn timers accurately', () => {
    const classic = createGameState('ROOM1', makeConfig({ mode: 'classic' }), makePlayers(4), 1000);
    expect(classic.trackLength).toBe(52);
    expect(classic.homeProgress).toBe(56);
    expect(classic.turnDurationMs).toBe(18_000);
    expect(classic.players[0].tokens.map((t) => t.progress)).toEqual([-1, -1, -1, -1]);

    const quick = createGameState('ROOM2', makeConfig({ mode: 'quick' }), makePlayers(4), 1000);
    expect(quick.turnDurationMs).toBe(12_000);
    expect(quick.players[0].tokens.map((t) => t.progress)).toEqual([0, -1, -1, -1]);

    const rush = createGameState('ROOM3', makeConfig({ mode: 'rush' }), makePlayers(4), 1000);
    expect(rush.turnDurationMs).toBe(12_000);
  });

  it('requires 6 to leave yard and detects single distinct legal move when all tokens are in yard', () => {
    const state = createGameState('ABCD', makeConfig(), makePlayers(4));

    const r3 = applyRollDice(state, 3);
    expect(r3.legalMoves).toEqual([]);
    const passed = passTurn(r3.state);
    expect(passed.currentTurnIndex).toBe(1);

    const r6 = applyRollDice(state, 6);
    expect(r6.legalMoves).toEqual([0, 1, 2, 3]);
    expect(getDistinctLegalMoves(r6.state)).toEqual([0]);
    expect(hasSingleDistinctLegalMove(r6.state)).toBe(true);

    const moved = applyMove(r6.state, 0);
    expect(moved.state.players[0].tokens[0].progress).toBe(0);
    expect(moved.move.bonusRoll).toBe(true);
    expect(moved.state.currentTurnIndex).toBe(0);
  });

  it('enforces 3 consecutive sixes forfeit and turn skip', () => {
    let state = createGameState('SIX3', makeConfig(), makePlayers(4));
    state.players[0].tokens[0].progress = 5;

    const r1 = applyRollDice(state, 6);
    expect(r1.threeSixesForfeited).toBe(false);
    state = applyMove(r1.state, 0).state;
    expect(state.consecutiveSixes).toBe(1);
    expect(state.currentTurnIndex).toBe(0);

    const r2 = applyRollDice(state, 6);
    expect(r2.threeSixesForfeited).toBe(false);
    state = applyMove(r2.state, 0).state;
    expect(state.consecutiveSixes).toBe(2);
    expect(state.currentTurnIndex).toBe(0);

    const r3 = applyRollDice(state, 6);
    expect(r3.threeSixesForfeited).toBe(true);
    expect(r3.turnPassed).toBe(true);
    expect(r3.legalMoves).toEqual([]);
    expect(r3.state.consecutiveSixes).toBe(0);
    expect(r3.state.currentTurnIndex).toBe(1);
    expect(r3.state.lastMove?.threeSixesForfeited).toBe(true);
  });

  it('captures opponent on non-safe tile and grants bonus roll, but never on safe tiles', () => {
    // 2P uses arms [0, 2]: arm 2 start is global 26; progress 26 on arm 0 is global 26 (Start, SAFE)
    const state = createGameState('CAPT', makeConfig({ playerCount: 2 }), makePlayers(2));

    // Safe square immunity: arm 0 at progress 22 -> +4 = 26 (arm 2 Start tile, SAFE)
    state.players[0].tokens[0].progress = 22;
    state.players[1].tokens[0].progress = 0; // arm 2 global 26
    const safeRoll = applyRollDice(state, 4);
    const safeMove = applyMove(safeRoll.state, 0);
    expect(safeMove.move.captured).toEqual([]);
    expect(safeMove.state.players[1].tokens[0].progress).toBe(0);
    expect(safeMove.move.bonusRoll).toBe(false);
    expect(safeMove.state.currentTurnIndex).toBe(1);

    // Safe star immunity: arm 0 global 8 (star) == arm 2 progress 34 (26 + 34 = 60 % 52 = 8)
    const starState = createGameState('STAR', makeConfig({ playerCount: 2 }), makePlayers(2));
    starState.players[0].tokens[0].progress = 5;
    starState.players[1].tokens[0].progress = 34; // global 8
    const starMove = applyMove(applyRollDice(starState, 3).state, 0);
    expect(starMove.move.captured).toEqual([]);
    expect(starMove.state.players[1].tokens[0].progress).toBe(34);

    // Non-safe capture: arm 2 at progress 1 (global 27), arm 0 at progress 24 -> +3 = 27 (non-safe!)
    const capState = createGameState('HIT1', makeConfig({ playerCount: 2 }), makePlayers(2));
    capState.players[0].tokens[0].progress = 24;
    capState.players[1].tokens[0].progress = 1;
    const capMove = applyMove(applyRollDice(capState, 3).state, 0);
    expect(capMove.move.captured).toEqual([{ playerId: 'p1', tokenId: 0, fromProgress: 1 }]);
    expect(capMove.state.players[1].tokens[0].progress).toBe(-1);
    expect(capMove.state.players[0].hasCaptured).toBe(true);
    expect(capMove.move.bonusRoll).toBe(true);
    expect(capMove.state.currentTurnIndex).toBe(0);
  });

  it('requires exact home roll, rejects overshoot, and grants bonus roll on exact finish', () => {
    const state = createGameState('HOME', makeConfig({ playerCount: 2 }), makePlayers(2));
    state.players[0].tokens[0].progress = 53; // homeProgress is 56 (needs 3)

    const overshoot = applyRollDice(state, 4);
    expect(overshoot.legalMoves).toEqual([]);

    const exact = applyRollDice(state, 3);
    expect(exact.legalMoves).toEqual([0]);
    const res = applyMove(exact.state, 0);
    expect(res.state.players[0].tokens[0].progress).toBe(56);
    expect(res.state.players[0].finishedTokens).toBe(1);
    expect(res.move.finishedToken).toBe(true);
    expect(res.move.bonusRoll).toBe(true);
  });

  it('enforces Quick mode capture lock and unlock before entering home column', () => {
    const state = createGameState(
      'QUIK',
      makeConfig({ playerCount: 2, mode: 'quick', quickWinCount: 1 }),
      makePlayers(2),
    );
    // Track length = 52; home column starts at 51. Put p0 token at 49 (needs >=2 to enter home col)
    state.players[0].tokens[0].progress = 49;
    expect(state.players[0].hasCaptured).toBe(false);

    // Rolling 2 would reach 51 (home column) -> illegal until capture!
    const locked = applyRollDice(state, 2);
    expect(locked.legalMoves).toEqual([]);

    // Rolling 1 moves to 50 (still outer track) -> legal!
    const outerRoll = applyRollDice(state, 1);
    expect(outerRoll.legalMoves).toEqual([0]);

    // Capture opponent on global 27 -> unlocks Quick home entry!
    state.players[0].tokens[0].progress = 24;
    state.players[1].tokens[0].progress = 1; // arm 2 global 27
    const capRes = applyMove(applyRollDice(state, 3).state, 0);
    expect(capRes.move.unlockedQuick).toBe(true);
    expect(capRes.state.players[0].hasCaptured).toBe(true);

    // Now at 49, rolling 2 to enter 51 IS legal, and finishing 1 token wins when quickWinCount=1
    capRes.state.players[0].tokens[0].progress = 54;
    const winRes = applyMove(applyRollDice(capRes.state, 2).state, 0);
    expect(winRes.matchFinished).toBe(true);
    expect(winRes.state.finishOrder).toEqual(['p0', 'p1']);
    expect(winRes.state.players[0].finishRank).toBe(1);
    expect(winRes.state.players[1].finishRank).toBe(2);
  });

  it('enforces Safe-Pairs blockade on non-safe tiles only', () => {
    const state = createGameState(
      'PAIR',
      makeConfig({ playerCount: 4, safePairs: true }),
      makePlayers(4),
    );
    // Player 1 (arm 1) places 2 tokens at progress 2 -> global 15 (non-safe!)
    state.players[1].tokens[0].progress = 2;
    state.players[1].tokens[1].progress = 2;
    expect(getGlobalTile(1, 2, 52)).toBe(15);

    // Player 0 (arm 0) at progress 12 (global 12):
    // Roll 3 lands on 15 (blocked), Roll 5 passes through 15 (blocked), Roll 2 lands on 14 (allowed)
    state.players[0].tokens[0].progress = 12;
    expect(getLegalMoves(state, 0, 3)).toEqual([]);
    expect(getLegalMoves(state, 0, 5)).toEqual([]);
    expect(getLegalMoves(state, 0, 2)).toEqual([0]);

    // If 2 opponent tokens sit on SAFE tile (global 13 = arm 1 start), NO blockade is formed
    state.players[1].tokens[0].progress = 0;
    state.players[1].tokens[1].progress = 0;
    state.players[0].tokens[0].progress = 11;
    expect(getLegalMoves(state, 0, 2)).toEqual([0]);
    expect(getLegalMoves(state, 0, 4)).toEqual([0]);
  });

  it('supports Team-Up ally immunity, finished teammate rolling, and team victory in 4P and 6P', () => {
    const state = createGameState(
      'TEAM',
      makeConfig({ playerCount: 4, mode: 'teamup' }),
      makePlayers(4),
    );
    expect(state.players.map((p) => p.teamId)).toEqual([0, 1, 0, 1]);

    // Ally immunity: P0 (arm 0) lands on P2 (arm 2) at global 27 (progress 1 on arm 2, progress 27 on arm 0)
    state.players[0].tokens[0].progress = 24;
    state.players[2].tokens[0].progress = 1;
    const allyMove = applyMove(applyRollDice(state, 3).state, 0);
    expect(allyMove.move.captured).toEqual([]);
    expect(allyMove.state.players[2].tokens[0].progress).toBe(1);

    // Finished teammate rolls for active teammate
    const rollTeam = createGameState(
      'TM6P',
      makeConfig({ playerCount: 6, mode: 'teamup' }),
      makePlayers(6),
    );
    expect(rollTeam.players.map((p) => p.teamId)).toEqual([0, 1, 0, 1, 0, 1]);
    rollTeam.players[0].tokens.forEach((t) => (t.progress = rollTeam.homeProgress));
    rollTeam.players[0].finishedTokens = 4;
    rollTeam.players[0].finishRank = 1;
    rollTeam.finishOrder = ['p0'];

    // Start at seat 5, pass turn -> lands on seat 0 (finished), who rolls for teammate seat 2
    rollTeam.activeRollerIndex = 5;
    rollTeam.currentTurnIndex = 5;
    const passedTo0 = passTurn(rollTeam);
    expect(passedTo0.activeRollerIndex).toBe(0);
    expect(passedTo0.currentTurnIndex).toBe(2);

    // Seat 0 rolls a 4 and moves seat 2's token
    passedTo0.players[2].tokens[0].progress = 10;
    const rolled = applyRollDice(passedTo0, 4);
    expect(rolled.legalMoves).toEqual([0]);
    const moved = applyMove(rolled.state, 0);
    expect(moved.state.players[2].tokens[0].progress).toBe(14);
    expect(moved.state.activeRollerIndex).toBe(1);

    // Team-Up win when all teammates finish (4P: p0 + p2 finish => team 0 wins)
    const winState = createGameState(
      'TMWN',
      makeConfig({ playerCount: 4, mode: 'teamup' }),
      makePlayers(4),
    );
    winState.players[0].tokens.forEach((t) => (t.progress = 56));
    winState.players[0].finishedTokens = 4;
    winState.players[0].finishRank = 1;
    winState.finishOrder = ['p0'];
    winState.players[2].tokens[0].progress = 56;
    winState.players[2].tokens[1].progress = 56;
    winState.players[2].tokens[2].progress = 56;
    winState.players[2].tokens[3].progress = 55;
    winState.players[2].finishedTokens = 3;
    winState.activeRollerIndex = 2;
    winState.currentTurnIndex = 2;

    const finishRes = applyMove(applyRollDice(winState, 1).state, 3);
    expect(finishRes.matchFinished).toBe(true);
    expect(finishRes.state.winningTeam).toBe(0);
    expect(finishRes.state.status).toBe('finished');
  });

  it.each<PlayerCount>([2, 3, 4, 5, 6, 7])('produces complete 1..%i ranking in %iP mode', (count) => {
    let state = createGameState(
      `R${count}`,
      makeConfig({ playerCount: count, mode: 'quick' as GameMode, quickWinCount: 1 }),
      makePlayers(count),
    );
    // Simulate finishing players 0 .. count-2 one by one
    for (let i = 0; i < count - 1; i++) {
      state.activeRollerIndex = i;
      state.currentTurnIndex = i;
      state.players[i].hasCaptured = true;
      state.players[i].tokens[0].progress = state.homeProgress - 1;
      const roll = applyRollDice(state, 1);
      const res = applyMove(roll.state, 0);
      state = res.state;
      if (i < count - 2) {
        expect(res.matchFinished).toBe(false);
      } else {
        expect(res.matchFinished).toBe(true);
      }
    }

    expect(state.status).toBe('finished');
    expect(state.finishOrder).toHaveLength(count);
    const ranks = state.players.map((p) => p.finishRank).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(ranks).toEqual(Array.from({ length: count }, (_, idx) => idx + 1));
  });

  it('clears lastMove on passTurn and on subsequent normal applyRollDice', () => {
    let state = createGameState('CLRM', makeConfig({ playerCount: 2, mode: 'quick' }), makePlayers(2));
    state.players[0].tokens[0].progress = 24;
    state.players[1].tokens[0].progress = 1; // global 27

    // Unlock quick -> sets lastMove with unlockedQuick=true and bonusRoll=true
    const capRes = applyMove(applyRollDice(state, 3).state, 0);
    expect(capRes.state.lastMove?.unlockedQuick).toBe(true);

    // Normal roll on same turn clears stale lastMove so turn banners do not re-fire
    const nextRoll = applyRollDice(capRes.state, 4);
    expect(nextRoll.state.lastMove).toBeNull();

    // 3 sixes forfeit sets lastMove.threeSixesForfeited, then next player's roll or passTurn clears it
    let sixState = createGameState('SIXC', makeConfig({ playerCount: 2 }), makePlayers(2));
    sixState.players[0].tokens[0].progress = 5;
    sixState = applyMove(applyRollDice(sixState, 6).state, 0).state;
    sixState = applyMove(applyRollDice(sixState, 6).state, 0).state;
    const forfeited = applyRollDice(sixState, 6);
    expect(forfeited.state.lastMove?.threeSixesForfeited).toBe(true);

    const afterNextRoll = applyRollDice(forfeited.state, 2);
    expect(afterNextRoll.state.lastMove).toBeNull();

    const afterPass = passTurn(forfeited.state);
    expect(afterPass.lastMove).toBeNull();
  });

  it('validates createGameState player counts, Team-Up counts, applyRollDice, and applyMove inputs', () => {
    expect(() => createGameState('SHRT', makeConfig({ playerCount: 4 }), makePlayers(3))).toThrow();
    expect(() =>
      createGameState('TM2P', makeConfig({ playerCount: 2, mode: 'teamup' }), makePlayers(2)),
    ).toThrow();
    expect(() =>
      createGameState('TM5P', makeConfig({ playerCount: 5, mode: 'teamup' }), makePlayers(5)),
    ).toThrow();

    const state = createGameState('VAL1', makeConfig({ playerCount: 2 }), makePlayers(2));
    expect(() => applyRollDice(state, 0)).toThrow();
    expect(() => applyRollDice(state, 7)).toThrow();
    expect(() => applyRollDice(state, 2.5)).toThrow();
    expect(() => applyMove(state, 0)).toThrow(); // phase is rolling

    const rolled = applyRollDice(state, 3).state;
    expect(() => applyRollDice(rolled, 3)).toThrow(); // phase is moving
    expect(() => applyMove(rolled, 0)).toThrow(); // 0 is not legal on roll 3

    const finished = { ...state, status: 'finished' as const };
    expect(() => applyRollDice(finished, 4)).toThrow();
    expect(() => applyMove(finished, 0)).toThrow();
  });

  it('requires 2 finished tokens to win in Quick mode when quickWinCount=2', () => {
    let state = createGameState(
      'QK2W',
      makeConfig({ playerCount: 2, mode: 'quick', quickWinCount: 2 }),
      makePlayers(2),
    );
    state.players[0].hasCaptured = true;
    state.players[0].tokens[0].progress = state.homeProgress - 1;
    state.players[0].tokens[1].progress = state.homeProgress - 2;

    const firstFinish = applyMove(applyRollDice(state, 1).state, 0);
    expect(firstFinish.matchFinished).toBe(false);
    expect(firstFinish.state.players[0].finishedTokens).toBe(1);
    expect(firstFinish.state.players[0].finishRank).toBeNull();

    const secondFinish = applyMove(applyRollDice(firstFinish.state, 2).state, 1);
    expect(secondFinish.matchFinished).toBe(true);
    expect(secondFinish.state.players[0].finishedTokens).toBe(2);
    expect(secondFinish.state.players[0].finishRank).toBe(1);
    expect(secondFinish.state.finishOrder).toEqual(['p0', 'p1']);
  });

  it('captures multiple opponent tokens stacked on the same non-safe tile in one move', () => {
    const state = createGameState('MLTC', makeConfig({ playerCount: 2 }), makePlayers(2));
    state.players[0].tokens[0].progress = 24;
    state.players[1].tokens[0].progress = 1; // arm 2 global 27
    state.players[1].tokens[1].progress = 1; // arm 2 global 27

    const res = applyMove(applyRollDice(state, 3).state, 0);
    expect(res.move.captured).toEqual([
      { playerId: 'p1', tokenId: 0, fromProgress: 1 },
      { playerId: 'p1', tokenId: 1, fromProgress: 1 },
    ]);
    expect(res.state.players[1].tokens[0].progress).toBe(-1);
    expect(res.state.players[1].tokens[1].progress).toBe(-1);
  });

  it('looks up tokens by token.id rather than array index', () => {
    const state = createGameState('IDLK', makeConfig({ playerCount: 2 }), makePlayers(2));
    state.players[0].tokens.reverse(); // token ids [3, 2, 1, 0]
    state.players[0].tokens[0].progress = 10; // token id 3 at 10
    state.players[0].tokens[3].progress = 10; // token id 0 at 10

    const rolled = applyRollDice(state, 2).state;
    expect(getDistinctLegalMoves(rolled)).toEqual([3]);
    const moved = applyMove(rolled, 3);
    const movedToken3 = moved.state.players[0].tokens.find((t) => t.id === 3);
    const untouchedToken0 = moved.state.players[0].tokens.find((t) => t.id === 0);
    expect(movedToken3?.progress).toBe(12);
    expect(untouchedToken0?.progress).toBe(10);
  });

  it('eliminates AFK/leaving players from bottom rank up and declares last survivor winner', () => {
    let state = createGameState('ELIM', makeConfig({ playerCount: 4 }), makePlayers(4));
    state.players[0].tokens[0].progress = 14;

    // p0 eliminated without disconnect (AFK): rank 4, connected stays true, isBot stays false, turn advances to p1
    const afkElim = eliminatePlayer(state, 'p0', { disconnect: false }, 1000);
    expect(afkElim.eliminatedRank).toBe(4);
    expect(afkElim.matchFinished).toBe(false);
    expect(afkElim.turnAdvanced).toBe(true);
    expect(afkElim.state.players[0].finishRank).toBe(4);
    expect(afkElim.state.players[0].connected).toBe(true);
    expect(afkElim.state.players[0].isBot).toBe(false);
    expect(afkElim.state.players[0].tokens.every((t) => t.progress === -1)).toBe(true);
    expect(afkElim.state.activeRollerIndex).toBe(1);

    // p2 leaves off-turn -> gets rank 3, current p1 turn untouched
    const offTurnLeave = eliminatePlayer(afkElim.state, 'p2', { disconnect: true }, 1100);
    expect(offTurnLeave.eliminatedRank).toBe(3);
    expect(offTurnLeave.matchFinished).toBe(false);
    expect(offTurnLeave.turnAdvanced).toBe(false);
    expect(offTurnLeave.state.players[2].connected).toBe(false);
    expect(offTurnLeave.state.activeRollerIndex).toBe(1);

    // p1 leaves -> only p3 remains active, so p3 wins rank 1 immediately!
    const lastWin = eliminatePlayer(offTurnLeave.state, 'p1', { disconnect: true }, 1200);
    expect(lastWin.eliminatedRank).toBe(2);
    expect(lastWin.matchFinished).toBe(true);
    expect(lastWin.state.status).toBe('finished');
    expect(lastWin.state.finishOrder).toEqual(['p3', 'p1', 'p2', 'p0']);
    expect(lastWin.state.players[3].finishRank).toBe(1);

    // Team-Up: eliminated ally (finishedTokens=0) must NOT roll for teammate; losing both teammates forfeits to opposing team
    let teamState = createGameState('ELMT', makeConfig({ playerCount: 4, mode: 'teamup' }), makePlayers(4));
    teamState = eliminatePlayer(teamState, 'p0', { disconnect: false }, 1000).state;
    // Advancing from p3 clockwise must skip eliminated p0 and give turn directly to active p1 (not p0->p2)
    teamState.activeRollerIndex = 3;
    teamState.currentTurnIndex = 3;
    const after3 = passTurn(teamState, 2000);
    expect(after3.activeRollerIndex).toBe(1);
    expect(after3.currentTurnIndex).toBe(1);

    // If p2 also leaves (both Team 0 players eliminated), Team 1 wins immediately!
    const teamWin = eliminatePlayer(after3, 'p2', { disconnect: true }, 3000);
    expect(teamWin.matchFinished).toBe(true);
    expect(teamWin.state.winningTeam).toBe(1);
  });
});
