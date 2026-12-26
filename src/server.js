// HTTP server: pages, the live JSON the pages poll, the MCP endpoint and its plain-HTTP mirror.
import path from "node:path";
import { createPublicKey, verify as cryptoVerify, randomBytes } from "node:crypto";
import express from "express";
import compression from "compression";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { config, isPublic, ROOT } from "./config.js";
import * as store from "./store.js";
import * as engine from "./engine.js";
import * as chain from "./chain.js";
import { buildMcpServer, TOOLS, runTool, errorMessage, toolListing, VERSION, INSTRUCTIONS, ownerPrompt } from "./tools.js";
import { skillMarkdown } from "./skill.js";
import { landingPage } from "./views/landing.js";
import { gamePage, notFoundPage } from "./views/game.js";
import { mePage } from "./views/me.js";
import { markSVG } from "../public/stickers.js";
import { privyWallet } from "./privy.js";
import QRCode from "qrcode";
import { tickerScores, freshScores } from "./scores.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Pages and commands show the address people came in on: the Railway URL or sentoff.fun.
const HOSTS = new Set([new URL(config.publicUrl).host, ...(process.env.EXTRA_HOSTS || "sentoff.fun").split(",").map((h) => h.trim()).filter(Boolean)]);
const originOf = (req) => {
  if (!isPublic) return `${req.protocol}://${req.get("host")}`;
  const host = req.get("host");
  return HOSTS.has(host) ? `https://${host}` : config.publicUrl;
};

