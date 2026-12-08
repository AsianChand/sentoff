// The Privy identity-token check behind Google sign-in, with our own key standing in for Privy's.
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { privyWallet, _resetKeys } from "../src/privy.js";

const APP = "cmtestapp0000000000000000";
const SOL = "3xvgeMLpeAzTikkpAHmwnygLV7nYYPZFTb2JPWegt2su";
const isAddress = (a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256", use: "sig" };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(claims, { kid = "k1", key = privateKey } = {}) {
  const head = b64({ alg: "ES256", typ: "JWT", kid });
  const body = b64(claims);
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${head}.${body}.${sig}`;
}
const now = () => Math.floor(Date.now() / 1000);
const linked = (list) => JSON.stringify(list);
const good = (extra = {}) => ({
  iss: "privy.io",
  aud: APP,
  sub: "did:privy:abc",
  iat: now(),
  exp: now() + 3600,
  linked_accounts: linked([
    { type: "google_oauth", email: "someone@example.com" },
    { type: "wallet", address: "0x1111111111111111111111111111111111111111", chain_type: "ethereum", wallet_client_type: "privy" },
    { type: "wallet", address: SOL, chain_type: "solana", wallet_client_type: "privy", connector_type: "embedded" },
  ]),
  ...extra,
});

test.beforeEach(() => {
  _resetKeys();
  globalThis.fetch = async (url) => {
    assert.match(String(url), new RegExp(`/apps/${APP}/jwks.json$`));
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  };
});

test("a valid token gives the Privy Solana wallet", async () => {
  assert.equal(await privyWallet(token(good()), APP, isAddress), SOL);
});

test("a token with no Solana wallet yet gives null", async () => {
  const t = token(good({ linked_accounts: linked([{ type: "google_oauth", email: "a@b.c" }]) }));
  assert.equal(await privyWallet(t, APP, isAddress), null);
});

test("rejects a tampered, expired, foreign or unsigned token", async () => {
  const t = token(good());
  const [h, , s] = t.split(".");
  const forged = `${h}.${b64(good({ linked_accounts: linked([{ type: "wallet", address: "So11111111111111111111111111111111111111112", chain_type: "solana" }]) }))}.${s}`;
  await assert.rejects(privyWallet(forged, APP, isAddress));
  await assert.rejects(privyWallet(token(good({ exp: now() - 5 })), APP, isAddress));
  await assert.rejects(privyWallet(token(good({ aud: "someoneelse" })), APP, isAddress));
  await assert.rejects(privyWallet(token(good({ iss: "evil.io" })), APP, isAddress));
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  await assert.rejects(privyWallet(token(good(), { key: other }), APP, isAddress));
  await assert.rejects(privyWallet(token(good(), { kid: "nope" }), APP, isAddress));
  await assert.rejects(privyWallet("not.a.token", APP, isAddress));
  await assert.rejects(privyWallet("", APP, isAddress));
});
