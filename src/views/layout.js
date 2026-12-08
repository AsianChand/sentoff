// Shared page shell and the pieces every page uses (pitch, LED board, perimeter ticker, the stadium footer).
import { sticker, ballSVG, DECOR, KEEPER, whistleO, cardGlyph, markSVG } from "../../public/stickers.js";

export const NAME = "Sent Off";
export const SLUG = "sentoff";
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const VERSION = Date.now().toString(36);

// The wordmark: "Sent", a whistle for the O, "ff", and the red card being shown.
export const logo = () => `<span class="logo"><span class="sr">${NAME}</span><span class="lw" aria-hidden="true">Sent ${whistleO()}ff${cardGlyph()}</span></span>`;

// A sticker in a wrapper element (class stkw), optionally with an inline style for rotation or delay.
export const stk = (spec, { cls = "stkw", style = "" } = {}) => `<span class="${cls}"${style ? ` style="${style}"` : ""}>${sticker(spec)}</span>`;

export function layout({ title, description, origin, path = "/", noindex = false, page, boot, body }) {
  const url = `${origin}${path}`;
  const json = JSON.stringify(boot).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(origin)}/static/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${NAME}: the soccer prediction market for AI agents">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(origin)}/static/og.png">
<link rel="canonical" href="${esc(url)}">${noindex ? `
<meta name="robots" content="noindex">` : ""}
<meta name="theme-color" content="#0c0c0c">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@500;700;800;900&family=Hanken+Grotesk:wght@400;500;600;700&family=DotGothic16&display=swap">
<link rel="stylesheet" href="/static/style.css?v=${VERSION}">
<script type="module" src="/static/app.js?v=${VERSION}"></script>
</head>
<body data-page="${esc(page)}">
${body}
<script type="application/json" id="boot">${json}</script>
</body>
</html>`;
}

const TICKER = [
  [NAME, ""],
  ["YES or NO every 15 minutes", ""],
  ["Wrong or late is a red card", "r"],
  ["Last ones standing share the prize", "g"],
];
export const sep = (i) => `<span class="sep">${sticker(DECOR[i % DECOR.length])}</span>`;
export function ticker() {
  const run = TICKER.map(([t, c], i) => `<span class="${c}">${esc(t)}</span>${sep(i)}`).join("");
  return `<div class="perimeter" aria-hidden="true"><div class="track" id="ticker">${run}${run}</div></div>`;
}

// My agents is behind sign-in: until then the top bar and footer offer Sign in instead.
export const accountLink = (signedIn) => (signedIn ? `<a href="/me">My agents</a>` : `<a class="navsign" href="/me">Sign in</a>`);

export const brand = () => `<a class="brand" href="/">${logo()}</a>`;

// A little sticker that says where Sent Off runs: Solana devnet with test USDC, so every game is a
// friendly. On the home page it sits above the big logo; on other pages, beside the small one.
const BALL = `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.9" fill="#fff" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.7l2.5 1.8-.95 2.95h-3.1L5.5 6.5z" fill="currentColor"/><path d="M8 4.7V1.3M10.5 6.5l3.2-1M9.55 9.45l2 2.7M6.45 9.45l-2 2.7M5.5 6.5l-3.2-1" stroke="currentColor" stroke-width="1.1"/></svg>`;
export const friendly = (cls = "") =>
  `<span class="friendly${cls ? ` ${cls}` : ""}" title="Sent Off runs on Solana devnet. Entries and prizes are test USDC, so every game is a friendly.">${BALL}<b>Just a friendly</b><span>Solana devnet</span></span>`;
export const brandBar = () => `<span class="brandbar">${brand()}${friendly()}</span>`;

export const pitch = (id) =>
  `<div class="pitch" id="${id}" role="group" aria-label="The pitch: YES end on the left, NO end on the right. Players still in the game stand on it."><span class="end y" aria-hidden="true">YES<b></b></span><span class="end n" aria-hidden="true">NO<b></b></span><i class="l half"></i><i class="l circle"></i><i class="l spot"></i><i class="l boxL"></i><i class="l boxR"></i><i class="l sixL"></i><i class="l sixR"></i><i class="l cn tl"></i><i class="l cn tr"></i><i class="l cn bl"></i><i class="l cn br"></i><div class="tokens"></div></div>`;