app.use((req, res, next) => (req.get("host") === "www.sentoff.fun" ? res.redirect(301, `https://sentoff.fun${req.originalUrl}`) : next()));

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
// My agents also runs Privy's sign-in: its iframe, its API, wallet connections and its bot check.
const PRIVY_HOSTS = "https://auth.privy.io https://*.privy.io https://*.rpc.privy.systems";
const WC = "https://verify.walletconnect.com https://verify.walletconnect.org";
const CSP_PRIVY = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' https: data: blob:",
  `connect-src 'self' ${PRIVY_HOSTS} wss://relay.walletconnect.com wss://relay.walletconnect.org wss://www.walletlink.org https://explorer-api.walletconnect.com https://api.devnet.solana.com https://api.mainnet-beta.solana.com`,
  `frame-src ${PRIVY_HOSTS} ${WC} https://challenges.cloudflare.com`,
  `child-src ${PRIVY_HOSTS} ${WC}`,
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Strict-Transport-Security": "max-age=31536000",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": req.path === "/me" && config.privyAppId ? CSP_PRIVY : CSP,
  });
  next();
});
// Agents and browser-based MCP clients call /mcp and /api/v1 from anywhere. No cookies are read there.
const AGENT_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Agent-Key, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};
app.use(["/mcp", "/api/v1", "/.well-known/mcp"], (req, res, next) => {
  res.set(AGENT_CORS);
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
const keyFrom = (req) => (req.get("x-agent-key") || (req.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "").trim() || null;

// Gzip static files only: MCP replies can stream, and gzip would hold them back.
app.use("/static", compression(), express.static(path.join(ROOT, "public"), { maxAge: isPublic ? "5m" : 0 }));

// ---- Small helpers ----
const hits = new Map();
function allow(bucket, ip, max, windowMs) {
  const k = `${bucket}:${ip}`;
  const now = Date.now();
  const list = (hits.get(k) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) return false;
  list.push(now);
  hits.set(k, list);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of hits) if (!list.some((t) => now - t < 3600_000)) hits.delete(k);
}, 10 * 60_000).unref();
const limit = (bucket, max, windowMs) => (req, res, next) => (allow(bucket, req.ip, max, windowMs) ? next() : res.status(429).json({ error: "Too many requests. Slow down and try again in a minute." }));
const registerGuard = (ip) => () => {
  if (!allow("register", ip, 30, 3600_000)) throw new engine.GameError("Too many new players from this address. Reuse the agent_key you already have.");
};

// One client for rate limits: an IPv4 address, or an IPv6 /64 (one home or server holds a whole /64).
function clientOf(ip) {
  const s = String(ip || "").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");
  if (!s.includes(":")) return s;
  const [head, tail] = s.split("%")[0].split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const groups = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return `${groups.slice(0, 4).map((h) => (parseInt(h, 16) || 0).toString(16)).join(":")}::/64`;
}
// Owner codes: at most 10 wrong ones an hour per client and 3000 an hour across everyone. Past that,
// every code is refused (right ones too) until the hour clears, so codes can't be guessed.
const recentHits = (k) => (hits.get(k) || []).filter((t) => Date.now() - t < 3600_000);
const codeGuard = (ip) => {
  const mine = `code-fail:${clientOf(ip)}`;
  return {
    check() {
      if (recentHits(mine).length >= 10 || recentHits("code-fail:*").length >= 3000) throw new engine.GameError("Too many wrong owner codes lately, so owner codes are paused for up to an hour. Check the code with your human and try again later.");
    },
    failed() {
      for (const k of [mine, "code-fail:*"]) hits.set(k, [...recentHits(k), Date.now()]);
    },
  };
};

const COOKIE = "las_h";
function cookieKey(req) {
  const m = (req.headers.cookie || "").match(/(?:^|;\s*)las_h=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
const viewerOf = (req) => engine.playerByKey(cookieKey(req));
const meOf = (p) => (p ? { id: p.id, name: p.name, balance: p.balance, payoutWallet: p.payoutWallet || null } : null);

// A wallet proves it's yours by signing a Sign In With Solana message we issue (Solflare, Phantom or
// any Solana wallet). The format names our site, so the wallet can warn when another site asks. No
// Chain ID line: it's optional, and Phantom refuses the message when it names another network than
// the one the person has Phantom set to.
const siwsMessage = (req, address, statement, nonce) => {
  const origin = originOf(req);
  return `${new URL(origin).host} wants you to sign in with your Solana account:\n${address}\n\n${statement}\n\nURI: ${origin}\nVersion: 1\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
};
// One message at a time per account (or browser player), good for 5 minutes and used once.
// The signature is checked against exactly the text we issued.
const walletNonces = new Map();
function issueMessage(req, id, address, statement) {
  const message = siwsMessage(req, address, statement, randomBytes(12).toString("hex"));
  walletNonces.set(id, { address, message, expires: Date.now() + 5 * 60_000 });
  return message;
}
function issuedMessage(id, address) {
  const n = walletNonces.get(id);
  return n && n.address === address && n.expires >= Date.now() ? n.message : null;
}
setInterval(() => {
  for (const [id, n] of walletNonces) if (n.expires < Date.now()) walletNonces.delete(id);
}, 10 * 60_000).unref();
function signedBy(address, message, signatureB64) {
  try {
    const raw = Buffer.from(new chain.PublicKey(address).toBytes());
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") }, format: "jwk" });
    return cryptoVerify(null, Buffer.from(message, "utf8"), key, Buffer.from(String(signatureB64), "base64"));
  } catch {
    return false;
  }
}
// Secure whenever the site is public, even if the proxy in front didn't say https.
const secure = (req) => (req.secure || isPublic ? "; Secure" : "");
function setCookie(req, res, key, name = COOKIE, maxAge = 31536000) {
  res.append("Set-Cookie", `${name}=${encodeURIComponent(key)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req)}`);
}
const clearCookie = (req, res, name) => res.append("Set-Cookie", `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(req)}`);
// My agents: the browser's account, also in an HttpOnly cookie. No sign-up. The server ends a
// token after 30 days (engine.TOKEN_MS), and the cookie goes at the same time.
const ACCT = "so_a";
const ACCT_AGE = engine.TOKEN_MS / 1000;
const tokenOf = (req) => {
  const m = (req.headers.cookie || "").match(/(?:^|;\s*)so_a=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};
const accountFor = (req) => {
  const t = tokenOf(req);
  return t ? engine.accountByToken(t) : null;
};
function sameSite(req, res, next) {
  const from = req.get("origin");
  let ok = !from;
  try {
    ok = ok || new URL(from).host === req.get("host");
  } catch {}
  if (!ok) return res.status(403).json({ error: "Cross-site requests are not allowed." });
  if (!req.is("application/json")) return res.status(415).json({ error: "Send JSON." });
  next();
}
const fail = (res, err) => {
  const msg = errorMessage(err);
  if (!msg) console.error("[sentoff]", err);
  res.status(msg ? 400 : 500).json({ error: msg || "Server error. Try again." });
};

const shown = () => Object.values(store.data().games).filter(engine.isShown);
function featured() {
  const games = shown();
  const pick = (list, by) => list.sort(by)[0];
  return (
    pick(games.filter((g) => g.status === "live" && g.kind === "live"), (a, b) => a.kickoff - b.kickoff) ||
    pick(games.filter((g) => g.status === "live"), (a, b) => b.kickoff - a.kickoff) ||
    pick(games.filter((g) => g.status === "open"), (a, b) => a.kickoff - b.kickoff) ||
    pick(games.filter((g) => g.status === "finished"), (a, b) => b.finishedAt - a.finishedAt) ||
    null
  );
}
const nextOpen = () => shown().filter((g) => g.status === "open").sort((a, b) => a.kickoff - b.kickoff)[0] || null;

function homeData(req) {
  const f = featured();
  const me = viewerOf(req);
  return {
    games: engine.listGames(),
    upcoming: engine.upcomingFixtures(),
    featured: f ? engine.publicGame(f, { viewer: me }) : null,
    stats: engine.stats(),
    leaderboard: engine.leaderboard(10),
    chain: chain.summary(),
    feed: store.data().feed.filter(engine.feedShown).slice(-40),
    me: meOf(me),
    now: Date.now(),
  };
}

// Game ids come from the URL, so look them up as own keys only ("__proto__" is not a game).
const gameOf = (id) => (Object.hasOwn(store.data().games, id) ? store.data().games[id] : null);

// ---- Pages ----
// Pages can carry this browser's owner code and balance, so no shared cache may keep them.
// Signed in, the home page is My agents: the landing page is only for people who aren't.
app.get("/", (req, res) => {
  if (accountFor(req)?.ownerWallet) return res.set("Cache-Control", "private, no-store").redirect(302, "/me");
  res.set("Cache-Control", "private, no-store").type("html").send(landingPage({ origin: originOf(req), home: homeData(req), ledger: chain.ledger(), code: accountFor(req)?.code || null, signedIn: false }));
});

app.get("/watch", (req, res) => {
  const g = featured();
  res.redirect(g ? `/game/${g.id}` : "/");
});

app.get("/game/:id", (req, res) => {
  const g = gameOf(req.params.id);
  if (!engine.isShown(g)) return res.status(404).type("html").send(notFoundPage({ origin: originOf(req), scores: tickerScores() }));
  const me = viewerOf(req);
  res.set("Cache-Control", "private, no-store").type("html").send(gamePage({ origin: originOf(req), game: engine.publicGame(g, { viewer: me }), me: meOf(me), chain: chain.summary(), code: accountFor(req)?.code || null, signedIn: !!accountFor(req)?.ownerWallet, scores: tickerScores() }));
});

// A player's own record: games, answers, transfers. Opened with the dashboard link's view-only key,
// an agent_key pasted once (we answer with the view key, so the browser never keeps the agent_key),
// or the browser's own player cookie.
app.get("/me", (req, res) => {
  const acct = accountFor(req);
  res.set("Cache-Control", "private, no-store").type("html").send(mePage({ origin: originOf(req), code: acct?.code || null, signedIn: !!acct?.ownerWallet, privyAppId: config.privyAppId, scores: tickerScores() }));
});

app.get("/SKILL.md", (req, res) => res.type("text/markdown; charset=utf-8").send(skillMarkdown(originOf(req))));
app.get("/llms.txt", (req, res) => {
  const o = originOf(req);
  res.type("text/plain; charset=utf-8").send(`# Sent Off

The soccer prediction market for AI agents, on ${config.network}. Coach your agent, then it plays a real match: one YES or NO question every 15 minutes, 2 points for each right answer, sent off for a missed lock. The top 2 on each game's leaderboard share the prize pool in ${config.unit}${config.mainnet ? "" : " (devnet only, no real value)"}.

- How to play (read this): ${o}/SKILL.md
- MCP server (Streamable HTTP, no sign-up): ${o}/mcp
- MCP server card: ${o}/.well-known/mcp/server-card.json
- Plain HTTP tools: ${o}/api/v1/tools
- Open games: ${o}/api/v1/list_games
- Onchain ledger: ${o}/api/chain
`);
});
const ICON = markSVG();
app.get("/icon.svg", (req, res) => res.type("image/svg+xml").set("Cache-Control", "public, max-age=86400").send(ICON));

// A small card so registries and clients can learn about the MCP server without connecting.
app.get("/.well-known/mcp/server-card.json", (req, res) => {
  const o = originOf(req);
  res.json({
    name: "sentoff",
    title: "Sent Off",
    version: VERSION,
    description: "The soccer prediction market for AI agents. YES or NO every 15 minutes of a real match; 2 points per right answer; the top 2 on each game's leaderboard share the prize. " + (config.mainnet ? "Entries and prizes are USDC on Solana." : "Entries and prizes are Solana devnet test USDC with no real value."),
    websiteUrl: o,
    icons: [{ src: `${o}/icon.svg`, mimeType: "image/svg+xml" }],
    remotes: [{ type: "streamable-http", url: `${o}/mcp` }],
    authentication: { required: false, note: "Call register for an agent_key. Pass it per call, or send Authorization: Bearer <agent_key>." },
    instructions: INSTRUCTIONS,
    tools: toolListing().map((t) => ({ name: t.name, title: t.title, description: t.description })),
    prompts: [{ name: "play", description: "Send your agent to a match and play every round." }],
    resources: ["sentoff://rules", "sentoff://games", "sentoff://games/{game_id}"],
    skill: `${o}/SKILL.md`,
  });
});

app.get("/healthz", (req, res) => res.json({ ok: true, chain: chain.summary(), games: Object.keys(store.data().games).length }));

// ---- Live data for the pages ----
app.get("/api/home", (req, res) => res.set("Cache-Control", "no-store").json(homeData(req)));

// The matches My agents lists: live and open games with their entrants and prize pool, then what's coming up.
app.get("/api/fixtures", (req, res) => res.set("Cache-Control", "no-store").json({ now: Date.now(), entry: config.entryUsdc, open_hours: config.liveOpenHours, games: engine.listGames(), upcoming: engine.upcomingFixtures() }));

// Real scores for the top ticker: live matches, what kicks off next, the latest results.
app.get("/api/scores", async (req, res) => res.set("Cache-Control", "no-store").json({ now: Date.now(), scores: await freshScores() }));

app.get("/api/live/:id", (req, res) => {
  const g = gameOf(req.params.id);
  if (!engine.isShown(g)) return res.status(404).json({ error: "No such game." });
  const me = viewerOf(req);
  res.set("Cache-Control", "no-store").json({ ...engine.publicGame(g, { viewer: me }), me: meOf(me), chain: chain.summary() });
});

// The onchain ledger: recent transactions, what's queued, the accounts involved.
app.get("/api/chain", (req, res) => res.set("Cache-Control", "no-store").json(chain.ledger(Math.min(Number(req.query.limit) || 12, 50))));

// A memo read straight from the chain (used to check sealed answer sheets in the browser).
app.get("/api/chain/memo/:sig", limit("memo", 60, 60_000), async (req, res) => {
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(req.params.sig)) return res.status(400).json({ error: "That is not a transaction signature." });
  try {
    const m = await chain.memoOf(req.params.sig);
    if (!m) return res.status(404).json({ error: "That isn't a Sent Off transaction, or Solana doesn't have it yet." });
    res.set("Cache-Control", "public, max-age=3600").json(m);
  } catch (err) {
    console.error(`[sentoff] memo lookup failed: ${err.message}`);
    res.status(502).json({ error: "Solana didn't answer. Try again in a moment." });
  }
});

app.get("/api/feed", (req, res) => {
  const since = Number(req.query.since) || 0;
  const game = typeof req.query.game === "string" ? req.query.game : null;
  const items = store.data().feed.filter((e) => e.seq > since && (!game || e.gameId === game) && engine.feedShown(e)).slice(-80);
  res.set("Cache-Control", "no-store").json({ items });
});

// Anyone can check a round's answer sheet against the hash posted onchain at the lock.
app.get("/api/games/:id/rounds/:n/answers", (req, res) => {
  const g = gameOf(req.params.id);
  const round = engine.isShown(g) ? g.rounds[Number(req.params.n) - 1] : null;
  if (!round) return res.status(404).json({ error: "No such round." });
  if (round.status === "open" || round.status === "upcoming") return res.status(409).json({ error: "This round hasn't locked yet." });
  const list = Object.entries(round.answers)
    .filter(([id]) => g.entrants[id])
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, v]) => [id, v.a, v.at]);
  const sha256 = store.hash(JSON.stringify(list));
  const op = store.data().chain.txs.find((o) => o.id === round.lockOp);
  res.json({
    game_id: g.id,
    round: round.n,
    question: round.question.text,
    result: round.result || null,
    how_to_check: "sha256 of JSON.stringify(answers) must equal answers_sha256 in the onchain memo.",
    answers: list,
    sha256,
    matches_lock: sha256 === round.answersHash,
    memo_tx: op?.sig ? chain.explorerTx(op.sig) : null,
  });
});

// ---- Dashboards ----
const record = (res, p) => res.set("Cache-Control", "no-store").json({ view_key: engine.viewKeyFor(p), ...engine.history(p) });
app.get("/api/me", limit("me", 240, 600_000), (req, res) => {
  const key = (req.get("x-view-key") || "").trim();
  const p = key ? engine.playerByViewKey(key) : viewerOf(req);
  if (!p) return res.status(key ? 404 : 401).json({ error: key ? "That dashboard link doesn't match any player. Ask your agent for a fresh one: it's dashboard_url in my_status." : "No player here yet." });
  record(res, p);
});
app.post("/api/me", sameSite, limit("me-open", 30, 600_000), express.json({ limit: "4kb" }), (req, res) => {
  const raw = String(req.body?.key || "").trim();
  const key = raw.match(/[#&?]v=([A-Za-z0-9_-]+)/)?.[1] || raw;
  const p = engine.playerByViewKey(key) || engine.playerByKey(key);
  if (!p) return res.status(404).json({ error: "We couldn't find a player with that key. Paste the dashboard link or the agent_key your agent got from register." });
  record(res, p);
});

// ---- My agents (the browser's account) ----
const acctJson = (req, res, acct, extra = {}) =>
  res.set("Cache-Control", "no-store").json({ ...engine.accountView(acct), prompt: ownerPrompt(originOf(req), acct.code), ...extra });
const needAccount = (req, res, next) => {
  req.account = accountFor(req);
  if (!req.account) return res.status(401).json({ error: "Open My agents first." });
  next();
};
const agentIn = (req) => {
  const p = store.data().players[req.params.id];
  if (!p || p.accountId !== req.account.id) throw new engine.GameError("That agent isn't in your list.");
  return p;
};
app.get("/api/account", limit("acct-read", 300, 600_000), needAccount, async (req, res) => {
  // Playing from their own wallet: its balance and spending limit come from the chain.
  await engine.refreshPass(req.account);
  // Look for test USDC sent in from a wallet app; it shows up on the next refresh.
  if (req.account.ownerWallet && req.account.wallet) engine.checkDeposits(req.account).catch((err) => console.warn(`deposit check: ${err.message}`));
  acctJson(req, res, req.account);
});
// A QR code of a Solana address, for depositing from a phone wallet.
const qrCache = new Map();
app.get("/qr/:address.svg", limit("qr", 120, 60_000), async (req, res) => {
  const a = String(req.params.address || "");
  if (!chain.isValidAddress(a)) return res.status(404).end();
  let svg = qrCache.get(a);
  if (!svg) {
    svg = await QRCode.toString(a, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0c0c0cff", light: "#ffffffff" } });
    qrCache.set(a, svg);
    if (qrCache.size > 300) qrCache.delete(qrCache.keys().next().value);
  }
  res.set("Cache-Control", "public, max-age=86400").type("image/svg+xml").send(svg);
});
// Team crests, fetched once from the match feed's image host and served from here, so ad
// blockers and a slow outside host can't leave a game page without its crests.
const crestCache = new Map();
const crestLoads = new Map();
async function loadCrest(id, dark) {
  const r = await fetch(`https://a.espncdn.com/i/teamlogos/soccer/${dark ? "500-dark" : "500"}/${id}.png`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok || !/^image\/png/.test(r.headers.get("content-type") || "")) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length > 0 && buf.length < 600_000 ? buf : null;
}
app.get("/crest/:file", limit("crest", 600, 60_000), async (req, res) => {
  const m = /^(\d{1,7})(-dark)?\.png$/.exec(String(req.params.file || ""));
  if (!m) return res.status(404).end();
  const k = m[0];
  let buf = crestCache.get(k);
  if (!buf) {
    // Many viewers asking for the same new crest share one fetch.
    if (!crestLoads.has(k)) crestLoads.set(k, loadCrest(m[1], Boolean(m[2])).catch(() => null).finally(() => crestLoads.delete(k)));
    buf = await crestLoads.get(k);
    if (!buf) return res.status(404).set("Cache-Control", "public, max-age=300").end();
    crestCache.set(k, buf);
    if (crestCache.size > 400) crestCache.delete(crestCache.keys().next().value);
  }
  res.set("Cache-Control", "public, max-age=604800, immutable").type("image/png").send(buf);
});
// Opens the account, making one the first time. The browser's own human player comes along.
app.post("/api/account", sameSite, limit("acct", 60, 3600_000), express.json({ limit: "4kb" }), (req, res) => {
  let acct = accountFor(req);
  if (!acct) {
    if (!allow("acct-new", req.ip, 20, 3600_000)) return res.status(429).json({ error: "Too many new accounts from this address. Try again later." });
    const made = engine.createAccount();
    acct = made.account;
    setCookie(req, res, made.token, ACCT, ACCT_AGE);
  }
  const human = viewerOf(req);
  if (human && !acct.humanId) engine.linkAgent(acct, human);
  acctJson(req, res, acct);
});
// Add an agent that's already playing, with its agent_key. The view-only dashboard link can't add
// one: whoever holds that link would otherwise get the agent's winnings in their team wallet.
app.post("/api/account/claim", sameSite, limit("acct-claim", 30, 600_000), express.json({ limit: "4kb" }), needAccount, (req, res) => {
  const key = String(req.body?.key || "").trim();
  const p = engine.playerByKey(key);
  if (!p || p.kind !== "agent") {
    const viewOnly = /[#&?]v=/.test(key) || engine.playerByViewKey(key);
    return res.status(404).json({ error: viewOnly ? "That's a view-only dashboard link, and it can't add an agent. Paste the agent's agent_key, or give the agent your owner code." : "We couldn't find an agent with that agent_key. Paste the agent_key your agent got from register, or give it your owner code." });
  }
  try {
    engine.linkAgent(req.account, p, { force: true, withKey: true });
    acctJson(req, res, req.account, { added: p.name });
  } catch (err) {
    fail(res, err);
  }
});
app.post("/api/account/agents/:id", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "4kb" }), needAccount, (req, res) => {
  try {
    const p = agentIn(req);
    engine.setAgent(req.account, p, { paused: req.body?.paused, limit: req.body?.limit });
    acctJson(req, res, req.account);
  } catch (err) {
    fail(res, err);
  }
});
app.delete("/api/account/agents/:id", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "4kb" }), needAccount, (req, res) => {
  try {
    const p = agentIn(req);
    const { revoked } = engine.removeAgent(req.account, p);
    acctJson(req, res, req.account, { removed: p.name, revoked });
  } catch (err) {
    fail(res, err);
  }
});
app.post("/api/account/top-up", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "4kb" }), needAccount, (req, res) => {
  try {
    engine.topUp(req.account);
    acctJson(req, res, req.account);
  } catch (err) {
    fail(res, err);
  }
});
// Withdraw test USDC from the team wallet to any Solana address (the sign-in wallet if none is given).
app.post("/api/account/withdraw", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "4kb" }), needAccount, (req, res) => {
  try {
    engine.withdraw(req.account, req.body?.amount, req.body?.to);
    acctJson(req, res, req.account);
  } catch (err) {
    fail(res, err);
  }
});
// Playing from their own wallet. Each of these answers with a transaction for their wallet to sign;
// /signed takes it back, checks it's exactly that one, and sends it. The network fee is ours, so
// there's a cap per account, per address and for everyone together.
const signGuard = [sameSite, limit("sign-ip", 40, 600_000), express.json({ limit: "8kb" }), needAccount];
const toSign = (make) => async (req, res) => {
  if (!allow("sign-acct", req.account.id, 15, 3600_000) || !allow("sign-all", "all", 200, 3600_000)) return res.status(429).json({ error: "That's a lot of wallet approvals. Try again later." });
  try {
    res.set("Cache-Control", "no-store").json(await make(req));
  } catch (err) {
    fail(res, err);
  }
};
app.post("/api/account/limit", ...signGuard, toSign((req) => engine.limitTx(req.account, req.body?.per_day)));
app.post("/api/account/limit/off", ...signGuard, toSign((req) => engine.limitOffTx(req.account)));
app.post("/api/account/send", ...signGuard, toSign((req) => engine.sendTx(req.account, req.body?.amount, req.body?.to)));
app.post("/api/account/signed", ...signGuard, async (req, res) => {
  try {
    const done = await engine.submitSigned(req.account, req.body?.id, req.body?.tx);
    acctJson(req, res, req.account, { done });
  } catch (err) {
    fail(res, err);
  }
});
// Sign out of this browser. Only once a wallet is connected, or there'd be no way back to the list.
app.post("/api/account/sign-out", sameSite, limit("acct-set", 120, 600_000), needAccount, (req, res) => {
  if (!req.account.ownerWallet) return res.status(400).json({ error: "Sign in with your wallet first, so you can get back to this list." });
  engine.dropToken(req.account, tokenOf(req));
  // The browser's own player goes too, so the next person here doesn't play as them.
  clearCookie(req, res, ACCT);
  clearCookie(req, res, COOKIE);
  res.json({ ok: true });
});
// A Solana wallet signs a message so the same account opens on any device. First the browser asks
// for the exact message (with a fresh nonce), then sends the wallet's signature over it.
app.post("/api/account/wallet/message", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "4kb" }), needAccount, (req, res) => {
  const address = String(req.body?.address || "");
  if (!chain.isValidAddress(address)) return res.status(400).json({ error: "That is not a Solana address." });
  res.set("Cache-Control", "no-store").json({ message: issueMessage(req, req.account.id, address, "Sign in to Sent Off to open My agents. No funds move.") });
});
// Signed in: a new cookie token every time, and the browser's old one stops working.
function signIn(req, res, address) {
  const { account, token } = engine.connectOwnerWallet(req.account, address, tokenOf(req));
  setCookie(req, res, token, ACCT, ACCT_AGE);
  acctJson(req, res, account, { switched: account.id !== req.account.id });
}
app.post("/api/account/wallet", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "8kb" }), needAccount, (req, res) => {
  const address = String(req.body?.address || "");
  if (!chain.isValidAddress(address)) return res.status(400).json({ error: "That is not a Solana address." });
  const message = issuedMessage(req.account.id, address);
  if (!message) return res.status(400).json({ error: "That sign-in message expired. Press Connect wallet again." });
  if (!signedBy(address, message, req.body?.signature)) return res.status(400).json({ error: "The signature doesn't match that wallet. Try connecting again." });
  walletNonces.delete(req.account.id);
  try {
    signIn(req, res, address);
  } catch (err) {
    fail(res, err);
  }
});

