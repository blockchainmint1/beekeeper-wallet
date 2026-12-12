import { describe, expect, it } from "vitest";
import { CommonClient } from "./rpc-websockets-stub";

describe("HTTP-only Solana subscription stub", () => {
  it("allows web3.js to construct its dormant subscription client", () => {
    const client = new CommonClient();
    expect(client.on("open", () => undefined)).toBe(client);
    expect(client.removeListener("open", () => undefined)).toBe(client);
  });

  it("still refuses an actual subscription connection", () => {
    expect(() => new CommonClient().connect()).toThrow("not supported");
  });
});
