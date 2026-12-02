import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@ludo/shared';
import { createLudoServer, type LudoServerInstance } from '../src/index';
import { MAX_ICE_CANDIDATE_LENGTH, MAX_SDP_LENGTH } from '../src/managers/VoiceSignaling';

type TypedClient = Socket<ServerToClientEvents, ClientToServerEvents>;

async function createGuestAuth(baseUrl: string, username: string): Promise<{ id: string; token: string }> {
  const res = await fetch(`${baseUrl}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  const data = (await res.json()) as { user: { id: string }; token: string };
  return { id: data.user.id, token: data.token };
}

function connectClient(url: string, token: string): Promise<TypedClient> {
  return new Promise((resolve, reject) => {
    const client: TypedClient = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
      auth: { token },
    });
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('VoiceSignaling WebRTC relay', () => {
  let server: LudoServerInstance;
  let url: string;

  beforeEach(async () => {
    server = await createLudoServer({ mongoUri: '', jsonPath: null, jwtSecret: 'voice-test-secret' });
    const port = await server.start(0);
    url = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await server.stop();
  });

  it('blocks non-members from joining or relaying signaling into a room', async () => {
    const u1 = await createGuestAuth(url, 'Host');
    const u2 = await createGuestAuth(url, 'Intruder');
    const c1 = await connectClient(url, u1.token);
    const outsider = await connectClient(url, u2.token);

    try {
      const createAck = await new Promise<{ ok: true; room: { code: string } }>((resolve) => {
        c1.emit(
          'room:create',
          { player: { id: u1.id, name: 'Host', avatar: 'crown' }, config: { playerCount: 2 } },
          (res) => resolve(res as never),
        );
      });
      const code = createAck.room.code;

      const errPromise = new Promise<{ message: string }>((resolve) => {
        outsider.once('room:error', resolve);
      });
      outsider.emit('voice:join', { roomCode: code, playerId: u2.id, name: 'Intruder' });
      const err = await errPromise;
      expect(err.message).toMatch(/not authorized/i);
      expect(server.voice.getParticipants(code)).toHaveLength(0);
    } finally {
      c1.disconnect();
      outsider.disconnect();
    }
  });

  it('relays offers, answers, ICE candidates cleanly, rejects oversized payloads, and cleans up on room switch', async () => {
    const u1 = await createGuestAuth(url, 'Alice');
    const u2 = await createGuestAuth(url, 'Bob');
    const u3 = await createGuestAuth(url, 'Cara');

    const c1 = await connectClient(url, u1.token);
    const c2 = await connectClient(url, u2.token);
    const c3 = await connectClient(url, u3.token);

    try {
      const createAck = await new Promise<{ ok: true; room: { code: string } }>((resolve) => {
        c1.emit(
          'room:create',
          { player: { id: u1.id, name: 'Alice', avatar: 'crown' }, config: { playerCount: 3 } },
          (res) => resolve(res as never),
        );
      });
      const code = createAck.room.code;

      await new Promise((resolve) => {
        c2.emit('room:join', { roomCode: code, player: { id: u2.id, name: 'Bob', avatar: 'lion' } }, resolve);
      });
      await new Promise((resolve) => {
        c3.emit('room:join', { roomCode: code, player: { id: u3.id, name: 'Cara', avatar: 'gem' } }, resolve);
      });

      const p1List = new Promise<{ participants: Array<{ peerId: string }> }>((resolve) => {
        c1.once('voice:participants', resolve);
      });
      c1.emit('voice:join', { roomCode: code, playerId: u1.id, name: 'Alice' });
      expect((await p1List).participants).toHaveLength(1);

      const p2JoinedOnC1 = new Promise<{ participant: { peerId: string; name: string } }>((resolve) => {
        c1.once('voice:peer-joined', resolve);
      });
      c2.emit('voice:join', { roomCode: code, playerId: u2.id, name: 'Bob' });
      const joinedEvent = await p2JoinedOnC1;
      expect(joinedEvent.participant.peerId).toBe(c2.id);

      c3.emit('voice:join', { roomCode: code, playerId: u3.id, name: 'Cara' });
      await wait(40);

      // Oversized SDP and ICE candidates rejected
      expect(
        server.voice.relayOffer(c1.id!, {
          roomCode: code,
          targetPeerId: c2.id!,
          sdp: { type: 'offer', sdp: 'x'.repeat(MAX_SDP_LENGTH + 1) },
        }),
      ).toBe(false);
      expect(
        server.voice.relayIceCandidate(c1.id!, {
          roomCode: code,
          targetPeerId: c2.id!,
          candidate: { candidate: 'y'.repeat(MAX_ICE_CANDIDATE_LENGTH + 1) },
        }),
      ).toBe(false);
      expect(
        server.voice.relayIceCandidate(c1.id!, {
          roomCode: code,
          targetPeerId: c2.id!,
          candidate: { candidate: 'candidate:1 1 UDP 1 127.0.0.1 9000 typ host', sdpMLineIndex: -1 },
        }),
      ).toBe(false);

      // Offer from c1 -> c2 ONLY (c3 must NOT receive it)
      let c3SawOffer = false;
      c3.once('voice:offer', () => {
        c3SawOffer = true;
      });
      const offerOnC2 = new Promise<{ fromPeerId: string; sdp: { type: string; sdp?: string } }>((resolve) => {
        c2.once('voice:offer', resolve);
      });
      c1.emit('voice:offer', {
        roomCode: code,
        targetPeerId: c2.id!,
        sdp: { type: 'offer', sdp: 'v=0-fake-offer' },
      });
      const relayedOffer = await offerOnC2;
      expect(relayedOffer.fromPeerId).toBe(c1.id);
      expect(relayedOffer.sdp.sdp).toBe('v=0-fake-offer');
      await wait(40);
      expect(c3SawOffer).toBe(false);

      // Answer from c2 -> c1
      const answerOnC1 = new Promise<{ fromPeerId: string; sdp: { type: string; sdp?: string } }>((resolve) => {
        c1.once('voice:answer', resolve);
      });
      c2.emit('voice:answer', {
        roomCode: code,
        targetPeerId: c1.id!,
        sdp: { type: 'answer', sdp: 'v=0-fake-answer' },
      });
      expect((await answerOnC1).sdp.sdp).toBe('v=0-fake-answer');

      // ICE candidate from c1 -> c2
      const iceOnC2 = new Promise<{ fromPeerId: string; candidate: { candidate: string } }>((resolve) => {
        c2.once('voice:ice-candidate', resolve);
      });
      c1.emit('voice:ice-candidate', {
        roomCode: code,
        targetPeerId: c2.id!,
        candidate: { candidate: 'candidate:1 1 UDP 2122260223 127.0.0.1 50000 typ host' },
      });
      expect((await iceOnC2).candidate.candidate).toContain('127.0.0.1');

      // Mute state broadcast
      const muteOnC2 = new Promise<{ peerId: string; muted: boolean; deafened: boolean }>((resolve) => {
        c2.once('voice:mute-state', resolve);
      });
      c1.emit('voice:mute-state', { roomCode: code, muted: true, deafened: false, speaking: true });
      const mutePayload = await muteOnC2;
      expect(mutePayload.peerId).toBe(c1.id);
      expect(mutePayload.muted).toBe(true);

      // Switching rooms leaves prior voice channel cleanly
      const leftOnC2Switch = new Promise<{ peerId: string; playerId: string }>((resolve) => {
        c2.once('voice:peer-left', resolve);
      });
      await new Promise((resolve) => {
        c3.emit(
          'room:create',
          { player: { id: u3.id, name: 'Cara', avatar: 'gem' }, config: { playerCount: 2 } },
          resolve,
        );
      });
      const switched = await leftOnC2Switch;
      expect(switched.playerId).toBe(u3.id);
      expect(server.voice.getParticipants(code)).toHaveLength(2);
    } finally {
      c1.disconnect();
      c2.disconnect();
      c3.disconnect();
    }
  });
});
