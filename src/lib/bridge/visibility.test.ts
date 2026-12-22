import { describe, expect, it } from "vitest";
import { BANK_TOPUP_VISIBLE, bankTopupOnHost } from "./visibility";

describe("Bridge bank-transfer top-ups stay hidden on the live site", () => {
  it("is switched off by the single reviewed constant", () => {
    expect(BANK_TOPUP_VISIBLE).toBe(false);
  });
  it("is hidden on beekeeper.money and the published lovable.app address", () => {
    expect(bankTopupOnHost("beekeeper.money")).toBe(false);
    expect(bankTopupOnHost("beekeeper-wallet.lovable.app")).toBe(false);
  });
  it("is hidden in the app shell", () => {
    expect(bankTopupOnHost("mobile.honest.money")).toBe(false);
  });
  it("is shown in the preview for sandbox testing", () => {
    expect(bankTopupOnHost("id-preview--3a708215-418e-4b41-bf12-6c478c0771c2.lovable.app")).toBe(
      true,
    );
    expect(bankTopupOnHost("localhost:8080")).toBe(true);
  });
});
