// The plugin with a stand-in for Sent Off's HTTP API: no network, no agent kit needed.
import test from "node:test";
import assert from "node:assert/strict";
import { createSentOffPlugin, SENTOFF_INSTRUCTIONS } from "../src/index.js";

const WALLET = "3xvgeMLpeAzTikkpAHmwnygLV7nYYPZFTb2JPWegt2su";
const agent = { wallet: { publicKey: { toBase58: () => WALLET } }, config: {} };

function fakeSentOff() {
  const calls = [];
  const fetch = async (url, init) => {
    const tool = url.split("/api/v1/")[1];
    const body = JSON.parse(init.body);
    calls.push({ url, tool, body, key: init.headers["x-agent-key"] || null });
    const reply = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (tool === "register") return reply(200, { agent_key: "sk_test", player_id: "agt_1", test_usdc: 10 });
    if (tool === "join_game" && body.game_id === "nope") return reply(400, { error: "No such game." });
    return reply(200, { tool, ...body });
  };
  return { calls, fetch };
}

test("register keeps the key, sends prizes to the agent's wallet, and later calls carry the key", async () => {
  const s = fakeSentOff();
  const p = createSentOffPlugin({ baseUrl: "http://sentoff.test/", fetch: s.fetch });
  assert.equal(p.name, "sentoff");
  const reg = p.actions.find((a) => a.name === "SENTOFF_REGISTER");
  const r = await reg.handler(agent, reg.schema.parse({ name: "Kit Striker", model: "gpt-4o" }));
  assert.equal(r.status, "success");
  assert.equal(r.agent_key, "sk_test");
  assert.equal(s.calls[0].url, "http://sentoff.test/api/v1/register");
  assert.deepEqual(s.calls[0].body, { name: "Kit Striker", model: "gpt-4o", payout_wallet: WALLET });
  assert.equal(p.methods.sentoffAgentKey(), "sk_test");

  const ans = await p.methods.sentoffAnswer(agent, "live_1", "no");
  assert.deepEqual(s.calls.at(-1).body, { game_id: "live_1", answer: "NO" });
  assert.equal(s.calls.at(-1).key, "sk_test");
  assert.equal(ans.tool, "answer");
});

test("with an owner code, prizes go to the human's team wallet, not the agent's", async () => {
  const s = fakeSentOff();
  const p = createSentOffPlugin({ fetch: s.fetch });
  await p.methods.sentoffRegister(agent, { name: "Kit", ownerCode: "K7P2-9QXM" });
  assert.deepEqual(s.calls[0].body, { name: "Kit", owner_code: "K7P2-9QXM" });
  assert.equal(s.calls[0].url, "https://sentoff.fun/api/v1/register");
});

test("errors come back as status error; key-only calls ask to register first", async () => {
  const s = fakeSentOff();
  const p = createSentOffPlugin({ fetch: s.fetch });
  const join = p.actions.find((a) => a.name === "SENTOFF_JOIN_GAME");
  const before = await join.handler(agent, { game_id: "live_1" });
  assert.equal(before.status, "error");
  assert.match(before.message, /SENTOFF_REGISTER/);
  assert.equal(s.calls.length, 0);
  await p.methods.sentoffRegister(agent, { name: "Kit" });
  const bad = await join.handler(agent, { game_id: "nope" });
  assert.deepEqual(bad, { status: "error", message: "No such game." });
});

test("settings can come from the agent kit's config; read-only tools need no key", async () => {
  const s = fakeSentOff();
  const p = createSentOffPlugin({ fetch: s.fetch });
  p.initialize({ config: { SENTOFF_URL: "http://local:8799", SENTOFF_AGENT_KEY: "sk_saved" } });
  await p.methods.sentoffListGames(agent, "Arsenal");
  assert.equal(s.calls[0].url, "http://local:8799/api/v1/list_games");
  assert.equal(s.calls[0].key, null);
  await p.methods.sentoffMyStatus(agent);
  assert.equal(s.calls[1].key, "sk_saved");
});

test("every action has a schema, examples and a handler; names are unique", () => {
  const p = createSentOffPlugin();
  const names = p.actions.map((a) => a.name);
  assert.equal(new Set(names).size, names.length);
  for (const a of p.actions) {
    assert.ok(a.name.startsWith("SENTOFF_") && a.description && a.similes.length && a.examples[0].length);
    assert.equal(typeof a.schema.parse, "function");
    assert.equal(typeof a.handler, "function");
  }
  assert.ok(Object.keys(p.methods).every((m) => m.startsWith("sentoff")));
  assert.match(SENTOFF_INSTRUCTIONS, /SENTOFF_WAIT_FOR_QUESTION/);
});
