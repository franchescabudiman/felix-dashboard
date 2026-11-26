import { httpError } from "../server/parse.ts";

/**
 * Checks the Cloudflare Access token on every request (Access already blocks other emails at the edge; this stops
 * anything that reaches the worker another way). Standard RS256 JWT check with WebCrypto, no paid services:
 *   signature against the team's public keys (<team>/cdn-cgi/access/certs), issuer = the team domain,
 *   audience includes the application's AUD tag, not expired, email = ALLOWED_EMAIL.
 * Fails closed: if any setting is missing, every request is refused.
 */
export interface AccessEnv { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string; ALLOWED_EMAIL?: string }

type Jwk = JsonWebKey & { kid?: string };
let keys: { team: string; at: number; keys: Jwk[] } | null = null;
let lastRefetch = 0; // an unknown key id refetches the keys at most once a minute, so bad tokens cannot flood the team

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function teamKeys(team: string, fresh: boolean): Promise<Jwk[]> {
  if (!fresh && keys && keys.team === team && Date.now() - keys.at < 3_600_000) return keys.keys;
  const res = await fetch(`${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) throw httpError(503, "Could not load the Cloudflare Access keys.");
  const list = ((await res.json()) as { keys?: Jwk[] }).keys ?? [];
  keys = { team, at: Date.now(), keys: list };
  return list;
}

/** Returns the signed-in email, or throws 403 (503 when Access is not set up). */
export async function verifyAccess(req: Request, env: AccessEnv, now = Date.now()): Promise<string> {
  const team = (env.ACCESS_TEAM_DOMAIN ?? "").replace(/\/$/, "");
  // The 127.0.0.1 form is for the local test stub only; a deployed worker cannot reach loopback.
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) && !/^http:\/\/127\.0\.0\.1:\d+$/.test(team)) throw httpError(503, "Cloudflare Access is not set up for this dashboard.");
  if (!env.ACCESS_AUD || !env.ALLOWED_EMAIL) throw httpError(503, "Cloudflare Access is not set up for this dashboard.");
  const no = () => httpError(403, "Sign in through Cloudflare Access first.");
  const token = req.headers.get("cf-access-jwt-assertion") ?? "";
  const parts = token.split(".");
  if (parts.length !== 3) throw no();
  let header: { alg?: string; kid?: string }, payload: { iss?: string; aud?: string | string[]; exp?: number; nbf?: number; email?: string };
  try {
    header = json(parts[0]);
    payload = json(parts[1]);
  } catch {
    throw no();
  }
  if (header.alg !== "RS256") throw no();
  let jwk = (await teamKeys(team, false)).find((k) => k.kid === header.kid);
  if (!jwk && Date.now() - lastRefetch > 60_000) {
    lastRefetch = Date.now();
    jwk = (await teamKeys(team, true)).find((k) => k.kid === header.kid); // keys rotate
  }
  if (!jwk) throw no();
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const t = now / 1000;
  if (!ok || payload.iss !== team || !aud.includes(env.ACCESS_AUD) || !payload.exp || payload.exp < t - 60 || (payload.nbf ?? 0) > t + 60) throw no();
  if ((payload.email ?? "").toLowerCase() !== env.ALLOWED_EMAIL.toLowerCase()) throw no();
  return payload.email!;
}
