# MYLudo — Multi-Player Ludo King Clone (2–7 Players + WebRTC Voice)

Parametric 2–7 player Ludo web application with Classic, Quick, Rush, and Team-Up modes, server-authoritative Socket.IO multiplayer, heuristic bots, and peer-to-peer WebRTC voice chat.

Requires **Node.js `>=20`**.

## Architecture

- **`shared/` (`@ludo/shared`)**: Pure TypeScript geometry (`boardGeometry.ts`), deterministic game engine (`ludoEngine.ts`), bot AI (`botAI.ts`), and shared Socket.IO / domain contracts (`types.ts`).
- **`server/` (`@ludo/server`)**: Express + Socket.IO authoritative backend on port `3001` with Bearer JWT auth, rate limiting, optional MongoDB persistence (in-memory store fallback when `MONGODB_URI` is unset), and WebRTC ICE/signaling relay.
- **`client/` (`@ludo/client`)**: React + Vite + Tailwind CSS + Framer Motion frontend on port `5173` (in dev, Vite proxies `/api` and `/socket.io` to `http://localhost:3001`).

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

## Scripts

- `npm run dev` — Run `@ludo/server` (port `3001`) and `@ludo/client` (port `5173`) concurrently.
- `npm test` — Run Vitest suites across `@ludo/shared` and `@ludo/server`.
- `npm run typecheck` — Type-check `shared`, `server`, and `client`.
- `npm run build` — Build the `@ludo/client` production bundle into `client/dist/`.
- `npm run build:server` — Type-check and bundle `@ludo/server` (with `@ludo/shared` inlined) into `server/dist/index.mjs`.
- `npm --workspace=@ludo/server run start:prod` — Run the bundled production server (`node server/dist/index.mjs`).

## Production Deployment (GitHub + Vercel + Persistent Node Host)

> **Important:** `@ludo/server` maintains persistent Socket.IO WebSocket connections and active in-memory game timers, so it **cannot** run as Vercel Serverless Functions. Deploy `client/` as a static SPA on **Vercel** and deploy `server/` on a persistent Node.js host (**Railway**, **Render**, or **Fly.io**).

### 1. Deploy `@ludo/server` (Railway / Render / Fly.io)

- **Install Command:** `npm install`
- **Build Command:** `npm run build:server`
- **Start Command:** `npm --workspace=@ludo/server run start:prod`
- **Environment Variables:**
  - `NODE_ENV=production`
  - `PORT=3001` *(or platform-provided `PORT`)*
  - `JWT_SECRET=<strong-random-secret>` *(required when `NODE_ENV=production`)*
  - `MONGODB_URI=<mongodb-connection-string>` *(recommended for persistent accounts, friends, and leaderboards)*
  - `CORS_ORIGIN=https://<your-vercel-app>.vercel.app` *(comma-separated allowlist for browser origins)*
  - Optional WebRTC TURN relay (served securely via authenticated `GET /api/voice/ice-servers`):
    - `TURN_URL=turn:your-turn-host:3478`
    - `TURN_SECRET=<hmac-shared-secret>` *(generates 1h ephemeral credentials; or use static `TURN_USERNAME` + `TURN_CREDENTIAL`)*

### 2. Deploy `@ludo/client` (Vercel via GitHub)

Root [`vercel.json`](./vercel.json) is preconfigured for the monorepo (`framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "client/dist"`, and SPA `/index.html` rewrites).

- Import the GitHub repository into Vercel (leave Root Directory as repo root `.`).
- Configure **Environment Variables** in Vercel before building:
  - `VITE_API_URL=https://<your-server-domain>`
  - `VITE_SOCKET_URL=https://<your-server-domain>`
- Redeploy if you add or change `VITE_*` variables (they are inlined at Vite build time).
