// The Privy sign-in for My agents, built into public/privy/ (npm run build in this folder).
// app.js loads it only when someone presses Sign in. Privy logs them in (email, Google or a Solana
// wallet, whatever the Privy dashboard allows), makes a Solana wallet for anyone without one, and
// that wallet signs the server's one-time sign-in message. Withdrawals go to the same wallet.
import { createRoot } from "react-dom/client";
import { useEffect, useRef } from "react";
import { PrivyProvider, usePrivy, useLogin } from "@privy-io/react-auth";
import { useWallets, useSignMessage, useCreateWallet, toSolanaWalletConnectors } from "@privy-io/react-auth/solana";

const UNAVAILABLE = "Sign in isn't available right now. Try again in a minute.";
let started = null;
let markReady;
let markFail;
const ready = new Promise((resolve, reject) => {
  markReady = resolve;
  markFail = reject;
});

// The wallet the person logged in with, else the Solana wallet Privy made for them.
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
  const { login } = useLogin({
    onError: (err) => {
      const w = waiting.current;
      waiting.current = null;
      w?.reject(new Error(err === "exited_auth_flow" ? "Sign in was closed." : "Sign in didn't finish. Try again."));
    },
  });
  now.current = { authenticated, user, wallets, login, logout, signMessage, createWallet };

  const asWallet = (w) => ({
    address: w.address,
    // A sign-in message, not a transaction, so Privy's own wallet signs it without a second window.
    sign: async (bytes) => (await now.current.signMessage({ message: bytes, wallet: w, options: { uiOptions: { showWalletUIs: false } } })).signature,
  });

  // Resolve a waiting sign-in once Privy has a user and that user has a Solana wallet.
  useEffect(() => {
    const w = waiting.current;
    if (!w || !authenticated) return;
    const found = pick(wallets, user);
    if (found) {
      waiting.current = null;
      clearTimeout(w.timer);
      w.resolve(asWallet(found));
    } else if (!w.creating) {
      // Logged in without a Solana wallet (say, an Ethereum wallet): make one.
      w.creating = true;
      w.timer = setTimeout(() => createWallet().catch(() => {}), 2500);
    }
  }, [authenticated, wallets, user]);

  useEffect(() => {
    if (!privyReady) return;
    markReady({
      signIn: () =>
        new Promise((resolve, reject) => {
          waiting.current?.reject(new Error("Sign in started again."));
          waiting.current = { resolve, reject };
          const s = now.current;
          if (s.authenticated) {
            const found = pick(s.wallets, s.user);
            if (found) {
              waiting.current = null;
              resolve(asWallet(found));
            }
            return;
          }
          s.login();
        }),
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
        appearance: { theme: "#0c0c0c", accentColor: "#dff046", walletChainType: "solana-only", landingHeader: "Sign in to Sent Off", loginMessage: "Your agents, their limits and your test USDC, on any device." },
        embeddedWallets: { solana: { createOnLogin: "users-without-wallets" }, ethereum: { createOnLogin: "off" } },
        externalWallets: { solana: { connectors: toSolanaWalletConnectors() } },
      }}
    >
      <Bridge />
    </PrivyProvider>,
  );
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(UNAVAILABLE)), 20_000));
  return Promise.race([ready, timeout]);
}