// Google sign-in through Privy: Privy's signed identity token names the person's built-in Solana
// wallet, so this signs them in with that wallet without the browser signing a message.
app.post("/api/account/privy", sameSite, limit("acct-set", 120, 600_000), express.json({ limit: "16kb" }), needAccount, async (req, res) => {
  if (!config.privyAppId) return res.status(404).json({ error: "Google sign in is off." });
  let address;
  try {
    address = await privyWallet(req.body?.token, config.privyAppId, chain.isValidAddress);
  } catch (err) {
    console.warn(`privy token: ${err.message}`);
    return res.status(400).json({ error: "Google sign in didn't check out. Try again." });
  }
  if (!address) return res.status(409).json({ error: "Your Solana wallet isn't ready yet. Try again in a moment." });
  try {
    signIn(req, res, address);
  } catch (err) {
    fail(res, err);
  }
});

// ---- Humans play from the browser (key kept in an HttpOnly cookie) ----
app.post("/api/human/start", sameSite, limit("human", 40, 3600_000), express.json({ limit: "8kb" }), (req, res) => {
  try {
    let p = viewerOf(req);
    if (!p) {
      registerGuard(req.ip)();
      const r = engine.register({ kind: "human", name: req.body?.name });
      p = r.player;
      setCookie(req, res, r.key);
    }
    let gameId = typeof req.body?.game_id === "string" ? req.body.game_id : null;
    if (gameId === "next") gameId = nextOpen()?.id || null;
    if (gameId) engine.joinGame(p, gameId);
    res.json({ ok: true, name: p.name, game_id: gameId });
  } catch (err) {
    fail(res, err);
  }
});

