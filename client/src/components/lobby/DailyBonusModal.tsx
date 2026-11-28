import React, { useEffect, useRef, useState } from 'react';
import { CalendarCheck, Gift, Sparkles, X } from 'lucide-react';
import type { UserProfile } from '@ludo/shared';

interface DailyBonusModalProps {
  open: boolean;
  user: UserProfile;
  onClaimDaily: () => Promise<{ coinsAwarded: number; gemsAwarded: number }>;
  onClaimSpin: () => Promise<{
    rewardType: 'coins' | 'gems';
    amount: number;
    segmentIndex: number;
  }>;
  onClose: () => void;
  onUiClick?: () => void;
  onRewardWon?: () => void;
}

const SEGMENTS = [
  { label: '150', type: 'coins', color: '#E53935' },
  { label: '300', type: 'coins', color: '#1E88E5' },
  { label: '10💎', type: 'gems', color: '#8E24AA' },
  { label: '500', type: 'coins', color: '#43A047' },
  { label: '1000', type: 'coins', color: '#FB8C00' },
  { label: '25💎', type: 'gems', color: '#00ACC1' },
  { label: '250', type: 'coins', color: '#FDD835' },
  { label: '750', type: 'coins', color: '#D81B60' },
] as const;

const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const SPIN_COOLDOWN_MS = 12 * 60 * 60 * 1000;

