import type { ChatMessage } from "@garagenet/shared";
import { sendMessageSchema } from "@garagenet/shared";
import { prisma } from "../db/client.js";
import { toChatMessage } from "./serializers.js";

export function normalizeMessageContent(content: string) {
  return sendMessageSchema.parse({ content }).content;
}

export async function createChannelMessage(params: {
  userId: string;
  channelId: string;
  content: string;
}): Promise<ChatMessage> {
  const content = normalizeMessageContent(params.content);
  const channel = await prisma.channel.findFirst({
    where: {
      id: params.channelId,
      type: "text",
      server: {
        members: {
          some: { userId: params.userId }
        }
      }
    }
  });

  if (!channel) {
    throw new Error("Text channel not found");
  }

  const message = await prisma.message.create({
    data: {
      authorId: params.userId,
      channelId: params.channelId,
      content
    },
    include: { author: true }
  });

  return toChatMessage(message);
}

export async function createDmMessage(params: {
  userId: string;
  dmThreadId: string;
  content: string;
}): Promise<ChatMessage> {
  const content = normalizeMessageContent(params.content);
  const thread = await prisma.dmThread.findFirst({
    where: {
      id: params.dmThreadId,
      participants: {
        some: { userId: params.userId }
      }
    }
  });

  if (!thread) {
    throw new Error("DM thread not found");
  }

  const message = await prisma.message.create({
    data: {
      authorId: params.userId,
      dmThreadId: params.dmThreadId,
      content
    },
    include: { author: true }
  });

  return toChatMessage(message);
}
