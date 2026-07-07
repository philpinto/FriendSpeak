# FriendSpeak / GarageNet

FriendSpeak is the repository for GarageNet, a private self-hosted desktop chat app for a small friend group. It uses Electron, React, TypeScript, Fastify, Prisma, PostgreSQL, Socket.IO, and a self-hosted LiveKit server for voice, video, and screen share.

The MVP is optimized for a trusted group of roughly 10 concurrent users, not public Discord-scale discovery or moderation.

## Repository Layout

```txt
apps/
  desktop/   Electron + React desktop client
  server/    Fastify API, Socket.IO realtime, LiveKit token service
packages/
  shared/    Shared TypeScript types and validation schemas
infra/
  docker-compose.yml
  livekit.yaml
  caddy/Caddyfile
prisma/
  schema.prisma
```

## Prerequisites

- Node.js 22 or newer
- pnpm 11 or newer
- Docker and Docker Compose
- macOS or Windows for desktop development

## Environment

Copy `.env.example` to `.env` before running the stack:

```bash
cp .env.example .env
```

Required variables:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/garagenet
REDIS_URL=redis://localhost:6379
JWT_SECRET=change-me
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
LIVEKIT_URL=ws://localhost:7880
SERVER_PORT=4000
VITE_API_URL=http://localhost:4000
VITE_WS_URL=ws://localhost:4000
VITE_LIVEKIT_URL=ws://localhost:7880
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_PASSWORD=password
```

## Local Development

```bash
pnpm install
pnpm docker:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Useful scripts:

```bash
pnpm dev            # run server and desktop together
pnpm dev:server     # Fastify API only
pnpm dev:desktop    # Electron desktop only
pnpm docker:up      # Postgres, Redis, LiveKit, and server container
pnpm docker:down
pnpm db:migrate
pnpm db:seed
pnpm build
pnpm test
```

## Seeded Accounts

The seed script creates one default server, text/voice channels, an admin user, and two test friends.

- Admin username/password come from `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD`.
- Test users default to `mira/password` and `sam/password` unless changed in the seed script.

## Manual QA Checklist

- Log in as the seeded admin user.
- Register a new user and confirm the session persists after restart.
- Open `#general`, send a message, and confirm it appears immediately.
- Open a second desktop client as another user and confirm realtime channel messages.
- Start a DM and confirm realtime delivery between clients.
- Join a voice channel from two clients and confirm both users appear in the voice roster.
- Toggle mute and deafen and confirm the UI state changes.
- Create a party, invite another user, and join the party room.
- Toggle camera and confirm local/remote video tiles render.
- Start screen share and confirm the remote participant sees the shared track.

## Deployment Overview

The MVP is intended to run on a Linux server with Docker Compose. Production deployment should use strong secrets, a TLS reverse proxy, and a public hostname for the API and LiveKit WebSocket endpoints. Exact commands are maintained below as the implementation evolves.

