// Google sign-in for My agents, through Privy, built into public/privy/ (npm run build in this folder).
// app.js loads it only for Continue with Google, or when Google sends the person back to /me.
// Privy logs them in with no Privy window of its own, makes them a Solana wallet, and that wallet
// signs the server's one-time sign-in message. It's their built-in wallet: withdrawals go there.
// Phantom, Solflare and Backpack don't come through here; app.js signs in with them directly.
import { createRoot } from "react-dom/client";
import { useEffect, useRef } from "react";
import { PrivyProvider, usePrivy, useLoginWithOAuth } from "@privy-io/react-auth";
import { useWallets, useSignMessage, useCreateWallet } from "@privy-io/react-auth/solana";

const UNAVAILABLE = "Google sign in isn't available right now. Try a wallet, or try again in a minute.";
let started = null;
let markReady;
let markFail;
const ready = new Promise((resolve, reject) => {
  markReady = resolve;
  markFail = reject;
});

// The Solana wallet Privy made for this person.
function pick(wallets, user) {
  const own = user?.wallet?.chainType === "solana" ? user.wallet.address : null;
  return wallets.find((w) => w.address === own) || wallets.find((w) => /privy/i.test(w.standardWallet?.name || "")) || wallets[0] || null;
}

function Bridge() {
  const { ready: privyReady, authenticated, user, logout } = usePrivy();
  const { wallets } = useWallets();
  const { signMessage } = useSignMessage();
  const { createWallet } = useCreateWallet();
  const waiting = useRef(null);
  const now = useRef({});
  const fail = (message) => {
    const w = waiting.current;
    waiting.current = null;
    if (w) {
      clearTimeout(w.timer);
      w.reject(new Error(message));
    }
  };
  // Back from Google: Privy finishes the login on its own and reports errors here.
  const { initOAuth } = useLoginWithOAuth({
    onError: (err) => fail(err === "exited_auth_flow" ? "Google sign in was closed." : "Google sign in didn't finish. Try again."),
  });
  now.current = { authenticated, user, wallets, logout, signMessage, createWallet, initOAuth };

  const asWallet = (w) => ({
    address: w.address,
    // A sign-in message, not a transaction, so the built-in wallet signs it without a window.
    sign: async (bytes) => (await now.current.signMessage({ message: bytes, wallet: w, options: { uiOptions: { showWalletUIs: false } } })).signature,
  });

  // Hand over the wallet once Privy has a user and that user has a Solana wallet.
  useEffect(() => {
    const w = waiting.current;
    if (!w || !authenticated) return;
    const found = pick(wallets, user);
    if (found) {
      waiting.current = null;
      clearTimeout(w.timer);
      w.resolve(asWallet(found));
    } else if (!w.creating) {
      // Privy makes the wallet at login; if it hasn't shown up after a moment, ask for one.
      w.creating = true;
      setTimeout(() => createWallet().catch(() => fail("Your Solana wallet didn't get made. Try again.")), 2500);
    }
  }, [authenticated, wallets, user]);

  useEffect(() => {
    if (!privyReady) return;
    const wallet = () =>
      new Promise((resolve, reject) => {
        fail("Sign in started again.");
        const s = now.current;
        const found = s.authenticated && pick(s.wallets, s.user);
        if (found) return resolve(asWallet(found));
        waiting.current = { resolve, reject, timer: setTimeout(() => fail("Google sign in took too long. Try again."), 45_000) };
      });
    markReady({
      // Still logged in to Privy: use that wallet. Otherwise this leaves for Google and comes back to /me.
      google: async () => {
        if (now.current.authenticated) return wallet();
        await now.current.initOAuth({ provider: "google" });
        return null;
      },
      // After Google sends the person back.
      wallet,
      logout: () => now.current.logout(),
    });
  }, [privyReady]);
  return null;
}

// Mounts Privy once; every call gets the same sign-in (or the same failure, until the page reloads).
export function start({ appId }) {
  return (started ||= mount(appId));
}

function mount(appId) {
  const el = document.createElement("div");
  el.id = "privy-root";
  document.body.appendChild(el);
  // A bad app ID or a Privy outage throws while rendering: fail the sign-in now, not after the timeout.
  createRoot(el, { onUncaughtError: () => markFail(new Error(UNAVAILABLE)) }).render(
    <PrivyProvider
      appId={appId}
      config={{
        appearance: { theme: "#0c0c0c", accentColor: "#dff046", walletChainType: "solana-only" },
        embeddedWallets: { solana: { createOnLogin: "users-without-wallets" }, ethereum: { createOnLogin: "off" } },
      }}
    >
      <Bridge />
    </PrivyProvider>,
  );
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(UNAVAILABLE)), 20_000));
  return Promise.race([ready, timeout]);
}
