# Codex Build Prompt: Private Friends Voice Chat App

## Project Summary

Build a private, self-hosted Discord-style desktop app for a small friend group of about 10 people.

This is not intended to be a public Discord competitor. The goal is a clean, reliable, private voice/text/video chat app that runs on macOS and Windows, with the backend hosted on my own Linux server.

Working name: **GarageNet**  
You may rename internal package names if needed, but keep the app concept private, friend-group focused, and simple.

---

## Core Product Requirements

### Must Have Features

Build toward these features:

1. Desktop app for:
   - macOS
   - Windows

2. Private user accounts:
   - Register
   - Login
   - Logout
   - Persistent session

3. Single private server/workspace:
   - One default friend server is fine for MVP
   - No public discovery
   - No public invite directory
   - No massive multi-server system required yet

4. Text channels:
   - Channel list
   - Message history
   - Send messages
   - Real-time updates
   - Basic timestamps
   - Username display

5. Direct messages:
   - One-to-one DM threads
   - Message history
   - Real-time delivery

6. Voice chat:
   - Join a voice channel
   - Leave voice channel
   - Mute/unmute microphone
   - Deafen/undeafen
   - Show who is connected
   - Show speaking indicator if practical

7. Party chat:
   - Temporary private voice room
   - Invite selected friends
   - Works independently of the current text channel
   - Keep it simple for MVP

8. Video chat:
   - Camera on/off
   - Show participant tiles

9. Screen share:
   - Share screen/window from desktop app
   - Other users can view it

10. Presence:
   - Online/offline
   - In voice
   - In party
   - Optional: idle

---

## Important Scope Rule

Do **not** build a huge public Discord clone.

Avoid these for now unless stubs are needed:

- Public server discovery
- Bots
- Plugin system
- Mobile app
- Nitro/boost/payment features
- Large moderation system
- Complex role hierarchy
- Huge public scalability
- Custom emoji marketplace
- Message search
- End-to-end encryption
- Federation
- Friend recommendations
- OAuth login providers

Build for a trusted group of about 10 friends.

---

## Preferred Codex-Friendly Tech Stack

Use a stack that is easy for Codex to inspect, modify, and iterate on.

### Desktop App

Use:

- Electron
- React
- TypeScript
- Vite
- Tailwind CSS

Reasons:
- Electron has strong desktop support for macOS and Windows.
- Electron is practical for WebRTC, screen capture, notifications, and desktop permissions.
- React/TypeScript is easy to iterate on with Codex.
- Vite keeps development fast.
- Tailwind makes quick UI layout easier.

### Backend

Use:

- Node.js
- TypeScript
- Fastify or NestJS

Prefer **Fastify** unless you strongly think NestJS would be cleaner. Keep the architecture understandable.

### Database

Use:

- PostgreSQL
- Prisma ORM

### Realtime Messaging / Presence

Use:

- WebSocket
- Socket.IO is acceptable if it speeds up implementation

### Voice / Video / Screen Share

Use:

- LiveKit self-hosted server

Do not build raw WebRTC SFU logic from scratch.

The app backend should issue LiveKit access tokens. The Electron client should connect to LiveKit rooms for voice, video, and screen share.

### Infra

Use:

- Docker Compose
- Postgres container
- Redis container
- Backend container
- LiveKit container
- Optional MinIO container for later uploads
- Caddy or Nginx reverse proxy

For MVP local development, make everything run locally with Docker Compose.

---

## Desired Repository Structure

Create a monorepo.

Suggested structure:

```txt
garagenet/
  apps/
    desktop/
      package.json
      src/
        main/
        preload/
        renderer/
    server/
      package.json
      src/
        index.ts
        routes/
        websocket/
        services/
        livekit/
        auth/
        db/
  packages/
    shared/
      package.json
      src/
        types.ts
        schemas.ts
  infra/
    docker-compose.yml
    livekit.yaml
    caddy/
      Caddyfile
  prisma/
    schema.prisma
    migrations/
  .env.example
  package.json
  pnpm-workspace.yaml
  README.md
```

