import { z } from "zod";

export const usernameSchema = z
  .string()
  .trim()
  .min(3, "Username must be at least 3 characters")
  .max(32, "Username must be 32 characters or fewer")
  .regex(/^[a-zA-Z0-9_-]+$/, "Use letters, numbers, underscores, or dashes");

export const passwordSchema = z.string().min(8, "Password must be at least 8 characters");

export const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().max(64).optional(),
  inviteCode: z.string().trim().max(64, "Invite code is too long").optional()
});

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1)
});

export const updateProfileSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1, "Display name is required").max(64),
  avatarUrl: z
    .string()
    .trim()
    .max(1_500_000, "Profile picture is too large")
    .refine((value) => value === "" || value.startsWith("data:image/"), "Profile picture must be an image")
    .optional()
    .nullable()
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: passwordSchema
});

export const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000)
});

export const liveKitTokenSchema = z.object({
  roomName: z.string().trim().min(1).max(160),
  kind: z.enum(["voice", "party", "dmcall"])
});

export const presenceUpdateSchema = z.object({
  status: z.enum(["online", "idle"]).default("online"),
  inVoice: z.boolean().optional(),
  inParty: z.boolean().optional(),
  voiceRoomName: z.string().nullable().optional(),
  partyId: z.string().nullable().optional()
});

export const partyInviteSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(10)
});

export const createInviteCodeSchema = z.object({
  code: z.string().trim().min(4, "Invite code must be at least 4 characters").max(64, "Invite code is too long").optional(),
  maxUses: z.coerce.number().int().min(1).max(100).default(1),
  expiresAt: z
    .string()
    .trim()
    .datetime({ offset: true })
    .optional()
    .nullable()
});
