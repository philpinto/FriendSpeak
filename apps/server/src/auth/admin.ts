import type { FastifyRequest } from "fastify";
import { prisma } from "../db/client.js";
import { requireAuth } from "./session.js";

export async function requireAdmin(request: FastifyRequest) {
  const authUser = requireAuth(request);
  const user = await prisma.user.findUnique({
    where: { id: authUser.id },
    select: { id: true, admin: true }
  });

  if (!user?.admin) {
    throw request.server.httpErrors.forbidden("Admin access is required");
  }

  return authUser;
}
