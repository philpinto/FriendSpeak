import type { PresenceState } from "@garagenet/shared";

export class PresenceStore {
  private readonly states = new Map<string, PresenceState>();

  get(userId: string) {
    return this.states.get(userId) ?? { userId, status: "offline", inVoice: false, inParty: false };
  }

  set(userId: string, patch: Partial<Omit<PresenceState, "userId">>) {
    const previous = this.get(userId);
    const next: PresenceState = {
      ...previous,
      ...patch,
      userId
    };

    this.states.set(userId, next);
    return next;
  }

  remove(userId: string) {
    const next: PresenceState = { userId, status: "offline", inVoice: false, inParty: false };
    this.states.set(userId, next);
    return next;
  }

  list() {
    return Array.from(this.states.values());
  }
}
