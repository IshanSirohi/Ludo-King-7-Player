import crypto from 'node:crypto';
import {
  applyMove,
  applyRollDice,
  chooseBotMove,
  createGameState,
  eliminatePlayer,
  getDistinctLegalMoves,
  hasSingleDistinctLegalMove,
  passTurn,
  type InitPlayerInput,
} from '@ludo/shared';
import type {
  ChatMessage,
  ClientToServerEvents,
  GameState,
  MatchRecord,
  MatchRecordPlayer,
  RoomConfig,
  ServerToClientEvents,
} from '@ludo/shared';
import type { Server } from 'socket.io';
import type { DataStore, MatchStatDelta } from '../db/store';
import { buildChatMessage } from '../utils/shared';

type TypedIO = Pick<Server<ClientToServerEvents, ServerToClientEvents>, 'to'>;

export interface GameSessionOptions {
  roomCode: string;
  config: RoomConfig;
  players: InitPlayerInput[];
  sessionTokensByPlayer: Map<string, string>;
  io: TypedIO;
  store: DataStore;
  onFinished?: (roomCode: string, record: MatchRecord) => void;
  rollDiceFn?: () => number;
  turnDurationMsOverride?: number;
  autoSkipDelayMs?: number;
  autoMoveDelayMs?: number;
  botDelayMs?: number;
}

export class GameSession {
  readonly roomCode: string;
  private state: GameState;
  private readonly io: TypedIO;
  private readonly store: DataStore;
  private readonly onFinished?: (roomCode: string, record: MatchRecord) => void;
  private readonly rollDiceFn: () => number;
  private readonly autoSkipDelayMs: number;
  private readonly autoMoveDelayMs: number;
  private readonly botDelayMs: number;

  private readonly tokenToPlayer = new Map<string, string>();
  private readonly playerToToken = new Map<string, string>();
  private readonly socketToPlayer = new Map<string, string>();
  private readonly playerToSocket = new Map<string, string>();

  private readonly captureCounts = new Map<string, number>();
  private readonly sixesCounts = new Map<string, number>();
  private readonly startedAt = Date.now();

  private turnTimer: NodeJS.Timeout | null = null;
  private actionTimer: NodeJS.Timeout | null = null;
  private destroyed = false;
  private finalizing = false;

  constructor(options: GameSessionOptions) {
    this.roomCode = options.roomCode;
    this.io = options.io;
    this.store = options.store;
    this.onFinished = options.onFinished;
    this.rollDiceFn = options.rollDiceFn ?? (() => crypto.randomInt(1, 7));
    this.autoSkipDelayMs = options.autoSkipDelayMs ?? 700;
    this.autoMoveDelayMs = options.autoMoveDelayMs ?? 350;
    this.botDelayMs = options.botDelayMs ?? 450;

    for (const [playerId, token] of options.sessionTokensByPlayer.entries()) {
      this.tokenToPlayer.set(token, playerId);
      this.playerToToken.set(playerId, token);
    }

    const initial = createGameState(options.roomCode, options.config, options.players, this.startedAt);
    if (options.turnDurationMsOverride !== undefined && options.turnDurationMsOverride > 0) {
      initial.turnDurationMs = options.turnDurationMsOverride;
      initial.turnDeadline = this.startedAt + options.turnDurationMsOverride;
    }
    this.state = initial;
  }

  start(): void {
    if (this.destroyed) return;
    this.scheduleTurnCycle();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearTimers();
  }

  getState(): GameState {
    return structuredClone(this.state);
  }

  getSessionToken(playerId: string): string | undefined {
    return this.playerToToken.get(playerId);
  }

  bindSocket(socketId: string, playerId: string): boolean {
    const player = this.state.players.find((p) => p.id === playerId && !p.isBot);
    if (!player) return false;

    const prevSocketId = this.playerToSocket.get(playerId);
    if (prevSocketId && prevSocketId !== socketId) {
      this.socketToPlayer.delete(prevSocketId);
    }

    this.socketToPlayer.set(socketId, playerId);
    this.playerToSocket.set(playerId, socketId);
    player.connected = true;
    return true;
  }

