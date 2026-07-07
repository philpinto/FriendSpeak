import { prisma } from "../db/client.js";

export async function getDefaultServerForUser(userId: string) {
  return prisma.server.findFirst({
    where: {
      members: {
        some: { userId }
      }
    },
    orderBy: { createdAt: "asc" }
  });
}

export async function requireDefaultServerForUser(userId: string) {
  const server = await getDefaultServerForUser(userId);

  if (!server) {
    throw new Error("User is not a member of any server");
  }

  return server;
}

export async function ensureDefaultServerMembership(userId: string) {
  const server = await prisma.server.findFirst({ orderBy: { createdAt: "asc" } });

  if (!server) {
    return;
  }

  await prisma.serverMember.upsert({
    where: { userId_serverId: { userId, serverId: server.id } },
    update: {},
    create: { userId, serverId: server.id }
  });
}
