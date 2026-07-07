import { describe, expect, it } from "vitest";
import { normalizeMessageContent } from "../src/services/messages.js";

describe("message service", () => {
  it("trims valid message content", () => {
    expect(normalizeMessageContent("  hello garage  ")).toBe("hello garage");
  });

  it("rejects empty messages", () => {
    expect(() => normalizeMessageContent("    ")).toThrow();
  });
});
