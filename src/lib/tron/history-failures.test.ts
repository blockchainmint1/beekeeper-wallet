import { afterEach, describe, expect, it, vi } from "vitest";
import { getTronHistory } from "./api";

const address = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
afterEach(() => vi.unstubAllGlobals());

function responses(...bodies: unknown[]) {
  const fetcher = vi.fn();
  for (const body of bodies) {
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
  }
  vi.stubGlobal("fetch", fetcher);
}

describe("Tron history failures", () => {
  it("rejects a failed TRX read instead of reporting empty history", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Forbidden", { status: 403 })));
    await expect(getTronHistory(address)).rejects.toThrow("403");
  });

  it("rejects malformed successful replies", async () => {
    responses({}, { data: [] });
    await expect(getTronHistory(address)).rejects.toThrow("Malformed Tron TRX history reply");
  });

  it("accepts two complete empty history replies", async () => {
    responses({ data: [] }, { data: [] });
    await expect(getTronHistory(address)).resolves.toEqual([]);
  });
});
