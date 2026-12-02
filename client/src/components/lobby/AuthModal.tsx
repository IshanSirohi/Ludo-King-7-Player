import React, { useEffect, useState } from 'react';
import { KeyRound, UserPlus, UserRound, X } from 'lucide-react';
import type { UserProfile } from '@ludo/shared';
import { AVATAR_CHOICES, COUNTRY_CHOICES, formatAvatarDisplay } from '../../hooks/useLocalProfile';

interface AuthModalProps {
  open: boolean;
  user: UserProfile;
  onLogin: (input: { email: string; password: string }) => Promise<UserProfile>;
  onRegister: (input: {
    email: string;
    password: string;
    username: string;
    avatar?: string;
    country?: string;
  }) => Promise<UserProfile>;
  onSwitchToGuest: () => Promise<UserProfile>;
  onClose: () => void;
  onUiClick?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  user,
  onLogin,
  onRegister,
  onSwitchToGuest,
  onClose,
  onUiClick,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState(user.username);
  const [avatar, setAvatar] = useState(formatAvatarDisplay(user.avatar));
  const [country, setCountry] = useState(user.country || 'IN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setPassword('');
    setUsername(user.username);
    setAvatar(formatAvatarDisplay(user.avatar));
    setCountry(user.country || 'IN');
    setError(null);
    // Sync only when modal opens so in-progress form edits aren't overwritten
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onUiClick?.();
    setBusy(true);
    setError(null);
    try {
      if (tab === 'login') {
        await onLogin({ email, password });
      } else {
        await onRegister({ email, password, username, avatar, country });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="royal-panel w-full max-w-md rounded-3xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-amber-300/25 bg-gradient-to-r from-[#144CA3] to-[#0B2E6E]">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-amber-300" />
            <h2 className="font-display text-2xl text-amber-200 leading-none">Royal Account</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            aria-label="Close auth modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-950/60 border border-white/10">
            <button
              type="button"
              onClick={() => {
                onUiClick?.();
                setTab('login');
                setError(null);
              }}
              className={`py-2 rounded-xl font-heading font-bold text-sm cursor-pointer ${
                tab === 'login' ? 'gold-chrome text-amber-950' : 'text-sky-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                onUiClick?.();
                setTab('register');
                setError(null);
              }}
              className={`py-2 rounded-xl font-heading font-bold text-sm cursor-pointer ${
                tab === 'register' ? 'gold-chrome text-amber-950' : 'text-sky-200'
              }`}
            >
              Register
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3 py-2 text-xs font-bold text-rose-100">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {tab === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-sky-200 mb-1">Display Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={24}
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-xl bg-slate-950/70 border border-white/20 px-3 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-amber-300"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1 flex-wrap">
                    {AVATAR_CHOICES.map((av) => (
                      <button
                        key={av}
                        type="button"
                        onClick={() => setAvatar(av)}
                        className={`w-8 h-8 rounded-lg text-base flex items-center justify-center border cursor-pointer ${
                          avatar === av
                            ? 'border-amber-300 bg-amber-400/25'
                            : 'border-white/10 bg-slate-900/50'
                        }`}
                      >
                        {av}
                      </button>
                    ))}
                  </div>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="rounded-xl bg-slate-950/80 border border-white/20 px-2.5 py-2 text-xs font-bold text-white"
                  >
                    {COUNTRY_CHOICES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-bold text-sky-200 mb-1">Email</label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="king@ludo.royal"
                className="w-full rounded-xl bg-slate-950/70 border border-white/20 px-3 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-amber-300"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-sky-200 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-slate-950/70 border border-white/20 px-3 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-amber-300"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full btn-3d btn-3d-gold rounded-2xl py-3 font-display text-base tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <UserPlus className="w-4 h-4" />
              {busy ? 'PLEASE WAIT...' : tab === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT'}
            </button>
          </form>

          {!user.isGuest && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                onUiClick?.();
                setBusy(true);
                setError(null);
                try {
                  await onSwitchToGuest();
                  onClose();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Unable to switch to guest');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full rounded-xl py-2.5 bg-white/10 hover:bg-white/15 text-xs font-bold text-sky-100 flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserRound className="w-4 h-4" />
              Continue as New Guest
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
