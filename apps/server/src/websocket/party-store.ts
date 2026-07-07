import type { PartySummary } from "@garagenet/shared";
import { randomUUID } from "node:crypto";

export class PartyStore {
  private readonly parties = new Map<string, PartySummary>();

  create(ownerId: string, invitedUserIds: string[]) {
    const id = randomUUID();
    const party: PartySummary = {
      id,
      ownerId,
      roomName: `party:${id}`,
      invitedUserIds: Array.from(new Set([ownerId, ...invitedUserIds])),
      participantIds: [ownerId],
      createdAt: new Date().toISOString()
    };

    this.parties.set(id, party);
    return party;
  }

  get(id: string) {
    return this.parties.get(id);
  }

  canJoin(id: string, userId: string) {
    const party = this.get(id);
    return Boolean(party && (party.ownerId === userId || party.invitedUserIds.includes(userId)));
  }

  invite(id: string, userIds: string[]) {
    const party = this.get(id);
    if (!party) return null;

    party.invitedUserIds = Array.from(new Set([...party.invitedUserIds, ...userIds]));
    this.parties.set(id, party);
    return party;
  }

  join(id: string, userId: string) {
    const party = this.get(id);
    if (!party || !this.canJoin(id, userId)) return null;

    party.participantIds = Array.from(new Set([...party.participantIds, userId]));
    this.parties.set(id, party);
    return party;
  }

  leave(id: string, userId: string) {
    const party = this.get(id);
    if (!party) return null;

    party.participantIds = party.participantIds.filter((participantId: string) => participantId !== userId);
    if (party.participantIds.length === 0) {
      this.parties.delete(id);
    } else {
      this.parties.set(id, party);
    }

    return party;
  }
}
