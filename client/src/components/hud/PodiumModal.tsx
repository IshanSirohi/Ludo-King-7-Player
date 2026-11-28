import React from 'react';
import { motion } from 'framer-motion';
import { PALETTE, type GameState, type MatchRecord, type Player } from '@ludo/shared';
import { Coins, Crown, Home, Medal, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';

export interface PodiumModalProps {
  gameState: GameState;
  matchRecord: MatchRecord | null;
  localPlayerId: string;
  showRewards?: boolean;
  onPlayAgain: () => void;
  onBackToLobby: () => void;
  onUiClick?: () => void;
}

function computeReward(
  player: Player,
  rank: number,
  rankedPlayers: Player[],
  gameState: GameState,
  prizePool: number,
  showRewards: boolean,
): { coins: number; xp: number } {
  if (!showRewards || player.isBot) {
    return { coins: 0, xp: 0 };
  }

  const isTeamUp = gameState.config.mode === 'teamup' && gameState.winningTeam !== null;
  const isWinner = isTeamUp ? player.teamId === gameState.winningTeam : rank === 1;

  let coins = 0;
  const canAwardCoins = !gameState.config.isPrivate && !gameState.config.fillBots && prizePool > 0;
  if (canAwardCoins) {
    if (isWinner) {
      const winnerCount = isTeamUp
        ? Math.max(1, rankedPlayers.filter((x) => x.teamId === gameState.winningTeam).length)
        : 1;
      const winnerShare = rankedPlayers.length >= 4 && !isTeamUp ? 0.75 : 1;
      coins = Math.round((prizePool * winnerShare) / winnerCount);
    } else if (rank === 2 && rankedPlayers.length >= 4 && !isTeamUp) {
      coins = Math.round(prizePool * 0.25);
    }
  }

  const xp = isWinner ? 150 : rank === 2 ? 75 : 35;
  return { coins, xp };
}

export const PodiumModal: React.FC<PodiumModalProps> = ({
  gameState,
  matchRecord,
  localPlayerId,
  showRewards = false,
  onPlayAgain,
  onBackToLobby,
  onUiClick,
}) => {
  const rankedPlayers = [...gameState.players].sort((a, b) => {
    const rA = a.finishRank ?? 99;
    const rB = b.finishRank ?? 99;
    if (rA !== rB) return rA - rB;
    return b.finishedTokens - a.finishedTokens;
  });

  const winner = rankedPlayers[0];
  const localPlayer = rankedPlayers.find((p) => p.id === localPlayerId);
  const isTeamUp = gameState.config.mode === 'teamup' && gameState.winningTeam !== null;
  const localWon = isTeamUp
    ? localPlayer?.teamId === gameState.winningTeam
    : winner?.id === localPlayerId;

  const top3 = rankedPlayers.slice(0, 3);
  const rest = rankedPlayers.slice(3);

  // Order podium visual: [2nd, 1st, 3rd]
  const podiumSlots = [
    top3[1] ? { player: top3[1], rank: 2, height: 'h-20' } : null,
    top3[0] ? { player: top3[0], rank: 1, height: 'h-28' } : null,
    top3[2] ? { player: top3[2], rank: 3, height: 'h-16' } : null,
  ].filter(Boolean) as Array<{ player: Player; rank: 1 | 2 | 3; height: string }>;

  const prizePool = matchRecord?.prizePool ?? gameState.config.prizePool;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Match results podium"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
        className="w-full max-w-lg rounded-3xl bg-gradient-to-b from-[#123D94] via-[#0B2560] to-[#051438] border-2 border-amber-400 p-4 sm:p-6 text-white shadow-[0_24px_70px_rgba(0,0,0,0.8)] max-h-[92dvh] flex flex-col"
      >
        {/* Header Banner */}
        <div className="text-center space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/20 border border-amber-300/60 px-3 py-1 text-xs font-extrabold text-amber-200">
            <Trophy className="w-3.5 h-3.5 text-amber-300" />
            <span>
              {isTeamUp
                ? `Team ${(gameState.winningTeam ?? 0) + 1} Victory!`
                : localWon
                  ? 'Victory! You are Ludo King!'
                  : `${winner?.name ?? 'Champion'} Wins!`}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black tracking-wide bg-gradient-to-b from-[#FFF3A1] via-[#FFD000] to-[#D98A00] bg-clip-text text-transparent drop-shadow">
            MATCH PODIUM
          </h2>
        </div>

        {/* Stepped Podium for Top 1-3 */}
        <div className="mt-5 flex items-end justify-center gap-2.5 sm:gap-4 px-2">
          {podiumSlots.map(({ player, rank, height }) => {
            const pal = PALETTE[player.color];
            const reward = computeReward(player, rank, rankedPlayers, gameState, prizePool, showRewards);
            const pedestalStyle =
              rank === 1
                ? 'from-amber-300 via-amber-400 to-amber-600 text-slate-950 border-amber-100'
                : rank === 2
                  ? 'from-slate-200 via-slate-300 to-slate-500 text-slate-950 border-white'
                  : 'from-orange-300 via-amber-600 to-amber-800 text-white border-orange-200/70';
            return (
              <motion.div
                key={player.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: rank === 1 ? 0.1 : rank === 2 ? 0.2 : 0.3 }}
                className="flex-1 max-w-[132px] flex flex-col items-center"
              >
                <div className="relative mb-1.5 flex flex-col items-center">
                  {rank === 1 && (
                    <Crown className="w-6 h-6 text-amber-300 drop-shadow-[0_2px_8px_rgba(255,215,0,0.9)] -mb-1 animate-bounce" />
                  )}
                  <div
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center text-xl font-black border-2 shadow-lg"
                    style={{
                      backgroundColor: pal.primary,
                      borderColor: rank === 1 ? '#FFD700' : '#FFFFFF',
                      color: pal.textOnPrimary,
                    }}
                  >
                    {formatAvatarDisplay(player.avatar)}
                  </div>
                </div>
                <span className="text-xs font-extrabold truncate max-w-full px-1 mb-0.5">
                  {player.name}
                </span>
                {reward.coins > 0 && (
                  <span className="text-[10px] font-bold text-amber-200/90 flex items-center gap-1 mb-1">
                    <Coins className="w-3 h-3 text-amber-300" />+{reward.coins}
                  </span>
                )}
                <div
                  className={`w-full ${height} rounded-t-2xl bg-gradient-to-b ${pedestalStyle} border-t-2 flex flex-col items-center justify-center shadow-inner`}
                >
                  <span className="text-lg sm:text-xl font-black">#{rank}</span>
                  {reward.xp > 0 && (
                    <span className="text-[10px] font-bold opacity-85">+{reward.xp} XP</span>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* 4th - 7th Rank Rows */}
        {rest.length > 0 && (
          <div className="mt-3 overflow-y-auto space-y-1.5 pr-1 max-h-36">
            {rest.map((player, idx) => {
              const rank = player.finishRank ?? idx + 4;
              const pal = PALETTE[player.color];
              const reward = computeReward(player, rank, rankedPlayers, gameState, prizePool, showRewards);
              return (
                <div
                  key={player.id}
                  className="flex items-center justify-between rounded-xl bg-slate-950/50 border border-white/10 px-3 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Medal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-black text-slate-300 w-5">#{rank}</span>
                    <span
                      className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                      style={{ backgroundColor: pal.primary, color: pal.textOnPrimary }}
                    >
                      {formatAvatarDisplay(player.avatar)}
                    </span>
                    <span className="font-bold truncate">{player.name}</span>
                  </div>
                  {(reward.coins > 0 || reward.xp > 0) && (
                    <div className="flex items-center gap-2 text-[11px] font-bold text-amber-200 shrink-0">
                      {reward.coins > 0 && <span>+{reward.coins}🪙</span>}
                      {reward.xp > 0 && (
                        <span className="text-sky-300 flex items-center gap-0.5">
                          <Sparkles className="w-3 h-3" />+{reward.xp} XP
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onBackToLobby();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-800/90 hover:bg-slate-700 border-2 border-white/20 px-4 py-3 text-sm font-extrabold text-white shadow transition active:translate-y-0.5 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Back to Lobby</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onPlayAgain();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#FFF3A1] via-[#FFD000] to-[#D98A00] border-2 border-amber-100 px-4 py-3 text-sm font-black text-slate-950 shadow-[0_6px_18px_rgba(255,208,0,0.4)] hover:brightness-105 transition active:translate-y-0.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Play Again</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
