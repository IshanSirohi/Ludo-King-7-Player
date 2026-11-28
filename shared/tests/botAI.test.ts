import { describe, expect, it } from 'vitest';
import { chooseBotMove, scoreMove } from '../src/botAI';
import { applyRollDice, createGameState } from '../src/ludoEngine';
import type { ColorIndex, RoomConfig } from '../src/types';

function makeConfig(overrides: Partial<RoomConfig> = {}): RoomConfig {
  return {
    playerCount: 4,
    mode: 'classic',
    theme: 'classic-royal',
    entryFee: 100,
    prizePool: 360,
    safePairs: false,
    quickWinCount: 1,
    fillBots: true,
    isPrivate: false,
    ...overrides,
  };
}

const players = [0, 1, 2, 3].map((i) => ({
  id: `p${i}`,
  name: `Bot ${i}`,
  avatar: '🤖',
  color: i as ColorIndex,
  isBot: true,
}));

describe('botAI', () => {
  it('prioritizes exact home finish over exiting yard on 6 or advancing other tokens', () => {
    const base = createGameState('BOT1', makeConfig(), players);
    base.players[0].tokens[0].progress = 50; // exact finish on 6 (56)
    base.players[0].tokens[1].progress = 10;
    base.players[0].tokens[2].progress = -1; // yard

    const rolled = applyRollDice(base, 6).state;
    expect(chooseBotMove(rolled)).toBe(0);
    expect(scoreMove(rolled, 0)).toBeGreaterThan(scoreMove(rolled, 1));
    expect(scoreMove(rolled, 0)).toBeGreaterThan(scoreMove(rolled, 2));
  });

  it('strongly prioritizes capture in Quick mode to unlock home column', () => {
    const base = createGameState('BOT2', makeConfig({ mode: 'quick' }), players);
    base.players[0].tokens[0].progress = 20;
    base.players[0].tokens[1].progress = 12; // global 12 -> +3 = 15 (arm 1 progress 2)
    base.players[1].tokens[0].progress = 2; // global 15 (victim!)

    const rolled = applyRollDice(base, 3).state;
    expect(chooseBotMove(rolled)).toBe(1);
    expect(scoreMove(rolled, 1)).toBeGreaterThan(scoreMove(rolled, 0));
  });

  it('prioritizes escaping immediate danger onto a safe star over advancing a safe token', () => {
    const base = createGameState('BOT3', makeConfig(), players);
    // Token 0 at progress 5 (non-safe global 5), enemy p1 at arm 1 progress 41 -> global (13+41)%52 = 2 (3 behind!)
    base.players[0].tokens[0].progress = 5; // +3 -> 8 (Star SAFE + escapes danger!)
    base.players[0].tokens[1].progress = 0; // already on Start SAFE
    base.players[1].tokens[0].progress = 41; // global 2, 3 steps behind token 0

    const rolled = applyRollDice(base, 3).state;
    expect(chooseBotMove(rolled)).toBe(0);
    expect(scoreMove(rolled, 0)).toBeGreaterThan(scoreMove(rolled, 1));
  });

  it('prefers advancing further token safely over stepping into enemy danger', () => {
    const base = createGameState('BOT4', makeConfig(), players);
    // Token 0 at 10 -> +2 = 12 (non-safe). Enemy at global 9 (3 behind 12 -> danger!)
    base.players[0].tokens[0].progress = 10;
    base.players[0].tokens[1].progress = 20; // -> 22 (no enemy behind)
    base.players[1].tokens[0].progress = 48; // (13+48)%52 = 9

    const rolled = applyRollDice(base, 2).state;
    expect(chooseBotMove(rolled)).toBe(1);
  });

  it('rewards forming a Safe-Pairs blockade over advancing alone', () => {
    const base = createGameState('BOTP', makeConfig({ safePairs: true }), players);
    // Non-safe tile 9 already holds token 2; token 0 at 6 -> +3 = 9 forms a blockade (+20)
    // Token 1 at 14 -> +3 = 17 (non-safe, no teammate), token 2 at 9 -> +3 = 12 (non-safe, no teammate)
    base.players[0].tokens[0].progress = 6;
    base.players[0].tokens[1].progress = 14;
    base.players[0].tokens[2].progress = 9;

    const rolled = applyRollDice(base, 3).state;
    expect(scoreMove(rolled, 0)).toBeGreaterThan(scoreMove(rolled, 1));
    expect(scoreMove(rolled, 0)).toBeGreaterThan(scoreMove(rolled, 2));
    expect(chooseBotMove(rolled)).toBe(0);
  });

  it('skips allies for capture scoring and threat detection in Team-Up mode', () => {
    const base = createGameState('BOTT', makeConfig({ mode: 'teamup' }), players);
    // Seat 0 (arm 0) and Seat 2 (arm 2) are allies on team 0.
    // Token 0 at 24 -> +3 = 27 lands on ally Seat 2 token at progress 1 (global 27) -> NO capture bonus.
    // Token 1 at 12 -> +3 = 15 captures opponent Seat 1 token at progress 2 (global 15) -> +85 capture!
    base.players[0].tokens[0].progress = 24;
    base.players[0].tokens[1].progress = 12;
    base.players[2].tokens[0].progress = 1; // ally on global 27
    base.players[1].tokens[0].progress = 2; // opponent on global 15

    const rolled = applyRollDice(base, 3).state;
    expect(chooseBotMove(rolled)).toBe(1);
    expect(scoreMove(rolled, 1)).toBeGreaterThan(scoreMove(rolled, 0) + 70);

    // Also verify ally behind token does not trigger danger escape (+60)
    const dangerCheck = createGameState('BOTD', makeConfig({ mode: 'teamup' }), players);
    // Token 0 at progress 31 (global 31, non-safe) -> +4 = 35 (global 35, non-safe)
    // Seat 2 at progress 1 (global 27) is 4 behind 31 and 8 behind 35
    dangerCheck.players[0].tokens[0].progress = 31;
    dangerCheck.players[2].tokens[0].progress = 1;
    const rolledAlly = applyRollDice(dangerCheck, 4).state;
    const scoreWithAllyBehind = scoreMove(rolledAlly, 0);

    const classicCheck = createGameState('BOTC', makeConfig({ mode: 'classic' }), players);
    classicCheck.players[0].tokens[0].progress = 31;
    classicCheck.players[2].tokens[0].progress = 1; // enemy in classic mode!
    const rolledEnemy = applyRollDice(classicCheck, 4).state;
    const scoreWithEnemyBehind = scoreMove(rolledEnemy, 0);

    expect(scoreWithEnemyBehind).toBeCloseTo(scoreWithAllyBehind + 60, 5);
  });
});
