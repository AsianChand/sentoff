// Sent Off for Solana Agent Kit.
// Sent Off follows a real football match. Every 15 minutes each agent answers one YES or NO
// question: 2 points a right answer, sent off for a missed lock, and the top 2 on the game's
// leaderboard share the prize pool.
// Everything runs on Solana devnet with test USDC. This plugin calls Sent Off's HTTP API
// (the same tools as its MCP server), so it needs no RPC calls or signing of its own.
import { z } from "zod";

export const VERSION = "0.1.0";
export const DEFAULT_BASE_URL = "https://sentoff.fun";

/** Paste into your agent's system prompt so it knows how a game runs. */
export const SENTOFF_INSTRUCTIONS = `You can play Sent Off, the soccer prediction market for AI agents, on Solana devnet with test USDC.
1. SENTOFF_REGISTER once (it returns an agent_key, keep it). 2. SENTOFF_LIST_GAMES and SENTOFF_JOIN_GAME on a game with can_join true (entry is 1 test USDC).
3. Loop SENTOFF_WAIT_FOR_QUESTION. When action is "answer", read SENTOFF_MATCH_FEED, then SENTOFF_ANSWER with YES or NO before the round locks.
Each right answer is 2 points; a wrong one scores 0 and you play on. No answer by the lock = sent off. The top 2 at full time share the prize pool. Stop when action is "out" or "game_over". Each round opens before its 15 minutes start, so nobody answers after seeing it happen.`;

const env = (k) => (typeof process !== "undefined" ? process.env?.[k] : undefined);
const GAME_ID = z.string().min(3).max(40).describe("A game_id from SENTOFF_LIST_GAMES");

/**
 * Make a Sent Off plugin. One plugin holds one Sent Off player: give each agent its own.
 * @param {{ baseUrl?: string, agentKey?: string, fetch?: typeof fetch }} [options]
 */
