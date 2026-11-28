import React from 'react';
import {
  Award,
  CalendarHeart,
  Crown,
  Home,
  Music,
  Palette,
  Plus,
  Settings,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { UserProfile } from '@ludo/shared';
import { formatAvatarDisplay } from '../../hooks/useLocalProfile';
import type { ActiveModeModal } from './ModeModals';
import type { AppSettings } from './SettingsModal';

export type BottomNavTab = 'home' | 'themes' | 'friends' | 'leaderboard' | 'profile';

interface HomeLobbyProps {
  user: UserProfile;
  settings: AppSettings;
  connected: boolean;
  activeNav: BottomNavTab;
  hasSavedPassNPlay: boolean;
  onOpenMode: (mode: Exclude<ActiveModeModal, null>) => void;
  onSelectNav: (tab: BottomNavTab) => void;
  onOpenDailyBonus: () => void;
  onOpenSettings: () => void;
  onOpenProfileModal: () => void;
  onOpenStoreCoins: () => void;
  onToggleSound: () => void;
  onToggleMusic: () => void;
  onUiClick?: () => void;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

const OnlineModeIllustration: React.FC = () => (
  <svg viewBox="0 0 96 76" className="w-16 h-14 sm:w-20 sm:h-16 drop-shadow-md" aria-hidden="true">
    <defs>
      <radialGradient id="globeGrad" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stopColor="#93E2FF" />
        <stop offset="55%" stopColor="#1E88E5" />
        <stop offset="100%" stopColor="#0D3C8A" />
      </radialGradient>
    </defs>
    <circle cx="48" cy="40" r="24" fill="url(#globeGrad)" stroke="#FFF3A1" strokeWidth="2.5" />
    <ellipse cx="48" cy="40" rx="11" ry="23.5" fill="none" stroke="#BEE8FF" strokeWidth="1.6" opacity="0.8" />
    <path d="M25 35h46M25 46h46" stroke="#BEE8FF" strokeWidth="1.6" opacity="0.75" />
    {/* Mini dice & crown */}
    <rect x="61" y="14" width="22" height="22" rx="5" fill="#FFFDF5" stroke="#D98A00" strokeWidth="2" transform="rotate(14 72 25)" />
    <circle cx="69" cy="22" r="2.2" fill="#E53935" />
    <circle cx="76" cy="28" r="2.2" fill="#E53935" />
    <path d="M16 26l4-10 6 5 5-8 5 8 6-5-3 10z" fill="#FFD000" stroke="#7A4800" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

const FriendsModeIllustration: React.FC = () => (
  <svg viewBox="0 0 96 76" className="w-16 h-14 sm:w-20 sm:h-16 drop-shadow-md" aria-hidden="true">
    {/* Back pawns */}
    <g transform="translate(20,16)">
      <path d="M12 24c-5 0-8 14-8 20h16c0-6-3-20-8-20z" fill="#43A047" stroke="#FFF" strokeWidth="1.8" />
      <circle cx="12" cy="18" r="7" fill="#66BB6A" stroke="#FFF" strokeWidth="1.8" />
    </g>
    <g transform="translate(52,16)">
      <path d="M12 24c-5 0-8 14-8 20h16c0-6-3-20-8-20z" fill="#FDD835" stroke="#FFF" strokeWidth="1.8" />
      <circle cx="12" cy="18" r="7" fill="#FFF176" stroke="#FFF" strokeWidth="1.8" />
    </g>
    {/* Front pawn + voice wave */}
    <g transform="translate(36,22)">
      <path d="M12 24c-5.5 0-9 15-9 22h18c0-7-3.5-22-9-22z" fill="#E53935" stroke="#FFF3A1" strokeWidth="2" />
      <circle cx="12" cy="17" r="7.5" fill="#FF6F60" stroke="#FFF3A1" strokeWidth="2" />
    </g>
    <path d="M40 12c5-4 11-4 16 0" fill="none" stroke="#69F0AE" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M44 17c2.5-2 5.5-2 8 0" fill="none" stroke="#69F0AE" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

const ComputerModeIllustration: React.FC = () => (
  <svg viewBox="0 0 96 76" className="w-16 h-14 sm:w-20 sm:h-16 drop-shadow-md" aria-hidden="true">
    <rect x="22" y="16" width="52" height="36" rx="7" fill="#1E293B" stroke="#FFF3A1" strokeWidth="2.5" />
    <rect x="27" y="21" width="42" height="25" rx="4" fill="#0EA5E9" opacity="0.9" />
    {/* Crown inside screen */}
    <path d="M36 39h24v3H36zm1-3l-2-10 7 5 6-8 6 8 7-5-2 10z" fill="#FFD000" stroke="#7A4800" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M40 52h16l4 8H36z" fill="#CBD5E1" stroke="#475569" strokeWidth="1.5" />
    <rect x="30" y="59" width="36" height="5" rx="2.5" fill="#F8FAFC" />
  </svg>
);

const PassNPlayIllustration: React.FC = () => (
  <svg viewBox="0 0 96 76" className="w-16 h-14 sm:w-20 sm:h-16 drop-shadow-md" aria-hidden="true">
    {/* Mini 4-color board */}
    <rect x="24" y="14" width="48" height="48" rx="9" fill="#FFFDF7" stroke="#FFD000" strokeWidth="3" />
    <rect x="28" y="18" width="16" height="16" rx="3" fill="#E53935" />
    <rect x="52" y="18" width="16" height="16" rx="3" fill="#43A047" />
    <rect x="28" y="42" width="16" height="16" rx="3" fill="#1E88E5" />
    <rect x="52" y="42" width="16" height="16" rx="3" fill="#FDD835" />
    <polygon points="48,32 54,38 48,44 42,38" fill="#FFD000" stroke="#7A4800" strokeWidth="1.2" />
  </svg>
);

export const HomeLobby: React.FC<HomeLobbyProps> = ({
  user,
  settings,
  connected,
  activeNav,
  hasSavedPassNPlay,
  onOpenMode,
  onSelectNav,
  onOpenDailyBonus,
  onOpenSettings,
  onOpenProfileModal,
  onOpenStoreCoins,
  onToggleSound,
  onToggleMusic,
  onUiClick,
}) => {
  const modeCards: Array<{
    id: Exclude<ActiveModeModal, null>;
    title: string;
    subtitle: string;
    gradient: string;
    border: string;
    badge?: string;
    illustration: React.ReactNode;
  }> = [
    {
      id: 'online',
      title: 'PLAY ONLINE',
      subtitle: '2–7P Global + Voice',
      gradient: 'from-[#3B9BFF] via-[#1C64D1] to-[#0D3987]',
      border: 'border-sky-200/75',
      badge: 'LIVE VOICE',
      illustration: <OnlineModeIllustration />,
    },
    {
      id: 'friends',
      title: 'PLAY WITH FRIENDS',
      subtitle: 'Private Code • 2–7P',
      gradient: 'from-[#4CD964] via-[#24A13B] to-[#126222]',
      border: 'border-emerald-200/75',
      badge: 'ROOM CODE',
      illustration: <FriendsModeIllustration />,
    },
    {
      id: 'computer',
      title: 'COMPUTER',
      subtitle: 'Offline AI • 2–7P',
      gradient: 'from-[#FFB74D] via-[#F57C00] to-[#B44400]',
      border: 'border-amber-200/80',
      illustration: <ComputerModeIllustration />,
    },
    {
      id: 'passnplay',
      title: 'PASS N PLAY',
      subtitle: hasSavedPassNPlay ? 'Saved Game Ready!' : 'Local Device • 2–7P',
      gradient: 'from-[#BA68C8] via-[#8E24AA] to-[#4A148C]',
      border: 'border-purple-200/75',
      badge: hasSavedPassNPlay ? 'SAVED' : undefined,
      illustration: <PassNPlayIllustration />,
    },
  ];

  const navItems: Array<{ id: BottomNavTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'themes', label: 'Themes', icon: <Palette className="w-5 h-5" /> },
    { id: 'friends', label: 'Friends', icon: <Users className="w-5 h-5" /> },
    { id: 'leaderboard', label: 'Ranks', icon: <Trophy className="w-5 h-5" /> },
    { id: 'profile', label: 'Profile', icon: <User className="w-5 h-5" /> },
  ];

  return (
    <div className="relative min-h-[100dvh] w-full bg-royal-backdrop flex flex-col justify-between overflow-clip select-none">
      {/* Rotating Sunburst + Crown Watermark */}
      <div className="pointer-events-none absolute inset-0 overflow-clip" aria-hidden="true">
        <div className="royal-sunburst" />
        <div className="royal-crown-watermark" />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 w-full max-w-5xl mx-auto px-3 sm:px-6 pt-3 pb-2 flex flex-wrap items-center justify-between gap-2">
        {/* Player Profile Pill */}
        <button
          type="button"
          onClick={() => {
            onUiClick?.();
            onOpenProfileModal();
          }}
          className="flex items-center gap-2.5 rounded-2xl bg-slate-950/55 hover:bg-slate-900/75 border-2 border-amber-300/55 px-2.5 py-1.5 shadow-lg transition cursor-pointer"
        >
          <div className="relative w-10 h-10 rounded-xl gold-chrome flex items-center justify-center text-xl shadow-inner shrink-0">
            <span>{formatAvatarDisplay(user.avatar)}</span>
            <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-full bg-indigo-950 border border-amber-300 text-[10px] font-black text-amber-300 leading-none flex items-center gap-0.5">
              <Crown className="w-2.5 h-2.5 fill-amber-300" />
              {user.level}
            </span>
          </div>
          <div className="text-left pr-1">
            <div className="font-heading font-bold text-sm text-white leading-tight flex items-center gap-1.5 max-w-[115px] sm:max-w-[160px] truncate">
              <span className="truncate">{user.username}</span>
              <span className="text-xs opacity-80">{user.country}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-sky-200/90">
              <span
                className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`}
                title={connected ? 'Server Connected' : 'Offline / Connecting'}
              />
              <span>{connected ? 'Online' : 'Local Ready'}</span>
            </div>
          </div>
        </button>

        {/* Currency + Quick Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap justify-end">
          {/* Coins */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onOpenStoreCoins();
            }}
            className="flex items-center gap-1.5 rounded-full bg-slate-950/65 border-2 border-amber-400/60 pl-2 pr-1 py-1 shadow-md hover:border-amber-300 transition cursor-pointer"
            title="Coins & Daily Bonus"
          >
            <span className="text-sm leading-none">🪙</span>
            <span className="font-heading font-bold text-xs sm:text-sm text-amber-200">
              {formatCompact(user.coins)}
            </span>
            <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
            </span>
          </button>

          {/* Gems */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onOpenStoreCoins();
            }}
            className="hidden sm:flex items-center gap-1.5 rounded-full bg-slate-950/65 border-2 border-cyan-400/55 pl-2 pr-1 py-1 shadow-md hover:border-cyan-300 transition cursor-pointer"
            title="Gems"
          >
            <span className="text-sm leading-none">💎</span>
            <span className="font-heading font-bold text-xs sm:text-sm text-cyan-200">
              {formatCompact(user.gems)}
            </span>
            <span className="w-5 h-5 rounded-full bg-cyan-500 text-slate-950 flex items-center justify-center shadow">
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
            </span>
          </button>

          {/* Daily Bonus / Spin Wheel */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onOpenDailyBonus();
            }}
            className="btn-3d btn-3d-gold rounded-xl px-2.5 py-1.5 flex items-center gap-1 text-xs font-extrabold cursor-pointer"
            title="Daily Bonus & Spin Wheel"
          >
            <CalendarHeart className="w-4 h-4" />
            <span className="hidden md:inline">Bonus</span>
          </button>

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={onToggleSound}
            className={`w-9 h-9 rounded-xl border-2 flex items-center justify-center transition cursor-pointer ${
              settings.soundEnabled
                ? 'bg-sky-600/75 border-sky-300/60 text-white'
                : 'bg-slate-900/70 border-white/20 text-slate-400'
            }`}
            aria-label="Toggle Sound"
            title={settings.soundEnabled ? 'Sound On' : 'Sound Off'}
          >
            {settings.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Music Toggle */}
          <button
            type="button"
            onClick={onToggleMusic}
            className={`w-9 h-9 rounded-xl border-2 hidden sm:flex items-center justify-center transition cursor-pointer ${
              settings.musicEnabled
                ? 'bg-purple-600/75 border-purple-300/60 text-white'
                : 'bg-slate-900/70 border-white/20 text-slate-400'
            }`}
            aria-label="Toggle Music"
            title={settings.musicEnabled ? 'Music On' : 'Music Off'}
          >
            <Music className="w-4 h-4" />
          </button>

          {/* Settings Gear */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onOpenSettings();
            }}
            className="w-9 h-9 rounded-xl btn-3d btn-3d-royal flex items-center justify-center cursor-pointer"
            aria-label="Open Settings"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Center Hero & Mode Grid */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-3 sm:px-6 py-2 max-w-3xl w-full mx-auto">
        {/* Iconic Glossy Golden LUDO KING Crest */}
        <div className="relative flex flex-col items-center mb-4 sm:mb-6">
          <div className="relative px-7 py-3 sm:px-10 sm:py-4 rounded-3xl border-[3px] border-amber-200 bg-gradient-to-b from-[#1A58BA] via-[#0E367E] to-[#061D4D] shadow-[0_14px_35px_rgba(0,0,0,0.65)] overflow-hidden">
            {/* Animated shine */}
            <div className="pointer-events-none absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-crown-shine" />

            <div className="flex items-center justify-center gap-2 mb-0.5">
              <svg viewBox="0 0 64 44" className="w-10 h-7 sm:w-12 sm:h-8 drop-shadow" aria-hidden="true">
                <defs>
                  <linearGradient id="crestCrown" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFF7C2" />
                    <stop offset="50%" stopColor="#FFD000" />
                    <stop offset="100%" stopColor="#D98A00" />
                  </linearGradient>
                </defs>
                <path
                  d="M10 36h44v5H10zm2-4L6 11l14 10L32 5l12 16 14-10-6 21z"
                  fill="url(#crestCrown)"
                  stroke="#6D3900"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
                <circle cx="32" cy="5" r="3.2" fill="#E53935" stroke="#FFF" strokeWidth="1" />
                <circle cx="6" cy="11" r="2.8" fill="#1E88E5" stroke="#FFF" strokeWidth="1" />
                <circle cx="58" cy="11" r="2.8" fill="#43A047" stroke="#FFF" strokeWidth="1" />
              </svg>
              <span className="px-2.5 py-0.5 rounded-full gold-chrome text-[10px] sm:text-xs font-black tracking-widest text-amber-950 uppercase">
                2–7 Players Royal
              </span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl md:text-6xl tracking-wide leading-none text-center gold-text-gradient">
              LUDO KING
            </h1>
          </div>

          {/* Stats strip under crest */}
          <div className="mt-2 flex items-center gap-3 text-[11px] sm:text-xs font-bold text-sky-200/90">
            <span className="flex items-center gap-1">
              <Award className="w-3.5 h-3.5 text-amber-300" />
              {user.stats.wins} Wins
            </span>
            <span>•</span>
            <span>{user.stats.gamesPlayed} Matches</span>
            <span>•</span>
            <span className="text-amber-300">Theme: {user.equippedTheme.replace('-', ' ')}</span>
          </div>
        </div>

        {/* Primary 2x2 Glossy Mode Grid */}
        <div className="w-full grid grid-cols-2 gap-3 sm:gap-4">
          {modeCards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                onUiClick?.();
                onOpenMode(card.id);
              }}
              className={`group relative btn-3d rounded-3xl border-[2.5px] ${card.border} bg-gradient-to-b ${card.gradient} p-3 sm:p-5 flex flex-col items-center justify-center text-center overflow-hidden cursor-pointer min-h-[132px] sm:min-h-[158px]`}
            >
              {/* Glossy top curve */}
              <div className="pointer-events-none absolute inset-x-2 top-1 h-1/3 rounded-t-2xl bg-gradient-to-b from-white/30 to-transparent" />

              {card.badge && (
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-slate-950/60 border border-amber-300/60 text-[10px] font-black tracking-wider text-amber-200">
                  {card.badge}
                </span>
              )}

              <div className="transform transition-transform duration-200 group-hover:scale-105">
                {card.illustration}
              </div>

              <div className="mt-1.5 font-display text-base sm:text-xl tracking-wide text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.65)]">
                {card.title}
              </div>
              <div className="text-[11px] sm:text-xs font-bold text-white/85">
                {card.subtitle}
              </div>
            </button>
          ))}
        </div>
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="relative z-10 w-full max-w-3xl mx-auto px-3 sm:px-6 pb-3 pt-1">
        <div className="rounded-2xl bg-slate-950/75 backdrop-blur-md border-2 border-amber-300/40 px-2 py-1.5 grid grid-cols-5 gap-1 shadow-2xl">
          {navItems.map((item) => {
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onSelectNav(item.id);
                }}
                className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
                  active
                    ? 'gold-chrome text-amber-950 font-black shadow'
                    : 'text-sky-200 hover:bg-white/10 hover:text-white font-bold'
                }`}
              >
                {item.icon}
                <span className="text-[11px] mt-0.5 leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
