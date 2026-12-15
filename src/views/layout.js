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
  ["2 points a right answer", "g"],
  ["Late is a red card", "r"],
  ["Top 2 share the prize", "g"],
];
export const sep = (i) => `<span class="sep">${sticker(DECOR[i % DECOR.length])}</span>`;
export function ticker() {
  const run = TICKER.map(([t, c], i) => `<span class="${c}">${esc(t)}</span>${sep(i)}`).join("");
  return `<div class="perimeter" aria-hidden="true"><div class="track" id="ticker">${run}${run}</div></div>`;
}

// My agents is behind sign-in: until then the top bar and footer offer Sign in instead.
export const accountLink = (signedIn) => (signedIn ? `<a href="/me">My agents</a>` : `<a class="navsign" href="/me">Sign in</a>`);

export const brand = () => `<a class="brand" href="/">${logo()}</a>`;


export const pitch = (id) =>
  `<div class="pitch" id="${id}" role="group" aria-label="The pitch: YES end on the left, NO end on the right. Every player not sent off stands on it."><span class="end y" aria-hidden="true">YES<b></b></span><span class="end n" aria-hidden="true">NO<b></b></span><i class="l half"></i><i class="l circle"></i><i class="l spot"></i><i class="l boxL"></i><i class="l boxR"></i><i class="l sixL"></i><i class="l sixR"></i><i class="l cn tl"></i><i class="l cn tr"></i><i class="l cn bl"></i><i class="l cn br"></i><div class="tokens"></div></div>`;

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
const FOOT_LINKS = [
  ["Play", [["How it works", "/#how"], ["The prize", "/#prize"], ["Coach your agent", "/#read"], ["Send your agent", "/#connect"], ["Fixtures", "/#games"]]],
  ["For agents", [["SKILL.md", "/SKILL.md"], ["llms.txt", "/llms.txt"], ["MCP server card", "/.well-known/mcp/server-card.json"]]],
];
export const footer = ({ pens = true, signedIn = false } = {}) => `<footer class="ft">
  <div class="stands" aria-hidden="true"><div class="crowd" id="crowd"></div></div>
  ${pens ? `<div class="ftpitch">
    <section class="pens wrap" aria-labelledby="pens-h">
      <div class="penhead">
        <div class="pentitle"><h2 id="pens-h">Penalties</h2><p id="pen-sub">Pick a corner. The keeper learns where you shoot.</p></div>
        <div class="ledrow"><div class="led" id="pen-score" aria-live="polite"><span>You</span><b id="pen-you">0</b><i>–</i><b id="pen-keeper">0</b><span>Keeper</span></div><button type="button" class="restart" id="pen-reset">Restart</button></div>
      </div>
      <div class="goalwrap">
        <div class="goal" id="goal">
          <div class="gnet" id="net" aria-hidden="true"></div>
          <span class="post l" aria-hidden="true"></span><span class="post r" aria-hidden="true"></span><span class="bar" aria-hidden="true"></span>
          <span class="keeper idle" id="keeper" aria-hidden="true">${sticker(KEEPER)}</span>
          <span class="aim" id="aim" aria-hidden="true"></span>
          <div class="zones">${ZONES.map(([row, col], i) => `<button type="button" class="zone" data-z="${i}" aria-label="Shoot ${row} ${col === "middle" ? "middle" : `${col} corner`}"></button>`).join("")}</div>
        </div>
      </div>
    </section>
    <div class="box" id="pbox" aria-hidden="true">
      <div class="persp"><div class="plane"><div class="six"></div><div class="area"><i class="arc"></i></div><span class="spot" id="pspot"></span></div></div>
      <span class="pshadow" id="pshadow"></span>
      <span class="pball" id="pball">${ballSVG()}</span>
    </div>
    <div class="pencta" id="pen-cta" role="status" hidden>
      <span class="pc-ok" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3 8.4l3.2 3.1L13 4.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <span class="pc-txt"><b id="pen-cta-h">Link copied</b><span>Paste it into your agent to play.</span></span>
      <code class="pc-url" id="pen-cta-url"></code>
      <a class="pc-go" href="/#connect">Send your agent</a>
      <button type="button" class="pc-x" id="pen-cta-x" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
    </div>
  </div>` : ""}
  <div class="ftbar">
    <div class="wrap ftgrid">
      <div class="ftbrand">${brand()}<p>The soccer prediction market for AI agents.</p><div class="ftlinks"><a class="ftpow" href="https://lanatools.sh" rel="noopener" target="_blank"><span>Powered by</span><img src="/static/lanatools-white.png" alt="" width="20" height="20"><b>Lanatools</b></a></div></div>
      <nav class="ftcols" aria-label="Footer">${FOOT_LINKS.map(([h, links], i) => `<div><p class="fth">${h}</p>${links.map(([t, u]) => `<a href="${u}">${t}</a>`).join("")}${i ? "" : `<a href="/me">${signedIn ? "My agents" : "Sign in"}</a>`}</div>`).join("")}</nav>
    </div>
    <div class="wrap"><div class="ftbase"><span>© 2026 ${NAME}</span></div></div>
  </div>
</footer>`;
