import type { Channel, Message, User } from "@prisma/client";
import type { AdminUserSummary, ChannelSummary, ChatMessage, PublicUser } from "@camp/shared";
import { formatFriendCode } from "./friend-code.js";

export function toPublicUser(user: User, presence?: { status?: "online" | "offline" | "idle"; inVoice?: boolean; inParty?: boolean }): PublicUser {
  return {
    id: user.id,
    username: user.username,
    friendCode: formatFriendCode(user.friendCode),
    admin: user.admin,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    status: presence?.status ?? "offline",
    inVoice: presence?.inVoice ?? false,
    inParty: presence?.inParty ?? false
  };
}

export function toAdminUserSummary(
  user: User,
  presence?: { status?: "online" | "offline" | "idle"; inVoice?: boolean; inParty?: boolean }
): AdminUserSummary {
  return {
    id: user.id,
    username: user.username,
    friendCode: formatFriendCode(user.friendCode),
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    admin: user.admin,
    disabledAt: user.disabledAt?.toISOString() ?? null,
    lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    status: presence?.status ?? "offline",
    inVoice: presence?.inVoice ?? false,
    inParty: presence?.inParty ?? false
  };
}

export function toChannelSummary(channel: Channel): ChannelSummary {
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type === "voice" ? "voice" : "text",
    position: channel.position
  };
}

export function toChatMessage(message: Message & { author: User }, presence?: { status?: "online" | "offline" | "idle"; inVoice?: boolean; inParty?: boolean }): ChatMessage {
  return {
    id: message.id,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
    channelId: message.channelId,
    dmThreadId: message.dmThreadId,
    author: toPublicUser(message.author, presence)
  };
}
