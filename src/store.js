// The game's data: kept in memory, saved to one SQLite file. Each save writes only the records that
// changed, in one transaction that's on disk before it returns, so a crash can't leave half a save.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync, existsSync, renameSync, rmSync, closeSync, openSync, chmodSync } from "node:fs";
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

// Kept one row per record; anything else in the data is a single "meta" row.
const MAPS = ["players", "accounts", "games"];
function* records(d) {
  for (const kind of MAPS) for (const [id, value] of Object.entries(d[kind] || {})) yield [kind, id, value];
  for (const op of d.chain.txs) yield ["tx", op.id, op];
  for (const e of d.feed) yield ["feed", String(e.seq), e];
  const { txs, ...chain } = d.chain;
  yield ["meta", "chain", chain];
  for (const [k, value] of Object.entries(d)) if (!MAPS.includes(k) && k !== "chain" && k !== "feed") yield ["meta", k, value];
}

const file = config.dbFile;
let sql = null;
let saved = new Map(); // "kind id" -> the JSON on disk
let db = load();

// The file holds every custodial wallet key. If it's there but can't be read, or another server has
// it open, stop: starting empty would lose every wallet.
function load() {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    if (!existsSync(file)) closeSync(openSync(file, "a", 0o600));
    chmodSync(file, 0o600);
    sql = new DatabaseSync(file);
    sql.exec("PRAGMA busy_timeout = 8000; PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    sql.exec("CREATE TABLE IF NOT EXISTS records (pos INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, UNIQUE (kind, id))");
    const rows = sql.prepare("SELECT kind, id, json FROM records ORDER BY pos").all();
    if (!rows.length) return importJson() || empty();
    const d = empty();
    for (const { kind, id, json } of rows) {
      const value = JSON.parse(json);
      if (kind === "tx") d.chain.txs.push(value);
      else if (kind === "feed") d.feed.push(value);
      else if (kind === "meta" && id === "chain") Object.assign(d.chain, value);
      else if (kind === "meta") d[id] = value;
      else d[kind][id] = value;
      saved.set(`${kind} ${id}`, json);
    }
    return d;
  } catch (err) {
    console.error("[sentoff] could not open the data file; refusing to start so nothing is lost:", err.message);
    process.exit(1);
  }
}

// Data from before the database: read once, written straight in, and the old file is left as it was.
function importJson() {
  if (!existsSync(config.dataFile)) return null;
  const d = { ...empty(), ...JSON.parse(readFileSync(config.dataFile, "utf8")) };
  write(d);
  console.log(`[sentoff] moved ${saved.size} records from ${path.basename(config.dataFile)} into ${path.basename(file)}`);
  return d;
}

function write(d) {
  const next = new Map();
  const changed = [];
  for (const [kind, id, value] of records(d)) {
    const json = JSON.stringify(value);
    if (json === undefined) continue;
    next.set(`${kind} ${id}`, json);
    if (saved.get(`${kind} ${id}`) !== json) changed.push([kind, id, json]);
  }
  const gone = [...saved.keys()].filter((k) => !next.has(k));
  if (!changed.length && !gone.length) return;
  const put = sql.prepare("INSERT INTO records (kind, id, json) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET json = excluded.json");
  const del = sql.prepare("DELETE FROM records WHERE kind = ? AND id = ?");
  sql.exec("BEGIN IMMEDIATE");
  try {
    for (const row of changed) put.run(...row);
    for (const k of gone) del.run(k.slice(0, k.indexOf(" ")), k.slice(k.indexOf(" ") + 1));
    sql.exec("COMMIT");
  } catch (err) {
    sql.exec("ROLLBACK");
    throw err;
  }
  saved = next;
}

let timer = null;
export function save() {
  if (timer) return;
  timer = setTimeout(flush, 200);
}
export function flush() {
  clearTimeout(timer);
  timer = null;
  write(db);
  if (Date.now() - lastBackup > 3600_000) backup();
}

// A second whole copy, at most once an hour. A failed copy never stops the game.
let lastBackup = Date.now();
export function backup() {
  lastBackup = Date.now();
  const tmp = `${file}.bak.tmp`;
  try {
    rmSync(tmp, { force: true });
    closeSync(openSync(tmp, "a", 0o600));
    sql.prepare("VACUUM INTO ?").run(tmp);
    renameSync(tmp, `${file}.bak`);
  } catch (err) {
    console.error("[sentoff] backup failed:", err.message);
  }
}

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
