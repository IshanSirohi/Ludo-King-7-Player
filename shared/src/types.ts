export type ColorIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type PlayerCount = 2 | 3 | 4 | 5 | 6 | 7;

export type GameMode = 'classic' | 'quick' | 'rush' | 'teamup';

export type BoardTheme = 'classic-royal' | 'night-disco' | 'nature-jungle' | 'egypt-gold';

export type DiceSkin = 'classic' | 'gold' | 'emerald' | 'neon';

export type MatchStatus = 'waiting' | 'playing' | 'finished';

export type TurnPhase = 'rolling' | 'moving' | 'animating' | 'finished';

export interface ColorPaletteEntry {
  index: ColorIndex;
  name: string;
  primary: string;
  dark: string;
  light: string;
  glow: string;
  textOnPrimary: string;
}

export const LEAVE_PENALTY_COINS = 100;

export const PALETTE: Record<ColorIndex, ColorPaletteEntry> = {
  0: {
    index: 0,
    name: 'Red',
    primary: '#E53935',
    dark: '#8E0000',
    light: '#FFCDD2',
    glow: 'rgba(229, 57, 53, 0.45)',
    textOnPrimary: '#FFFFFF',
  },
  1: {
    index: 1,
    name: 'Green',
    primary: '#43A047',
    dark: '#1B5E20',
    light: '#C8E6C9',
    glow: 'rgba(67, 160, 71, 0.45)',
    textOnPrimary: '#FFFFFF',
  },
  2: {
    index: 2,
    name: 'Yellow',
    primary: '#FDD835',
    dark: '#F57F17',
    light: '#FFF9C4',
    glow: 'rgba(253, 216, 53, 0.5)',
    textOnPrimary: '#1F2937',
  },
  3: {
    index: 3,
    name: 'Blue',
    primary: '#1E88E5',
    dark: '#0D47A1',
    light: '#BBDEFB',
    glow: 'rgba(30, 136, 229, 0.45)',
    textOnPrimary: '#FFFFFF',
  },
  4: {
    index: 4,
    name: 'Purple',
    primary: '#8E24AA',
    dark: '#4A148C',
    light: '#E1BEE7',
    glow: 'rgba(142, 36, 170, 0.45)',
    textOnPrimary: '#FFFFFF',
  },
  5: {
    index: 5,
    name: 'Orange',
    primary: '#FB8C00',
    dark: '#E65100',
    light: '#FFE0B2',
    glow: 'rgba(251, 140, 0, 0.45)',
    textOnPrimary: '#FFFFFF',
  },
  6: {
    index: 6,
    name: 'Cyan',
    primary: '#00ACC1',
    dark: '#006064',
    light: '#B2EBF2',
    glow: 'rgba(0, 172, 193, 0.45)',
    textOnPrimary: '#FFFFFF',
  },
};

export const PALETTE_LIST: readonly ColorPaletteEntry[] = [
  PALETTE[0],
  PALETTE[1],
  PALETTE[2],
  PALETTE[3],
  PALETTE[4],
  PALETTE[5],
  PALETTE[6],
];

export interface Token {
  id: number;
  /** -1 = yard, 0..L-2 = outer track, L-1..L+3 = home column, L+4 = finished */
  progress: number;
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  country?: string;
  color: ColorIndex;
  armIndex: number;
  seatIndex: number;
  teamId?: 0 | 1;
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  tokens: Token[];
  hasCaptured: boolean;
  finishedTokens: number;
  finishRank: number | null;
  afkLives: number;
  autoMove: boolean;
}

export interface RoomConfig {
  playerCount: PlayerCount;
  mode: GameMode;
  theme: BoardTheme;
  entryFee: number;
  prizePool: number;
  safePairs: boolean;
  quickWinCount: 1 | 2;
  fillBots: boolean;
  isPrivate: boolean;
}

export interface CapturedTokenInfo {
  playerId: string;
  tokenId: number;
  fromProgress: number;
}

export interface LastMoveInfo {
  playerId: string;
  tokenId: number;
  fromProgress: number;
  toProgress: number;
  diceValue: number;
  captured: CapturedTokenInfo[];
  unlockedQuick: boolean;
  bonusRoll: boolean;
  finishedToken: boolean;
  finishedPlayerRank: number | null;
  threeSixesForfeited?: boolean;
}

