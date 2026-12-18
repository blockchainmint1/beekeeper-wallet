import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The published runtime refuses fetch({ redirect: "error" }) before anything
 * is sent, while preview accepts it (review 2026-12-18 R1 and P1). Server
 * calls use "manual" and treat a 3xx as a refusal.
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

describe("server calls never use redirect: \"error\"", () => {
  it("no source file asks fetch to error on a redirect", () => {
    const offenders = sources("src").filter((path) => /redirect:\s*["']error["']/.test(readFileSync(path, "utf8")));
    expect(offenders).toEqual([]);
  });
});
