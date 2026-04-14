# Nakama Tic-Tac-Toe Monorepo

Production-ready multiplayer Tic-Tac-Toe with server-authoritative game logic on Nakama and a React web frontend.

## Monorepo Structure

- `server/`: Nakama server runtime module, Docker Compose, and PostgreSQL setup
- `client/`: React + Vite web app

## Tech Stack

- Nakama: `heroiclabs/nakama:3.38.0` (latest stable tag)
- PostgreSQL: `postgres:18.3` (latest stable release tag)
- Frontend: React + TypeScript + Vite
- Nakama JS SDK: `@heroiclabs/nakama-js@2.8.0` (latest on npm)

## Core Features Implemented

- Server-authoritative Tic-Tac-Toe match handler
- Server-side move validation and anti-cheat enforcement
- Real-time game state broadcast over Nakama sockets
- Matchmaking flows:
  - Create room
  - Quick match
  - Discover and join waiting rooms
- Graceful handling of disconnects and re-joins at room level
- Mobile-friendly responsive web UI

## Local Setup

### 1) Start backend (Nakama + PostgreSQL)

From repository root:

```powershell
Set-Location server
docker compose up -d
```

Check logs:

```powershell
docker compose logs -f nakama
```

Nakama endpoints:

- HTTP API: `http://127.0.0.1:7350`
- Realtime socket: `ws://127.0.0.1:7350`
- Console: `http://127.0.0.1:7351`

### 2) Build server runtime module

```powershell
Set-Location server
npm install
npm run build
```

### 3) Start frontend

```powershell
Set-Location client
Copy-Item .env.example .env
npm install
npm run dev
```

Default frontend URL: `http://127.0.0.1:5173`

## Multiplayer Testing Guide

1. Open the frontend in two browser windows (or devices).
2. Login with two different usernames.
3. Use one of:
   - Create Room in one client and join from room list in the other
   - Quick Match on both clients
4. Play moves and verify:
   - Turn enforcement is server-side
   - Invalid moves are rejected
   - Real-time board sync across both clients

## Server API/Runtime Configuration

- `server/local.yml`: Nakama runtime + DB configuration
- `server/src/index.ts`: authoritative match loop and RPC handlers
- RPCs exposed:
  - `create_match`
  - `quick_match`
  - `list_matches`
- Match opcodes:
  - `1`: state updates
  - `2`: move submission
  - `3`: server error message

## Deployment Documentation (DigitalOcean)

### Option A: Docker Compose on a Droplet (recommended for this project)

1. Create Ubuntu droplet.
2. Install Docker and Docker Compose plugin.
3. Clone this repository.
4. Build Nakama module and start containers:

```bash
cd server
npm ci
npm run build
docker compose up -d
```

5. Open firewall ports:
   - `7349` (if used)
   - `7350` (Nakama HTTP + socket)
   - `7351` (Nakama console, restrict to admin IP if possible)
6. Set DNS A record to droplet IP.
7. Put Nginx or Caddy in front for HTTPS termination and reverse proxy to `7350`/`7351`.

### Option B: DigitalOcean App Platform

- Package as containerized services and expose Nakama `7350` publicly.
- Keep PostgreSQL managed (DO Managed DB) and set DB address in `local.yml`.

## Architecture Notes

- Frontend is intentionally thin: game rules are not trusted on the client.
- The Nakama authoritative match loop is the only source of truth.
- Room metadata is stored in match labels for room discovery.

## Optional Features Roadmap

Planned after core milestone commit/deploy:

- Concurrent game session hardening and load testing
- Persistent leaderboard (wins/losses/streak)
- Timed mode with auto-forfeit

## Useful Commands

```powershell
# server build
Set-Location server; npm run build

# frontend build
Set-Location client; npm run build

# backend up/down
Set-Location server; docker compose up -d
Set-Location server; docker compose down
```
