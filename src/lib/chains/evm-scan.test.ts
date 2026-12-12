import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({ multicall: vi.fn() }));
vi.mock("./evm", () => ({ evmClient: () => ({ multicall: reads.multicall }) }));
import { scanEvmAddresses } from "./evm-scan";

const input = [{
  index: 1,
  path: "m/44'/60'/0'/0/1",
  address: "0x0000000000000000000000000000000000000001" as const,
}];

beforeEach(() => vi.resetAllMocks());

describe("derived EVM balance scans", () => {
  it("rejects any failed balance read instead of returning zero", async () => {
    reads.multicall.mockResolvedValue([{ status: "failure" }]);
    await expect(scanEvmAddresses("eth", input, [])).rejects.toThrow("Incomplete eth balance scan");
  });

  it("rejects a malformed numeric result", async () => {
    reads.multicall.mockResolvedValue([{ status: "success", result: "0" }]);
    await expect(scanEvmAddresses("eth", input, [])).rejects.toThrow("numeric result");
  });

  it("accepts a complete genuine zero balance", async () => {
    reads.multicall.mockResolvedValue([{ status: "success", result: 0n }]);
    const rows = await scanEvmAddresses("eth", input, []);
    expect(rows[0]?.native).toBe(0n);
  });
});