Use `pnpm` for the workspace unless there is a strong reason not to.

---

## Data Model

Design Prisma models similar to this.

You can adjust as needed, but keep the concepts simple.

```prisma
model User {
  id           String   @id @default(cuid())
  username     String   @unique
  displayName  String?
  passwordHash String
  avatarUrl    String?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  memberships  ServerMember[]
  messages     Message[]
  dmMemberships DmParticipant[]
}

model Server {
  id        String   @id @default(cuid())
  name      String
  createdAt DateTime @default(now())

  channels  Channel[]
  members   ServerMember[]
}

model ServerMember {
  id        String   @id @default(cuid())
  userId    String
  serverId  String
  role      String   @default("member")
  createdAt DateTime @default(now())

  user      User     @relation(fields: [userId], references: [id])
  server    Server   @relation(fields: [serverId], references: [id])

  @@unique([userId, serverId])
}

model Channel {
  id        String   @id @default(cuid())
  serverId  String
  name      String
  type      String   // "text" or "voice"
  position  Int      @default(0)
  createdAt DateTime @default(now())

  server    Server   @relation(fields: [serverId], references: [id])
  messages  Message[]
}

model Message {
  id        String   @id @default(cuid())
  authorId  String
  channelId String?
  dmThreadId String?
  content   String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  author    User     @relation(fields: [authorId], references: [id])
  channel   Channel? @relation(fields: [channelId], references: [id])
  dmThread  DmThread? @relation(fields: [dmThreadId], references: [id])
}

model DmThread {
  id        String   @id @default(cuid())
  createdAt DateTime @default(now())

  participants DmParticipant[]
  messages     Message[]
}

model DmParticipant {
  id        String   @id @default(cuid())
  userId    String
  dmThreadId String

  user      User     @relation(fields: [userId], references: [id])
  dmThread  DmThread @relation(fields: [dmThreadId], references: [id])

  @@unique([userId, dmThreadId])
}
```

---

## Auth Requirements

Implement simple local auth.

- Username/password login
- Passwords hashed with bcrypt or argon2
- JWT access token
- Refresh token or persistent session cookie
- Protected API routes
- Protected WebSocket connection

For MVP, username-only login is acceptable. Email is optional.

Add a seed script that creates:

- One default server
- A few default text channels
- A few default voice channels
- One admin user

Use environment variables for seed credentials.

---

## API Requirements

Create REST endpoints or equivalent.

Minimum endpoints:

```txt
POST /auth/register
POST /auth/login
POST /auth/logout
GET  /me

GET  /server
GET  /channels
GET  /channels/:channelId/messages

POST /channels/:channelId/messages

GET  /users
GET  /dms
POST /dms/:userId
GET  /dms/:dmThreadId/messages
POST /dms/:dmThreadId/messages

POST /livekit/token
```

The `/livekit/token` endpoint should accept:

```json
{
  "roomName": "voice-channel-id-or-party-id",
  "kind": "voice" 
}
```

And return a LiveKit token for the authenticated user.

---

## WebSocket Requirements

Implement realtime events.

Client to server:

```txt
message:send
dm:send
presence:update
typing:start
typing:stop
party:create
party:invite
party:join
party:leave
```

Server to client:

```txt
message:new
dm:new
presence:changed
typing:changed
party:created
party:invited
party:joined
party:left
voice:stateChanged
```

Keep this simple.

If something is better handled by LiveKit directly, do not duplicate it unnecessarily.

---

## LiveKit Integration

Use LiveKit for:

- Voice channels
- Party voice
- Video calls
- Screen share

Room naming convention:

```txt
voice:<channelId>
party:<partyId>
dmcall:<dmThreadId>
```

Backend responsibility:

- Validate authenticated user
- Validate access to the channel/party/DM
- Generate LiveKit token
- Return token and LiveKit URL

Client responsibility:

- Join LiveKit room
- Publish microphone track
- Publish camera track when video is enabled
- Publish screen share track when screen share is enabled
- Render remote participants
- Handle mute/deafen locally

---

## Desktop App UI

Create a practical Discord-inspired layout.

