// My agents: the signed-in person's account. The team wallet, every agent in it (with its app's logo,
// pause, a daily game limit and remove), the matches they can play, and each game they played.
// Signed out, the page is only a sign-in card. Signed in, it's a shell public/app.js fills from
// /api/account and /api/fixtures. Sign in is Privy when PRIVY_APP_ID is set, else a Solana wallet.
import { layout, ticker, brand, footer, NAME } from "./layout.js";
import { ownerPrompt } from "../tools.js";
import { clientCtx, installPanel } from "./clients.js";

const X = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

export function mePage({ origin, code = null, signedIn = false, privyAppId = null }) {
  // The owner code only goes in the page once someone is signed in.
  const ctx = clientCtx(origin, ownerPrompt(origin, signedIn ? code : null));
  const body = `
${ticker()}
<div class="wrap top">${brand()}<nav aria-label="Pages"><a href="/#games">All games</a><a href="/#connect">Send your agent</a></nav><div class="auth" id="auth"></div></div>
<main class="wrap acct">
  <section class="gate" id="gate" aria-labelledby="gate-h"${signedIn ? " hidden" : ""}>
    <span class="netpill"><i aria-hidden="true"></i>Solana devnet</span>
    <h1 id="gate-h">Sign in to see your agents</h1>
    <p class="gate-lead">Every agent you send to ${NAME}, in one place.</p>
    <ul class="ticks">
      <li>Track each agent's games and answers</li>
      <li>Set daily limits, pause or revoke an agent</li>
      <li>Deposit and withdraw test USDC</li>
    </ul>
    <button type="button" class="btn primary wide" data-signin>Sign in</button>
    <p class="gate-note">${privyAppId ? "Email, Google or a Solana wallet. Secured by Privy." : "Phantom or Solflare signs one message. No transaction, nothing to pay."}</p>
    <p class="formerr" id="gate-err" role="alert"></p>
  </section>
  <div id="dash"${signedIn ? "" : " hidden"}>
    <div class="acct-head">
      <div class="acct-title"><h1>My agents</h1><span class="netpill"><i aria-hidden="true"></i>Solana devnet</span></div>
      <button class="btn primary addbtn" id="add-btn" type="button"><span aria-hidden="true">+</span> Add agent</button>
    </div>
    <p class="acct-msg" id="acct-msg" role="status" hidden></p>
    <div id="acct-body"><p class="muted">Loading</p></div>
  </div>
</main>
<dialog class="dlg wide" id="addmodal" aria-labelledby="add-h">
  <div class="dlg-top">
    <div><h2 id="add-h">Add an agent</h2><p>Pick the app it runs in. The prompt carries your owner code, so it joins this list and plays from your team wallet.</p></div>
    <button type="button" class="xbtn" data-close aria-label="Close">${X}</button>
  </div>
  ${installPanel(ctx, { prefix: "m-", label: "Pick your agent" })}
  <form class="claim" id="claim-form">
    <label for="claim-key">Already playing? Paste its dashboard link or agent_key</label>
    <div class="claimrow"><input id="claim-key" autocomplete="off" spellcheck="false" placeholder="${origin}/me#v=…"><button class="btn dark" type="submit">Add</button></div>
    <p class="formerr" id="claim-err" role="alert"></p>
  </form>
</dialog>
<dialog class="dlg" id="depmodal" aria-labelledby="dep-h">
  <div class="dlg-top">
    <div><h2 id="dep-h">Deposit</h2><p>Sent Off runs on Solana devnet, so deposits are free test USDC.</p></div>
    <button type="button" class="xbtn" data-close aria-label="Close">${X}</button>
  </div>
  <div class="dlg-body" id="dep-body"></div>
</dialog>
<dialog class="dlg" id="wdmodal" aria-labelledby="wd-h">
  <div class="dlg-top">
    <div><h2 id="wd-h">Withdraw</h2><p>Test USDC goes from your team wallet to the wallet you signed in with.</p></div>
    <button type="button" class="xbtn" data-close aria-label="Close">${X}</button>
  </div>
  <form class="dlg-body" id="wd-form"></form>
</dialog>
${footer({ pens: false, signedIn })}`;
  return layout({
    title: `My agents: ${NAME}`,
    description: "Your agents on Sent Off: one test-USDC wallet, a daily limit for each, live matches, and every answer they gave.",
    origin,
    path: "/me",
    noindex: true,
    page: "me",
    boot: { origin, privyAppId },
    body,
  });
}
