import type {
  ClientToServerEvents,
  IceCandidatePayload,
  SdpPayload,
  ServerToClientEvents,
  VoiceParticipant,
} from '@ludo/shared';
import type { Server, Socket } from 'socket.io';
import { normalizeRoomCode } from '../utils/shared';

type TypedIO = Pick<Server<ClientToServerEvents, ServerToClientEvents>, 'to'>;

export interface VoiceMembershipChecker {
  isRoomMember(roomCode: string, socketId: string, playerId?: string): boolean;
}

const VALID_SDP_TYPES = new Set(['offer', 'answer', 'pranswer', 'rollback']);
export const MAX_SDP_LENGTH = 32_768;
export const MAX_ICE_CANDIDATE_LENGTH = 2_048;

function isValidSdp(sdp: unknown): sdp is SdpPayload {
  if (!sdp || typeof sdp !== 'object') return false;
  const candidate = sdp as SdpPayload;
  if (!VALID_SDP_TYPES.has(candidate.type)) return false;
  if (candidate.sdp !== undefined && (typeof candidate.sdp !== 'string' || candidate.sdp.length > MAX_SDP_LENGTH)) {
    return false;
  }
  return true;
}

function isValidIceCandidate(ice: unknown): ice is IceCandidatePayload {
  if (!ice || typeof ice !== 'object') return false;
  const candidate = ice as IceCandidatePayload;
  if (typeof candidate.candidate !== 'string' || candidate.candidate.length > MAX_ICE_CANDIDATE_LENGTH) {
    return false;
  }
  if (candidate.sdpMid !== undefined && candidate.sdpMid !== null && (typeof candidate.sdpMid !== 'string' || candidate.sdpMid.length > 128)) {
    return false;
  }
  if (
    candidate.sdpMLineIndex !== undefined &&
    candidate.sdpMLineIndex !== null &&
    (typeof candidate.sdpMLineIndex !== 'number' ||
      !Number.isInteger(candidate.sdpMLineIndex) ||
      candidate.sdpMLineIndex < 0 ||
      candidate.sdpMLineIndex > 64)
  ) {
    return false;
  }
  if (
    candidate.usernameFragment !== undefined &&
    candidate.usernameFragment !== null &&
    (typeof candidate.usernameFragment !== 'string' || candidate.usernameFragment.length > 256)
  ) {
    return false;
  }
  return true;
}

export class VoiceSignaling {
  /** roomCode -> (peerSocketId -> VoiceParticipant) */
  private readonly channels = new Map<string, Map<string, VoiceParticipant>>();
  /** peerSocketId -> roomCode */
  private readonly peerRooms = new Map<string, string>();
  private readonly io: TypedIO;
  private readonly membership: VoiceMembershipChecker;

  constructor(io: TypedIO, membership: VoiceMembershipChecker) {
    this.io = io;
    this.membership = membership;
  }

  getParticipants(roomCode: string): VoiceParticipant[] {
    const channel = this.channels.get(roomCode.toUpperCase());
    if (!channel) return [];
    return Array.from(channel.values()).map((p) => ({ ...p }));
  }

  getRoomForSocket(socketId: string): string | undefined {
    return this.peerRooms.get(socketId);
  }

  joinChannel(
    socket: Pick<Socket<ClientToServerEvents, ServerToClientEvents>, 'id' | 'emit' | 'to'>,
    payload: { roomCode: string; playerId: string; name: string },
  ): boolean {
    if (!payload || typeof payload !== 'object') return false;
    const roomCode = normalizeRoomCode(payload.roomCode);
    const playerId = typeof payload.playerId === 'string' ? payload.playerId.trim() : '';
    const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 32) || 'Player' : 'Player';

    if (!roomCode || !playerId) {
      return false;
    }
    if (!this.membership.isRoomMember(roomCode, socket.id, playerId)) {
      socket.emit('room:error', { message: 'Not authorized to join voice in this room' });
      return false;
    }

    // Leave any previous voice channel cleanly
    const prevRoom = this.peerRooms.get(socket.id);
    if (prevRoom && prevRoom !== roomCode) {
      this.leaveChannel(socket.id, prevRoom);
    }

    let channel = this.channels.get(roomCode);
    if (!channel) {
      channel = new Map();
      this.channels.set(roomCode, channel);
    }

    // Deduplicate stale peer entries for the same playerId if reconnecting
    for (const [existingPeerId, existing] of channel.entries()) {
      if (existing.playerId === playerId && existingPeerId !== socket.id) {
        channel.delete(existingPeerId);
        this.peerRooms.delete(existingPeerId);
        this.io.to(roomCode).emit('voice:peer-left', {
          roomCode,
          peerId: existingPeerId,
          playerId,
        });
      }
    }