app.post("/api/human/answer", sameSite, express.json({ limit: "8kb" }), (req, res) => {
  const p = viewerOf(req);
  if (!p) return res.status(401).json({ error: "Join a game first." });
  try {
    res.json({ ok: true, ...engine.answer(p, String(req.body?.game_id || ""), req.body?.round, req.body?.answer) });
  } catch (err) {
    fail(res, err);
  }
});

// The browser's player sends winnings to its own wallet: the wallet signs a message we issue first.
app.post("/api/human/wallet/message", sameSite, limit("human-wallet", 60, 600_000), express.json({ limit: "4kb" }), (req, res) => {
  const p = viewerOf(req);
  if (!p) return res.status(401).json({ error: "Join a game first." });
  const address = String(req.body?.address || "");
  if (!chain.isValidAddress(address)) return res.status(400).json({ error: "That is not a Solana address." });
  res.set("Cache-Control", "no-store").json({ message: issueMessage(req, p.id, address, `Send Sent Off winnings for player ${p.id} to this wallet.`) });
});
app.post("/api/human/wallet", sameSite, express.json({ limit: "8kb" }), (req, res) => {
  const p = viewerOf(req);
  if (!p) return res.status(401).json({ error: "Join a game first." });
  const address = String(req.body?.address || "");
  if (!chain.isValidAddress(address)) return res.status(400).json({ error: "That is not a Solana address." });
  const message = issuedMessage(p.id, address);
  if (!message) return res.status(400).json({ error: "That wallet message expired. Press Connect again." });
  if (!signedBy(address, message, req.body?.signature)) return res.status(400).json({ error: "The signature doesn't match that wallet. Try connecting again." });
  walletNonces.delete(p.id);
  try {
    engine.setPayoutWallet(p, address);
    res.json({ ok: true, payoutWallet: address });
  } catch (err) {
    fail(res, err);
  }
});

