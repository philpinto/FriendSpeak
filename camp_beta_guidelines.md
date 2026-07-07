# Camp Beta Context & Guidelines

Use this file as persistent project context for Camp development.

## Product Name

**Camp**

Camp is a private, self-hosted Discord-style desktop app for a small friend group of approximately 10 people.

It is not intended to be a public Discord clone. Prioritize simplicity, privacy, reliability, and self-hosting over large-scale platform features.

---

## Current Project State

The project is already well underway.

### Current Architecture

- Desktop app: Electron + React
- Backend: Fastify API server
- Database: PostgreSQL
- Realtime: Redis + Socket.IO
- Voice/video/screen share: LiveKit
- Deployment: Docker Compose on a home Linux server
- Reverse proxy: Caddy
- Repo: GitHub repo exists
- Current work is pushed to `main`

### Current Branding

The user-facing app has been renamed from GarageNet/FriendSpeak to:

**Camp**

Keep all user-facing branding as Camp.

---

## Current Deployment

Home Linux server:

```txt
Hostname: 906-linux
LAN IP: 192.168.1.169
```

Current public IP being used by the app:

```txt
104.34.20.25
```

Current router forwards:

```txt
4000/tcp  Camp API + Socket.IO
7880/tcp  LiveKit signaling
7881/tcp  LiveKit TCP fallback
7882/udp  LiveKit media
```

Current Docker stack includes:

- Camp server
- PostgreSQL
- Redis
- LiveKit
- Caddy

The desktop app currently supports:

```txt
Public endpoint: 104.34.20.25
LAN fallback:    192.168.1.169
```

Off-network testing has already succeeded.

Recent commit:

```txt
f9093d3 Add desktop endpoint fallback
```

---

## Already Implemented Features

### Accounts

- Registration
- Login
- Password confirmation
- Show-password toggle
- Editable username
- Editable display name
- Password reset
- Profile picture upload
- Immutable friend code / player number

### Messaging

- Text channels
- Direct messages
- Realtime messages
- Typing indicators
- Online presence

### Voice / Video / Screen Share

- Voice room support through LiveKit
- Party room support through LiveKit
- Microphone support
- Camera support
- 1080p screen/app sharing
- Share picker with tabs for screen vs app/window selection

### Settings

Full settings screen with:

- Account controls
- Device selection
- Mic settings
- Camera settings
- Audio level meter
- Permissions section
- Exit button

### macOS Packaging / Permissions

macOS packaged app permissions now work for:

- Screen recording
- Camera
- Microphone

---

## Current Priority

Camp is moving into **Beta 0.1 hardening and shareability**.

The next work should make the app safer and easier to share with friends.

Do **not** add random new features right now.

Do **not** turn this into a public-scale app.

Do **not** rebuild the existing architecture from scratch.

---

# Next Milestone: Beta 0.1 Hardening & Shareability

Implement the following in order.

---

## 1. Invite-Only Accounts

Add invite-code-based registration.

### Requirements

- Public registration must require a valid invite code.
- Admin users can create invite codes.
- Invite codes can be single-use or limited-use.
- Invite codes should have optional expiration.
- Store invite codes in PostgreSQL.
- Track who created each invite code.
- Track who redeemed each invite code.
- Existing users must remain valid.
- Seed script should create the initial admin user and optionally one initial invite code.
- Update the registration UI to include invite code.
- Add useful error messages for:
  - Missing invite code
  - Invalid invite code
  - Expired invite code
  - Already-used invite code
  - Invite code usage limit reached

### Suggested Data Model

Add something similar to:

```prisma
model InviteCode {
  id          String    @id @default(cuid())
  code        String    @unique
  createdById String?
  maxUses     Int       @default(1)
  uses        Int       @default(0)
  expiresAt   DateTime?
  revokedAt   DateTime?
  createdAt   DateTime  @default(now())

  createdBy   User?     @relation("InviteCodesCreated", fields: [createdById], references: [id])
  redemptions InviteRedemption[]
}

model InviteRedemption {
  id           String   @id @default(cuid())
  inviteCodeId String
  userId       String
  redeemedAt   DateTime @default(now())

  inviteCode   InviteCode @relation(fields: [inviteCodeId], references: [id])
  user         User       @relation(fields: [userId], references: [id])

  @@unique([inviteCodeId, userId])
}
```

Adjust this to match the existing schema.

---

## 2. Domain + TLS Readiness

