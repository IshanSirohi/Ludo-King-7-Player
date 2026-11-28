import { useCallback, useEffect } from 'react';
import { soundEngine, type SoundEffectName } from '../audio/soundEngine';
import type { GameSoundEvent } from './useGameState';

const GAME_SOUND_MAP: Record<GameSoundEvent, SoundEffectName> = {
  diceRoll: 'diceRoll',
  rolledSix: 'rolledSix',
  threeSixes: 'threeSixes',
  capture: 'capture',
  safeStar: 'safeStar',
  quickUnlock: 'safeStar',
  homeReached: 'homeReached',
  winner: 'winner',
  turnAlert: 'turnAlert',
  emojiPop: 'emojiPop',
};

export function useSoundEngine(soundEnabled: boolean, musicEnabled: boolean) {
  useEffect(() => {
    soundEngine.setSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    soundEngine.setMusicEnabled(musicEnabled);
  }, [musicEnabled]);

  const play = useCallback((name: SoundEffectName) => {
    soundEngine.play(name);
  }, []);

  const playGameEvent = useCallback((event: GameSoundEvent) => {
    soundEngine.play(GAME_SOUND_MAP[event]);
  }, []);

  const unlock = useCallback(() => soundEngine.unlock(), []);
  const playUiClick = useCallback(() => soundEngine.uiClick(), []);
  const playTokenHop = useCallback((step = 0) => soundEngine.tokenHop(step), []);

  return {
    play,
    playGameEvent,
    unlock,
    playUiClick,
    playTokenHop,
  };
}
