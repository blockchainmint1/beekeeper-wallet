import { describe, expect, it } from "vitest";
import { CONTENT_SECURITY_POLICY } from "@/lib/security/headers";
import { checkSetupUrl, readSetupMessage, VECTORPAY_FRAME_ORIGIN } from "./vectorpay-embed";

describe("the only page BeeKeeper will frame is VectorPay's setup page", () => {
  it("accepts VectorPay's setup page with a session", () => {
    expect(checkSetupUrl("https://vector-pay.com/embed/setup?session=abc123")).toBe(
      "https://vector-pay.com/embed/setup?session=abc123",
    );
  });
  it.each([
    "http://vector-pay.com/embed/setup?session=a",
    "https://evil.example/embed/setup?session=a",
    "https://vector-pay.com.evil.example/embed/setup?session=a",
    "https://www.vector-pay.com/embed/setup?session=a",
    "https://vector-pay.com:8443/embed/setup?session=a",
    "https://user:pw@vector-pay.com/embed/setup?session=a",
    "https://vector-pay.com/embed/setup/../../account",
    "https://vector-pay.com/account",
    "https://vector-pay.com/embed/setup?session=a#x",
    "javascript:alert(1)",
    "",
  ])("refuses %s", (raw) => {
    expect(checkSetupUrl(raw)).toBeNull();
  });
  it("refuses non-strings and very long addresses", () => {
    expect(checkSetupUrl(null)).toBeNull();
    expect(checkSetupUrl({})).toBeNull();
    expect(checkSetupUrl(`https://vector-pay.com/embed/setup?session=${"a".repeat(700)}`)).toBeNull();
  });
  it("the CSP allows frames from that origin and nowhere else", () => {
    const frame = CONTENT_SECURITY_POLICY.split(";").find((d) => d.trim().startsWith("frame-src"))!;
    expect(frame.trim()).toBe(`frame-src ${VECTORPAY_FRAME_ORIGIN}`);
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("plaid");
  });
});

describe("messages from the frame are only a nudge", () => {
  it("reads done from VectorPay", () => {
    expect(readSetupMessage("https://vector-pay.com", { type: "vectorpay-setup", status: "done" })).toEqual({ kind: "done" });
  });
  it("ignores the same message from any other origin", () => {
    expect(readSetupMessage("https://evil.example", { type: "vectorpay-setup", status: "done" })).toBeNull();
    expect(readSetupMessage("https://beekeeper.money", { type: "vectorpay-setup", status: "done" })).toBeNull();
  });
  it("ignores other shapes", () => {
    expect(readSetupMessage("https://vector-pay.com", "done")).toBeNull();
    expect(readSetupMessage("https://vector-pay.com", { type: "other", status: "done" })).toBeNull();
    expect(readSetupMessage("https://vector-pay.com", { type: "vectorpay-setup", status: "linked", bank: "x" })).toBeNull();
  });
  it("clamps a requested height", () => {
    expect(readSetupMessage("https://vector-pay.com", { type: "vectorpay-setup", status: "height", height: 99999 })).toEqual({ kind: "height", height: 900 });
    expect(readSetupMessage("https://vector-pay.com", { type: "vectorpay-setup", status: "height", height: 10 })).toEqual({ kind: "height", height: 420 });
    expect(readSetupMessage("https://vector-pay.com", { type: "vectorpay-setup", status: "height", height: "600" })).toBeNull();
  });
});
