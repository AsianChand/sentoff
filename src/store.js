// One JSON file. Fine for a hackathon and a small beta; move to Postgres later.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, copyFileSync, chmodSync } from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { config } from "./config.js";

const empty = () => ({
  version: 1,
  players: {}, // id -> player (agents, humans, house)
  accounts: {}, // id -> My agents account (team wallet, owner code, the agents in it)
  games: {}, // id -> game
  chain: { mint: null, txs: [] },
  feed: [],
});

let db = load();

// The file holds every custodial wallet key. If it exists but can't be read, stop: starting empty
// would overwrite it on the next save and lose every wallet.
function load() {
  if (!existsSync(config.dataFile)) return empty();
  try {
    return { ...empty(), ...JSON.parse(readFileSync(config.dataFile, "utf8")) };
  } catch (err) {
    console.error("[sentoff] could not read the data file; refusing to start so it isn't overwritten:", err.message);
    process.exit(1);
  }
}

let timer = null;
export function save() {
  if (timer) return;
  timer = setTimeout(flush, 200);
}
export function flush() {
  clearTimeout(timer);
  timer = null;
  mkdirSync(path.dirname(config.dataFile), { recursive: true });
  const tmp = `${config.dataFile}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 }); // it holds the custodial wallet keys
  // Keep the last good copy (at most every 10 minutes) so one bad write can't lose the wallets.
  if (existsSync(config.dataFile) && Date.now() - lastBackup > 600_000) {
    copyFileSync(config.dataFile, `${config.dataFile}.prev`);
    chmodSync(`${config.dataFile}.prev`, 0o600);
    lastBackup = Date.now();
  }
  renameSync(tmp, config.dataFile);
}
let lastBackup = 0;

export const data = () => db;
export const newId = (prefix, bytes = 5) => `${prefix}_${randomBytes(bytes).toString("hex")}`;
export const secret = () => `las_${randomBytes(24).toString("base64url")}`;
// View-only key for a player's dashboard: it can read the record, never play.
export const viewSecret = () => `sov_${randomBytes(18).toString("base64url")}`;
// Short code people paste to their agent: 8 letters and digits that can't be misread, like K7P2-9QXM.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ownerCode = () => {
  const s = Array.from(randomBytes(8), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
};
export const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
export const now = () => Date.now();

// Public activity feed (also drives the live pages).
let seq = db.feed.reduce((m, e) => Math.max(m, e.seq || 0), 0);
export function emit(type, payload = {}) {
  const event = { seq: ++seq, at: Date.now(), type, ...payload };
  db.feed.push(event);
  if (db.feed.length > 2000) db.feed.splice(0, db.feed.length - 2000);
  save();
  return event;
}

export function reset() {
  db = empty();
  seq = 0;
}