export interface GameState {
  roomCode: string;
  status: MatchStatus;
  config: RoomConfig;
  trackLength: number;
  homeProgress: number;
  players: Player[];
  currentTurnIndex: number;
  activeRollerIndex: number;
  phase: TurnPhase;
  diceValue: number | null;
  consecutiveSixes: number;
  legalMoves: number[];
  turnDeadline: number;
  turnDurationMs: number;
  turnSeq: number;
  finishOrder: string[];
  winningTeam: (0 | 1) | null;
  lastMove: LastMoveInfo | null;
}

export interface RoomPlayerSlot {
  id: string;
  name: string;
  avatar: string;
  country?: string;
  color: ColorIndex;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface RoomState {
  code: string;
  hostId: string;
  config: RoomConfig;
  players: RoomPlayerSlot[];
  status: MatchStatus;
}

export interface QueueStatus {
  mode: GameMode;
  playerCount: PlayerCount;
  entryFee: number;
  playersFound: number;
  playersNeeded: number;
  previews: Array<{ id: string; name: string; avatar: string }>;
}

export interface UserStats {
  gamesPlayed: number;
  wins: number;
  captures: number;
  sixesRolled: number;
  currentStreak: number;
  bestStreak: number;
}

export interface UserProfile {
  id: string;
  username: string;
  avatar: string;
  country: string;
  isGuest: boolean;
  email?: string;
  coins: number;
  gems: number;
  xp: number;
  level: number;
  stats: UserStats;
  unlockedThemes: BoardTheme[];
  unlockedDice: DiceSkin[];
  equippedTheme: BoardTheme;
  equippedDice: DiceSkin;
  friends: string[];
  lastDailyBonusAt: number | null;
  lastSpinWheelAt: number | null;
}

export interface MatchRecordPlayer {
  id: string;
  name: string;
  avatar: string;
  color: ColorIndex;
  rank: number;
  isBot: boolean;
  teamId?: 0 | 1;
}

export interface MatchRecord {
  id: string;
  roomCode: string;
  mode: GameMode;
  playerCount: PlayerCount;
  players: MatchRecordPlayer[];
  winnerId: string;
  entryFee: number;
  prizePool: number;
  durationSec: number;
  finishedAt: number;
}

export interface LeaderboardEntry {
  id: string;
  username: string;
  avatar: string;
  country: string;
  level: number;
  xp: number;
  wins: number;
  gamesPlayed: number;
  coins: number;
  online?: boolean;
}

export interface RoomInvitePayload {
  roomCode: string;
  inviterId: string;
  inviterName: string;
  inviterAvatar: string;
  mode: GameMode;
  playerCount: PlayerCount;
  createdAt: number;
}

export interface VoiceParticipant {
  peerId: string;
  playerId: string;
  name: string;
  muted: boolean;
  speaking: boolean;
  deafened: boolean;
}

export interface SdpPayload {
  type: 'offer' | 'answer' | 'pranswer' | 'rollback';
  sdp?: string;
}

export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface ChatMessage {
  id: string;
  roomCode: string;
  senderId: string;
  senderName: string;
  senderColor: ColorIndex;
  text: string;
  kind: 'text' | 'quick' | 'emoji';
  timestamp: number;
}

export type SocketAck<T = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

export interface PlayerIdentityPayload {
  id: string;
  name: string;
  avatar: string;
  country?: string;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: { player: PlayerIdentityPayload; config: Partial<RoomConfig> },
    ack?: (res: SocketAck<{ room: RoomState; sessionToken: string }>) => void,
  ) => void;
  'room:join': (
    payload: { roomCode: string; player: PlayerIdentityPayload },
    ack?: (res: SocketAck<{ room: RoomState; gameState?: GameState; sessionToken: string }>) => void,
  ) => void;
  'room:leave': (payload: { roomCode: string }) => void;
  'room:update-config': (payload: { roomCode: string; config: Partial<RoomConfig> }) => void;
  'room:choose-color': (payload: { roomCode: string; color: ColorIndex }) => void;
  'room:toggle-ready': (payload: { roomCode: string; ready?: boolean }) => void;
  'room:kick': (payload: { roomCode: string; targetPlayerId: string }) => void;
  'room:start': (
    payload: { roomCode: string },
    ack?: (res: SocketAck<{ gameState: GameState }>) => void,
  ) => void;
  'room:invite': (
    payload: { roomCode: string; targetUserId: string },
    ack?: (res: SocketAck) => void,
  ) => void;

