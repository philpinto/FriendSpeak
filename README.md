# FriendSpeak / Camp

FriendSpeak is the repository for Camp, a private self-hosted desktop chat app for a small friend group. It uses Electron, React, TypeScript, Fastify, Prisma, PostgreSQL, Socket.IO, and a self-hosted LiveKit server for voice, video, and screen share.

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
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/camp
SERVER_DATABASE_URL=postgresql://postgres:postgres@postgres:5432/camp
POSTGRES_PASSWORD=postgres
REDIS_URL=redis://localhost:6379
JWT_SECRET=change-me
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_NODE_IP=127.0.0.1
SERVER_PORT=4000
VITE_PUBLIC_API_URL=http://localhost:4000
VITE_PUBLIC_WS_URL=ws://localhost:4000
VITE_PUBLIC_LIVEKIT_URL=ws://localhost:7880
VITE_LAN_API_URL=
VITE_LAN_WS_URL=
VITE_LAN_LIVEKIT_URL=
CADDY_EMAIL=admin@example.com
CAMP_API_HOST=api.camp.example.com
CAMP_LIVEKIT_HOST=livekit.camp.example.com
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_PASSWORD=password
SEED_INITIAL_INVITE_CODE=
SEED_INITIAL_INVITE_MAX_USES=5
```

## Local Development

```bash
pnpm install
cp .env.example .env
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

`pnpm docker:up` starts Postgres, Redis, LiveKit, and the backend container. During normal development, `pnpm dev` also starts the local Fastify server and Electron desktop app so code changes reload quickly.

## Seeded Accounts

The seed script creates one default server, text/voice channels, an admin user, and two test friends.

- Admin username/password come from `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD`.
- The seeded admin account is marked `admin: true`.
- Any existing account with username/display name `torqued`, or friend code `#0001`, is also marked `admin: true`.
- Set `SEED_INITIAL_INVITE_CODE` to create or update an initial invite code during seeding.
- `SEED_INITIAL_INVITE_MAX_USES` controls that seeded invite's usage limit and defaults to `5` in `.env.example`.
- Test users default to `mira/password` and `sam/password` unless changed in the seed script.

## Invite-Only Registration

New account registration requires an invite code. Existing users can still log in normally.

Admins can create invite codes through the API until the in-app admin screen is added:

```bash
curl -X POST http://localhost:4000/admin/invite-codes \
  -H "Authorization: Bearer <admin-access-token>" \
  -H "Content-Type: application/json" \
  -d '{"maxUses": 1}'
```

Optional fields:

```json
{
  "code": "CAMP-FRIEND",
  "maxUses": 5,
  "expiresAt": "2026-08-01T00:00:00.000Z"
}
```

List active and historical invite codes:

```bash
curl http://localhost:4000/admin/invite-codes \
  -H "Authorization: Bearer <admin-access-token>"
```

Revoke an invite code:

```bash
curl -X POST http://localhost:4000/admin/invite-codes/<invite-code-id>/revoke \
  -H "Authorization: Bearer <admin-access-token>"
```

## Manual QA Checklist

- Log in as the seeded admin user.
- Create an invite code as an admin.
- Register a new user with the invite code and confirm the session persists after restart.
- Confirm registration fails with missing, invalid, expired, and exhausted invite codes.
- Open Settings as an admin and confirm the Admin tab is visible.
- Create and revoke invite codes from Settings > Admin.
- Disable, enable, and reset a test user's password from Settings > Admin.
- Confirm non-admin users do not see the Admin tab.
- Open Settings > Connection and copy diagnostics.
- Confirm copied diagnostics include endpoint, API/Socket.IO/LiveKit status, app/server version, platform, and media permissions.
- Open Account settings and confirm the immutable friend code is visible.
- Update account/display names and profile picture, then confirm the sidebar and roster update.
- Change the password, log out, and confirm the new password signs in.
- Open `#general`, send a message, and confirm it appears immediately.
- Open a second desktop client as another user and confirm realtime channel messages.
- Start a DM and confirm realtime delivery between clients.
- Join a voice channel from two clients and confirm both users appear in the voice roster.
- Toggle mute and deafen and confirm the UI state changes.
- Open Settings, choose microphone/camera/speaker devices, and confirm the preview/mic level surface renders.
- Create a party, invite another user, and join the party room.
- Toggle camera and confirm local/remote video tiles render.
- Start screen share, choose a display or app window, and confirm the remote participant sees the 1080p shared track.
- Confirm screen share becomes the focused media tile and participant tiles do not duplicate.
- Adjust a remote participant volume slider and confirm it affects that participant's audio.
- Leave a room and confirm microphone, camera, and screen-share tracks stop.

