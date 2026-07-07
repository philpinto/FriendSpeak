export type UserStatus = "online" | "offline" | "idle";
export type ChannelType = "text" | "voice";
export type LiveKitRoomKind = "voice" | "party" | "dmcall";

export interface PublicUser {
  id: string;
  username: string;
  friendCode: string;
  admin: boolean;
  displayName: string | null;
  avatarUrl: string | null;
  status: UserStatus;
  inVoice: boolean;
  inParty: boolean;
}

export interface ChannelSummary {
  id: string;
  name: string;
  type: ChannelType;
  position: number;
}

export interface ChatMessage {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  author: PublicUser;
  channelId?: string | null;
  dmThreadId?: string | null;
}

export interface DmThreadSummary {
  id: string;
  participants: PublicUser[];
  updatedAt: string;
  lastMessage?: ChatMessage | null;
}

export interface PresenceState {
  userId: string;
  status: UserStatus;
  inVoice: boolean;
  inParty: boolean;
  voiceRoomName?: string | null;
  partyId?: string | null;
}

export interface PartySummary {
  id: string;
  ownerId: string;
  roomName: string;
  invitedUserIds: string[];
  participantIds: string[];
  createdAt: string;
}

export interface InviteCodeSummary {
  id: string;
  code: string;
  maxUses: number;
  uses: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  createdBy: PublicUser | null;
  redemptions: Array<{
    id: string;
    redeemedAt: string;
    user: PublicUser;
  }>;
}

export interface AdminUserSummary {
  id: string;
  username: string;
  friendCode: string;
  displayName: string | null;
  avatarUrl: string | null;
  admin: boolean;
  disabledAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  status: UserStatus;
  inVoice: boolean;
  inParty: boolean;
}
