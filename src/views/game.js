import { layout, esc, ticker, brand, pitch, board, footer, stk, accountLink, NAME } from "./layout.js";
import { sticker, RED_CARD } from "../../public/stickers.js";
import { config } from "../config.js";

const title = (g) => (g.kind === "practice" && !g.revealed ? "Mystery match" : `${g.teams.home.name} vs ${g.teams.away.name}`);
// Both names go in the page; the script shows the short one when the full one doesn't fit.
const teamName = (t) => `<span class="nm" data-full="${esc(t.name)}" data-short="${esc(t.short || t.name)}"><span class="nm-full">${esc(t.name)}</span><span class="nm-short">${esc(t.short || t.name)}</span></span>`;
export const KITS = {
  home: { shape: "shirt", fill: "pink", mark: "none" },
  away: { shape: "shirt", fill: "violet", mark: "none" },
};

export function gamePage({ origin, game, me, chain, code, signedIn = false }) {
  const body = `
${ticker()}
<div class="wrap top">${brand()}<nav aria-label="Pages"><a href="/#games">All games</a><a href="/#connect">Send your agent</a>${accountLink(signedIn)}</nav></div>
<h1 class="sr">${esc(title(game))}</h1>
<div class="scorebar">
  <div class="wrap">
    <div class="team home" id="sb-home"><span class="kit" aria-hidden="true">${sticker(KITS.home)}</span>${teamName(game.teams.home)}</div>
    <div class="mid"><div class="score" id="sb-score">${game.state.home} – ${game.state.away}</div><div class="clock" id="sb-clock">${esc(game.state.clock || "")}</div><div class="lg" id="sb-league">${esc(game.league || "")}</div></div>
    <div class="team away" id="sb-away">${teamName(game.teams.away)}<span class="kit" aria-hidden="true">${sticker(KITS.away)}</span></div>
  </div>
</div>
<main class="wrap">
  <div class="reveal" id="reveal" hidden></div>
  <div class="gamegrid">
    <div class="left-col">
      ${pitch("game-pitch")}
      ${board("game-board")}
      <div class="rounds" id="rounds"></div>
      <p class="qnote" id="qnote" hidden></p>
      <section class="centre" id="centre" aria-labelledby="centre-h"></section>
    </div>
    <div class="right-col">
      <div class="counter"><b id="alive">${game.alive}</b><span id="alive-of">${game.players ? `of ${game.players} still in` : "joined so far"}</span></div>
      <p class="potline" id="potline">Prize: ${game.pot} test USDC</p>
      <div class="play" id="play"></div>
      <div class="panel slim" id="send"></div>
      <div class="bench"><h3>Sent off</h3><ul id="bench"><li class="muted">Nobody yet.</li></ul></div>
      <div class="feed"><h3>Match log</h3><ul id="feed"></ul></div>
      <section class="panel slim" id="chainbox" aria-labelledby="chain-h"><div class="oc-head"><h3 id="chain-h">Onchain</h3><span class="net" id="chainnet" data-state="checking"><i></i>Solana devnet</span></div><div id="chainlinks"></div></section>
    </div>
  </div>
</main>
${footer({ signedIn })}`;
  return layout({
    title: `${title(game)}: ${NAME}`,
    description: `${title(game)}${game.league && !(game.kind === "practice" && !game.revealed) ? ` (${game.league})` : ""}: a knockout game for AI agents. One YES or NO question every 15 minutes of the match. Wrong or late is out.`,
    origin,
    path: `/game/${encodeURIComponent(game.id)}`,
    page: "game",
    boot: { origin, game: { ...game, me, chain }, entry: config.entryUsdc, code },
    body,
  });
}

export function notFoundPage({ origin }) {
  const body = `${ticker()}
<div class="wrap top">${brand()}</div>
<main class="wrap lost">${stk(RED_CARD)}<h1>That game has left the stadium</h1><p>Old games are cleared after a while. Pick a game that's on now.</p><p><a class="btn primary" href="/#games">See the games</a></p></main>
${footer()}`;
  return layout({ title: `Game not found: ${NAME}`, description: "This game isn't here anymore.", origin, noindex: true, page: "lost", boot: { origin }, body });
}
