import { useCallback, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@ludo/shared';

export type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface ActiveSession {
  roomCode: string;
  sessionToken: string;
  playerId: string;
}

const SESSION_STORAGE_KEY = 'ludo_active_session';
const TOKEN_STORAGE_KEY = 'ludo_auth_token_v1';
const API_BASE = (import.meta.env.VITE_API_URL?.trim() ?? '').replace(/\/+$/, '');
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL?.trim() || '/';

let sharedSocket: TypedSocket | null = null;

export function getApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}

export function readAuthToken(): string | null {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    return token && token.trim().length > 0 ? token : null;
  } catch {
    return null;
  }
}

export function saveAuthToken(token: string): void {
  const trimmed = token.trim();
  if (!trimmed) return;
  const prevToken = readAuthToken();
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
  } catch {
    // ignore storage errors
  }
  if (sharedSocket) {
    if (prevToken !== trimmed) {
      if (sharedSocket.connected || sharedSocket.active) {
        sharedSocket.disconnect();
      }
      sharedSocket.connect();
    } else if (!sharedSocket.connected && !sharedSocket.active) {
      sharedSocket.connect();
    }
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (sharedSocket && (sharedSocket.connected || sharedSocket.active)) {
    sharedSocket.disconnect();
  }
}

export function getAuthHeaders(): Record<string, string> {
  const token = readAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function getSocket(): TypedSocket {
  if (!sharedSocket) {
    sharedSocket = io(SOCKET_URL, {
      path: '/socket.io',
      auth: (cb) => cb({ token: readAuthToken() ?? '' }),
      autoConnect: Boolean(readAuthToken()),
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 6000,
      timeout: 15_000,
      transports: ['websocket', 'polling'],
    });
  }
  return sharedSocket;
}

function readStoredSession(): ActiveSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      parsed.roomCode.length > 0 &&
      typeof parsed.sessionToken === 'string' &&
      parsed.sessionToken.length > 0 &&
      typeof parsed.playerId === 'string' &&
      parsed.playerId.length > 0
    ) {
      return {
        roomCode: parsed.roomCode,
        sessionToken: parsed.sessionToken,
        playerId: parsed.playerId,
      };
    }
  } catch {
    // ignore corrupted local storage
  }
  return null;
}

function writeStoredSession(session: ActiveSession): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

function clearStoredSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface UseSocketResult {
  socket: TypedSocket;
  connected: boolean;
  activeSession: ActiveSession | null;
  saveSession: (session: ActiveSession) => void;
  clearSession: () => void;
}

export function useSocket(): UseSocketResult {
  const socket = getSocket();
  const [connected, setConnected] = useState<boolean>(socket.connected);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(() => readStoredSession());

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    if (socket.connected) {
      setConnected(true);
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [socket]);

  const saveSession = useCallback((session: ActiveSession) => {
    writeStoredSession(session);
    setActiveSession(session);
  }, []);

  const clearSession = useCallback(() => {
    clearStoredSession();
    setActiveSession(null);
  }, []);

  return {
    socket,
    connected,
    activeSession,
    saveSession,
    clearSession,
  };
}