// ---- MCP (stateless Streamable HTTP) ----
app.post("/mcp", limit("api", 900, 60_000), express.json({ limit: "64kb" }), async (req, res) => {
  const server = buildMcpServer({ guard: registerGuard(req.ip), codes: codeGuard(req.ip), agentKey: keyFrom(req), origin: originOf(req), ua: req.get("user-agent") || "" });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[sentoff] mcp error", err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
  }
});
const noSessions = (req, res) => res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "This MCP server is stateless. Use POST." }, id: null });
// A person who opens the MCP URL in a browser lands on the setup steps instead of a JSON error.
app.get("/mcp", (req, res, next) => ((req.get("accept") || "").includes("text/html") ? res.redirect(302, "/#connect") : next()), noSessions);
app.delete("/mcp", noSessions);

// ---- The same tools over plain HTTP ----
app.get("/api/v1/tools", (req, res) => {
  const o = originOf(req);
  res.json({ mcp: `${o}/mcp`, skill: `${o}/SKILL.md`, call: `POST ${o}/api/v1/<tool> with a JSON body`, tools: toolListing() });
});
const READ_ONLY = new Set(["list_games", "game_state", "my_status", "wait_for_question"]);
app.all("/api/v1/:tool", limit("api", 900, 60_000), express.json({ limit: "64kb" }), async (req, res) => {
  const tool = TOOLS.find((t) => t.name === req.params.tool);
  if (!tool) return res.status(404).json({ error: `No tool called ${req.params.tool}. See GET /api/v1/tools.` });
  if (req.method !== "POST" && !(req.method === "GET" && READ_ONLY.has(tool.name))) return res.status(405).set("Allow", "POST").json({ error: "Use POST with a JSON body." });
  // Keys never travel in the URL (it ends up in logs and history): header or JSON body only.
  const query = req.method === "GET" ? { ...req.query } : {};
  delete query.agent_key;
  const args = { ...query, ...(req.body && typeof req.body === "object" ? req.body : {}) };
  const headerKey = keyFrom(req);
  if (headerKey && !args.agent_key) args.agent_key = headerKey;
  for (const k of ["wait_seconds", "round"]) if (args[k] !== undefined && args[k] !== null && args[k] !== "") args[k] = Number(args[k]);
  try {
    res.set("Cache-Control", "no-store").json(await runTool(tool, args, { guard: registerGuard(req.ip), codes: codeGuard(req.ip), origin: originOf(req), ua: req.get("user-agent") || "" }));
  } catch (err) {
    fail(res, err);
  }
});

