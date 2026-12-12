import { TRUSTED_CALLER_HOSTS } from "@/lib/native/origins";

export function isAllowedCaller(request: Request): boolean {
  // Browser-managed evidence permits same-origin reads without exposing referrers.
  // This is quota/caller protection, not authentication of non-browser clients.
  if (request.headers.get("sec-fetch-site") === "same-origin") return true;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("host") ?? "";
  const source = origin ?? (referer ? safeOrigin(referer) : null);
  if (!source) return false;
  let sourceHost = "";
  try {
    sourceHost = new URL(source).host;
  } catch {
    return false;
  }
  if (sourceHost && sourceHost === host) return true;
  if (source === "capacitor://localhost" || source === "ionic://localhost" || source === "https://localhost") {
    return true;
  }
  if (TRUSTED_CALLER_HOSTS.has(sourceHost)) return true;
  if (process.env.NODE_ENV !== "production" && sourceHost.endsWith(".lovable.app")) return true;
  return false;
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

// Keep the established UTXO import name while all relays share one policy.
export const isAllowedUtxoCaller = isAllowedCaller;

