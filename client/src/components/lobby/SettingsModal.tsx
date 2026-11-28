import React from 'react';
import { Eye, Mic, Music, Sparkles, UserCheck, Volume2, X } from 'lucide-react';
import type { UserProfile } from '@ludo/shared';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';

export interface AppSettings {
  soundEnabled: boolean;
  musicEnabled: boolean;
  autoMove: boolean;
  colorblindMode: boolean;
  pushToTalk: boolean;
}

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  user: UserProfile;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenAuth: () => void;
  onClose: () => void;
  onUiClick?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  user,
  onUpdateSettings,
  onOpenAuth,
  onClose,
  onUiClick,
}) => {
  if (!open) return null;

  const toggleRows: Array<{
    key: keyof AppSettings;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'soundEnabled',
      label: 'Sound Effects',
      desc: 'Dice rattle, pawn hops, captures & fanfares',
      icon: <Volume2 className="w-5 h-5 text-amber-300" />,
    },
    {
      key: 'musicEnabled',
      label: 'Ambient Royal Music',
      desc: 'Subtle synthesized royal background melody',
      icon: <Music className="w-5 h-5 text-sky-300" />,
    },
    {
      key: 'autoMove',
      label: 'Auto-Move Single Option',
      desc: 'Automatically move when only one distinct move exists',
      icon: <Sparkles className="w-5 h-5 text-emerald-300" />,
    },
    {
      key: 'colorblindMode',
      label: 'Colorblind Mode',
      desc: 'Stamp distinct geometric symbols on yards and pawns',
      icon: <Eye className="w-5 h-5 text-purple-300" />,
    },
    {
      key: 'pushToTalk',
      label: 'Push-to-Talk Voice Default',
      desc: 'Hold Spacebar (desktop) or Hold Mic button (mobile) to talk',
      icon: <Mic className="w-5 h-5 text-cyan-300" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="royal-panel w-full max-w-md rounded-3xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-300/25 bg-gradient-to-r from-[#144CA3] to-[#0B2E6E]">
          <h2 className="font-display text-2xl text-amber-200">Settings</h2>
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto royal-scroll">
          {toggleRows.map((row) => {
            const enabled = settings[row.key];
            return (
              <button
                key={row.key}
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onUpdateSettings({ [row.key]: !enabled });
                }}
                className="w-full flex items-center justify-between gap-3 rounded-2xl bg-slate-900/55 border border-white/15 hover:border-amber-300/40 px-3.5 py-3 text-left transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                    {row.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="font-heading font-bold text-sm text-white">{row.label}</div>
                    <div className="text-xs text-sky-200/75">{row.desc}</div>
                  </div>
                </div>

                <span
                  className={`w-12 h-7 rounded-full p-1 transition shrink-0 flex items-center ${
                    enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow" />
                </span>
              </button>
            );
          })}

          <div className="pt-2 border-t border-white/10">
            <div className="flex items-center justify-between rounded-2xl bg-slate-900/65 border border-amber-300/25 px-3.5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-2xl">{formatAvatarDisplay(user.avatar)}</span>
                <div className="min-w-0">
                  <div className="font-heading font-bold text-sm text-white truncate">
                    {user.username}
                  </div>
                  <div className="text-xs text-amber-200/80">
                    {user.isGuest ? 'Guest Account' : user.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onClose();
                  onOpenAuth();
                }}
                className="btn-3d btn-3d-royal rounded-xl px-3 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <UserCheck className="w-4 h-4" />
                {user.isGuest ? 'Sign In / Link' : 'Switch Account'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
