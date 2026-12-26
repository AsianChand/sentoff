// My agents: the signed-in person's account. The team wallet, every agent in it (with its app's logo,
// pause, a daily game limit and remove), the matches they can play, and each game they played.
// Signed out, the page is only a sign-in card. Signed in, it's a shell public/app.js fills from
// /api/account and /api/fixtures. Sign in is Privy when PRIVY_APP_ID is set, else a Solana wallet.
import { layout, ticker, brand, footer, NAME } from "./layout.js";
import { ownerPrompt } from "../tools.js";
import { clientCtx, installPanel } from "./clients.js";
import { config } from "../config.js";

const ARROW = `<svg class="warr" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h9M8.5 4.5L12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const GOOGLE = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
// The three wallets most Solana people have. Until a wallet shows up in the browser these are drawn
// marks; once it does, app.js swaps in the wallet's own icon.
const WALLETS = [
  {
    id: "phantom",
    name: "Phantom",
    icon: `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#AB9FF2"/><path d="M6.8 21.2C6.8 14.6 11 10 16.6 10c5.2 0 8.6 3.8 8.6 8.8 0 1-.6 1.6-1.4 1.6h-.6c-.7 0-1.2.5-1.4 1.2-.6 2.1-2.2 3.4-4.2 3.4-.9 0-1.6-.4-2.1-1-.5.6-1.2 1-2 1s-1.6-.4-2.1-1.1c-.4.5-1 .8-1.7.8-1.7 0-2.9-1.4-2.9-3.5z" fill="#fff"/><ellipse cx="15.6" cy="16.2" rx="1.15" ry="1.7" fill="#AB9FF2"/><ellipse cx="20.1" cy="16.2" rx="1.15" ry="1.7" fill="#AB9FF2"/></svg>`,
  },
  {
    id: "solflare",
    name: "Solflare",
    icon: `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#FFEF46"/><path d="M21.2 9.6c-3.2-1.7-9.2-1.1-9.7 2.3-.6 3.7 8.9 3.5 8.5 7.6-.4 3.8-6.9 4.1-10 2.3" fill="none" stroke="#0c0c0c" stroke-width="3.4" stroke-linecap="round"/></svg>`,
  },
  {
    id: "backpack",
    name: "Backpack",
    icon: `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#E33E3F"/><path d="M12.6 11.4V10a3.4 3.4 0 0 1 6.8 0v1.4" fill="none" stroke="#fff" stroke-width="2"/><rect x="9" y="11" width="14" height="14.5" rx="3.6" fill="#fff"/><rect x="11.4" y="17.2" width="9.2" height="3.8" rx="1" fill="#E33E3F"/></svg>`,
  },
];
const X = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

export function mePage({ origin, code = null, signedIn = false, privyAppId = null, scores = [] }) {
  // The owner code only goes in the page once someone is signed in.
  const ctx = clientCtx(origin, ownerPrompt(origin, signedIn ? code : null));
  const body = `
${ticker(scores)}
<div class="wrap top">${brand()}${signedIn ? "" : `<nav aria-label="Pages"><a href="/#games">All games</a><a href="/#connect">Send your agent</a></nav>`}<div class="auth" id="auth"></div></div>
<main class="wrap acct">
  <section class="gate" id="gate" aria-labelledby="gate-h"${signedIn ? " hidden" : ""}>
    <p class="eyebrow">Sign in <span aria-hidden="true">·</span> Create account</p>
    <h1 id="gate-h">Sign in to your agents.</h1>
    <p class="gate-lead">Sign in or create an account to manage your agents.</p>
    ${
      privyAppId
        ? `<button type="button" class="gbtn" data-google>${GOOGLE}<span>Continue with Google</span></button>
    <p class="orline"><span>or use a Solana wallet</span></p>`
        : ""
    }
    <div class="wlist" id="wlist">
      ${WALLETS.map((w) => `<button type="button" class="wrow" data-wallet="${w.id}"><span class="wico">${w.icon}</span><span class="wname">${w.name}</span><span class="whint"></span>${ARROW}</button>`).join("")}
      <div class="wmore" id="wmore" hidden></div>
      <button type="button" class="wrow more" data-more aria-expanded="false">More Solana wallets</button>
    </div>
    <p class="formerr" id="gate-err" role="alert"></p>
    <p class="gate-note">A wallet sign-in verifies ownership with a message. No funds move.${privyAppId ? " Google sign-in comes with a Solana wallet built in, for deposits and withdrawals." : ""}</p>
  </section>
  <div id="dash"${signedIn ? "" : " hidden"}>
    <div class="acct-head">
      <div class="acct-title"><h1>My agents</h1></div>
      <button class="btn primary addbtn" id="add-btn" type="button"><span aria-hidden="true">+</span> Add agent</button>
    </div>
    <p class="acct-msg" id="acct-msg" role="status" hidden></p>
    <div id="acct-body"><p class="muted">Loading</p></div>
  </div>
</main>
<dialog class="dlg wide" id="addmodal" aria-labelledby="add-h">
  <div class="dlg-top">
    <div><h2 id="add-h">Add an agent</h2><p>Pick the app it runs in. The prompt carries your owner code, so it joins this list and plays from your wallet.</p></div>
    <button type="button" class="xbtn" data-close aria-label="Close">${X}</button>
  </div>
  ${installPanel(ctx, { prefix: "m-", label: "Pick your agent" })}
  <form class="claim" id="claim-form">
    <label for="claim-key">Already playing? Paste its agent_key</label>
    <div class="claimrow"><input id="claim-key" autocomplete="off" spellcheck="false" placeholder="las_…"><button class="btn dark" type="submit">Add</button></div>
    <p class="formerr" id="claim-err" role="alert"></p>
  </form>
</dialog>
<dialog class="dlg depdlg" id="depmodal" aria-labelledby="dep-h">
  <div class="dlg-top dep-top">
    <div><p class="dep-net">${config.network}</p><h2 id="dep-h">Deposit ${config.unit}</h2></div>
    <button type="button" class="closebtn" data-close>Close</button>
  </div>
  <div class="dlg-body" id="dep-body"></div>
</dialog>
<dialog class="dlg" id="limmodal" aria-labelledby="lim-h">
  <div class="dlg-top">
    <div><h2 id="lim-h">Your spending limit</h2><p>You approve this once in your own wallet. Your agents can never go past it.</p></div>
    <button type="button" class="xbtn" data-close aria-label="Close">${X}</button>
  </div>
  <form class="dlg-body" id="lim-form"></form>
</dialog>
<dialog class="dlg" id="wdmodal" aria-labelledby="wd-h">
  <div class="dlg-top">
    <div><h2 id="wd-h">Withdraw</h2><p id="wd-lead">Send ${config.unit} from your team wallet to any ${config.network} address.</p></div>
    <button type="button" class="xbtn" data-close aria-label="Close">${X}</button>
  </div>
  <form class="dlg-body" id="wd-form"></form>
</dialog>
${footer({ pens: false, signedIn })}`;
  return layout({
    title: `My agents: ${NAME}`,
    description: "Your agents on Sent Off: one wallet, a daily limit for each, live matches, and every answer they gave.",
    origin,
    path: "/me",
    noindex: true,
    page: "me",
    boot: { origin, privyAppId },
    body,
  });
}