Prepare Camp for domain-based deployment.

### Requirements

- Support environment variables for:
  - Public API URL
  - Socket.IO URL
  - LiveKit URL
  - LAN fallback API URL
  - LAN fallback Socket.IO URL
  - LAN fallback LiveKit URL
- Do not hardcode the current public IP.
- Keep LAN fallback support.
- Update Caddy config examples for HTTPS/WSS.
- Update README deployment docs.

### Suggested Domain Pattern

Document either a single-domain or subdomain setup.

Possible option:

```txt
camp.yourdomain.com
api.camp.yourdomain.com
livekit.camp.yourdomain.com
```

If the current architecture works better with a simpler setup, choose the simplest clean option and document it.

---

## 3. Auto-Updater / Release Flow

Add a basic release pipeline for friend distribution.

### Requirements

- Use GitHub Actions to build macOS and Windows desktop installers.
- Use electron-builder or the current packaging tool if already chosen.
- Produce release artifacts for:
  - macOS
  - Windows
- Add versioning to the desktop app.
- Add update/release documentation.
- If full auto-update is too much for this pass, build the clean GitHub Release flow first and clearly document what remains.

### Priority

A reliable release pipeline is more important than a perfect auto-updater.

---

## 4. Admin Screen

Add a basic admin panel inside the desktop app.

### Requirements

Only admin users can access it.

Admin should be able to:

- View users
- See username
- See display name
- See friend code/player number
- See created date
- See last seen if available
- Disable users
- Enable users
- Reset a user password or generate temporary reset token
- Create invite codes
- View active invite codes
- Revoke invite codes
- See who is currently online
- Optionally delete bad messages if easy

Backend authorization checks are required.

Do not rely only on hiding frontend UI.

---

## 5. Connection Health UI

Add a diagnostics panel.

### Requirements

Show:

- API connection status
- Socket.IO connection status
- LiveKit connection status when applicable
- Current endpoint being used:
  - Public endpoint
  - LAN fallback
- Microphone permission status
- Camera permission status
- Screen recording permission status on macOS, if detectable
- Current app version
- Current server version if available

Add:

- “Copy diagnostics” button
- Copied diagnostics should include endpoint info, app version, connection status, OS/platform, and permission status where available.

This panel is important because friends will not know whether a problem is their computer, the app, the server, or the network.

---

## 6. Media Room Polish

Improve voice/video/screen share usability.

### Requirements

- Better participant tiles
- Clear screen-share focus mode
- Per-user volume if practical
- Currently speaking indicator
- Cleaner mute/deafen/camera/screen-share state UI
- Ensure leaving a room cleans up all tracks
- Avoid duplicate participant tiles where possible
- Avoid ghost media state where possible
- Keep media rooms understandable and reliable rather than flashy

---

# General Engineering Guidelines

## Do

- Preserve existing working behavior.
- Keep code simple.
- Use TypeScript consistently.
- Make changes in logical commits.
- Update database migrations cleanly.
- Update `.env.example`.
- Update README.
- Add or update tests where practical.
- Run typecheck/build/tests after major changes.
- Fix compile errors before moving on.
- Clearly document any known issue or incomplete item.

## Do Not

- Do not rebuild the app from scratch.
- Do not introduce a completely different architecture.
- Do not add bots.
- Do not add mobile apps.
- Do not add payments.
- Do not add public server discovery.
- Do not add complex Discord-scale moderation.
- Do not over-engineer for massive scale.
- Do not commit secrets.
- Do not hardcode the current public IP into production code.

---

# Completion Criteria for This Milestone

The Beta 0.1 hardening milestone is complete when:

1. Registration requires invite codes.
2. Admin users can create and revoke invite codes.
3. Existing accounts still work.
4. Domain/TLS deployment is documented and config-ready.
5. Raw IP hardcoding is removed or isolated into environment config.
6. GitHub Actions can produce Mac and Windows release artifacts.
7. Admin panel exists and is protected by backend auth.
8. Diagnostics panel exists.
9. Media rooms are more polished and stable.
10. README and `.env.example` are updated.
11. The app builds successfully.
12. Known issues are documented.

---

# Final Report Format

When finished, provide:

1. Summary of changes
2. Files changed
3. New environment variables
4. Database migration notes
5. How to deploy to the Linux server
6. How to create invite codes
7. How to produce Mac/Windows builds
8. What was tested
9. Known issues
10. Recommended next steps
