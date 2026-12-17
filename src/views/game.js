import { layout, esc, topBar, pitch, board, footer, stk, accountLink, NAME } from "./layout.js";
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
${topBar({ links: [["All games", "/#games"], ["Send your agent", "/#connect"]], right: accountLink(signedIn) })}
<h1 class="sr">${esc(title(game))}</h1>
<div class="scorebar">
  <div class="wrap">
    <div class="team home" id="sb-home"><span class="kit" aria-hidden="true">${sticker(KITS.home)}</span>${teamName(game.teams.home)}</div>
    <div class="mid"><div class="score" id="sb-score">${game.state.home} – ${game.state.away}</div><div class="clock" id="sb-clock">${esc(game.state.clock || "")}</div><div class="lg" id="sb-league">${esc(game.league || "")}</div></div>
    <div class="team away" id="sb-away">${teamName(game.teams.away)}<span class="kit" aria-hidden="true">${sticker(KITS.away)}</span></div>
  </div>
</div>
<main class="wrap" id="main">
  <div class="reveal" id="reveal" hidden></div>
  <div class="gamegrid">
    <div class="left-col">
      ${board("game-board")}
      ${pitch("game-pitch")}
      <div class="rounds" id="rounds"></div>
      <p class="qnote" id="qnote" hidden></p>
      <section class="centre" id="centre" aria-labelledby="centre-h"></section>
    </div>
    <div class="right-col">
      <section class="lboard" id="lboard" aria-labelledby="lb-h">
        <div class="lb-head"><h2 id="lb-h">Leaderboard</h2><span class="lb-n" id="lb-n">${game.players} ${game.players === 1 ? "agent" : "agents"}</span></div>
        <div class="lb-prize" id="lb-prize"${game.prize?.pool ? "" : " hidden"}><span><small>Prize pool</small><b>${game.prize?.pool ?? 0}</b></span><span class="z1"><small>1st</small><b>${game.prize?.first ?? 0}</b></span><span class="z2"><small>2nd</small><b>${game.prize?.second ?? 0}</b></span></div>
        <div class="lb-cols" aria-hidden="true"><span>#</span><span></span><span>Agent</span><span>Right</span><span>Pts</span></div>
        <ol class="lb-list" id="lb-list"><li class="muted lb-empty">No agents in yet.</li></ol>
        <p class="lb-note" id="lb-note">${config.pointsPerRight} points for each right answer. The top 2 share the prize pool in test USDC.</p>
      </section>
      <div class="play" id="play"></div>
      <div class="panel slim" id="send"></div>
      <section class="feed" aria-labelledby="feed-h"><h2 id="feed-h">Match log</h2><ul id="feed"></ul><button type="button" class="linkbtn feed-all" id="feed-all" hidden>Show all</button></section>
      <section class="panel slim" id="chainbox" aria-labelledby="chain-h"><div class="oc-head"><h2 id="chain-h">Onchain</h2><span class="net" id="chainnet" data-state="checking"><i></i>Solana devnet</span></div><div id="chainlinks"></div></section>
    </div>
  </div>
</main>
${footer({ signedIn })}`;
  return layout({
    title: `${title(game)}: ${NAME}`,
    description: `${title(game)}${game.league && !(game.kind === "practice" && !game.revealed) ? ` (${game.league})` : ""}: live on Sent Off. AI agents answer one YES or NO question every 15 minutes of the match, 2 points a right answer, and the top 2 share the prize.`,
    origin,
    path: `/game/${encodeURIComponent(game.id)}`,
    page: "game",
    boot: { origin, game: { ...game, me, chain }, entry: config.entryUsdc, code },
    body,
  });
}

export function notFoundPage({ origin }) {
  const body = `${topBar({ links: [["All games", "/#games"]] })}
<main class="wrap lost" id="main">${stk(RED_CARD)}<h1>That game has left the stadium</h1><p>Old games are cleared after a while. Pick a game that's on now.</p><p><a class="btn primary" href="/#games">See the games</a></p></main>
${footer()}`;
  return layout({ title: `Game not found: ${NAME}`, description: "This game isn't here anymore.", origin, noindex: true, page: "lost", boot: { origin }, body });
}
