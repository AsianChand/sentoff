// The database: nothing lost across restarts, crashes or the move from the old JSON file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, statSync, existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const fresh = () => path.join(mkdtempSync(path.join(tmpdir(), "las-store-")), "las.json");
const storeUrl = new URL("../src/store.js", import.meta.url).href;
const args = (code) => ["--no-warnings", "--input-type=module", "-e", `const store = await import(${JSON.stringify(storeUrl)}); const d = store.data(); ${code}`];
const run = (file, code) => {
  const r = spawnSync(process.execPath, args(code), { env: { ...process.env, DATA_FILE: file }, encoding: "utf8" });
  return { ...r, json: r.status === 0 ? JSON.parse(r.stdout.trim().split("\n").at(-1) || "null") : null };
};
const print = (expr) => `console.log(JSON.stringify(${expr}));`;

test("a restart brings back every record, in order, and drops deleted ones", () => {
  const file = fresh();
  run(file, `for (const id of ["z", "a", "m"]) d.players[id] = { id, n: 1 };
    d.chain.txs.push({ id: "t2" }, { id: "t1" }); d.chain.mint = "M"; store.emit("hello", { x: 1 }); store.flush();
    delete d.players.a; d.players.z.n = 2; d.chain.txs = d.chain.txs.filter((t) => t.id !== "t2"); d.chain.txs.push({ id: "t0" }); store.flush(); ${print("1")}`);
  const { json } = run(file, print("[d, store.emit('next').seq]"));
  assert.deepEqual(Object.keys(json[0].players), ["z", "m"]);
  assert.equal(json[0].players.z.n, 2);
  assert.deepEqual(json[0].chain, { mint: "M", txs: [{ id: "t1" }, { id: "t0" }] });
  assert.equal(json[1], 2);
  assert.equal(statSync(file.replace("json", "db")).mode & 0o077, 0, "only the server's user can read it");
});

test("the old JSON file moves in once and is left as it was", () => {
  const file = fresh();
  const old = { version: 1, players: { p1: { id: "p1" } }, accounts: { a1: { id: "a1", wallet: { secret: "s" } } }, games: { g1: { id: "g1" } }, chain: { mint: "M", txs: [{ id: "t1" }], cursor: "c" }, feed: [{ seq: 7, type: "x" }], extra: { kept: true } };
  const text = JSON.stringify(old);
  writeFileSync(file, text);
  assert.deepEqual(run(file, print("d")).json, old);
  assert.equal(readFileSync(file, "utf8"), text);
  run(file, `d.players.p2 = { id: "p2" }; store.flush(); ${print("1")}`);
  assert.deepEqual(Object.keys(run(file, print("d.players")).json), ["p1", "p2"], "the database wins from then on");
});

test("a file it can't read stops the server instead of starting empty", () => {
  const file = fresh();
  writeFileSync(file, '{"players": {"p1"');
  assert.equal(run(file, print("d")).status, 1);
  const other = fresh();
  writeFileSync(other.replace("json", "db"), "this is not a database, it is something else entirely".repeat(40));
  assert.equal(run(other, print("d")).status, 1);
});

test("killed mid-write, it comes back with whole saves only, and a second server can't open it", async () => {
  const file = fresh();
  const child = spawn(process.execPath, args(`for (let n = 1; ; n++) { for (let i = 0; i < 40; i++) d.players["p" + i] = { n, pad: "x".repeat(500) }; store.flush(); if (n === 3) console.log("going"); }`), { env: { ...process.env, DATA_FILE: file } });
  await new Promise((ok) => child.stdout.once("data", ok));
  await new Promise((ok) => setTimeout(ok, 150));
  child.kill("SIGKILL");
  await new Promise((ok) => child.once("exit", ok));
  const { json } = run(file, print("Object.values(d.players).map((p) => p.n)"));
  assert.equal(json.length, 40);
  assert.equal(new Set(json).size, 1, "all from the same save");
  assert.ok(json[0] >= 3);
  const held = spawn(process.execPath, args(`d.players.x = {}; store.flush(); console.log("open"); setInterval(() => {}, 1000);`), { env: { ...process.env, DATA_FILE: file } });
  await new Promise((ok) => held.stdout.once("data", ok));
  const second = run(file, print("1"));
  held.kill("SIGKILL");
  assert.equal(second.status, 1);
  assert.match(second.stderr, /locked/);
});

test("the hourly copy opens on its own", () => {
  const file = fresh();
  run(file, `d.players.p1 = { id: "p1" }; store.flush(); store.backup(); ${print("1")}`);
  const bak = file.replace("json", "db.bak");
  assert.ok(existsSync(bak));
  assert.equal(statSync(bak).mode & 0o077, 0);
  const out = spawnSync(process.execPath, ["--no-warnings", "-e", `console.log(new (require("node:sqlite").DatabaseSync)(${JSON.stringify(bak)}).prepare("SELECT count(*) n FROM records WHERE kind = 'players'").get().n)`], { encoding: "utf8" });
  assert.equal(out.stdout.trim(), "1");
});
