import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LEAVE_PENALTY_COINS, type BoardTheme, type PlayerIdentityPayload } from '@ludo/shared';
import { AuthModal } from './components/lobby/AuthModal';
import { BottomNavModals } from './components/lobby/BottomNavModals';
import { DailyBonusModal } from './components/lobby/DailyBonusModal';
import { HomeLobby, type BottomNavTab } from './components/lobby/HomeLobby';
import { MatchmakingModal } from './components/lobby/MatchmakingModal';
import { ModeModals, type ActiveModeModal } from './components/lobby/ModeModals';
import { RoomLobby } from './components/lobby/RoomLobby';
import { SettingsModal, type AppSettings } from './components/lobby/SettingsModal';
import { useGameState } from './hooks/useGameState';
import { formatAvatarDisplay, useLocalProfile } from './hooks/useLocalProfile';
import { useSoundEngine } from './hooks/useSoundEngine';
import { useVoiceMesh } from './hooks/useVoiceMesh';

const MatchScreen = lazy(() =>
  import('./components/hud/MatchScreen').then((m) => ({ default: m.MatchScreen })),
);

const SETTINGS_STORAGE_KEY = 'ludo_settings_v1';

const DEFAULT_SETTINGS: AppSettings = {
  soundEnabled: true,
  musicEnabled: false,
  autoMove: true,
  colorblindMode: false,
  pushToTalk: false,
};

function readSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const p = JSON.parse(raw) as Partial<Record<keyof AppSettings, unknown>>;
    if (!p || typeof p !== 'object') return DEFAULT_SETTINGS;
    return {
      soundEnabled: typeof p.soundEnabled === 'boolean' ? p.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
      musicEnabled: typeof p.musicEnabled === 'boolean' ? p.musicEnabled : DEFAULT_SETTINGS.musicEnabled,
      autoMove: typeof p.autoMove === 'boolean' ? p.autoMove : DEFAULT_SETTINGS.autoMove,
      colorblindMode:
        typeof p.colorblindMode === 'boolean' ? p.colorblindMode : DEFAULT_SETTINGS.colorblindMode,
      pushToTalk: typeof p.pushToTalk === 'boolean' ? p.pushToTalk : DEFAULT_SETTINGS.pushToTalk,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function parseJoinCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params
      .get('join')
      ?.trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    return code && code.length >= 4 ? code.slice(0, 6) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => readSettings());
  const [activeModeModal, setActiveModeModal] = useState<ActiveModeModal>(null);
  const [activeNav, setActiveNav] = useState<BottomNavTab>('home');
  const [dailyBonusOpen, setDailyBonusOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [onlineVoiceEnabled, setOnlineVoiceEnabled] = useState(true);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(() =>
    parseJoinCodeFromUrl(),
  );
  const [joinPrefillCode, setJoinPrefillCode] = useState<string | null>(null);

  const profile = useLocalProfile();
  const { user } = profile;

  const sound = useSoundEngine(settings.soundEnabled, settings.musicEnabled);

  const game = useGameState({
    playerId: user.id,
    autoMovePreference: settings.autoMove,
    onSoundEvent: sound.playGameEvent,
  });

  const playerIdentity: PlayerIdentityPayload = useMemo(
    () => ({
      id: user.id,
      name: user.username,
      avatar: formatAvatarDisplay(user.avatar),
      country: user.country,
    }),
    [user.id, user.username, user.avatar, user.country],
  );

  const activeRoomCode = game.isLocalMode
    ? null
    : (game.gameState?.roomCode ?? game.roomState?.code ?? null);

  const voiceEnabled =
    !game.isLocalMode &&
    Boolean(activeRoomCode) &&
    (game.matchSource === 'friends' || onlineVoiceEnabled);

  const voice = useVoiceMesh({
    socket: game.socket,
    roomCode: activeRoomCode,
    playerId: user.id,
    playerName: user.username,
    enabled: voiceEnabled,
    pttDefault: settings.pushToTalk,
  });

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Sync autoMove toggle into active match if any
  const handleToggleAutoMove = useCallback(
    (nextVal?: boolean) => {
      const target = nextVal ?? !settings.autoMove;
      updateSettings({ autoMove: target });
      if (game.gameState) {
        game.toggleAutoMove(target);
      }
    },
    [settings.autoMove, updateSettings, game],
  );

  // Auto-handle ?join=CODE deep links once socket connects
  const joinAttemptedRef = useRef(false);
  useEffect(() => {
    if (!pendingJoinCode || !game.connected || joinAttemptedRef.current) return;
    if (game.gameState || game.roomState) {
      setPendingJoinCode(null);
      return;
    }
    joinAttemptedRef.current = true;
    const code = pendingJoinCode;
    setPendingJoinCode(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('join');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore history API failures
    }
    void game.joinRoom(code, playerIdentity).then((res) => {
      if (!res.ok) {
        setJoinPrefillCode(code);
        setActiveModeModal('friends');
      }
    });
  }, [pendingJoinCode, game.connected, game.gameState, game.roomState, game, playerIdentity]);

  // Refresh user profile from server after a networked match completes
  const lastRefreshedMatchIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!game.matchRecord || game.isLocalMode) return;
    if (lastRefreshedMatchIdRef.current === game.matchRecord.id) return;
    lastRefreshedMatchIdRef.current = game.matchRecord.id;
    void profile.refreshProfile();
  }, [game.matchRecord, game.isLocalMode, profile]);

  const handlePlayAgain = useCallback(() => {
    const state = game.gameState;
    if (!state) {
      game.clearFinishedMatch();
      return;
    }
    if (game.matchSource === 'computer') {
      const human = state.players.find((p) => !p.isBot) ?? state.players[0];
      game.startLocalComputerMatch({
        player: playerIdentity,
        playerCount: state.config.playerCount,
        mode: state.config.mode,
        theme: state.config.theme,
        playerColor: human?.color ?? 0,
        safePairs: state.config.safePairs,
        quickWinCount: state.config.quickWinCount,
      });
      return;
    }
    if (game.matchSource === 'passnplay') {
      game.startLocalPassNPlayMatch({
        mode: state.config.mode,
        theme: state.config.theme,
        safePairs: state.config.safePairs,
        quickWinCount: state.config.quickWinCount,
        seats: state.players.map((p) => ({
          name: p.name,
          color: p.color,
          isBot: p.isBot,
          avatar: p.avatar,
        })),
      });
      return;
    }
    if (game.matchSource === 'online') {
      const { mode, playerCount, entryFee } = state.config;
      const safeFee = user.coins >= entryFee ? entryFee : 0;
      game.clearFinishedMatch();
      game.joinQueue(playerIdentity, mode, playerCount, safeFee);
      return;
    }
    // Friends private room
    game.clearFinishedMatch();
    setActiveModeModal('friends');
  }, [game, playerIdentity, user.coins]);

  const handleLeaveMatch = useCallback(() => {
    const cur = game.gameState;
    const isLocal = game.isLocalMode;
    const mySeat = cur?.players.find((p) => p.id === game.myPlayerId);
    const wasActive = Boolean(
      cur &&
        cur.status === 'playing' &&
        (game.matchSource === 'passnplay' || !mySeat || mySeat.finishRank === null),
    );
    game.resignOrLeaveMatch();
    if (!wasActive) return;

    if (isLocal) {
      void profile.applyLeavePenalty().then((deducted) => {
        if (deducted > 0) {
          game.showBanner(`Left match early (-${deducted} coins)`);
        }
      });
    } else {
      const expectedDeduct = Math.min(Math.max(0, user.coins), LEAVE_PENALTY_COINS);
      if (expectedDeduct > 0) {
        game.showBanner(`Left match early (-${expectedDeduct} coins)`);
      }
      window.setTimeout(() => {
        void profile.refreshProfile();
      }, 350);
    }
  }, [game, profile, user.coins]);

  const inMatch = Boolean(game.gameState);
  const inRoomLobby = !inMatch && Boolean(game.roomState && game.roomState.status === 'waiting');
  const activeTheme: BoardTheme = game.gameState
    ? game.isLocalMode
      ? game.gameState.config.theme
      : game.gameState.config.theme || user.equippedTheme
    : user.equippedTheme;
  const globalToast = !inMatch ? game.errorMessage || game.bannerMessage : null;

  return (
    <>
      {inMatch && game.gameState ? (
        <Suspense
          fallback={
            <div className="min-h-[100dvh] w-full bg-royal-backdrop flex items-center justify-center font-display text-2xl text-amber-200">
              Loading Royal Table...
            </div>
          }
        >
          <MatchScreen
            gameState={game.gameState}
            matchSource={game.matchSource ?? 'online'}
            myPlayerId={game.myPlayerId}
            chatMessages={game.chatMessages}
            matchRecord={game.matchRecord}
            bannerMessage={game.bannerMessage}
            errorMessage={game.errorMessage}
            theme={activeTheme}
            diceSkin={user.equippedDice}
            colorblindMode={settings.colorblindMode}
            soundEnabled={settings.soundEnabled}
            musicEnabled={settings.musicEnabled}
            autoMoveEnabled={settings.autoMove}
            friendIds={user.friends}
            voice={voice}
            voiceEnabled={voiceEnabled}
            onRollDice={game.rollDice}
            onMoveToken={game.moveToken}
            onSendChat={game.sendChat}
            onSendQuickChat={game.sendQuickChat}
            onSendEmoji={game.sendEmoji}
            onSavePassNPlay={
              game.matchSource === 'passnplay'
                ? () => {
                    sound.playUiClick();
                    game.savePassNPlayGame();
                  }
                : undefined
            }
            onToggleSound={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
            onToggleMusic={() => updateSettings({ musicEnabled: !settings.musicEnabled })}
            onToggleColorblind={() => updateSettings({ colorblindMode: !settings.colorblindMode })}
            onToggleAutoMove={handleToggleAutoMove}
            onOpenSettings={() => setSettingsOpen(true)}
            onAddFriend={async (friendId: string) => {
              await profile.addFriend(friendId);
            }}
            onPlayAgain={handlePlayAgain}
            onLeaveMatch={handleLeaveMatch}
            onTokenHop={sound.playTokenHop}
            onUiClick={sound.playUiClick}
          />
        </Suspense>
      ) : inRoomLobby && game.roomState ? (
        <RoomLobby
          room={game.roomState}
          myPlayerId={user.id}
          voice={voice}
          chatMessages={game.chatMessages}
          onLeave={game.leaveRoom}
          onUpdateConfig={game.updateRoomConfig}
          onChooseColor={game.chooseRoomColor}
          onToggleReady={() => game.toggleRoomReady()}
          onKickPlayer={game.kickRoomPlayer}
          onStartMatch={game.startRoomMatch}
          onSendChat={game.sendChat}
          onFetchFriends={profile.fetchFriends}
          onInviteFriend={game.inviteFriendToRoom}
          onUiClick={sound.playUiClick}
        />
      ) : (
        <>
          <HomeLobby
            user={user}
            settings={settings}
            connected={game.connected}
            activeNav={activeNav}
            hasSavedPassNPlay={Boolean(game.savedPassNPlay)}
            onOpenMode={(mode) => {
              game.clearError();
              setActiveModeModal(mode);
            }}
            onSelectNav={setActiveNav}
            onOpenDailyBonus={() => setDailyBonusOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenProfileModal={() => setActiveNav('profile')}
            onOpenStoreCoins={() => setDailyBonusOpen(true)}
            onToggleSound={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
            onToggleMusic={() => updateSettings({ musicEnabled: !settings.musicEnabled })}
            onUiClick={sound.playUiClick}
          />

          <ModeModals
            activeModal={activeModeModal}
            initialJoinCode={joinPrefillCode}
            player={playerIdentity}
            userCoins={user.coins}
            defaultTheme={user.equippedTheme}
            savedPassNPlay={game.savedPassNPlay}
            onClose={() => {
              setActiveModeModal(null);
              setJoinPrefillCode(null);
            }}
            onStartOnline={({ mode, playerCount, entryFee, voiceEnabled: voiceOn }) => {
              setOnlineVoiceEnabled(voiceOn);
              setActiveModeModal(null);
              game.joinQueue(playerIdentity, mode, playerCount, entryFee);
            }}
            onCreatePrivateRoom={async (opts) => {
              const res = await game.createRoom(playerIdentity, {
                ...opts,
                isPrivate: true,
              });
              if (!res.ok) throw new Error(res.error || 'Could not create room');
              setActiveModeModal(null);
            }}
            onJoinPrivateRoom={async (code) => {
              const res = await game.joinRoom(code, playerIdentity);
              if (!res.ok) throw new Error(res.error || 'Could not join room');
              setActiveModeModal(null);
              setJoinPrefillCode(null);
            }}
            onStartComputer={(opts) => {
              setActiveModeModal(null);
              game.startLocalComputerMatch(opts);
            }}
            onStartPassNPlay={(opts) => {
              setActiveModeModal(null);
              game.startLocalPassNPlayMatch(opts);
            }}
            onLoadPassNPlay={() => {
              if (game.loadSavedPassNPlayGame()) {
                setActiveModeModal(null);
              }
            }}
            onDeleteSavedPassNPlay={game.deleteSavedPassNPlayGame}
            onUiClick={sound.playUiClick}
          />

          <MatchmakingModal
            queueStatus={game.queueStatus}
            onCancel={game.leaveQueue}
            onDemoFillBots={game.demoFillBots}
            onUiClick={sound.playUiClick}
          />

          <BottomNavModals
            activeTab={activeNav}
            user={user}
            onClose={() => setActiveNav('home')}
            onEquipTheme={profile.equipTheme}
            onEquipDice={profile.equipDice}
            onUpdateProfile={profile.updateProfile}
            onFetchLeaderboard={profile.fetchLeaderboard}
            onFetchMatchHistory={profile.fetchMatchHistory}
            onFetchFriends={profile.fetchFriends}
            onSearchPlayers={profile.searchPlayers}
            onAddFriend={profile.addFriend}
            onOpenAuth={() => setAuthOpen(true)}
            onUiClick={sound.playUiClick}
          />

          <DailyBonusModal
            open={dailyBonusOpen}
            user={user}
            onClaimDaily={profile.claimDailyBonus}
            onClaimSpin={profile.claimSpinWheel}
            onClose={() => setDailyBonusOpen(false)}
            onUiClick={sound.playUiClick}
            onRewardWon={() => sound.play('winner')}
          />
        </>
      )}

      {/* Global Transient Error / Banner & Session Notice */}
      {(globalToast || (!inMatch && profile.sessionExpired)) && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-2xl bg-slate-950/95 border-2 border-amber-300 text-xs font-extrabold text-amber-200 shadow-2xl flex items-center gap-3 max-w-[92vw]">
          <span className="truncate">
            {globalToast || 'Session expired — sign in again to sync & play online'}
          </span>
          {!globalToast && profile.sessionExpired && (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="px-2 py-0.5 rounded-lg bg-amber-400 text-amber-950 font-black cursor-pointer shrink-0"
            >
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (globalToast) {
                game.clearError();
                game.clearBanner();
              } else {
                profile.dismissSessionExpired();
              }
            }}
            className="text-white/70 hover:text-white cursor-pointer shrink-0"
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      )}

      {/* Room Invite Toast / Banner (visible outside the invited room) */}
      {(() => {
        const currentRoom = game.roomState?.code ?? game.gameState?.roomCode;
        const invite = game.pendingInvites.find((inv) => inv.roomCode !== currentRoom);
        if (!invite || inMatch) return null;
        return (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[65] w-[92vw] max-w-md rounded-2xl bg-slate-950/95 border-2 border-emerald-400 px-3.5 py-3 shadow-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-2xl shrink-0">{formatAvatarDisplay(invite.inviterAvatar)}</span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-white truncate">
                  {invite.inviterName} invited you to play!
                </div>
                <div className="text-[11px] font-bold text-emerald-300 uppercase">
                  {invite.mode} • {invite.playerCount}P • Room {invite.roomCode}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  sound.playUiClick();
                  game.dismissInvite(invite.roomCode);
                  if (game.queueStatus) game.leaveQueue();
                  if (game.roomState) game.leaveRoom();
                  setActiveNav('home');
                  setActiveModeModal(null);
                  const res = await game.joinRoom(invite.roomCode, playerIdentity);
                  if (!res.ok) {
                    setJoinPrefillCode(invite.roomCode);
                    setActiveModeModal('friends');
                  }
                }}
                className="btn-3d btn-3d-emerald rounded-xl px-3 py-1.5 text-xs font-black cursor-pointer"
              >
                Join
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.playUiClick();
                  game.dismissInvite(invite.roomCode);
                }}
                className="rounded-xl bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Ignore
              </button>
            </div>
          </div>
        );
      })()}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        user={user}
        onUpdateSettings={(patch) => {
          updateSettings(patch);
          if (patch.autoMove !== undefined) {
            game.toggleAutoMove(patch.autoMove);
          }
        }}
        onOpenAuth={() => setAuthOpen(true)}
        onClose={() => setSettingsOpen(false)}
        onUiClick={sound.playUiClick}
      />

      <AuthModal
        open={authOpen}
        user={user}
        onLogin={profile.loginAccount}
        onRegister={profile.registerAccount}
        onSwitchToGuest={profile.switchToGuest}
        onClose={() => setAuthOpen(false)}
        onUiClick={sound.playUiClick}
      />
    </>
  );
}

export default App;