  reconnect(
    socketId: string,
    sessionToken: string,
    expectedPlayerId?: string,
  ): { playerId: string; state: GameState } | null {
    const playerId = this.tokenToPlayer.get(sessionToken);
    if (!playerId) return null;
    if (expectedPlayerId && playerId !== expectedPlayerId) return null;
    if (!this.bindSocket(socketId, playerId)) return null;
    return { playerId, state: this.getState() };
  }

  handleDisconnect(socketId: string): void {
    const playerId = this.socketToPlayer.get(socketId);
    if (!playerId) return;
    this.socketToPlayer.delete(socketId);
    if (this.playerToSocket.get(playerId) === socketId) {
      this.playerToSocket.delete(playerId);
      const player = this.state.players.find((p) => p.id === playerId);
      if (player) {
        player.connected = false;
        if (this.state.status === 'playing') {
          this.io.to(this.roomCode).emit('game:state', this.getState());
        }
      }
    }
  }

  isMember(socketId: string, playerId?: string): boolean {
    const mapped = this.socketToPlayer.get(socketId);
    if (!mapped) return false;
    return playerId ? mapped === playerId : true;
  }

  getPlayerIdForSocket(socketId: string): string | undefined {
    return this.socketToPlayer.get(socketId);
  }

  handleRollDice(socketId: string): { ok: true } | { ok: false; error: string } {
    if (this.destroyed || this.state.status !== 'playing') {
      return { ok: false, error: 'Match is not active' };
    }
    if (this.state.phase !== 'rolling') {
      return { ok: false, error: 'Not in rolling phase' };
    }
    const playerId = this.socketToPlayer.get(socketId);
    const roller = this.state.players[this.state.activeRollerIndex];
    if (!playerId || !roller || roller.id !== playerId || roller.isBot) {
      return { ok: false, error: 'Not your turn to roll' };
    }

    this.executeRoll();
    return { ok: true };
  }

  handleMoveToken(socketId: string, tokenId: number): { ok: true } | { ok: false; error: string } {
    if (this.destroyed || this.state.status !== 'playing') {
      return { ok: false, error: 'Match is not active' };
    }
    if (this.state.phase !== 'moving') {
      return { ok: false, error: 'Not in moving phase' };
    }
    if (!Number.isInteger(tokenId)) {
      return { ok: false, error: 'Invalid token id' };
    }
    const playerId = this.socketToPlayer.get(socketId);
    const mover = this.state.players[this.state.currentTurnIndex];
    const roller = this.state.players[this.state.activeRollerIndex];
    const authorized =
      playerId &&
      mover &&
      !mover.isBot &&
      (mover.id === playerId || (roller?.id === playerId && mover.teamId !== undefined && roller.teamId === mover.teamId));

    if (!authorized) {
      return { ok: false, error: 'Not your turn to move' };
    }
    if (!this.state.legalMoves.includes(tokenId)) {
      return { ok: false, error: 'Illegal move' };
    }

    this.executeMove(tokenId);
    return { ok: true };
  }

