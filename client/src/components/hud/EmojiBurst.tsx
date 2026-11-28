import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export interface ActiveBurst {
  id: string;
  senderId: string;
  kind: 'quick' | 'emoji' | 'text';
  content: string;
  timestamp: number;
}

export interface EmojiBurstProps {
  bursts: ActiveBurst[];
  position?: 'above' | 'below';
}

export const EmojiBurst: React.FC<EmojiBurstProps> = ({
  bursts,
  position = 'above',
}) => {
  if (bursts.length === 0) return null;

  const anchorClass =
    position === 'below'
      ? 'top-full mt-1.5 left-1/2 -translate-x-1/2'
      : 'bottom-full mb-1.5 left-1/2 -translate-x-1/2';

  return (
    <div
      className={`pointer-events-none absolute ${anchorClass} z-40 flex flex-col items-center gap-1`}
    >
      <AnimatePresence>
        {bursts.slice(-2).map((burst) =>
          burst.kind === 'emoji' ? (
            <motion.div
              key={burst.id}
              initial={{ opacity: 0, scale: 0.35, y: 12 }}
              animate={{
                opacity: [0, 1, 1, 0],
                scale: [0.35, 1.35, 1.05, 0.9],
                y: [12, -10, -18, -28],
              }}
              exit={{ opacity: 0, scale: 0.5 }}
              transition={{ duration: 2.1, ease: 'easeOut' }}
              className="text-3xl sm:text-4xl drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)] select-none"
            >
              {burst.content}
            </motion.div>
          ) : (
            <motion.div
              key={burst.id}
              initial={{ opacity: 0, scale: 0.75, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: -8 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              className="max-w-[148px] whitespace-normal rounded-2xl bg-gradient-to-b from-amber-50 to-amber-100 border-2 border-amber-400 px-2.5 py-1 text-center text-[11px] font-extrabold text-slate-900 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
            >
              {burst.content}
            </motion.div>
          ),
        )}
      </AnimatePresence>
    </div>
  );
};
