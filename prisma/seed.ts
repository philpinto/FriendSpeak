import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/server/src/auth/password.js";

config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });
config();

const prisma = new PrismaClient();

const adminUsername = process.env.SEED_ADMIN_USERNAME ?? "admin";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "password";
const initialInviteCode = process.env.SEED_INITIAL_INVITE_CODE?.trim();
const initialInviteMaxUses = Number(process.env.SEED_INITIAL_INVITE_MAX_USES ?? "1");

async function upsertUser(username: string, password: string, displayName: string, admin = false) {
  const passwordHash = await hashPassword(password);

  return prisma.user.upsert({
    where: { username },
    update: admin ? { displayName, passwordHash, admin: true } : { displayName, passwordHash },
    create: {
      username,
      displayName,
      passwordHash,
      admin
    }
  });
}

async function main() {
  const server = await prisma.server.upsert({
    where: { id: "default-server" },
    update: { name: "Camp" },
    create: { id: "default-server", name: "Camp" }
  });

  const users = await Promise.all([
    upsertUser(adminUsername, adminPassword, "Admin", true),
    upsertUser("mira", "password", "Mira"),
    upsertUser("sam", "password", "Sam")
  ]);

  await prisma.user.updateMany({
    where: {
      OR: [
        { username: { equals: "torqued", mode: "insensitive" } },
        { displayName: { equals: "torqued", mode: "insensitive" } },
        { friendCode: 1 }
      ]
    },
    data: { admin: true }
  });

  for (const user of users) {
    await prisma.serverMember.upsert({
      where: { userId_serverId: { userId: user.id, serverId: server.id } },
      update: {},
      create: {
        userId: user.id,
        serverId: server.id,
        role: user.username === adminUsername ? "admin" : "member"
      }
    });
  }

  const channels = [
    { name: "general", type: "text", position: 0 },
    { name: "game-night", type: "text", position: 1 },
    { name: "links-and-clips", type: "text", position: 2 },
    { name: "voice-lounge", type: "voice", position: 0 },
    { name: "party", type: "voice", position: 1 }
  ];

  for (const channel of channels) {
    const existing = await prisma.channel.findFirst({
      where: { serverId: server.id, name: channel.name }
    });

    if (existing) {
      await prisma.channel.update({
        where: { id: existing.id },
        data: { type: channel.type, position: channel.position }
      });
    } else {
      await prisma.channel.create({
        data: { ...channel, serverId: server.id }
      });
    }
  }

  if (initialInviteCode) {
    await prisma.inviteCode.upsert({
      where: { code: initialInviteCode.toUpperCase() },
      update: {
        maxUses: Number.isFinite(initialInviteMaxUses) && initialInviteMaxUses > 0 ? initialInviteMaxUses : 1
      },
      create: {
        code: initialInviteCode.toUpperCase(),
        maxUses: Number.isFinite(initialInviteMaxUses) && initialInviteMaxUses > 0 ? initialInviteMaxUses : 1,
        createdById: users[0].id
      }
    });
  }

  console.log(`Seeded Camp with admin user "${adminUsername}".`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