Main layout:

```txt
Left sidebar:
  Server icon / app logo
  Channel list
  Voice channels

Main panel:
  Current text channel or DM
  Message list
  Message input

Right panel:
  Online users
  Current voice/party members

Bottom left:
  Current user
  Mic mute
  Deafen
  Settings
  Current voice status
```

Views needed:

1. Login
2. Register
3. Main app shell
4. Text channel
5. DM thread
6. Voice channel active state
7. Party chat modal/panel
8. Video/screen share panel
9. Basic settings

Keep UI clean and dark by default.

No need for pixel-perfect design. Prioritize functionality and clarity.

---

## Desktop-Specific Requirements

Electron should support:

- macOS build
- Windows build
- Microphone permissions
- Camera permissions
- Screen capture permissions
- System tray if reasonable
- App window persistence if easy

For MVP, local dev is more important than polished installers.

Add scripts for:

```txt
pnpm dev
pnpm dev:server
pnpm dev:desktop
pnpm docker:up
pnpm docker:down
pnpm db:migrate
pnpm db:seed
pnpm build
```

---

## Environment Variables

Create `.env.example`.

Include:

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

---

## Docker Compose Requirements

Create Docker Compose for local development:

- postgres
- redis
- livekit
- server
- optional caddy reverse proxy

LiveKit should be usable locally.

Expose:

```txt
Postgres: 5432
Redis: 6379
Backend: 4000
LiveKit: 7880
```

---

## Implementation Priorities

Build in this order.

### Step 1: Monorepo Setup

- pnpm workspace
- TypeScript configs
- Shared package
- Server app
- Desktop app
- Docker Compose
- README

### Step 2: Database/Auth

- Prisma schema
- Migrations
- Seed script
- Register/login
- JWT auth middleware

### Step 3: Basic App Shell

- Electron app launches
- React renderer
- Login/register screens
- Auth persistence
- Main layout

### Step 4: Text Channels

- Load server/channels
- Load channel messages
- Send message
- Realtime message updates

### Step 5: DMs

- User list
- Create/open DM
- DM message history
- Realtime DM updates

### Step 6: Presence

- Online/offline presence
- Basic user list
- Socket connection state

### Step 7: Voice Channels

- Backend LiveKit token endpoint
- Client joins voice channel
- Mute/deafen
- Participant list
- Speaking indicator if available

### Step 8: Party Chat

- Create party
- Invite friend
- Join/leave party
- LiveKit room integration

### Step 9: Video + Screen Share

- Camera toggle
- Screen share toggle
- Remote participant video tiles

### Step 10: Polish

- Error states
- Loading states
- Settings panel
- Build scripts
- README deployment notes

---

## Acceptance Criteria

The project is considered MVP-working when:

1. I can run:

```bash
pnpm install
pnpm docker:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

2. I can open the desktop app.

3. I can log in as the seeded admin user.

4. I can see the default server.

5. I can click text channels and send messages.

6. If two desktop clients are open, messages appear in real time.

7. I can DM another seeded/test user.

8. I can join a voice channel.

9. Another logged-in user can join the same voice channel.

10. Both users can hear each other.

11. I can mute/deafen.

12. I can create or join a party chat.

13. I can turn on camera.

14. I can share my screen.

15. The README explains how to run all of this locally.

---

## Testing / Verification

Add basic tests where practical, but do not get stuck over-testing the MVP.

At minimum:

- Auth service test
- Message creation test
- LiveKit token generation test
- Basic API route test

Also add a manual QA checklist to the README.

---

## Coding Style

Use:

- TypeScript everywhere
- Clear folder structure
- Simple, readable code
- No clever abstractions
- No premature scaling
- No unnecessary microservices
- Good comments only where helpful

Prefer shipping a working private app over designing a theoretical platform.

---

## Final Deliverable

When done, provide:

1. Summary of what was built
2. How to run locally
3. What works
4. What is stubbed or incomplete
5. Known issues
6. Recommended next steps

Remember: this is for one private friend group of about 10 people. Keep decisions optimized for simplicity, reliability, and private self-hosting.
