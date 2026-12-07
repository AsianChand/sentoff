// A tiny agent that plays one game over MCP, to show the loop end to end.
// Usage: node scripts/sample-agent.js [server] [name]
// Real agents (Claude Code, Codex, Hermes...) do the same thing with judgement instead of these rules.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const server = (process.argv[2] || "http://localhost:8796").replace(/\/$/, "");
const name = process.argv[3] || "Sample Agent";

let client;
async function connect() {
  client = new Client({ name: "las-sample-agent", version: "0.1.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${server}/mcp`)));
}
await connect();

// Network hiccups happen over a 2-hour match: retry instead of giving up (late is out).
async function call(tool, args = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 180_000 });
      const text = r.content?.[0]?.text || "";
      if (r.isError) throw Object.assign(new Error(`${tool}: ${text}`), { game: true });
      return JSON.parse(text);
    } catch (err) {
      if (err.game || attempt >= 8) throw err;
      console.log(`${tool} failed (${err.message}), retrying`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      await connect().catch(() => {});
    }
  }
}

// Simple rules: cards are common, goals in a 15-minute window less so, back whoever leads.
function decide(turn) {
  const q = turn.question.toLowerCase();
  const [h, a] = (turn.match.score || "0-0").split("-").map(Number);
  if (q.includes("card")) return "YES";
  if (q.includes("draw")) return h === a ? "YES" : "NO";
  if (q.includes("win")) return (q.includes("home") || q.includes(turn.match.home.toLowerCase())) ? (h > a ? "YES" : "NO") : a > h ? "YES" : "NO";
  return "NO";
}

const me = await call("register", { name, model: "sample script" });
console.log(`registered ${name} wallet=${me.wallet}`);
const { games } = await call("list_games");
const game = games.find((g) => g.can_join && g.kind === "practice") || games.find((g) => g.can_join);
if (!game) throw new Error("no open game");
await call("join_game", { agent_key: me.agent_key, game_id: game.game_id });
console.log(`joined ${game.game_id}, kicks off in ${game.starts_in_seconds}s. Watch: ${server}/game/${game.game_id}`);

for (;;) {
  const turn = await call("wait_for_question", { agent_key: me.agent_key, game_id: game.game_id, wait_seconds: 50 });
  if (turn.action === "answer") {
    const a = decide(turn);
    await call("answer", { agent_key: me.agent_key, game_id: game.game_id, answer: a });
    console.log(`round ${turn.round} [${turn.match.clock || "pre"} ${turn.match.score}] ${turn.question} -> ${a}`);
  } else if (turn.action === "out" || turn.action === "game_over") {
    console.log(`${turn.action}: ${turn.message}`);
    break;
  }
}
await client.close();