function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const DailyBonusModal: React.FC<DailyBonusModalProps> = ({
  open,
  user,
  onClaimDaily,
  onClaimSpin,
  onClose,
  onUiClick,
  onRewardWon,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [wheelAngle, setWheelAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [claimingDaily, setClaimingDaily] = useState(false);
  const [rewardBanner, setRewardBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
        spinTimerRef.current = null;
      }
      setSpinning(false);
      return;
    }
    setRewardBanner(null);
    setErrorMsg(null);
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(id);
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
        spinTimerRef.current = null;
      }
    };
  }, [open]);

  if (!open) return null;

  const dailyRem = user.lastDailyBonusAt
    ? Math.max(0, user.lastDailyBonusAt + DAILY_COOLDOWN_MS - now)
    : 0;
  const spinRem = user.lastSpinWheelAt
    ? Math.max(0, user.lastSpinWheelAt + SPIN_COOLDOWN_MS - now)
    : 0;

  const handleDaily = async () => {
    onUiClick?.();
    setClaimingDaily(true);
    setErrorMsg(null);
    try {
      const res = await onClaimDaily();
      onRewardWon?.();
      setRewardBanner(`Claimed +${res.coinsAwarded} 🪙 & +${res.gemsAwarded} 💎!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to claim daily bonus');
    } finally {
      setClaimingDaily(false);
    }
  };

  const handleSpin = async () => {
    if (spinning || spinRem > 0) return;
    onUiClick?.();
    setSpinning(true);
    setErrorMsg(null);
    setRewardBanner(null);
    try {
      const res = await onClaimSpin();
      const segAngle = 360 / SEGMENTS.length;
      const targetCenterAngle = res.segmentIndex * segAngle + segAngle / 2;
      const extraSpins = 360 * 5;
      const nextAngle =
        wheelAngle + extraSpins + (360 - (wheelAngle % 360)) + (360 - targetCenterAngle);
      setWheelAngle(nextAngle);
      if (spinTimerRef.current !== null) window.clearTimeout(spinTimerRef.current);
      spinTimerRef.current = window.setTimeout(() => {
        spinTimerRef.current = null;
        setSpinning(false);
        onRewardWon?.();
        setRewardBanner(
          res.rewardType === 'coins'
            ? `Wheel Prize: +${res.amount} Coins!`
            : `Jackpot! +${res.amount} Gems!`,
        );
      }, 3600);
    } catch (err) {
      setSpinning(false);
      setErrorMsg(err instanceof Error ? err.message : 'Spin wheel unavailable');
    }
  };

  const conicStops = SEGMENTS.map((seg, i) => {
    const start = (i * 360) / SEGMENTS.length;
    const end = ((i + 1) * 360) / SEGMENTS.length;
    return `${seg.color} ${start}deg ${end}deg`;
  }).join(', ');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="royal-panel w-full max-w-md rounded-3xl overflow-hidden flex flex-col max-h-[92dvh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-300/25 bg-gradient-to-r from-[#144CA3] to-[#0B2E6E]">
          <div className="flex items-center gap-2.5">
            <Gift className="w-6 h-6 text-amber-300" />
            <div>
              <h2 className="font-display text-2xl text-amber-200 leading-none">Royal Rewards</h2>
              <p className="text-xs text-sky-200 mt-0.5">Spin Wheel &amp; Daily Treasury</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Close rewards modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto royal-scroll space-y-5">
          {rewardBanner && (
            <div className="rounded-2xl bg-emerald-500/20 border-2 border-emerald-400 px-4 py-2.5 text-center font-heading font-bold text-sm text-emerald-100 flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>{rewardBanner}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-xs font-bold text-rose-100 text-center">
              {errorMsg}
            </div>
          )}

          {/* Spin Wheel Section */}
          <div className="flex flex-col items-center">
            <div className="relative w-56 h-56 sm:w-60 sm:h-60">
              {/* Top Pointer */}
              <div
                className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 w-0 h-0 border-l-[12px] border-r-[12px] border-t-[20px] border-l-transparent border-r-transparent border-t-amber-300 drop-shadow-[0_3px_4px_rgba(0,0,0,0.65)]"
                aria-hidden="true"
              />

              {/* Rotating Wheel */}
              <div
                className="w-full h-full rounded-full border-[6px] border-amber-300 shadow-[0_10px_28px_rgba(0,0,0,0.6)] relative overflow-hidden"
                style={{
                  background: `conic-gradient(${conicStops})`,
                  transform: `rotate(${wheelAngle}deg)`,
                  transition: spinning ? 'transform 3.6s cubic-bezier(0.16, 1, 0.3, 1)' : undefined,
                }}
              >
                {SEGMENTS.map((seg, idx) => {
                  const angle = idx * (360 / SEGMENTS.length) + 360 / (SEGMENTS.length * 2);
                  return (
                    <div
                      key={idx}
                      className="absolute inset-0 flex items-start justify-center pt-4 pointer-events-none"
                      style={{ transform: `rotate(${angle}deg)` }}
                    >
                      <span className="font-display text-xs sm:text-sm text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.85)]">
                        {seg.label}
                      </span>
                    </div>
                  );
                })}
                <div className="absolute inset-[34%] rounded-full gold-chrome border-2 border-white flex items-center justify-center shadow-lg">
                  <span className="font-display text-xs text-amber-950">SPIN</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={spinning || spinRem > 0}
              onClick={handleSpin}
              className="mt-4 w-full btn-3d btn-3d-gold rounded-2xl py-3 font-display text-lg tracking-wide cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {spinning
                ? 'SPINNING...'
                : spinRem > 0
                  ? `NEXT SPIN IN ${formatRemaining(spinRem)}`
                  : 'SPIN THE ROYAL WHEEL'}
            </button>
          </div>

          {/* Daily Treasury Card */}
          <div className="rounded-2xl bg-slate-900/65 border-2 border-amber-300/35 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
                <CalendarCheck className="w-6 h-6 text-amber-300" />
              </div>
              <div>
                <div className="font-heading font-bold text-sm text-white">Daily Check-In Bonus</div>
                <div className="text-xs text-amber-200 font-bold">+500 🪙 Coins • +5 💎 Gems</div>
              </div>
            </div>
            <button
              type="button"
              disabled={claimingDaily || dailyRem > 0}
              onClick={handleDaily}
              className="btn-3d btn-3d-emerald rounded-xl px-4 py-2 text-xs font-extrabold shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {dailyRem > 0 ? formatRemaining(dailyRem) : claimingDaily ? '...' : 'CLAIM'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
