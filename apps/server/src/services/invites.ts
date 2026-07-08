import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { Prisma } from "@prisma/client";
import type { InviteCode, InviteRedemption, User } from "@prisma/client";
import { prisma } from "../db/client.js";
import { toPublicUser } from "./serializers.js";

export function normalizeInviteCode(code: string) {
  return code.trim().toUpperCase();
}

export function generateInviteCode() {
  return randomBytes(5).toString("base64url").toUpperCase();
}

export function assertInviteUsable(app: FastifyInstance, invite: InviteCode | null): asserts invite is InviteCode {
  if (!invite) {
    throw app.httpErrors.badRequest("Invalid invite code");
  }

  if (invite.revokedAt) {
    throw app.httpErrors.badRequest("Invalid invite code");
  }

  if (invite.expiresAt && invite.expiresAt <= new Date()) {
    throw app.httpErrors.badRequest("Invite code has expired");
  }

  if (invite.uses >= invite.maxUses) {
    throw app.httpErrors.badRequest(invite.maxUses === 1 ? "Invite code has already been used" : "Invite code usage limit reached");
  }
}

export async function createInviteCode(input: {
  code?: string;
  createdById: string;
  maxUses: number;
  expiresAt?: string | null;
}) {
  const code = normalizeInviteCode(input.code || generateInviteCode());
  return prisma.inviteCode.create({
    data: {
      code,
      createdById: input.createdById,
      maxUses: input.maxUses,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null
    },
    include: inviteCodeInclude
  });
}

export async function revokeInviteCode(id: string) {
  return prisma.inviteCode.update({
    where: { id },
    data: { revokedAt: new Date() },
    include: inviteCodeInclude
  });
}

export function toInviteCodeSummary(
  invite: InviteCode & {
    createdBy: User | null;
    redemptions: Array<InviteRedemption & { user: User }>;
  },
  app?: FastifyInstance
) {
  return {
    id: invite.id,
    code: invite.code,
    maxUses: invite.maxUses,
    uses: invite.uses,
    expiresAt: invite.expiresAt?.toISOString() ?? null,
    revokedAt: invite.revokedAt?.toISOString() ?? null,
    createdAt: invite.createdAt.toISOString(),
    createdBy: invite.createdBy ? toPublicUser(invite.createdBy, app?.presence?.get(invite.createdBy.id)) : null,
    redemptions: invite.redemptions.map((redemption) => ({
      id: redemption.id,
      redeemedAt: redemption.redeemedAt.toISOString(),
      user: toPublicUser(redemption.user, app?.presence?.get(redemption.userId))
    }))
  };
}

export const inviteCodeInclude = {
  createdBy: true,
  redemptions: {
    include: { user: true },
    orderBy: { redeemedAt: "desc" }
  }
} satisfies Prisma.InviteCodeInclude;
