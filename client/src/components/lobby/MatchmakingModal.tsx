import React from 'react';
import { Bot, Loader2, Users, X } from 'lucide-react';
import type { QueueStatus } from '@ludo/shared';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';

interface MatchmakingModalProps {
  queueStatus: QueueStatus | null;
  onCancel: () => void;
  onDemoFillBots: () => void;
  onUiClick?: () => void;
}

export const MatchmakingModal: React.FC<MatchmakingModalProps> = ({
  queueStatus,
  onCancel,
  onDemoFillBots,
  onUiClick,
}) => {
  if (!queueStatus) return null;

  const progressPct = Math.min(
    100,
    Math.round((queueStatus.playersFound / queueStatus.playersNeeded) * 100),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="royal-panel w-full max-w-md rounded-3xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-300/25 bg-gradient-to-r from-[#144CA3] to-[#0B2E6E]">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-amber-300" />
            <div>
              <h2 className="font-display text-xl text-amber-200 leading-none">
                Finding Royal Match
              </h2>
              <p className="text-xs text-sky-200 mt-0.5">
                {queueStatus.mode.toUpperCase()} • {queueStatus.playerCount}P •{' '}
                {queueStatus.entryFee === 0 ? 'Free' : `🪙 ${queueStatus.entryFee}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onCancel();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Cancel matchmaking"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-center">
          <div className="flex items-center justify-center gap-2 font-heading font-bold text-lg text-white">
            <Loader2 className="w-5 h-5 text-amber-300 animate-spin" />
            <span>
              {queueStatus.playersFound}/{queueStatus.playersNeeded} Players Found...
            </span>
          </div>

          <div className="w-full h-3 rounded-full bg-slate-950/70 border border-white/15 overflow-hidden">
            <div
              className="h-full gold-chrome transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Joined + Empty Slot Avatars */}
          <div className="flex flex-wrap items-center justify-center gap-3 py-1">
            {Array.from({ length: queueStatus.playersNeeded }).map((_, idx) => {
              const preview = queueStatus.previews[idx];
              return (
                <div
                  key={idx}
                  className={`w-14 h-16 rounded-2xl border-2 flex flex-col items-center justify-center p-1 transition ${
                    preview
                      ? 'bg-sky-900/70 border-amber-300 shadow-lg'
                      : 'bg-slate-950/45 border-dashed border-white/20 opacity-65'
                  }`}
                >
                  <span className="text-2xl leading-none">
                    {preview ? formatAvatarDisplay(preview.avatar) : '⏳'}
                  </span>
                  <span className="text-[10px] font-bold text-sky-100 truncate max-w-full mt-1">
                    {preview ? preview.name : 'Searching'}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onUiClick?.();
                onDemoFillBots();
              }}
              className="w-full btn-3d btn-3d-emerald rounded-2xl py-3 px-4 font-heading font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              Quick Demo Fill with Bots (Solo Testing)
            </button>

            <button
              type="button"
              onClick={() => {
                onUiClick?.();
                onCancel();
              }}
              className="w-full rounded-2xl py-2.5 px-4 bg-white/10 hover:bg-white/15 text-xs font-bold text-sky-100 transition cursor-pointer"
            >
              Cancel Search
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