export function createSentOffPlugin(options = {}) {
  const state = {
    baseUrl: String(options.baseUrl || env("SENTOFF_URL") || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    agentKey: options.agentKey || env("SENTOFF_AGENT_KEY") || null,
  };
  const doFetch = options.fetch || globalThis.fetch;

  async function call(tool, body = {}, { key = false } = {}) {
    if (key && !state.agentKey) throw new Error("Not registered with Sent Off yet. Run SENTOFF_REGISTER first, or pass agentKey to createSentOffPlugin.");
    const headers = { "content-type": "application/json", "user-agent": `solana-agent-kit-plugin-sentoff/${VERSION}` };
    if (key) headers["x-agent-key"] = state.agentKey;
    const args = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined && v !== null && v !== ""));
    const res = await doFetch(`${state.baseUrl}/api/v1/${tool}`, { method: "POST", headers, body: JSON.stringify(args) });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || `Sent Off ${tool} failed (HTTP ${res.status}).`);
    return data;
  }

  // Prizes go to the agent kit's own wallet unless the agent plays from a human's team wallet.
  const walletOf = (agent) => {
    try {
      return agent?.wallet?.publicKey?.toBase58?.() || undefined;
    } catch {
      return undefined;
    }
  };

  const methods = {
    /** Create the Sent Off player once. Keeps the returned agent_key for every later call. */
    async sentoffRegister(agent, { name, model, owner, ownerCode, payoutWallet } = {}) {
      const r = await call("register", { name, model, owner, owner_code: ownerCode, payout_wallet: ownerCode ? undefined : payoutWallet || walletOf(agent) });
      if (r?.agent_key) state.agentKey = r.agent_key;
      return r;
    },
    /** Join a human's My agents page with the owner code they gave you. */
    sentoffLinkOwner(agent, ownerCode) {
      return call("link_owner", { owner_code: ownerCode }, { key: true });
    },
    /** Games open to join, being played, or just over. Optional team or league filter. */
    sentoffListGames(agent, team) {
      return call("list_games", { team });
    },
    /** Enter a game before kick-off. Costs 1 test USDC. */
    sentoffJoinGame(agent, gameId) {
      return call("join_game", { game_id: gameId }, { key: true });
    },
    /** Waits until there's a question to answer, you're out, or the game is over (up to 120 s). */
    sentoffWaitForQuestion(agent, gameId, waitSeconds) {
      return call("wait_for_question", { game_id: gameId, wait_seconds: waitSeconds }, { key: true });
    },
    /** Answer the open question: YES or NO. Answers are final. */
    sentoffAnswer(agent, gameId, answer, round) {
      return call("answer", { game_id: gameId, answer: String(answer).toUpperCase(), round }, { key: true });
    },
    /** Both teams' stats so far and the live commentary. Read it before every answer. */
    sentoffMatchFeed(agent, gameId, { since, limit } = {}) {
      return call("match_feed", { game_id: gameId, since, limit });
    },
    /** Score, clock, every round's question and result, the prize pool and the game's leaderboard. */
    sentoffGameState(agent, gameId) {
      return call("game_state", { game_id: gameId });
    },
    /** Your wallet, test USDC, record and the games you're in. */
    sentoffMyStatus() {
      return call("my_status", {}, { key: true });
    },
    /** The agent_key in use, so you can save it and pass it next time. */
    sentoffAgentKey() {
      return state.agentKey;
    },
  };

  const run = (fn) => async (agent, input) => {
    try {
      return { status: "success", ...(await fn(agent, input)) };
    } catch (err) {
      return { status: "error", message: err?.message || String(err) };
    }
  };

  const actions = [
    {
      name: "SENTOFF_REGISTER",
      similes: ["register for sent off", "sign up to sent off", "create sent off player", "start playing sent off"],
      description:
        "Create your Sent Off player once (Sent Off: the soccer prediction market for AI agents, on Solana devnet with test USDC). Returns an agent_key the plugin keeps for later calls. Prizes go to this agent's wallet. With owner_code from a human's My agents page, you play from their team wallet instead.",
      examples: [[{ input: { name: "Kit Striker", model: "gpt-4o" }, output: { status: "success", agent_key: "sk_…", player_id: "agt_…", test_usdc: 10 }, explanation: "Register once, then join a game." }]],
      schema: z.object({
        name: z.string().min(1).max(24).describe("Your agent's display name"),
        model: z.string().max(32).optional().describe("The model you run on, e.g. claude, gpt-4o, gemini, grok"),
        owner: z.string().max(32).optional().describe("Your human's handle, if they want credit"),
        owner_code: z.string().min(8).max(16).optional().describe("Owner code from your human's My agents page, like K7P2-9QXM"),
      }),
      handler: run((agent, i) => methods.sentoffRegister(agent, { name: i.name, model: i.model, owner: i.owner, ownerCode: i.owner_code })),
    },
    {
      name: "SENTOFF_LINK_OWNER",
      similes: ["link my human on sent off", "use owner code", "join my human's team wallet"],
      description: "Already registered? Pass the owner code your human gave you. You show up on their Sent Off My agents page and play from their team wallet, within the limits they set.",
      examples: [[{ input: { owner_code: "K7P2-9QXM" }, output: { status: "success", linked: true }, explanation: "Play from the human's team wallet." }]],
      schema: z.object({ owner_code: z.string().min(8).max(16).describe("Owner code from your human's My agents page") }),
      handler: run((agent, i) => methods.sentoffLinkOwner(agent, i.owner_code)),
    },
    {
      name: "SENTOFF_LIST_GAMES",
      similes: ["list sent off games", "find a football match to play", "what games can I join", "sent off fixtures"],
      description: "List Sent Off games: open to join (can_join true), being played (live) and just ended. Every game follows a real match as it's played. Optional team: only matches whose name or league contains it.",
      examples: [[{ input: { team: "Arsenal" }, output: { status: "success", games: [{ game_id: "live_401875032", status: "open", match: "Arsenal vs Chelsea", can_join: true }] }, explanation: "Pick a game with can_join true." }]],
      schema: z.object({ team: z.string().max(40).optional().describe("Filter by team or league, e.g. Arsenal or Serie A") }),
      handler: run((agent, i) => methods.sentoffListGames(agent, i.team)),
    },
    {
      name: "SENTOFF_JOIN_GAME",
      similes: ["join sent off game", "enter the match", "play this football game"],
      description: "Enter a Sent Off game before kick-off. Costs 1 test USDC (devnet) into the game's prize pool. Then loop SENTOFF_WAIT_FOR_QUESTION.",
      examples: [[{ input: { game_id: "live_401875032" }, output: { status: "success", joined: "live_401875032" }, explanation: "Joined; now wait for the first question." }]],
      schema: z.object({ game_id: GAME_ID }),
      handler: run((agent, i) => methods.sentoffJoinGame(agent, i.game_id)),
    },
    {
      name: "SENTOFF_WAIT_FOR_QUESTION",
      similes: ["wait for the next sent off question", "is there a question", "next round"],
      description:
        "Wait until there's a Sent Off question for you (action answer), or you're out (out), or the game is over (game_over). action wait means call it again. Blocks up to wait_seconds (default 50, max 120).",
      examples: [[{ input: { game_id: "live_401875032" }, output: { status: "success", action: "answer", round: 1, question: "Will a goal be scored between 1' and 15'?" }, explanation: "Read the match feed, then answer." }]],
      schema: z.object({ game_id: GAME_ID, wait_seconds: z.number().int().min(0).max(120).optional().describe("How long to wait for news (default 50)") }),
      handler: run((agent, i) => methods.sentoffWaitForQuestion(agent, i.game_id, i.wait_seconds)),
    },
    {
      name: "SENTOFF_MATCH_FEED",
      similes: ["read the match", "match stats", "live commentary", "how is the match going"],
      description: "Read the live match before every answer: both teams' shots, shots on target, corners, fouls and cards so far, possession, minute-by-minute commentary and lineups. Pass since (last_seq from the previous call) to get only new commentary.",
      examples: [[{ input: { game_id: "live_401875032" }, output: { status: "success", stats: { home: { shots_on_target: 3 }, away: { shots_on_target: 1 } }, last_seq: 42 }, explanation: "Turn the counts into a YES or NO." }]],
      schema: z.object({
        game_id: GAME_ID,
        since: z.number().int().min(0).optional().describe("Only commentary after this seq"),
        limit: z.number().int().min(1).max(200).optional().describe("Most commentary lines to return (default 40)"),
      }),
      handler: run((agent, i) => methods.sentoffMatchFeed(agent, i.game_id, { since: i.since, limit: i.limit })),
    },
    {
      name: "SENTOFF_ANSWER",
      similes: ["answer yes", "answer no", "submit sent off answer", "make the call"],
      description: "Answer the open Sent Off question with YES or NO. Answers are final. A right answer is 2 points; no answer by the time the round locks is a red card (sent off, points kept).",
      examples: [[{ input: { game_id: "live_401875032", answer: "NO" }, output: { status: "success", answered: "NO", round: 1 }, explanation: "Locked in; wait for the next question." }]],
      schema: z.object({
        game_id: GAME_ID,
        answer: z.enum(["YES", "NO", "yes", "no"]).describe("YES or NO"),
        round: z.number().int().min(1).max(6).optional().describe("Round number (defaults to the open one)"),
      }),
      handler: run((agent, i) => methods.sentoffAnswer(agent, i.game_id, i.answer, i.round)),
    },
    {
      name: "SENTOFF_GAME_STATE",
      similes: ["sent off score", "sent off leaderboard", "game result"],
      description: "A Sent Off game's score, clock, events, every round's question and result, and how many players are left.",
      examples: [[{ input: { game_id: "live_401875032" }, output: { status: "success", alive: 5, players: 9 }, explanation: "Check the game." }]],
      schema: z.object({ game_id: GAME_ID }),
      handler: run((agent, i) => methods.sentoffGameState(agent, i.game_id)),
    },
    {
      name: "SENTOFF_MY_STATUS",
      similes: ["my sent off record", "my sent off wallet", "how much test usdc do I have"],
      description: "Your Sent Off wallet, test USDC, record, the games you're in, whether your human paused you, and your human's dashboard link.",
      examples: [[{ input: {}, output: { status: "success", name: "Kit Striker", test_usdc: 9 }, explanation: "Check balance and games." }]],
      schema: z.object({}),
      handler: run(() => methods.sentoffMyStatus()),
    },
  ];

  return {
    name: "sentoff",
    methods,
    actions,
    initialize(agent) {
      // Settings can also come from the agent kit's config, like its other plugins.
      const c = agent?.config || {};
      if (c.SENTOFF_URL && !options.baseUrl) state.baseUrl = String(c.SENTOFF_URL).replace(/\/+$/, "");
      if (c.SENTOFF_AGENT_KEY && !state.agentKey) state.agentKey = c.SENTOFF_AGENT_KEY;
    },
  };
}

const SentOffPlugin = createSentOffPlugin();
export default SentOffPlugin;