  handleToggleAutoMove(socketId: string, autoMove: boolean): boolean {
    const playerId = this.socketToPlayer.get(socketId);
    if (!playerId) return false;
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player) return false;
    player.autoMove = Boolean(autoMove);
    this.io.to(this.roomCode).emit('game:state', this.getState());
    if (player.autoMove) {
      this.scheduleAutoMoveIfEligible();
    }
    return true;
  }

  handleResign(socketId: string): boolean {
    if (this.destroyed || this.state.status !== 'playing') return false;
    const playerId = this.socketToPlayer.get(socketId);
    if (!playerId) return false;
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player || player.finishRank !== null) return false;

    this.socketToPlayer.delete(socketId);
    this.playerToSocket.delete(playerId);
    const token = this.playerToToken.get(playerId);
    if (token) {
      this.playerToToken.delete(playerId);
      this.tokenToPlayer.delete(token);
    }

    if (!player.isBot) {
      void this.store.deductLeavePenalty(playerId).catch(() => {});
    }

    const res = eliminatePlayer(this.state, playerId, { disconnect: true }, Date.now());
    this.state = res.state;

    this.io.to(this.roomCode).emit('game:afk-warning', {
      roomCode: this.roomCode,
      playerId,
      afkLivesRemaining: 0,
      convertedToBot: false,
      eliminatedRank: res.eliminatedRank,
    });

    if (res.matchFinished) {
      void this.finishMatch();
      return true;
    }

    if (res.turnAdvanced) {
      this.clearTimers();
      this.io.to(this.roomCode).emit('game:turn-skipped', {
        roomCode: this.roomCode,
        playerId,
        reason: 'timeout',
        state: this.getState(),
      });
      this.scheduleTurnCycle();
    } else {
      this.io.to(this.roomCode).emit('game:state', this.getState());
    }
    return true;
  }

  createChatMessage(
    socketId: string,
    kind: ChatMessage['kind'],
    rawText: string,
  ): ChatMessage | null {
    const playerId = this.socketToPlayer.get(socketId);
    if (!playerId) return null;
    const player = this.state.players.find((p) => p.id === playerId);
    if (!player) return null;

    return buildChatMessage({
      roomCode: this.roomCode,
      senderId: player.id,
      senderName: player.name,
      senderColor: player.color,
      kind,
      rawText,
    });
  }

  private clearTimers(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.actionTimer) {
      clearTimeout(this.actionTimer);
      this.actionTimer = null;
    }
  }

  private performRoll(isTimeout: boolean): boolean {
    const roller = this.state.players[this.state.activeRollerIndex];
    const mover = this.state.players[this.state.currentTurnIndex];
    const diceValue = this.rollDiceFn();

    if (diceValue === 6 && roller) {
      this.sixesCounts.set(roller.id, (this.sixesCounts.get(roller.id) ?? 0) + 1);
    }

    const result = applyRollDice(this.state, diceValue, Date.now());
    this.state = result.state;

    this.io.to(this.roomCode).emit('game:dice-rolled', {
      roomCode: this.roomCode,
      playerId: mover.id,
      rollerId: roller.id,
      diceValue: result.diceValue,
      legalMoves: result.legalMoves,
      threeSixesForfeited: result.threeSixesForfeited,
      state: this.getState(),
    });

    const skipTurn = (playerId: string, reason: 'no-moves' | 'three-sixes' | 'timeout', advance: boolean) => {
      if (advance) this.state = passTurn(this.state, Date.now());
      this.io.to(this.roomCode).emit('game:turn-skipped', {
        roomCode: this.roomCode,
        playerId,
        reason,
        state: this.getState(),
      });
      this.scheduleTurnCycle();
    };

    if (result.threeSixesForfeited) {
      skipTurn(roller.id, isTimeout ? 'timeout' : 'three-sixes', false);
      return true;
    }

    if (result.legalMoves.length === 0) {
      if (isTimeout) {
        skipTurn(mover.id, 'timeout', true);
      } else {
        const expectedSeq = this.state.turnSeq;
        this.actionTimer = setTimeout(() => {
          if (this.destroyed || this.state.status !== 'playing' || this.state.turnSeq !== expectedSeq) {
            return;
          }
          skipTurn(mover.id, 'no-moves', true);
        }, this.autoSkipDelayMs);
      }
      return true;
    }

    return false;
  }

  private executeRoll(): void {
    this.clearTimers();
    if (this.performRoll(false)) return;

    const activeMover = this.state.players[this.state.currentTurnIndex];
    if (activeMover.isBot) {
      const expectedSeq = this.state.turnSeq;
      this.actionTimer = setTimeout(() => {
        if (
          this.destroyed ||
          this.state.status !== 'playing' ||
          this.state.phase !== 'moving' ||
          this.state.turnSeq !== expectedSeq
        ) {
          return;
        }
        const bestToken = chooseBotMove(this.state);
        this.executeMove(bestToken);
      }, this.botDelayMs);
      return;
    }

    this.scheduleAutoMoveIfEligible();
    this.scheduleTurnDeadline();
  }

  private scheduleAutoMoveIfEligible(): void {
    if (this.destroyed || this.state.status !== 'playing' || this.state.phase !== 'moving') return;
    const activeMover = this.state.players[this.state.currentTurnIndex];
    const activeRoller = this.state.players[this.state.activeRollerIndex];
    if (!activeMover || activeMover.isBot) return;
    const allyRollingEnabled = Boolean(
      activeRoller &&
        activeRoller.teamId !== undefined &&
        activeRoller.teamId === activeMover.teamId &&
        activeRoller.finishRank !== null &&
        activeRoller.autoMove,
    );
    if ((!activeMover.autoMove && !allyRollingEnabled) || !hasSingleDistinctLegalMove(this.state)) {
      return;
    }
    const expectedSeq = this.state.turnSeq;
    const singleToken = getDistinctLegalMoves(this.state)[0];
    if (singleToken === undefined) return;
    if (this.actionTimer) {
      clearTimeout(this.actionTimer);
    }
    this.actionTimer = setTimeout(() => {
      if (
        this.destroyed ||
        this.state.status !== 'playing' ||
        this.state.phase !== 'moving' ||
        this.state.turnSeq !== expectedSeq
      ) {
        return;
      }
      this.executeMove(singleToken);
    }, this.autoMoveDelayMs);
  }

  private executeMove(tokenId: number): void {
    this.clearTimers();
    const result = applyMove(this.state, tokenId, Date.now());
    this.state = result.state;

    if (result.move.captured.length > 0) {
      const prev = this.captureCounts.get(result.move.playerId) ?? 0;
      this.captureCounts.set(result.move.playerId, prev + result.move.captured.length);
    }

    this.io.to(this.roomCode).emit('game:token-moved', {
      roomCode: this.roomCode,
      move: result.move,
      state: this.getState(),
    });

    if (result.matchFinished) {
      void this.finishMatch();
      return;
    }

    this.scheduleTurnCycle();
  }

  private scheduleTurnCycle(): void {
    if (this.destroyed || this.state.status !== 'playing') return;

    if (this.state.phase === 'rolling') {
      const roller = this.state.players[this.state.activeRollerIndex];
      if (roller?.isBot) {
        const expectedSeq = this.state.turnSeq;
        this.actionTimer = setTimeout(() => {
          if (
            this.destroyed ||
            this.state.status !== 'playing' ||
            this.state.phase !== 'rolling' ||
            this.state.turnSeq !== expectedSeq
          ) {
            return;
          }
          this.executeRoll();
        }, this.botDelayMs);
        return;
      }
    } else if (this.state.phase === 'moving') {
      const mover = this.state.players[this.state.currentTurnIndex];
      if (mover?.isBot) {
        const expectedSeq = this.state.turnSeq;
        this.actionTimer = setTimeout(() => {
          if (
            this.destroyed ||
            this.state.status !== 'playing' ||
            this.state.phase !== 'moving' ||
            this.state.turnSeq !== expectedSeq
          ) {
            return;
          }
          const bestToken = chooseBotMove(this.state);
          this.executeMove(bestToken);
        }, this.botDelayMs);
        return;
      }
    }

    this.scheduleTurnDeadline();
  }

  private scheduleTurnDeadline(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.destroyed || this.state.status !== 'playing') return;

    const expectedSeq = this.state.turnSeq;
    const expectedPhase = this.state.phase;
    const delay = Math.max(10, this.state.turnDeadline - Date.now());

    this.turnTimer = setTimeout(() => {
      if (
        this.destroyed ||
        this.state.status !== 'playing' ||
        this.state.turnSeq !== expectedSeq ||
        this.state.phase !== expectedPhase
      ) {
        return;
      }
      this.handleTurnTimeout();
    }, delay);
  }

  private handleTurnTimeout(): void {
    this.clearTimers();
    const isRolling = this.state.phase === 'rolling';
    const afkPlayer = isRolling
      ? this.state.players[this.state.activeRollerIndex]
      : this.state.players[this.state.currentTurnIndex];
    if (!afkPlayer) return;

    afkPlayer.afkLives = Math.max(0, afkPlayer.afkLives - 1);
    const remaining = afkPlayer.afkLives;

    if (remaining === 0) {
      // Player exhausted all 3 turn timers: mark lost as last while staying connected until match ends.
      const res = eliminatePlayer(this.state, afkPlayer.id, { disconnect: false }, Date.now());
      this.state = res.state;
      this.io.to(this.roomCode).emit('game:afk-warning', {
        roomCode: this.roomCode,
        playerId: afkPlayer.id,
        afkLivesRemaining: 0,
        convertedToBot: false,
        eliminatedRank: res.eliminatedRank,
      });

      if (res.matchFinished) {
        void this.finishMatch();
      } else {
        this.io.to(this.roomCode).emit('game:turn-skipped', {
          roomCode: this.roomCode,
          playerId: afkPlayer.id,
          reason: 'timeout',
          state: this.getState(),
        });
        this.scheduleTurnCycle();
      }
      return;
    }

    this.io.to(this.roomCode).emit('game:afk-warning', {
      roomCode: this.roomCode,
      playerId: afkPlayer.id,
      afkLivesRemaining: remaining,
      convertedToBot: false,
    });

    if (isRolling && this.performRoll(true)) {
      return;
    }

    if (this.state.phase === 'moving' && this.state.legalMoves.length > 0) {
      const bestToken = chooseBotMove(this.state);
      this.executeMove(bestToken);
    } else {
      this.scheduleTurnCycle();
    }
  }

  private async finishMatch(): Promise<void> {
    if (this.finalizing) return;
    this.finalizing = true;
    this.clearTimers();

    const finishedAt = Date.now();
    const durationSec = Math.max(1, Math.round((finishedAt - this.startedAt) / 1000));

    const rankedPlayers: MatchRecordPlayer[] = [...this.state.players]
      .sort((a, b) => (a.finishRank ?? 99) - (b.finishRank ?? 99))
      .map((p, idx) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        rank: p.finishRank ?? idx + 1,
        isBot: p.isBot,
        teamId: p.teamId,
      }));

    const winnerId = rankedPlayers[0]?.id ?? this.state.finishOrder[0] ?? '';
    const record: MatchRecord = {
      id: crypto.randomUUID(),
      roomCode: this.roomCode,
      mode: this.state.config.mode,
      playerCount: this.state.config.playerCount,
      players: rankedPlayers,
      winnerId,
      entryFee: this.state.config.entryFee,
      prizePool: this.state.config.prizePool,
      durationSec,
      finishedAt,
    };

    const deltas = new Map<string, MatchStatDelta>();
    const eligibleForCoinPayout =
      !this.state.config.isPrivate &&
      !this.state.config.fillBots &&
      this.state.config.prizePool > 0;
    const totalPool = eligibleForCoinPayout ? this.state.config.prizePool : 0;

    const rank2Player = rankedPlayers.find((x) => x.rank === 2);
    const rank2State = rank2Player ? this.state.players.find((x) => x.id === rank2Player.id) : undefined;
    const splitRunnerUpPayout =
      this.state.players.length >= 4 &&
      this.state.config.mode !== 'teamup' &&
      Boolean(rank2State && rank2State.connected && rank2State.afkLives > 0 && rank2State.finishedTokens > 0);

    for (const p of rankedPlayers) {
      if (p.isBot) continue;
      const isWinner =
        this.state.config.mode === 'teamup' && this.state.winningTeam !== null
          ? p.teamId === this.state.winningTeam
          : p.rank === 1;
      let coinDelta = 0;
      if (eligibleForCoinPayout) {
        if (isWinner) {
          const winnerCount =
            this.state.config.mode === 'teamup' && this.state.winningTeam !== null
              ? rankedPlayers.filter((x) => x.teamId === this.state.winningTeam).length
              : 1;
          coinDelta = Math.round(
            (totalPool * (splitRunnerUpPayout ? 0.75 : 1)) / Math.max(1, winnerCount),
          );
        } else if (p.rank === 2 && splitRunnerUpPayout) {
          coinDelta = Math.round(totalPool * 0.25);
        }
      }

      const xpDelta = isWinner ? 150 : p.rank === 2 ? 75 : 35;
      deltas.set(p.id, {
        coinDelta,
        xpDelta,
        won: isWinner,
        captures: this.captureCounts.get(p.id) ?? 0,
        sixes: this.sixesCounts.get(p.id) ?? 0,
      });
    }

    try {
      await this.store.recordMatch(record, deltas);
    } catch {
      // Do not block game:finished broadcast if DB write fails
    }

    const finalState = this.getState();
    this.io.to(this.roomCode).emit('game:finished', {
      roomCode: this.roomCode,
      record,
      state: finalState,
    });
    this.onFinished?.(this.roomCode, record);
  }
}