  'queue:join': (payload: {
    player: PlayerIdentityPayload;
    mode: GameMode;
    playerCount: PlayerCount;
    entryFee: number;
  }) => void;
  'queue:leave': () => void;
  'queue:demo-fill-bots': () => void;

  'game:roll-dice': (payload: { roomCode: string }) => void;
  'game:move-token': (payload: { roomCode: string; tokenId: number }) => void;
  'game:toggle-auto-move': (payload: { roomCode: string; autoMove: boolean }) => void;
  'game:reconnect': (
    payload: { roomCode: string; sessionToken: string },
    ack?: (res: SocketAck<{ gameState: GameState; room?: RoomState }>) => void,
  ) => void;
  'game:resign': (payload: { roomCode: string }) => void;

  'chat:send': (payload: { roomCode: string; text: string }) => void;
  'chat:quick': (payload: { roomCode: string; text: string }) => void;
  'chat:emoji': (payload: { roomCode: string; emoji: string }) => void;

  'voice:join': (payload: { roomCode: string; playerId: string; name: string }) => void;
  'voice:leave': (payload: { roomCode: string }) => void;
  'voice:offer': (payload: { roomCode: string; targetPeerId: string; sdp: SdpPayload }) => void;
  'voice:answer': (payload: { roomCode: string; targetPeerId: string; sdp: SdpPayload }) => void;
  'voice:ice-candidate': (payload: {
    roomCode: string;
    targetPeerId: string;
    candidate: IceCandidatePayload;
  }) => void;
  'voice:mute-state': (payload: {
    roomCode: string;
    muted: boolean;
    deafened?: boolean;
    speaking?: boolean;
  }) => void;
}

export interface ServerToClientEvents {
  'room:state': (room: RoomState) => void;
  'room:error': (payload: { message: string }) => void;
  'room:closed': (payload: { roomCode: string; reason: string }) => void;
  'room:invited': (invite: RoomInvitePayload) => void;

  'queue:status': (status: QueueStatus) => void;
  'queue:matched': (payload: {
    roomCode: string;
    gameState: GameState;
    sessionToken: string;
  }) => void;
  'queue:error': (payload: { message: string }) => void;

  'game:state': (state: GameState) => void;
  'game:dice-rolled': (payload: {
    roomCode: string;
    playerId: string;
    rollerId: string;
    diceValue: number;
    legalMoves: number[];
    threeSixesForfeited: boolean;
    state: GameState;
  }) => void;
  'game:token-moved': (payload: {
    roomCode: string;
    move: LastMoveInfo;
    state: GameState;
  }) => void;
  'game:turn-skipped': (payload: {
    roomCode: string;
    playerId: string;
    reason: 'no-moves' | 'three-sixes' | 'timeout';
    state: GameState;
  }) => void;
  'game:afk-warning': (payload: {
    roomCode: string;
    playerId: string;
    afkLivesRemaining: number;
    convertedToBot: boolean;
    eliminatedRank?: number | null;
  }) => void;
  'game:finished': (payload: {
    roomCode: string;
    record: MatchRecord;
    state: GameState;
  }) => void;
  'game:error': (payload: { message: string }) => void;

  'chat:message': (message: ChatMessage) => void;

  'voice:participants': (payload: {
    roomCode: string;
    participants: VoiceParticipant[];
  }) => void;
  'voice:peer-joined': (payload: { roomCode: string; participant: VoiceParticipant }) => void;
  'voice:peer-left': (payload: { roomCode: string; peerId: string; playerId: string }) => void;
  'voice:offer': (payload: {
    roomCode: string;
    fromPeerId: string;
    sdp: SdpPayload;
  }) => void;
  'voice:answer': (payload: {
    roomCode: string;
    fromPeerId: string;
    sdp: SdpPayload;
  }) => void;
  'voice:ice-candidate': (payload: {
    roomCode: string;
    fromPeerId: string;
    candidate: IceCandidatePayload;
  }) => void;
  'voice:mute-state': (payload: {
    roomCode: string;
    peerId: string;
    playerId: string;
    muted: boolean;
    deafened: boolean;
    speaking: boolean;
  }) => void;
}
