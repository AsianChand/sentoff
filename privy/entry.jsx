// Google sign-in for My agents, through Privy, built into public/privy/ (npm run build in this folder).
// app.js loads it only for Continue with Google, or when Google sends the person back to /me.
// Privy logs them in with no Privy window of its own and makes them a Solana wallet. Privy's signed
// identity token names that wallet, and the server checks the token (signing a message is only the
// fallback). It's their built-in wallet: withdrawals go there.
// Phantom, Solflare and Backpack don't come through here; app.js signs in with them directly.
import { createRoot } from "react-dom/client";
import { useEffect, useRef } from "react";
import { PrivyProvider, usePrivy, useUser, useLoginWithOAuth, getIdentityToken } from "@privy-io/react-auth";
import { useWallets, useSignMessage, useSignTransaction, useCreateWallet } from "@privy-io/react-auth/solana";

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

// The same wallet's address, read straight off the logged-in user. It's there as soon as Privy has
// the user, long before the wallet itself loads (which can take 20 seconds or more, in Brave
// especially). The server only needs the address, in Privy's identity token, so this is enough.
function linkedAddress(user) {
  const list = user?.linkedAccounts || [];
  const sol = list.filter((a) => a?.type === "wallet" && a.chainType === "solana" && a.address);
  const own = sol.find((a) => /^privy/.test(a.walletClientType || "") || a.connectorType === "embedded") || sol[0];
  return own?.address || (user?.wallet?.chainType === "solana" ? user.wallet.address : null);
}

function Bridge() {
  const { ready: privyReady, authenticated, user, logout } = usePrivy();
  const { wallets } = useWallets();
  const { signMessage } = useSignMessage();
  const { signTransaction } = useSignTransaction();
  const { createWallet } = useCreateWallet();
  const { refreshUser } = useUser();
  const waiting = useRef(null);
  const failed = useRef(null);
  const now = useRef({});
  const fail = (message) => {
    // Keep it: Privy can report a failed Google return before anyone is waiting for the wallet.
    failed.current = message;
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
  now.current = { authenticated, user, wallets, logout, signMessage, signTransaction, createWallet, refreshUser, initOAuth };

  // The wallet object itself, for the signing fallback: wait a little for it to load.
  const loaded = async (address) => {
    for (let i = 0; i < 40; i++) {
      const w = now.current.wallets.find((x) => x.address === address);
      if (w) return w;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("Google sign in didn't finish. Try again.");
  };
  const asWallet = (address) => ({
    address,
    // Privy's signed identity token, which lists the wallet. The server checks it with Privy's keys.
    // A session from before identity tokens were on has none yet: refresh the user once to get one.
    idToken: async () => (await getIdentityToken()) || (await now.current.refreshUser().catch(() => null), await getIdentityToken()),
    // Fallback: the wallet signs the sign-in message. Never wait on it for more than 20 seconds.
    sign: (bytes) =>
      Promise.race([
        loaded(address).then((w) => now.current.signMessage({ message: bytes, wallet: w, options: { uiOptions: { showWalletUIs: false } } })).then((r) => r.signature),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Google sign in didn't finish. Try again.")), 20_000)),
      ]),
    // Something they approved on the page (their spending limit, or sending USDC): the wallet signs
    // it here in their browser. The page has already spelled out what it does.
    signTx: (bytes, chain) =>
      Promise.race([
        loaded(address).then((w) => now.current.signTransaction({ transaction: bytes, wallet: w, chain, options: { uiOptions: { showWalletUIs: false } } })).then((r) => r.signedTransaction),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Your Google wallet took too long. Try again.")), 45_000)),
      ]),
  });
  const addressOf = (s) => linkedAddress(s.user) || pick(s.wallets, s.user)?.address || null;

  // Privy makes the wallet at login. Only if it still hasn't shown up after a while, ask for one.
  const backup = (w) => {
    if (w.creating) return;
    w.creating = true;
    setTimeout(() => {
      if (waiting.current === w) now.current.createWallet().catch(() => fail("Your Solana wallet didn't get made. Try again."));
    }, 12_000);
  };

  // Hand over the wallet once Privy has a user and that user has a Solana wallet.
  useEffect(() => {
    const w = waiting.current;
    if (!w || !authenticated) return;
    const found = addressOf({ user, wallets });
    if (found) {
      waiting.current = null;
      clearTimeout(w.timer);
      w.resolve(asWallet(found));
    } else {
      backup(w);
    }
  }, [authenticated, wallets, user]);

  useEffect(() => {
    if (!privyReady) return;
    const wallet = () =>
      new Promise((resolve, reject) => {
        const s = now.current;
        if (!s.authenticated && failed.current) return reject(new Error(failed.current));
        const old = waiting.current;
        waiting.current = null;
        if (old) {
          clearTimeout(old.timer);
          old.reject(new Error("Sign in started again."));
        }
        const found = s.authenticated && addressOf(s);
        if (found) return resolve(asWallet(found));
        const w = { resolve, reject, timer: setTimeout(() => fail("Google sign in took too long. Try again."), 40_000) };
        waiting.current = w;
        if (s.authenticated) backup(w);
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
      // Still logged in to Privy from before, so Continue with Google won't leave the page.
      signedIn: () => !!now.current.authenticated,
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
        embeddedWallets: { solana: { createOnLogin: "all-users" }, ethereum: { createOnLogin: "off" } },
      }}
    >
      <Bridge />
    </PrivyProvider>,
  );
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(UNAVAILABLE)), 20_000));
  return Promise.race([ready, timeout]);
}