    const participant: VoiceParticipant = {
      peerId: socket.id,
      playerId,
      name,
      muted: false,
      speaking: false,
      deafened: false,
    };

    channel.set(socket.id, participant);
    this.peerRooms.set(socket.id, roomCode);

    const participants = Array.from(channel.values()).map((p) => ({ ...p }));
    socket.emit('voice:participants', { roomCode, participants });
    socket.to(roomCode).emit('voice:peer-joined', { roomCode, participant });
    return true;
  }

  leaveChannel(socketId: string, roomCode?: string): void {
    const code = normalizeRoomCode(roomCode) || normalizeRoomCode(this.peerRooms.get(socketId));
    if (!code) return;

    const channel = this.channels.get(code);
    if (!channel) {
      this.peerRooms.delete(socketId);
      return;
    }

    const removed = channel.get(socketId);
    if (!removed) return;

    channel.delete(socketId);
    this.peerRooms.delete(socketId);
    if (channel.size === 0) {
      this.channels.delete(code);
    }

    this.io.to(code).emit('voice:peer-left', {
      roomCode: code,
      peerId: socketId,
      playerId: removed.playerId,
    });
  }

  handleDisconnect(socketId: string): void {
    this.leaveChannel(socketId);
  }

  relayOffer(
    socketId: string,
    payload: { roomCode: string; targetPeerId: string; sdp: SdpPayload },
  ): boolean {
    if (!payload || typeof payload !== 'object' || typeof payload.targetPeerId !== 'string') return false;
    const channel = this.validateRelayPair(socketId, payload.roomCode, payload.targetPeerId);
    if (!channel || !isValidSdp(payload.sdp)) return false;

    const code = normalizeRoomCode(payload.roomCode);
    this.io.to(payload.targetPeerId).emit('voice:offer', {
      roomCode: code,
      fromPeerId: socketId,
      sdp: payload.sdp,
    });
    return true;
  }

  relayAnswer(
    socketId: string,
    payload: { roomCode: string; targetPeerId: string; sdp: SdpPayload },
  ): boolean {
    if (!payload || typeof payload !== 'object' || typeof payload.targetPeerId !== 'string') return false;
    const channel = this.validateRelayPair(socketId, payload.roomCode, payload.targetPeerId);
    if (!channel || !isValidSdp(payload.sdp)) return false;

    const code = normalizeRoomCode(payload.roomCode);
    this.io.to(payload.targetPeerId).emit('voice:answer', {
      roomCode: code,
      fromPeerId: socketId,
      sdp: payload.sdp,
    });
    return true;
  }

  relayIceCandidate(
    socketId: string,
    payload: { roomCode: string; targetPeerId: string; candidate: IceCandidatePayload },
  ): boolean {
    if (!payload || typeof payload !== 'object' || typeof payload.targetPeerId !== 'string') return false;
    const channel = this.validateRelayPair(socketId, payload.roomCode, payload.targetPeerId);
    if (!channel || !isValidIceCandidate(payload.candidate)) return false;

    const code = normalizeRoomCode(payload.roomCode);
    this.io.to(payload.targetPeerId).emit('voice:ice-candidate', {
      roomCode: code,
      fromPeerId: socketId,
      candidate: payload.candidate,
    });
    return true;
  }

  updateMuteState(
    socketId: string,
    payload: { roomCode: string; muted: boolean; deafened?: boolean; speaking?: boolean },
  ): boolean {
    if (!payload || typeof payload !== 'object') return false;
    const code = normalizeRoomCode(payload.roomCode);
    if (!code) return false;
    const channel = this.channels.get(code);
    if (!channel) return false;
    const participant = channel.get(socketId);
    if (!participant) return false;

    participant.muted = Boolean(payload.muted);
    if (payload.deafened !== undefined) {
      participant.deafened = Boolean(payload.deafened);
    }
    if (payload.speaking !== undefined) {
      participant.speaking = Boolean(payload.speaking) && !participant.muted;
    }

    this.io.to(code).emit('voice:mute-state', {
      roomCode: code,
      peerId: socketId,
      playerId: participant.playerId,
      muted: participant.muted,
      deafened: participant.deafened,
      speaking: participant.speaking,
    });
    return true;
  }

  private validateRelayPair(
    fromSocketId: string,
    rawRoomCode: string,
    targetPeerId: string,
  ): Map<string, VoiceParticipant> | null {
    const code = normalizeRoomCode(rawRoomCode);
    if (!code || !targetPeerId || fromSocketId === targetPeerId) return null;
    const channel = this.channels.get(code);
    if (!channel) return null;
    if (!channel.has(fromSocketId) || !channel.has(targetPeerId)) return null;
    return channel;
  }
}