## Domain And TLS Setup

The recommended Beta deployment uses two public hostnames:

```txt
api.camp.yourdomain.com
livekit.camp.yourdomain.com
```

Point both DNS records at the Linux server's public IP. Caddy uses `CAMP_API_HOST`, `CAMP_LIVEKIT_HOST`, and `CADDY_EMAIL` from `.env` to obtain TLS certificates and proxy HTTPS/WSS traffic.

Build desktop clients with the public domain endpoints first:

```env
VITE_PUBLIC_API_URL=https://api.camp.yourdomain.com
VITE_PUBLIC_WS_URL=wss://api.camp.yourdomain.com
VITE_PUBLIC_LIVEKIT_URL=wss://livekit.camp.yourdomain.com
```

If the home router does not support NAT loopback, add LAN fallbacks for builds used at home:

```env
VITE_LAN_API_URL=http://<lan-ip>:4000
VITE_LAN_WS_URL=ws://<lan-ip>:4000
VITE_LAN_LIVEKIT_URL=ws://<lan-ip>:7880
```

The older `VITE_API_URL`, `VITE_WS_URL`, `VITE_LIVEKIT_URL`, `VITE_API_FALLBACK_URL`, `VITE_WS_FALLBACK_URL`, and `VITE_LIVEKIT_FALLBACK_URL` names remain supported as packaging aliases.

## Deployment Overview

The MVP is intended to run on a Linux server with Docker Compose. Production deployment should use strong secrets, a TLS reverse proxy, and public hostnames for the API and LiveKit WebSocket endpoints.

Use these commands on the Linux server:

```bash
git clone git@github.com:philpinto/FriendSpeak.git
cd FriendSpeak
cp .env.example .env
nano .env
pnpm install
docker compose --env-file .env -f infra/docker-compose.yml up -d --build postgres redis livekit server
docker compose --env-file .env -f infra/docker-compose.yml run --rm server pnpm db:deploy
docker compose --env-file .env -f infra/docker-compose.yml run --rm server pnpm db:seed
```

For a TLS reverse proxy with the included Caddy service:

```bash
docker compose --env-file .env -f infra/docker-compose.yml --profile proxy up -d --build
```

For the production server, use the production override so Postgres and Redis stay internal:

```bash
docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.prod.yml up -d --build
```

Before exposing the app outside your LAN, edit `.env`:

```env
JWT_SECRET=<long-random-secret>
LIVEKIT_API_KEY=<long-random-key>
LIVEKIT_API_SECRET=<long-random-secret>
LIVEKIT_URL=wss://livekit.camp.yourdomain.com
LIVEKIT_NODE_IP=<public-ip>
VITE_PUBLIC_API_URL=https://api.camp.yourdomain.com
VITE_PUBLIC_WS_URL=wss://api.camp.yourdomain.com
VITE_PUBLIC_LIVEKIT_URL=wss://livekit.camp.yourdomain.com
VITE_LAN_API_URL=http://<lan-ip>:4000
VITE_LAN_WS_URL=ws://<lan-ip>:4000
VITE_LAN_LIVEKIT_URL=ws://<lan-ip>:7880
CADDY_EMAIL=<admin-email>
CAMP_API_HOST=api.camp.yourdomain.com
CAMP_LIVEKIT_HOST=livekit.camp.yourdomain.com
SEED_ADMIN_USERNAME=<admin-name>
SEED_ADMIN_PASSWORD=<strong-password>
SEED_INITIAL_INVITE_CODE=<optional-first-invite>
SEED_INITIAL_INVITE_MAX_USES=5
```

Forward these router ports to the Linux host:

- `80/tcp` and `443/tcp` for Caddy-managed HTTP, HTTPS, and WSS.
- `4000/tcp` for direct LAN fallback API and Socket.IO access.
- `7880/tcp` for direct LAN fallback LiveKit signaling.
- `7881/tcp` for LiveKit TCP fallback.
- `7882/udp` for LiveKit media.

Then build desktop installers from a development machine:

```bash
pnpm --filter @camp/desktop package:mac
pnpm --filter @camp/desktop package:win
```

For domain builds, pass the public URLs when packaging so the desktop app connects through Caddy:

