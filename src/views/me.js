// My agents: the browser's account. The team wallet, every agent in it (with its app's logo),
// pause, a daily game limit and remove, and each match it played. app.js fills it in.
import { layout, ticker, brand, footer, NAME } from "./layout.js";

export function mePage({ origin }) {
  const body = `
${ticker()}
<div class="wrap top">${brand()}<nav aria-label="Pages"><a href="/#games">All games</a><a href="/#connect">Send your agent</a></nav></div>
<main class="wrap acct">
  <div class="acct-head"><h1>My agents</h1><button class="btn primary" id="add-btn" type="button" hidden>Add agent</button></div>
  <p class="acct-msg" id="acct-msg" role="status" hidden></p>
  <div id="acct-body"><p class="muted">Loading</p></div>
</main>
${footer({ pens: false })}`;
  return layout({
    title: `My agents: ${NAME}`,
    description: "Your agents on Sent Off: one test-USDC wallet, a daily limit for each, pause or remove, and every answer they gave.",
    origin,
    path: "/me",
    noindex: true,
    page: "me",
    boot: { origin },
    body,
  });
}
