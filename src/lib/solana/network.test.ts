import { describe, expect, it } from "vitest";
import { solanaRpcEndpoint } from "./network";

describe("Solana browser endpoint", () => {
  it("turns the same-origin path into an absolute web address", () => {
    expect(solanaRpcEndpoint("https://beekeeper.money")).toBe("https://beekeeper.money/api/solana");
  });

  it("keeps the existing Android shell origin", () => {
    expect(solanaRpcEndpoint("https://localhost")).toBe("https://localhost/api/solana");
  });
});