```bash
VITE_PUBLIC_API_URL=https://api.camp.yourdomain.com \
VITE_PUBLIC_WS_URL=wss://api.camp.yourdomain.com \
VITE_PUBLIC_LIVEKIT_URL=wss://livekit.camp.yourdomain.com \
pnpm --filter @camp/desktop package:mac
```

For a build that works both away from home and on a home router without NAT loopback, pass public URLs first and LAN URLs as fallbacks:

```bash
VITE_PUBLIC_API_URL=https://api.camp.yourdomain.com \
VITE_PUBLIC_WS_URL=wss://api.camp.yourdomain.com \
VITE_PUBLIC_LIVEKIT_URL=wss://livekit.camp.yourdomain.com \
VITE_LAN_API_URL=http://<lan-ip>:4000 \
VITE_LAN_WS_URL=ws://<lan-ip>:4000 \
VITE_LAN_LIVEKIT_URL=ws://<lan-ip>:7880 \
pnpm --filter @camp/desktop package:mac
```

On macOS, camera, microphone, and screen permissions are tied to the app bundle identity and launch path. Install the DMG build into `/Applications` before testing permissions; repeatedly launching unsigned copies from temporary folders can make macOS prompt again. If Camp is not listed in System Settings after clicking Share from the development Electron window, open the packaged `Camp.app`, click Share once, enable Camp under Privacy & Security > Screen & System Audio Recording, then restart Camp.

## Desktop Release Flow

The desktop app version comes from `apps/desktop/package.json`. Bump that version before tagging a friend-distribution build:

```bash
pnpm --filter @camp/desktop version 0.1.1 --no-git-tag-version
git commit -am "Bump desktop version to 0.1.1"
git tag v0.1.1
git push origin beta-0-1-hardening --tags
```

GitHub Actions workflow `.github/workflows/desktop-release.yml` builds:

- macOS installer artifacts on `macos-14`.
- Windows NSIS installer artifacts on `windows-2022`.

The workflow runs automatically for `v*` tags and can also be started manually from GitHub Actions. Manual runs can upload build artifacts only, or create/update a draft GitHub Release when `create_release` is checked.

Set these GitHub repository variables before producing friend builds:

```txt
CAMP_PUBLIC_API_URL=https://api.camp.yourdomain.com
CAMP_PUBLIC_WS_URL=wss://api.camp.yourdomain.com
CAMP_PUBLIC_LIVEKIT_URL=wss://livekit.camp.yourdomain.com
CAMP_LAN_API_URL=http://<lan-ip>:4000
CAMP_LAN_WS_URL=ws://<lan-ip>:4000
CAMP_LAN_LIVEKIT_URL=ws://<lan-ip>:7880
```

LAN variables can be left blank when NAT loopback works or the build is only for off-network testing.

Full auto-update is not wired yet. Beta 0.1 uses GitHub Release artifacts first; the remaining auto-update work is to add an updater client, sign/notarize macOS builds, code-sign Windows builds, and publish update metadata from the release workflow.

## Current MVP Status

Implemented:

- Fastify API with local username/password auth, JWT cookie/bearer sessions, protected routes, and logout.
- Prisma/PostgreSQL schema, migrations, invite-code tables, and seed script for the default Camp server, channels, admin, optional initial invite, and test users.
- Socket.IO realtime messaging, typing, presence, party invitations, and voice/party state events.
- LiveKit token endpoint with room access validation for voice channels, parties, and DM calls.
- Electron + React desktop client with login/register, persistent token storage, channel list, text messages, DMs, presence, voice channel join/leave, mute/deafen, party modal, account settings, profile pictures, device settings, camera preview, mic level meter, camera toggle, and 1080p display/window screen share.
- Immutable friend codes for account identity, with profile updates and password changes from desktop settings.
- Invite-only registration with admin-created single-use or limited-use invite codes.
- Settings admin tab for viewing users, online state, created/last-seen times, invite codes, user enable/disable, and temporary password reset.
- Settings diagnostics panel with API, Socket.IO, LiveKit, endpoint, version, platform, and permission status plus copy diagnostics.
- Media room polish for screen-share focus, speaking indicators, remote participant volume controls, participant dedupe, and stricter local track cleanup on leave.
- Tests for password auth, friend code formatting, message validation, LiveKit token generation, and API health.

Known local verification note:

- Docker-based smoke testing requires the Docker daemon. If Docker is not running, `pnpm docker:up` will fail before Postgres/Redis/LiveKit can start.
