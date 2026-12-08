// Google sign-in on My agents goes through Privy. Privy hands the browser an identity token (an ES256
// JWT) that lists the person's linked accounts, including the Solana wallet Privy made for them.
// This checks that token against Privy's public keys for our app and returns that wallet's address,
// so the browser doesn't have to sign anything. No Privy secret is needed.
import { createPublicKey, verify } from "node:crypto";

const KEYS_TTL = 60 * 60_000;
let cache = { appId: null, at: 0, keys: [] };

async function keys(appId, fresh = false) {
  if (!fresh && cache.appId === appId && Date.now() - cache.at < KEYS_TTL) return cache.keys;
  const r = await fetch(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}/jwks.json`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Privy keys: HTTP ${r.status}`);
  const list = (await r.json())?.keys;
  cache = { appId, at: Date.now(), keys: Array.isArray(list) ? list : [] };
  return cache.keys;
}

const part = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

// Throws if the token isn't a valid, unexpired Privy identity token for appId.
// Returns the Solana address of the person's Privy wallet, or null if the token lists none yet.
export async function privyWallet(token, appId, isAddress) {
  const bits = String(token || "").split(".");
  if (bits.length !== 3 || !appId) throw new Error("not a token");
  const head = part(bits[0]);
  const claims = part(bits[1]);
  if (head.alg !== "ES256") throw new Error("wrong algorithm");
  let jwk = (await keys(appId)).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await keys(appId, true)).find((k) => k.kid === head.kid);
  if (!jwk) throw new Error("unknown key");
  const ok = verify("sha256", Buffer.from(`${bits[0]}.${bits[1]}`), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(bits[2], "base64url"));
  if (!ok) throw new Error("bad signature");
  const aud = [].concat(claims.aud || []);
  const now = Date.now() / 1000;
  if (claims.iss !== "privy.io" || !aud.includes(appId) || !(claims.exp > now) || (claims.nbf && claims.nbf > now + 60)) throw new Error("wrong claims");
  const linked = typeof claims.linked_accounts === "string" ? JSON.parse(claims.linked_accounts) : claims.linked_accounts || [];
  const wallets = (Array.isArray(linked) ? linked : []).filter(
    (a) => a && a.type === "wallet" && typeof a.address === "string" && (!a.chain_type || a.chain_type === "solana") && isAddress(a.address),
  );
  const own = wallets.find((a) => a.wallet_client_type === "privy" || a.connector_type === "embedded") || wallets[0];
  return own ? own.address : null;
}

// For tests: forget the cached keys.
export function _resetKeys() {
  cache = { appId: null, at: 0, keys: [] };
}