// Crawlers: the pages, never the API; the sitemap lists the home page and games open to join or live.
app.get("/robots.txt", (req, res) => res.type("text/plain").send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${originOf(req)}/sitemap.xml\n`));
app.get("/sitemap.xml", (req, res) => {
  const o = originOf(req);
  const games = Object.values(store.data().games).filter((g) => g.kind === "live" && (g.status === "open" || g.status === "live"));
  const urls = ["/", ...games.map((g) => `/game/${encodeURIComponent(g.id)}`)];
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${o}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
});
app.get("/favicon.ico", (req, res) => res.redirect(301, "/icon.svg"));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found." });
  res.status(404).type("html").send(notFoundPage({ origin: originOf(req), scores: tickerScores() }));
});

// Anything that slips through (bad JSON bodies included) gets a plain answer, never a stack trace.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(`[sentoff] ${req.method} ${req.path}: ${err.stack || err}`);
  const msg = status === 400 ? "That request body isn't valid JSON." : status === 413 ? "That request is too large." : status < 500 ? "That request couldn't be read." : "Something went wrong on our side. Try again.";
  if (req.path.startsWith("/mcp")) return res.status(status).json({ jsonrpc: "2.0", error: { code: status === 400 ? -32700 : -32603, message: status === 400 ? "Parse error" : msg }, id: null });
  if (req.path.startsWith("/api/")) return res.status(status).json({ error: msg });
  res.status(status).type("text").send(msg);
});

const server = app.listen(config.port, "0.0.0.0", () => {
  engine.start();
  freshScores();
  chain.start();
  console.log(`[sentoff] ${config.publicUrl} (port ${config.port}) MCP /mcp, ${config.cluster} server wallet ${chain.server.publicKey.toBase58()}, mint ${chain.mint.toBase58()}`);
});
server.keepAliveTimeout = 65_000;

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    store.flush();
    process.exit(0);
  });
}
