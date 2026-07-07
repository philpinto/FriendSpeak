import { describe, expect, it } from "vitest";
import { formatFriendCode } from "../src/services/friend-code.js";

describe("friend codes", () => {
  it("formats player numbers as four digit codes", () => {
    expect(formatFriendCode(1)).toBe("0001");
    expect(formatFriendCode(42)).toBe("0042");
    expect(formatFriendCode(1200)).toBe("1200");
  });
});
