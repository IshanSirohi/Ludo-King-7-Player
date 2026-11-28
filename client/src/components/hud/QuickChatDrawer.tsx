import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PALETTE, type ChatMessage } from '@ludo/shared';
import { MessageCircle, Send, Smile, X } from 'lucide-react';

export const QUICK_CHAT_PRESETS = [
  'Roll fast!',
  'Good luck!',
  'Nice move!',
  'Oops!',
  'Sorry!',
  'Unlucky!',
  'Well played!',
  "Let's go!",
] as const;

export const EMOJI_PRESETS = ['😂', '😡', '😭', '👏', '🔥', '😎', '💀', '👑'] as const;

export interface QuickChatDrawerProps {
  messages: ChatMessage[];
  blockedPlayerIds: string[];
  disabled?: boolean;
  onSendText: (text: string) => void;
  onSendQuick: (text: string) => void;
  onSendEmoji: (emoji: string) => void;
  onUiClick?: () => void;
}

export const QuickChatDrawer: React.FC<QuickChatDrawerProps> = ({
  messages,
  blockedPlayerIds,
  disabled = false,
  onSendText,
  onSendQuick,
  onSendEmoji,
  onUiClick,
}) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'quick' | 'chat'>('quick');
  const [draft, setDraft] = useState('');
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const visibleMessages = useMemo(
    () => messages.filter((m) => !blockedPlayerIds.includes(m.senderId)),
    [messages, blockedPlayerIds],
  );

  const unreadCount = useMemo(
    () => (open ? 0 : visibleMessages.reduce((acc, m) => acc + (seenIds.has(m.id) ? 0 : 1), 0)),
    [open, visibleMessages, seenIds],
  );

  useEffect(() => {
    if (!open) return;
    setSeenIds((prev) => {
      let hasNew = false;
      for (const m of visibleMessages) {
        if (!prev.has(m.id)) {
          hasNew = true;
          break;
        }
      }
      if (!hasNew) return prev;
      const next = new Set(prev);
      for (const m of visibleMessages) {
        next.add(m.id);
      }
      return next;
    });
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, visibleMessages, tab]);

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    onUiClick?.();
    onSendText(trimmed);
    setDraft('');
  };

  return (
    <div className="relative z-30 flex flex-col items-end">
      {open && (
        <div className="mb-2 w-[280px] sm:w-[320px] rounded-2xl bg-[#071A46]/95 backdrop-blur-md border-2 border-amber-400/60 text-white shadow-[0_14px_40px_rgba(0,0,0,0.65)] overflow-hidden">
          {/* Header & Tabs */}
          <div className="flex items-center justify-between px-3 py-2 bg-[#0B2663] border-b border-white/10">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setTab('quick');
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition cursor-pointer ${
                  tab === 'quick'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                Quick &amp; Emoji
              </button>
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setTab('chat');
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition cursor-pointer ${
                  tab === 'chat'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                Chat ({visibleMessages.length})
              </button>
            </div>
            <button
              type="button"
              aria-label="Close chat drawer"
              onClick={() => {
                onUiClick?.();
                setOpen(false);
              }}
              className="rounded-lg p-1 hover:bg-white/15 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {tab === 'quick' ? (
            <div className="p-2.5 space-y-2.5">
              {/* Emoji Bar */}
              <div className="grid grid-cols-4 gap-1.5">
                {EMOJI_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      onUiClick?.();
                      onSendEmoji(emoji);
                      setOpen(false);
                    }}
                    className="h-9 rounded-xl bg-white/10 hover:bg-amber-400/25 border border-white/10 text-xl flex items-center justify-center transition active:scale-90 cursor-pointer disabled:opacity-40"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              {/* Quick Chat Presets */}
              <div className="grid grid-cols-2 gap-1.5">
                {QUICK_CHAT_PRESETS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      onUiClick?.();
                      onSendQuick(phrase);
                      setOpen(false);
                    }}
                    className="rounded-xl bg-[#10327D] hover:bg-[#1947AD] border border-amber-300/25 px-2.5 py-1.5 text-left text-xs font-bold text-amber-50 transition active:translate-y-0.5 cursor-pointer truncate disabled:opacity-40"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col h-56">
              <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 text-xs">
                {visibleMessages.length === 0 ? (
                  <p className="text-center text-slate-400 py-8">
                    No messages yet. Say hello!
                  </p>
                ) : (
                  visibleMessages.map((msg) => {
                    const pal = PALETTE[msg.senderColor] ?? PALETTE[0];
                    return (
                      <div
                        key={msg.id}
                        className="rounded-xl bg-slate-950/55 border border-white/10 px-2.5 py-1.5"
                      >
                        <span
                          className="font-extrabold mr-1.5"
                          style={{ color: pal.light }}
                        >
                          {msg.senderName}:
                        </span>
                        <span className="text-slate-100 break-words">{msg.text}</span>
                      </div>
                    );
                  })
                )}
                <div ref={listEndRef} />
              </div>

              <form
                onSubmit={handleSendText}
                className="flex items-center gap-1.5 p-2 border-t border-white/10 bg-[#051438]"
              >
                <input
                  type="text"
                  value={draft}
                  maxLength={140}
                  disabled={disabled}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={disabled ? 'Chat disabled offline' : 'Type message...'}
                  className="flex-1 min-w-0 rounded-xl bg-slate-900 border border-white/15 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={disabled || !draft.trim()}
                  aria-label="Send chat message"
                  className="rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 p-2 text-slate-950 font-black disabled:opacity-40 active:translate-y-0.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Trigger Row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          aria-label="Quick laughing emoji"
          onClick={() => {
            onUiClick?.();
            onSendEmoji('😂');
          }}
          className="h-10 w-10 rounded-full bg-[#0A2563]/90 hover:bg-[#123992] border-2 border-amber-400/70 text-lg flex items-center justify-center shadow-lg transition active:translate-y-0.5 cursor-pointer disabled:opacity-45"
        >
          <Smile className="w-5 h-5 text-amber-300" />
        </button>

        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            onUiClick?.();
            setOpen((prev) => !prev);
          }}
          className="relative inline-flex items-center gap-1.5 h-10 rounded-full bg-gradient-to-b from-[#1746A8] to-[#0B2561] hover:brightness-110 border-2 border-amber-400/80 px-3.5 text-xs font-extrabold text-amber-100 shadow-[0_6px_18px_rgba(0,0,0,0.5)] transition active:translate-y-0.5 cursor-pointer"
        >
          <MessageCircle className="w-4 h-4 text-amber-300" />
          <span>Chat</span>
          {unreadCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-rose-500 px-1 text-[10px] font-black text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
