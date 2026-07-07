import { afterAll, describe, expect, it } from "vitest";
import type { InviteCode } from "@prisma/client";
import { buildServer } from "../src/app.js";
import { assertInviteUsable, normalizeInviteCode } from "../src/services/invites.js";

function invite(overrides: Partial<InviteCode> = {}): InviteCode {
  return {
    id: "invite-1",
    code: "CAMP",
    createdById: "user-1",
    maxUses: 1,
    uses: 0,
    expiresAt: null,
    revokedAt: null,
    createdAt: new Date("2026-07-07T00:00:00.000Z"),
    ...overrides
  };
}

describe("invite codes", async () => {
  const app = await buildServer();

  afterAll(async () => {
    await app.close();
  });

  it("normalizes entered codes", () => {
    expect(normalizeInviteCode("  camp-night  ")).toBe("CAMP-NIGHT");
  });

  it("accepts usable invite codes", () => {
    expect(() => assertInviteUsable(app, invite())).not.toThrow();
  });

  it("rejects invalid invite codes", () => {
    expect(() => assertInviteUsable(app, null)).toThrow("Invalid invite code");
  });

  it("rejects expired invite codes", () => {
    expect(() => assertInviteUsable(app, invite({ expiresAt: new Date("2020-01-01T00:00:00.000Z") }))).toThrow(
      "Invite code has expired"
    );
  });

  it("uses a single-use message for exhausted one-use codes", () => {
    expect(() => assertInviteUsable(app, invite({ maxUses: 1, uses: 1 }))).toThrow("Invite code has already been used");
  });

  it("uses a usage-limit message for exhausted limited-use codes", () => {
    expect(() => assertInviteUsable(app, invite({ maxUses: 3, uses: 3 }))).toThrow("Invite code usage limit reached");
  });
});
