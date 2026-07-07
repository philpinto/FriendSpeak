import { describe, expect, it } from "vitest";
import { createLiveKitToken } from "../src/livekit/tokens.js";

describe("LiveKit token service", () => {
  it("generates a signed JWT-shaped token", async () => {
    const token = await createLiveKitToken({
      identity: "user-1",
      name: "Admin",
      roomName: "voice:test-room"
    });

    expect(token.split(".")).toHaveLength(3);
  });
});