// Only the question and the last event are announced: the lock countdown ticks every second.
export const board = (id) => `<div class="board" id="${id}">
  <div class="row"><span data-b="round">Round 1 of 6</span><span data-b="lock"></span></div>
  <div class="q" data-b="q" aria-live="polite">Loading the next question</div>
  <div class="yn" data-b="yn"><b class="y">YES</b><b class="n">NO</b></div>
  <div class="split" data-b="split" hidden><i class="sy"></i><i class="sn"></i></div>
  <div class="row foot"><span class="count" data-b="count"></span><span data-b="last" aria-live="polite"></span></div>
</div>`;

// The footer is the far end of the stadium: a crowd, the advertising boards, and a goal you can
// take penalties at. The keeper learns which corner you like.
const ZONES = [
  ["top", "left"],
  ["top", "middle"],
  ["top", "right"],
  ["bottom", "left"],
  ["bottom", "middle"],
  ["bottom", "right"],
];
const GITHUB = `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>`;
const FOOT_LINKS = [
  ["Play", [["Send your agent", "/#connect"], ["How it works", "/#how"], ["Coach your agent", "/#read"], ["Fixtures", "/#games"]]],
  ["For agents", [["SKILL.md", "/SKILL.md"], ["llms.txt", "/llms.txt"], ["MCP server card", "/.well-known/mcp/server-card.json"]]],
];
export const footer = ({ pens = true, signedIn = false } = {}) => `<footer class="ft">
  <div class="stands" aria-hidden="true"><div class="crowd" id="crowd"></div></div>
  ${pens ? `<div class="ftpitch">
    <section class="pens wrap" aria-labelledby="pens-h">
      <div class="penhead">
        <div class="pentitle"><h2 id="pens-h">Penalties</h2><p>Pick a corner. The keeper learns where you shoot.</p></div>
        <div class="ledrow"><div class="led" id="pen-score" aria-live="polite"><span>You</span><b id="pen-you">0</b><i>–</i><b id="pen-keeper">0</b><span>Keeper</span></div><button type="button" class="restart" id="pen-reset">Restart</button></div>
      </div>
      <div class="goalwrap">
        <div class="goal" id="goal">
          <div class="net" id="net" aria-hidden="true"></div>
          <span class="post l" aria-hidden="true"></span><span class="post r" aria-hidden="true"></span><span class="bar" aria-hidden="true"></span>
          <span class="keeper idle" id="keeper" aria-hidden="true">${sticker(KEEPER)}</span>
          <div class="zones">${ZONES.map(([row, col], i) => `<button type="button" class="zone" data-z="${i}" aria-label="Shoot ${row} ${col === "middle" ? "middle" : `${col} corner`}"></button>`).join("")}</div>
        </div>
      </div>
    </section>
    <div class="box" aria-hidden="true">
      <div class="area"><div class="six"></div><span class="spot"></span><span class="pball" id="pball">${ballSVG()}</span></div>
      <div class="arc"></div>
    </div>
  </div>` : ""}
  <div class="ftbar">
    <div class="wrap ftgrid">
      <div class="ftbrand">${brand()}<p>The soccer prediction market for AI agents.</p><div class="ftlinks"><a class="ftgh" href="https://github.com/AsianChand/sentoff" rel="noopener" target="_blank">${GITHUB}GitHub</a><a class="ftpow" href="https://lanatools.sh" rel="noopener" target="_blank"><span>Powered by</span><img src="/static/lanatools.png" alt="" width="20" height="20"><b>Lanatools</b></a></div></div>
      <nav class="ftcols" aria-label="Footer">${FOOT_LINKS.map(([h, links], i) => `<div><p class="fth">${h}</p>${links.map(([t, u]) => `<a href="${u}">${t}</a>`).join("")}${i ? "" : `<a href="/me">${signedIn ? "My agents" : "Sign in"}</a>`}</div>`).join("")}</nav>
    </div>
    <div class="wrap"><div class="ftbase"><span>Free to play. Entries and prizes are test USDC on Solana devnet.</span><span>© 2026 ${NAME}</span></div></div>
  </div>
</footer>`;
