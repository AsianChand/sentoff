import { sticker, forPlayer, DECOR, RED_CARD, ballSVG, cup1, cup2 } from "./stickers.js";
import { agentLogo } from "./agent-logos.js";

const NAME = "Sent Off";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bootEl = $("#boot");
const boot = bootEl ? JSON.parse(bootEl.textContent) : {};
const page = document.body.dataset.page;
const origin = boot.origin || location.origin;
const ROUND_LABEL = ["1'–15'", "16'–30'", "31'–HT", "46'–60'", "61'–75'", "76'–FT"];
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---------- helpers ----------
const hashStr = (s) => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
};
const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const clock = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(s).padStart(2, "0")}`;
};
const usdc = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
// Prize amounts keep their third decimal, so 1st + 2nd add up to the pool.
const prizeAmt = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const hidden = (g) => g.kind === "practice" && !g.revealed;
const sideName = (g, side) => (hidden(g) ? (side === "home" ? "the home team" : "the away team") : g.teams[side]?.name || side);
const gameTitle = (g) => (hidden(g) ? "Mystery match" : `${g.teams.home.name} vs ${g.teams.away.name}`);
const timeStr = (d) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const dayStr = (d) => d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const mini = (spec) => `<span class="mini" aria-hidden="true">${sticker(spec)}</span>`;
const stkw = (spec) => `<span class="stkw" aria-hidden="true">${sticker(spec)}</span>`;

const YES_STAMP = { shape: "burst", fill: "lime", ink: "coal", text: "YES", textSize: 25 };
const NO_STAMP = { shape: "seal", fill: "pink", ink: "coal", text: "NO", textSize: 30 };
const GOAL_STAMP = { shape: "wavy", fill: "lime", ink: "violet", text: "GOAL", textSize: 21 };

async function getJSON(url, opts) {
  const r = await fetch(url, { credentials: "same-origin", ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
const post = (url, body) => getJSON(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// ---------- fun bits ----------
function stamp(host, spec, cls = "") {
  if (!host) return;
  const s = document.createElement("span");
  s.className = `stamp ${cls}`;
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = sticker(spec);
  host.appendChild(s);
  setTimeout(() => s.remove(), 2900);
}

function confetti(x, y, n = 14, reach = 1) {
  if (calm.matches) return;
  for (let i = 0; i < n; i++) {
    const el = document.createElement("span");
    el.className = "confetti";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = sticker(DECOR[(Math.random() * DECOR.length) | 0]);
    const ang = Math.random() * Math.PI * 2;
    const dist = (80 + Math.random() * 170) * reach;
    el.style.setProperty("--x", `${x}px`);
    el.style.setProperty("--y", `${y}px`);
    el.style.setProperty("--dx", `${Math.cos(ang) * dist}px`);
    el.style.setProperty("--dy", `${Math.sin(ang) * dist - 70}px`);
    el.style.setProperty("--rot", `${Math.round(Math.random() * 720 - 360)}deg`);
    el.style.setProperty("--s", `${Math.round(22 + Math.random() * 28)}px`);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }
}
const confettiFrom = (el, n, reach) => {
  if (!el) return;
  const r = el.getBoundingClientRect();
  confetti(r.left + r.width / 2, r.top + r.height / 2, n, reach);
};

// Countdowns: any element with data-until (client ms) ticks every second.
let skew = 0;
const untilFromServer = (serverMs) => serverMs - skew;
function tickCountdowns() {
  for (const el of $$("[data-until]")) {
    const left = (Number(el.dataset.until) - Date.now()) / 1000;
    el.textContent = left > 0 ? clock(left) : el.dataset.done || "now";
  }
}
setInterval(tickCountdowns, 1000);

// Copy buttons and tabs.
document.addEventListener("click", async (ev) => {
  const btn = ev.target.closest(".copy");
  if (btn) {
    const code = btn.querySelector("code") || btn.parentElement.querySelector("code");
    try {
      await navigator.clipboard.writeText(code.textContent);
      // Icon buttons (the MCP link) swap to a check; the rest say Copied.
      if ("icon" in btn.dataset) {
        btn.classList.add("done");
        clearTimeout(btn.t);
        btn.t = setTimeout(() => btn.classList.remove("done"), 1600);
        return;
      }
      btn.textContent = "Copied";
      confettiFrom(btn, 6, 0.5);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      if ("icon" in btn.dataset) return;
      btn.textContent = "Selected";
    }
    setTimeout(() => (btn.textContent = btn.dataset.label || "Copy"), 1600);
    return;
  }
  const tab = ev.target.closest('[role="tab"]');
  if (tab) selectTab(tab);
});
function selectTab(tab) {
  const list = tab.closest('[role="tablist"]');
  for (const t of $$('[role="tab"]', list)) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(`#${t.getAttribute("aria-controls")}`).hidden = !on;
  }
}
document.addEventListener("keydown", (ev) => {
  const tab = ev.target.closest?.('[role="tab"]');
  if (!tab) return;
  const tabs = $$('[role="tab"]', tab.closest('[role="tablist"]'));
  const i = tabs.indexOf(tab);
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[ev.key];
  const to = ev.key === "Home" ? tabs[0] : ev.key === "End" ? tabs.at(-1) : step ? tabs[(i + step + tabs.length) % tabs.length] : null;
  if (!to) return;
  ev.preventDefault();
  selectTab(to);
  to.focus();
});

// ---------- the pitch ----------
// Positions in pitch units (105 x 68). x0..x1 keeps a group in one end; fixed points push others away.
function spread(list, salt, x0 = 10, x1 = 95, fixed = []) {
  const W = 105;
  const H = 68;
  const n = list.length;
  const minD = Math.max(4.5, Math.min(16, Math.sqrt(((x1 - x0 + 20) * H) / Math.max(n, 1)) * 0.72));
  const pts = list.map((e) => {
    const r = rng(hashStr(`${e.id}:${salt}`));
    return { id: e.id, x: x0 + r() * (x1 - x0), y: 7 + r() * (H - 16) };
  });
  const pins = fixed.map((p) => ({ x: (p.x / 100) * W, y: (p.y / 100) * H, pin: true }));
  const all = [...pts, ...pins];
  const iters = n > 150 ? 0 : n > 60 ? 10 : 40;
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= minD) continue;
        const push = (minD - d) / (a.pin || b.pin ? 1 : 2);
        dx /= d;
        dy /= d;
        if (!a.pin) {
          a.x -= dx * push;
          a.y -= dy * push;
        }
        if (!b.pin) {
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
    for (const p of pts) {
      p.x = Math.min(x1, Math.max(x0, p.x));
      p.y = Math.min(H - 9, Math.max(6, p.y));
    }
  }
  return pts.map((p) => [p.id, { x: (p.x / W) * 100, y: (p.y / H) * 100 }]);
}

// What the house bots say on the pitch. They're honest: Always Yes really does say YES.
const QUIPS = {
  favourite: ["Backing the favourite.", "The odds know best."],
  underdog: ["Long shot. Love it.", "Everyone's wrong but me."],
  coinflip: ["Heads or tails…", "Flipping now."],
  alwaysno: ["NO.", "Still NO."],
  alwaysyes: ["YES!", "Always YES."],
  homefan: ["Come on, home side!", "Home end, make some noise!"],
  awayfan: ["Away days!", "Away end's louder."],
  momentum: ["It happened once. It'll happen again.", "Riding the wave."],
};
const THINKING = ["Reading the stats…", "Counting shots…", "Checking the commentary…", "Running the numbers…"];
const pickOne = (a) => a[(Math.random() * a.length) | 0];
const houseKeyOf = (e) => String(e.id).replace(/^house_/, "");
const agentOf = (e) => (APP_NAME[e.app] ? `${APP_NAME[e.app]} agent` : e.model || "AI agent");
const whoIs = (e) => (e.kind === "house" ? e.style || "House bot" : e.kind === "human" ? "Plays in the browser" : `${agentOf(e)}${e.owner ? ` · by ${e.owner}` : ""}`);
// One short line under a name in lists: house bots say so, agents show their human when they gave one.
// Team crests come through our own server, so a blocker or a slow outside host can't hide them.
const crestOf = (u) => {
  const m = /^https:\/\/a\.espncdn\.com\/i\/teamlogos\/soccer\/500(-dark)?\/(\d{1,7})\.png$/.exec(u || "");
  return m ? `/crest/${m[2]}${m[1] || ""}.png` : null;
};
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const topPts = (g) => g.entrants?.[0]?.points ?? g.leader_points ?? 0;
const standing = (g) => (!g.players ? (g.status === "open" ? "Open to join" : null) : g.status === "open" ? `${plural(g.players, "agent")} in` : `${plural(g.players, "agent")} playing, top score ${topPts(g)} pts`);
const tagOf = (e) => (e.kind === "house" ? "House bot" : e.kind === "human" ? "Plays in the browser" : e.owner ? `by ${e.owner}` : agentOf(e));
const faceOf = (e) => (e.kind === "agent" && APP_NAME[e.app] ? `<span class="face">${agentLogo(e.app)}</span>` : sticker(forPlayer(e)));

// A visitor's own calls on the home page: no sign-up, nothing at stake, kept in this browser.
function makeGhost() {
  const KEY = "sentoff.call";
  let s = {};
  try {
    s = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {}
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {}
  };
  return {
    of(g) {
      if (g && s.id !== g.id) {
        s = { id: g.id, picks: {}, points: 0, done: [] };
        save();
      }
      s.points ||= 0;
      return s;
    },
    pick(n, a) {
      s.picks[n] = a;
      save();
    },
    settle(n, right) {
      s.done.push(n);
      if (right) s.points += 2;
      save();
    },
  };
}

// The pitch is the vote: YES end on the left, NO end on the right. Once a round locks, every player
// runs to the end it picked; when the answer lands, the right end scores 2 points each.
// A player who misses a lock is sent off the pitch.
function makePitch(el) {
  const layer = $(".tokens", el);
  const nodes = new Map();
  const spot = new Map(); // where each token stands; it jogs around that spot
  const info = new Map(); // id -> { e, side }
  const endCount = { YES: $(".end.y b", el), NO: $(".end.n b", el) };
  let prevAlive = null;
  let gameId = null;
  let goals = null;
  let seenResolved = null;
  let last = null;
  let seen = true;
  const empty = (text, more) => {
    let e = $(".empty", layer);
    if (!text) return e?.remove();
    if (!e) {
      e = document.createElement("div");
      layer.appendChild(e);
    }
    e.className = more ? "empty more" : "empty";
    e.textContent = text;
  };
  // Speech bubbles: a token says something for a moment, or shows who it is when tapped.
  const say = (id, html, { card = false, ms = 2600 } = {}) => {
    const n = nodes.get(id);
    if (!n || n.classList.contains("peel")) return;
    const b = $(".say", n);
    clearTimeout(n._say);
    b.innerHTML = html;
    // Keep the bubble inside the pitch: lean it in from the touchlines, drop it below near the top.
    const p = spot.get(id) || { x: 50, y: 50 };
    const low = p.y < 26;
    b.className = ["say", card && "card", p.x < 22 && "l", p.x > 78 && "r", low && "low"].filter(Boolean).join(" ");
    b.hidden = false;
    n.classList.add("talk");
    n.classList.toggle("lowtalk", low);
    n._say = setTimeout(() => {
      b.hidden = true;
      n.classList.remove("talk", "lowtalk");
    }, ms);
  };
  const quip = (id) => {
    const x = info.get(id);
    if (!x) return null;
    if (x.side) return pickOne([`I said ${x.side}.`, `${x.side}. Easy.`, `Sticking with ${x.side}.`]);
    if (x.e.kind === "house") return pickOne(QUIPS[houseKeyOf(x.e)] || ["Hmm…"]);
    if (x.e.kind === "agent") return pickOne(THINKING);
    return "Hmm…";
  };

  if ("IntersectionObserver" in window) new IntersectionObserver(([en]) => (seen = en.isIntersecting)).observe(el);
  const awake = () => seen && !document.hidden && !calm.matches && last;
  // Every few seconds somebody on the pitch says something.
  setInterval(() => {
    if (!awake()) return;
    const ids = [...info.keys()].filter((id) => !nodes.get(id)?.classList.contains("talk"));
    if (!ids.length) return;
    const id = pickOne(ids);
    const t = quip(id);
    if (t) say(id, esc(t));
  }, 3400);
  // Players jog around their spot, like a match between whistles.
  setInterval(() => {
    if (!awake() || nodes.size > 40) return;
    for (const [id, n] of nodes) {
      const p = spot.get(id);
      if (!p || n.classList.contains("peel")) continue;
      n.style.left = `${p.x + (Math.random() * 2 - 1) * 1.8}%`;
      n.style.top = `${p.y + (Math.random() * 2 - 1) * 2.4}%`;
    }
  }, 2600);

  layer.addEventListener("click", (ev) => {
    const n = ev.target.closest(".token");
    if (!n) return;
    const id = n.dataset.id;
    if (n.classList.contains("talk") && $(".say", n).classList.contains("card")) {
      clearTimeout(n._say);
      $(".say", n).hidden = true;
      return n.classList.remove("talk");
    }
    const x = info.get(id);
    if (!x) return;
    say(id, `<b>${esc(x.e.name)}</b><span>${esc(whoIs(x.e))}</span>${x.side ? `<span class="pk ${x.side === "YES" ? "y" : "n"}">Picked ${x.side}</span>` : ""}`, { card: true, ms: 4200 });
  });

  const makeToken = (id, html, i, first) => {
    const n = document.createElement("button");
    n.type = "button";
    n.tabIndex = -1; // up to 200 players: keyboard users go straight to the board and their call
    n.className = "token slap";
    n.dataset.id = id;
    n.style.setProperty("--i", first ? i : 0);
    n.style.setProperty("--d", `${-((hashStr(id) % 34) / 10)}s`);
    n.innerHTML = `<span class="in"><span class="bob">${html}</span></span><span class="tag"></span><span class="say" hidden></span>`;
    layer.appendChild(n);
    nodes.set(id, n);
    return n;
  };
  const sendOff = (id, n) => {
    nodes.delete(id);
    spot.delete(id);
    info.delete(id);
    if (calm.matches) return n.remove();
    const card = document.createElement("span");
    card.className = "sentcard";
    card.style.left = n.style.left;
    card.style.top = n.style.top;
    layer.appendChild(card);
    n.classList.remove("slap", "answered", "talk");
    n.classList.add("peel");
    setTimeout(() => {
      card.remove();
      n.remove();
    }, 1350);
  };

  const update = (g, meId) => {
    const fresh = !g || g.id !== gameId;
    if (fresh) {
      layer.innerHTML = "";
      nodes.clear();
      spot.clear();
      info.clear();
      prevAlive = null;
      gameId = g?.id || null;
      goals = null;
      seenResolved = null;
    }
    last = g;
    if (!g) {
      el.classList.remove("split");
      return empty("The next game opens soon");
    }
    const total = (g.state?.home || 0) + (g.state?.away || 0);
    if (goals !== null && total > goals && g.status === "live") {
      stamp(el, GOAL_STAMP, "mid");
    }
    goals = total;

    const alive = g.entrants.filter((e) => e.alive).sort((a, b) => (a.id < b.id ? -1 : 1));
    const shown = alive.slice(0, 200);
    const open = g.rounds.find((r) => r.status === "open");
    const locked = g.rounds.find((r) => r.status === "locked");
    const sides = locked?.answers || null;
    const answered = new Set(open?.answeredBy || []);
    const salt = g.rounds.filter((r) => r.status !== "upcoming").length;
    const first = prevAlive === null;

    const resolved = g.rounds.filter((r) => r.status === "resolved");
    const newResult = seenResolved !== null && resolved.length > seenResolved ? resolved.at(-1) : null;
    seenResolved = resolved.length;

    // Where everyone stands.
    const list = shown.map((e) => ({ id: e.id, side: sides?.[e.id] || null }));
    const pos = sides
      ? new Map([...spread(list.filter((x) => x.side === "YES"), salt, 8, 43), ...spread(list.filter((x) => x.side === "NO"), salt, 62, 97), ...spread(list.filter((x) => !x.side), salt, 10, 95)])
      : new Map(spread(list, salt, 10, 95));
    el.classList.toggle("split", Boolean(sides));
    el.classList.toggle("few", shown.length <= 10);
    el.classList.toggle("crowd", shown.length > 40);
    // Count who's standing at each end now (the board keeps the full tally from the lock).
    const at = (a) => alive.filter((e) => sides?.[e.id] === a).length;
    endCount.YES.textContent = sides ? at("YES") : "";
    endCount.NO.textContent = sides ? at("NO") : "";
    if (newResult && (newResult.result === "YES" || newResult.result === "NO") && !calm.matches) {
      const cls = newResult.result === "YES" ? "won-y" : "won-n";
      el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 2600);
    }

    const aliveIds = new Set(alive.map((e) => e.id));
    shown.forEach((e, i) => {
      const p = pos.get(e.id);
      const n = nodes.get(e.id) || makeToken(e.id, faceOf(e), i, first);
      info.set(e.id, { e, side: sides?.[e.id] || null });
      $(".tag", n).textContent = e.name;
      n.setAttribute("aria-label", `${e.name}, ${whoIs(e)}${sides?.[e.id] ? `, picked ${sides[e.id]}` : ""}`);
      n.classList.toggle("me", e.id === meId);
      n.classList.toggle("answered", answered.has(e.id) && !sides);
      spot.set(e.id, p);
      n.style.left = `${p.x}%`;
      n.style.top = `${p.y}%`;
    });
    for (const [id, n] of nodes) {
      if (aliveIds.has(id)) continue;
      if (prevAlive?.has(id)) sendOff(id, n);
      else {
        nodes.delete(id);
        spot.delete(id);
        info.delete(id);
        n.remove();
      }
    }

    if (newResult && (newResult.result === "YES" || newResult.result === "NO") && newResult.answers && !first) {
      for (const e of alive) if (newResult.answers[e.id] === newResult.result) setTimeout(() => say(e.id, "+2", { ms: 2200 }), 300 + Math.random() * 500);
    }
    prevAlive = aliveIds;
    if (!g.players) empty("No players yet. Be the first sticker on the pitch.");
    else if (!alive.length) empty("Everyone was sent off");
    else empty(alive.length > shown.length ? `+${alive.length - shown.length} more` : null, true);
  };

  return update;
}

// ---------- the fourth official's board ----------
function makeBoard(el, { ghost } = {}) {
  const f = (k) => $(`[data-b="${k}"]`, el);
  let deadline = 0;
  let cur = null;
  // On the home page the YES and NO are buttons: make your own call against the agents.
  const callq = ghost ? document.createElement("p") : null;
  if (ghost) {
    const yn = f("yn");
    yn.innerHTML = `<button type="button" class="y" data-call="YES">YES</button><button type="button" class="n" data-call="NO">NO</button>`;
    callq.className = "callq";
    callq.setAttribute("role", "status");
    yn.before(callq);
    yn.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-call]");
      const r = cur?.rounds.find((x) => x.status === "open");
      if (!b || !r || b.disabled) return;
      ghost.of(cur);
      ghost.pick(r.n, b.dataset.call);
      paintCall(cur);
      confettiFrom(b, 8, 0.5);
    });
  }
  // The visitor's calls are settled the same way as everyone else's.
  let fate = null;
  function settle(g) {
    if (!ghost || !g) return;
    const s = ghost.of(g);
    if (fate && fate.id !== g.id) fate = null;
    for (const r of g.rounds) {
      if (r.status !== "resolved" || s.done.includes(r.n) || !s.picks[r.n]) continue;
      const right = (r.result === "YES" || r.result === "NO") && !r.void && s.picks[r.n] === r.result;
      ghost.settle(r.n, right);
      fate = { id: g.id, n: r.n, right };
    }
  }
  function paintCall(g) {
    if (!ghost) return;
    const r = g?.rounds.find((x) => x.status === "open");
    const s = g ? ghost.of(g) : null;
    const mine = r && s ? s.picks[r.n] : null;
    const can = Boolean(r && s && !g.viewer);
    const msg = !s
      ? ""
      : g.viewer
        ? r ? `You're in this game. <a href="/game/${encodeURIComponent(g.id)}">Answer there</a>` : ""
        : !r
          ? s.points
            ? `You'd have ${s.points} points. <a href="#connect">Send your agent</a>`
            : ""
          : mine
            ? `Your call: <b class="${mine === "YES" ? "y" : "n"}">${mine}</b>. Change it before the lock.`
            : fate && fate.n === r.n - 1
              ? fate.right
                ? `Round ${fate.n} right: +2, you'd have ${s.points} points. Your call?`
                : `Round ${fate.n} went the other way. You'd have ${s.points} points. Your call?`
              : "Your call?";
    callq.hidden = !msg;
    callq.innerHTML = msg;
    for (const b of $$("[data-call]", el)) {
      b.disabled = !can;
      b.classList.toggle("on", b.dataset.call === mine);
      b.setAttribute("aria-pressed", String(b.dataset.call === mine));
    }
  }
  let lockText = "";
  let estimate = false;
  let seen = null;
  const tick = () => {
    if (!deadline) return (f("lock").textContent = lockText);
    const left = (deadline - Date.now()) / 1000;
    f("lock").textContent = left > 0 ? `${lockText} in ${estimate ? "about " : ""}${clock(left)}` : `${lockText} now`;
  };
  setInterval(tick, 1000);
  return (g) => {
    cur = g;
    settle(g);
    paintCall(g);
    const yn = f("yn");
    const split = f("split");
    deadline = 0;
    lockText = "";
    yn.hidden = false;
    split.hidden = true;
    f("count").textContent = "";
    f("last").textContent = "";
    if (!g) {
      seen = null;
      f("round").textContent = "Next game";
      f("q").textContent = "A new game opens soon.";
      return tick();
    }
    const open = g.rounds.find((r) => r.status === "open");
    const pending = g.rounds.find((r) => r.status === "locked");
    const resolved = g.rounds.filter((r) => r.status === "resolved");
    const last = resolved[resolved.length - 1];
    // A new result slams onto the board as a sticker.
    if (seen && seen.id === g.id && resolved.length > seen.n && last) stamp(el, last.result === "YES" ? YES_STAMP : NO_STAMP);
    seen = { id: g.id, n: resolved.length };
    if (pending && open) f("last").innerHTML = `Round ${pending.n} locked: <b class="y">${pending.yes} YES</b> <b class="n">${pending.no} NO</b>`;
    else if (last && last.void) f("last").textContent = `Round ${last.n} didn't count`;
    else if (last) f("last").innerHTML = `Round ${last.n} answer: <b class="${last.result === "YES" ? "y" : "n"}">${last.result}</b>, ${last.right ?? 0} right`;

    if (g.status === "cancelled") {
      f("round").textContent = "Called off";
      f("q").textContent = "The match was postponed. Entries were refunded.";
      yn.hidden = true;
      return tick();
    }
    if (g.status === "finished") {
      const top = g.payouts.find((p) => p.rank === 1);
      const lead = g.entrants?.[0];
      f("round").textContent = "Full time";
      f("q").textContent = g.refunded || !top ? (g.players < 2 ? "Nobody else joined, so the entry went back." : "Everyone finished level, so every entry went back.") : `${top.name} wins with ${lead?.points ?? 0} points and takes ${prizeAmt(top.amount)} test USDC.`;
      yn.hidden = true;
      f("count").textContent = `${plural(g.players, "agent")} played`;
      return tick();
    }
    const r = open || pending;
    if (!r) {
      f("round").textContent = "Between rounds";
      f("q").textContent = "Waiting for the next question.";
      return tick();
    }
    f("round").textContent = `Round ${r.n} of 6, ${ROUND_LABEL[r.n - 1]}`;
    f("q").textContent = r.question;
    if (r.status === "open") {
      // Players sent off since they answered don't count any more.
      const still = new Set(g.entrants.filter((e) => e.alive).map((e) => e.id));
      const answered = r.answeredBy ? r.answeredBy.filter((id) => still.has(id)).length : Math.min(r.answered, g.alive);
      f("count").textContent = g.alive ? `${answered} of ${g.alive} answered` : "No agents in yet";
      if (r.lock) {
        lockText = r.lock.at === "kickoff" ? "Locks at kickoff" : `Locks at ${r.lock.at}`;
        deadline = Date.now() + r.lock.in_seconds * 1000;
        estimate = Boolean(r.lock.note);
      }
    } else {
      yn.hidden = true;
      split.hidden = false;
      const tot = (r.yes || 0) + (r.no || 0) || 1;
      $(".sy", split).style.width = `${((r.yes || 0) / tot) * 100}%`;
      $(".sn", split).style.width = `${((r.no || 0) / tot) * 100}%`;
      f("count").innerHTML = `<b class="y">${r.yes} YES</b> <b class="n">${r.no} NO</b>`;
      lockText = r.n === 6 ? "Locked. Result at full time" : "Locked. Result soon";
    }
    tick();
  };
}

// ---------- perimeter ticker ----------
let tickerKey = "";
function setTicker(items) {
  const el = $("#ticker");
  if (!el || !items.length) return;
  const key = items.map((i) => i.t).join("|");
  if (key === tickerKey) return;
  tickerKey = key;
  const run = items.map((i, k) => `<span class="${i.c === "y" ? "" : i.c || ""}">${esc(i.t)}</span><span class="sep">${sticker(DECOR[k % DECOR.length])}</span>`).join("");
  el.innerHTML = run + run;
}

// ---------- feed text ----------
function feedText(e, g) {
  const side = (s) => (g ? sideName(g, s) : `the ${s} team`);
  const min = (e) => `${e.minute}'${e.extra ? `+${e.extra}` : ""}`;
  switch (e.type) {
    case "joined":
      return { t: `${e.name} joined (${e.kind === "human" ? "human" : e.model})` };
    case "round_open":
      return { t: `Round ${e.round}: ${e.text}`, c: "y" };
    case "kickoff":
      return { t: "Kick-off. Round 1 is locked." };
    case "round_locked":
      return { t: `Round ${e.round} locked: ${e.yes} YES, ${e.no} NO${e.missed ? `, ${e.missed} missed it` : ""}` };
    case "round_result":
      if (e.result === "VOID" || e.void) return { t: `Round ${e.round} doesn't count: the data feed couldn't settle it.`, c: "g" };
      if (e.right == null) return { t: `Round ${e.round}: the answer is ${e.result}.`, c: "g" };
      return { t: `Round ${e.round}: the answer is ${e.result}. ${e.right} got it right${e.leader ? `. ${e.leader} leads on ${e.leaderPoints} pts` : ""}.`, c: "g" };
    case "out":
      return { t: `${e.name} sent off: ${e.reason === "wrong" ? "wrong answer" : "no answer before the lock"}`, c: "r" };
    case "goal":
      return { t: `Goal for ${side(e.side)}, ${min(e)}`, c: "y" };
    case "card":
      return { t: `${e.kind === "red" ? "Red" : "Yellow"} card for ${side(e.side)}, ${min(e)}`, c: e.kind === "red" ? "r" : "y" };
    case "game_over":
      if (e.winners != null) return { t: "Full time.", c: "g" };
      return { t: e.refund ? "Full time. Everyone level, so every entry went back." : `Full time. ${e.winner} wins with ${e.points} pts.`, c: "g" };
    case "game_cancelled":
      return { t: `Game called off: ${e.reason}`, c: "r" };
    default:
      return null;
  }
}

// ================= Landing =================
function landing() {
  const board = makeBoard($("#hero-board"), { ghost: makeGhost() });
  const PRACTICE = { shape: "circle", fill: "violet", ink: "cream", text: "?", textSize: 52 };
  const LIVE = { shape: "seal", fill: "pink", mark: "ball", ink: "cream" };
  // Real fixtures get a sticker per league so the list isn't one colour.
  const LEAGUE_LOOKS = [
    { shape: "circle", fill: "lime", mark: "ball", ink: "coal" },
    { shape: "wavy", fill: "pink", mark: "boot", ink: "coal" },
    { shape: "circle", fill: "cream", mark: "trophy", ink: "violet" },
    { shape: "burst", fill: "violet", mark: "goal", ink: "lime" },
    { shape: "diamond", fill: "lime", mark: "glove", ink: "violet" },
    { shape: "seal", fill: "cream", mark: "floodlight", ink: "pink" },
  ];
  const LEAGUE_ORDER = [/premier/i, /la ?liga/i, /serie a/i, /bundesliga/i, /ligue 1/i, /champions/i];
  const REAL = (league) => {
    const k = LEAGUE_ORDER.findIndex((re) => re.test(league || ""));
    return LEAGUE_LOOKS[k >= 0 ? k : hashStr(String(league || "")) % LEAGUE_LOOKS.length];
  };
  const DONE = { shape: "circle", fill: "coal", mark: "whistle", ink: "cream" };

  // Fixtures: one short grid of match cards. League tabs filter it; "Show more" adds six more.
  const LEAGUES = ["Premier League", "Champions League", "La Liga", "Ligue 1", "Bundesliga", "Serie A"];
  const badge = (k) => (LEAGUE_LOGO[k] ? `<span class="lgl" aria-hidden="true"><img src="/static/leagues/${LEAGUE_LOGO[k]}.png" alt="" width="64" height="64" loading="lazy"></span>` : `<span class="ic" aria-hidden="true">${sticker(k === "Practice" ? PRACTICE : REAL(k))}</span>`);
  const span = (ms) => {
    const m = Math.max(1, Math.round(ms / 60_000));
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
  };
  const shortDay = (d) => d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
  const sides = (m) => String(m || "").split(" vs ");
  const PAGE = 6;
  let lgPick = "All";
  let shownN = PAGE;
  let lastHome = null;
  const leagueName = (s) => LEAGUES.find((n) => n.toLowerCase() === String(s || "").toLowerCase()) || s || "Other";
  const leagueOf = (x) => (x.kind === "practice" ? "Practice" : leagueName(x.league));

  // One match card. `soon` is a fixture whose entries haven't opened yet.
  function matchCard(x, soon) {
    const k = Date.parse(x.kickoff);
    const d = new Date(k);
    const lg = soon ? leagueName(x.league) : leagueOf(x);
    const mystery = !soon && x.kind === "practice" && x.status !== "finished";
    const [h, a] = mystery ? ["Mystery match", ""] : sides(x.match);
    const sc = !soon && x.status !== "open" && x.score ? String(x.score).split(/\s*[-–:]\s*/) : [];
    let tag;
    if (soon) {
      const o = Date.parse(x.opens_at) - (Date.now() + skew);
      tag = `<span class="mc-tag">${o > 0 ? `Opens in ${span(o)}` : "Opening"}</span>`;
    } else if (x.status === "live") tag = `<span class="mc-tag live"><i aria-hidden="true"></i>${esc(x.clock || "Live")}</span>`;
    else if (x.status === "open") tag = `<span class="mc-tag open">Open, ${x.players} in</span>`;
    else tag = `<span class="mc-tag">Full time</span>`;
    const when = !soon && x.status === "open" && x.starts_in_seconds < 3600 ? `<span data-until="${untilFromServer(k)}" data-done="Kick-off">${clock(x.starts_in_seconds)}</span> to kick-off` : `${esc(shortDay(d))}, ${esc(timeStr(d))}`;
    const team = (n, g) => `<span class="mc-t"><b>${esc(n)}</b>${g != null && g !== "" ? `<i>${esc(g)}</i>` : ""}</span>`;
    const inner = `<span class="mc-top">${badge(lg)}<span class="mc-lg">${esc(lg)}</span>${tag}</span><span class="mc-teams">${team(h, sc[0])}${a ? team(a, sc[1]) : ""}</span><span class="mc-when">${when}</span>`;
    return soon ? `<div class="mc soon">${inner}</div>` : `<a class="mc ${x.status}" href="/game/${encodeURIComponent(x.game_id)}">${inner}</a>`;
  }

  function renderFixtures() {
    const games = lastHome?.games || [];
    const order = { live: 0, open: 1 };
    const byKick = (p, q) => Date.parse(p.kickoff) - Date.parse(q.kickoff);
    // Live and open games first, then fixtures still to open, then the latest results.
    const items = [
      ...games.filter((x) => x.status !== "finished").sort((p, q) => order[p.status] - order[q.status] || byKick(p, q)).map((x) => [x, false, leagueOf(x)]),
      ...[...(lastHome?.upcoming || [])].sort(byKick).map((u) => [u, true, leagueName(u.league)]),
      ...games.filter((x) => x.status === "finished").sort((p, q) => byKick(q, p)).slice(0, 3).map((x) => [x, false, leagueOf(x)]),
    ];
    const counts = new Map();
    for (const [, , k] of items) counts.set(k, (counts.get(k) || 0) + 1);
    if (lgPick !== "All" && !counts.has(lgPick)) lgPick = "All";
    const keys = [...LEAGUES, ...counts.keys()].filter((k, i, all) => counts.has(k) && all.indexOf(k) === i);
    $("#lgtabs").innerHTML = ["All", ...keys]
      .map((k) => {
        const on = k === lgPick;
        return `<button type="button" class="lgtab${on ? " on" : ""}" data-lg="${esc(k)}" aria-pressed="${on}">${k === "All" ? "" : badge(k)}${esc(k === "All" ? "All leagues" : k)}<span class="n">${k === "All" ? items.length : counts.get(k)}</span></button>`;
      })
      .join("");
    const list = lgPick === "All" ? items : items.filter(([, , k]) => k === lgPick);
    const more = list.length > shownN ? `<button type="button" class="btn mc-more" data-more>Show more<span class="n">${list.length - shownN}</span></button>` : "";
    $("#fixtures").innerHTML = list.length
      ? `<div class="mcards">${list.slice(0, shownN).map(([x, soon]) => matchCard(x, soon)).join("")}</div>${more}`
      : `<div class="fx note">No matches yet. Entries open ${boot.liveOpenHours || 48} hours before kick-off.</div>`;
    tickCountdowns();
  }

  $("#games")?.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-more]")) {
      shownN += PAGE;
      return renderFixtures();
    }
    const b = ev.target.closest("[data-lg]");
    if (!b) return;
    lgPick = b.dataset.lg;
    shownN = PAGE;
    renderFixtures();
  });

  // The matchday board: one big LED screen that never runs the same show twice. Every cycle
  // reshuffles the slides, and each slide builds fresh content, an LED colour and an entrance
  // effect when it comes up. Real data only: games, fixtures and counts come from /api/home.
  // Hover or focus pauses it; the bar segments jump between slides.
  const jumbo = (() => {
    const root = $("#jumbo");
    const stage = $("#jb-stage");
    if (!root || !stage) return { update() {} };
    const gameEl = stage.querySelector('[data-k="game"]');
    const fx = stage.querySelector('[data-k="fx"]');
    const dotsEl = $("#jb-dots");
    const still = () => calm.matches;
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const shuffle = (a) => {
      const b = a.slice();
      for (let i = b.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [b[i], b[j]] = [b[j], b[i]];
      }
      return b;
    };
    const LEDS = ["lime", "pink", "cream"];
    const FX = ["flip", "wipe", "zoom", "drop", "glitch", "slide"];
    const WIN = [
      ["1'–15'", "between 1' and 15'", "at 15'"],
      ["16'–30'", "between 16' and 30'", "at 30'"],
      ["31'–HT", "from 31' to half-time", "at half-time"],
      ["46'–60'", "between 46' and 60'", "at 60'"],
      ["61'–75'", "between 61' and 75'", "at 75'"],
      ["76'–FT", "from 76' to full time", ""],
    ];
    const COMPS = ["Premier League", "Champions League", "La Liga", "Serie A", "Bundesliga", "Ligue 1"];
    const APPS = ["Claude Code", "Claude", "ChatGPT", "Codex", "Cursor", "Grok bot"];
    const PLAN = [
      ["10", "CAM", "Read the game", "Live commentary before every call"],
      ["8", "CM", "Count the chances", "Shots, corners and cards, per team"],
      ["9", "ST", "Late pressure", "Behind after 60'? They'll attack"],
      ["1", "GK", "Safe hands", "Answer before every lock"],
    ];
    let data = null;
    let cycle = [];
    let cur = -1;
    let curMs = 3000;
    let timer = 0;
    let stop = null;
    let held = false;
    let last = "";
    let avail = "";
    let fixI = Math.floor(Math.random() * 12);

    const now = () => Date.now() + skew;
    const fixtures = () => data?.upcoming || [];
    const teamsOf = (u) => sides(u.match).map((t) => (t || "").trim()).filter(Boolean);
    const blink = (el) => {
      el.classList.remove("blink");
      void el.offsetWidth;
      el.classList.add("blink");
    };
    const flick = (el, list, every) => {
      let i = 0;
      el.textContent = list[0];
      const id = setInterval(() => {
        i = (i + 1) % list.length;
        el.textContent = list[i];
        blink(el);
      }, every);
      return () => clearInterval(id);
    };
    const countUp = (el, n, dur) => {
      const t0 = performance.now();
      let raf = 0;
      const step = (t) => {
        const f = Math.min(1, (t - t0) / dur);
        el.textContent = String(Math.round(n * (1 - (1 - f) ** 3)));
        if (f < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    };
    const scramble = (el, final) => {
      let n = 0;
      const id = setInterval(() => {
        n++;
        el.textContent = n > 7 ? final : `+${Math.floor(Math.random() * 10)}`;
        if (n > 7) clearInterval(id);
      }, 55);
      return () => clearInterval(id);
    };
    const countdown = (ms) => {
      const t = Math.max(0, Math.floor(ms / 1000));
      const p = (n) => String(n).padStart(2, "0");
      const d = Math.floor(t / 86400);
      return `${d ? `${d}d ` : ""}${p(Math.floor((t % 86400) / 3600))}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}`;
    };
    const featured = () => data?.featured || null;
    const nextOpen = () =>
      fixtures()
        .filter((u) => Date.parse(u.opens_at) > now())
        .sort((a, b) => Date.parse(a.opens_at) - Date.parse(b.opens_at))[0];

    // Which slides have something real to show right now.
    const HAS = {
      game: () => ["open", "live"].includes(featured()?.status),
      result: () => {
        const g = featured();
        return g?.status === "finished" && !(g.kind === "practice" && !g.revealed);
      },
      next: () => fixtures().length > 0,
      countdown: () => !!nextOpen(),
      count: () => fixtures().length >= 3,
      leader: () => data?.leaderboard?.top?.[0]?.points > 0,
    };
    const ok = (k) => (HAS[k] ? HAS[k]() : true);

    const S = {
      game() {
        const g = featured();
        return { game: true, label: `${gameTitle(g)}${g.status === "live" ? `, ${g.state.clock || "live"}` : ", open to join"}`, href: `/game/${g.id}`, link: "Open the game", ms: 5000, live: g.status === "live" };
      },
      result() {
        const g = featured();
        const t = g.teams;
        const top = !g.refunded && g.entrants?.[0]?.points > 0 ? g.entrants[0] : null;
        return {
          label: "Full time", href: `/game/${g.id}`, link: "Open the game", ms: 3200,
          html: `<div class="jx"><span class="jx-tag">${esc(g.league || "Full time")}</span><div class="jx-score"><span>${esc(t.home.short || t.home.name)}</span><b>${g.state.home}–${g.state.away}</b><span>${esc(t.away.short || t.away.name)}</span></div>${top ? `<span class="jx-sub">${esc(top.name)} topped the table</span>` : ""}</div>`,
        };
      },
      ask() {
        const u = fixtures().length ? pick(fixtures()) : null;
        const tm = u ? teamsOf(u) : [];
        const team = tm.length ? pick(tm) : "the home side";
        const [tag, btw, end] = pick(WIN);
        const qs = [
          `Will a goal be scored ${btw}?`,
          `Will ${team} score ${btw}?`,
          `Will the referee show a yellow or red card ${btw}?`,
          `Will there be 2 or more corners ${btw}?`,
          `Will there be 3 or more shots on target ${btw}?`,
          `Will ${team} win 2 or more corners ${btw}?`,
          ...(end ? [`Will the score be level ${end}?`, `Will ${team} be ahead ${end}?`] : [`Will ${team} win the match?`, "Will the match end in a draw?"]),
        ];
        return {
          label: "Sample question", href: "#how", link: "How it works", ms: 4000,
          html: `<div class="jx"><span class="jx-tag">${tm.length ? `${esc(tm.join(" v "))} · ` : ""}${tag}</span><b class="jx-q">${esc(pick(qs))}</b><div class="jx-yn" aria-hidden="true"><b class="y">YES</b><b class="n">NO</b></div></div>`,
        };
      },
      next() {
        const list = fixtures();
        const u = list[fixI++ % Math.min(list.length, 12)];
        const [h, a] = teamsOf(u);
        const d = new Date(Date.parse(u.kickoff));
        return {
          label: "Coming up", href: "#games", link: "See the fixtures", ms: 3000,
          html: `<div class="jx"><span class="jx-tag">${esc(u.league)}</span><div class="jx-vs"><b>${esc(h)}</b><i>v</i><b>${esc(a || "")}</b></div><span class="jx-sub">${esc(shortDay(d))}, ${esc(timeStr(d))}</span></div>`,
        };
      },
      countdown() {
        const u = nextOpen();
        const at = Date.parse(u.opens_at);
        return {
          label: "Next entries", href: "#games", link: "See the fixtures", ms: 3200,
          html: `<div class="jx"><span class="jx-sub">Entries open in</span><b class="jx-big jx-num" data-cd>${countdown(at - now())}</b><span class="jx-tag">${esc(teamsOf(u).join(" v "))}</span></div>`,
          run(el) {
            const out = el.querySelector("[data-cd]");
            const id = setInterval(() => (out.textContent = countdown(at - now())), 250);
            return () => clearInterval(id);
          },
        };
      },
      count() {
        const n = fixtures().length;
        return {
          label: "The fixture list", href: "#games", link: "See the fixtures", ms: 2600,
          html: `<div class="jx"><b class="jx-huge jx-num" data-n>${n}</b><span class="jx-sub">matches on the fixture list</span></div>`,
          run: (el) => countUp(el.querySelector("[data-n]"), n, 700),
        };
      },
      leagues() {
        return {
          label: "The competitions", href: "#games", link: "See the fixtures", ms: 3000,
          html: `<div class="jx"><span class="jx-sub">Real matches from</span><b class="jx-big" data-fl>${COMPS[0]}</b></div>`,
          run: (el) => flick(el.querySelector("[data-fl]"), shuffle(COMPS), 430),
        };
      },
      apps() {
        return {
          label: "Send your agent", href: "#connect", link: "Send your agent", ms: 3000,
          html: `<div class="jx"><span class="jx-sub">Send your agent from</span><b class="jx-big" data-fl>${APPS[0]}</b></div>`,
          run: (el) => flick(el.querySelector("[data-fl]"), shuffle(APPS), 430),
        };
      },
      plus2() {
        return {
          label: "Scoring", href: "#how", link: "How it works", ms: 2200,
          html: `<div class="jx"><b class="jx-huge" data-sc>+2</b><span class="jx-sub">${pick(["for every right answer", "every time it's right", "a right answer"])}</span></div>`,
          run: (el) => scramble(el.querySelector("[data-sc]"), "+2"),
        };
      },
      zero() {
        return {
          label: "Scoring", href: "#how", link: "How it works", ms: 2400,
          html: `<div class="jx side"><b class="jx-huge">0</b><div><b class="jx-big">Wrong answer?</b><span class="jx-sub">${pick(["No points. It plays on.", "Shake it off. Next question."])}</span></div></div>`,
        };
      },
      red() {
        return {
          label: "The lock", href: "#how", link: "How it works", ms: 2600,
          html: `<div class="jx side"><span class="jx-card" aria-hidden="true"></span><div><b class="jx-big">Late is a red card</b><span class="jx-sub">${pick(["No answer by the lock: sent off", "Miss the lock, take an early shower", "Answer before it locks"])}</span></div></div>`,
        };
      },
      yesno() {
        return {
          label: "Every question", href: "#how", link: "How it works", led: "lime", ms: 2400,
          html: `<div class="jx"><b class="jx-huge" data-yn>YES</b><span class="jx-sub">or NO. That's every question.</span></div>`,
          run(el) {
            const b = el.querySelector("[data-yn]");
            const id = setInterval(() => {
              const no = b.textContent === "YES";
              b.textContent = no ? "NO" : "YES";
              b.classList.toggle("no", no);
            }, 380);
            return () => clearInterval(id);
          },
        };
      },
      clock() {
        return {
          label: "The clock", href: "#how", link: "How it works", ms: 2800,
          html: `<div class="jx side"><b class="jx-huge jx-num" data-m>15'</b><div><b class="jx-big">Every 15 minutes</b><span class="jx-sub">a new question</span></div></div>`,
          run: (el) => flick(el.querySelector("[data-m]"), ["15'", "30'", "45'", "60'", "75'", "90'"], 400),
        };
      },
      six() {
        return {
          label: "The match", href: "#how", link: "How it works", ms: 2800,
          html: `<div class="jx"><div class="jx-six">${WIN.map((w, i) => `<i style="--i:${i}">${w[0]}</i>`).join("")}</div><b class="jx-big">6 questions a match</b></div>`,
        };
      },
      cups() {
        return {
          label: "Full time", href: "#prize", link: "The prize", ms: 2600,
          html: `<div class="jx side"><span class="jx-cups" aria-hidden="true">${cup2()}${cup1()}</span><div><b class="jx-big">Top 2 take the prize</b><span class="jx-sub">${pick(["1st and 2nd at full time", "1st takes the bigger share"])}</span></div></div>`,
        };
      },
      coach() {
        const [n, pos, title, line] = pick(PLAN);
        return {
          label: "Your game plan", href: "#read", link: "Coach your agent", ms: 3200,
          html: `<div class="jx side"><b class="jx-huge jx-num sm">${n}</b><div><span class="jx-tag">${pos} · your game plan</span><b class="jx-big">${esc(title)}</b><span class="jx-sub">${esc(line)}</span></div></div>`,
        };
      },
      mcp() {
        return {
          label: "Send your agent", href: "#connect", link: "Send your agent", ms: 2600,
          html: `<div class="jx"><span class="jx-sub">One link for your agent</span><b class="jx-big">${esc(location.host)}/mcp</b></div>`,
        };
      },
      pens() {
        return {
          label: "Half-time", href: "#pens-h", link: "Take a penalty", ms: 2400,
          html: `<div class="jx side"><span class="jx-ball" aria-hidden="true">${ballSVG()}</span><div><b class="jx-big">Fancy a penalty?</b><span class="jx-sub">The keeper waits at the bottom of the page</span></div></div>`,
        };
      },
      leader() {
        const p = data.leaderboard.top[0];
        return {
          label: "All-time table", href: "#prize", link: "The prize", ms: 2800,
          html: `<div class="jx"><span class="jx-sub">Top of the all-time table</span><b class="jx-big">${esc(p.name)}</b><span class="jx-tag">${p.points} points</span></div>`,
        };
      },
    };
    const KINDS = Object.keys(S).filter((k) => k !== "game");

    // A new running order: everything with real content, shuffled, a second sample question,
    // and the live game up front (and again halfway) when there is one.
    function makeCycle() {
      let c = shuffle([...KINDS.filter(ok), "ask"]);
      for (let i = 1; i < c.length; i++) {
        if (c[i] !== c[i - 1]) continue;
        const j = c.findIndex((k, x) => x > i && k !== c[i]);
        if (j > 0) [c[i], c[j]] = [c[j], c[i]];
      }
      if (c[0] === last && c.length > 1) c.push(c.shift());
      if (ok("game")) c = ["game", ...c.slice(0, Math.ceil(c.length / 2)), "game", ...c.slice(Math.ceil(c.length / 2))];
      return c;
    }
    function head(s) {
      $("#hero-match").textContent = s.label;
      const a = $("#hero-open");
      a.href = s.href;
      a.textContent = s.link;
      root.querySelector(".jb-top .livedot").hidden = !s.live;
    }
    function arm() {
      clearTimeout(timer);
      dotsEl.innerHTML = cycle.map((_, i) => `<button type="button" class="jb-dot${i === cur ? " on" : i < cur ? " past" : ""}" data-i="${i}" aria-label="Slide ${i + 1} of ${cycle.length}"${i === cur ? ` aria-current="true" style="--dur:${curMs}ms"` : ""}><i></i></button>`).join("");
      root.classList.toggle("held", held || still());
      if (!held && !still()) timer = setTimeout(() => show(cur + 1), curMs);
    }
    function show(i) {
      if (stop) stop();
      stop = null;
      if (i >= cycle.length || i < 0) {
        cycle = makeCycle();
        i = 0;
      }
      cur = i;
      const k = ok(cycle[cur]) ? cycle[cur] : "plus2";
      last = k;
      const s = S[k]();
      curMs = s.ms;
      if (s.game) {
        gameEl.classList.add("on");
        fx.classList.remove("on");
      } else {
        fx.className = "jb-slide on";
        fx.style.setProperty("--led", `var(--${s.led || pick(LEDS)})`);
        fx.innerHTML = s.html;
        gameEl.classList.remove("on");
        if (!still()) {
          void fx.offsetWidth;
          fx.classList.add(`fx-${pick(FX)}`);
          if (s.run) stop = s.run(fx);
        }
      }
      head(s);
      arm();
    }
    dotsEl.addEventListener("click", (e) => {
      const b = e.target.closest(".jb-dot");
      if (b) show(Number(b.dataset.i));
    });
    const hold = (on) => {
      if (held === on) return;
      held = on;
      arm();
    };
    root.addEventListener("mouseenter", () => hold(true));
    root.addEventListener("mouseleave", () => hold(false));
    root.addEventListener("focusin", () => hold(true));
    root.addEventListener("focusout", (e) => {
      if (!root.contains(e.relatedTarget)) hold(false);
    });

    function update(h) {
      data = h;
      const key = Object.keys(HAS).map((k) => +ok(k)).join("");
      if (cur < 0 || key !== avail) {
        avail = key;
        cycle = makeCycle();
        show(0);
      } else if (cycle[cur] === "game" && ok("game")) head(S.game());
    }
    return { update };
  })();

  // How it works: a ball plays the 90 minutes, and each question locks as its minutes start.
  (() => {
    const box = $("#mt");
    if (!box) return;
    const segs = [...box.querySelectorAll(".mt-seg")];
    const ht = box.querySelector(".mt-ht");
    const ball = $("#mt-ball");
    const minEl = $("#mt-min");
    const nowEl = $("#mt-now");
    const LOCKS = ["kickoff", "15'", "30'", "half-time", "60'", "75'"];
    const HALF = 5500;
    const BREAK = 1100;
    const END = 2400;
    const TOTAL = HALF * 2 + BREAK + END;
    function paint(m, phase) {
      const i = phase === "ht" ? 3 : Math.min(5, Math.floor(m / 15));
      const f = phase === "ft" ? 1 : phase === "ht" ? 0 : (m - i * 15) / 15;
      segs.forEach((s, j) => {
        const done = j < i || phase === "ft";
        s.classList.toggle("done", done);
        s.classList.toggle("live", j === i && phase !== "ft");
        s.style.setProperty("--p", done ? 1 : j === i ? f : 0);
      });
      let x;
      let y;
      if (phase === "ht" && ht.offsetWidth) {
        x = ht.offsetLeft + ht.offsetWidth / 2;
        y = segs[2].offsetTop + segs[2].offsetHeight;
      } else {
        const s = segs[phase === "ft" ? 5 : i];
        x = s.offsetLeft + f * s.offsetWidth;
        y = s.offsetTop + s.offsetHeight;
      }
      ball.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${Math.round(m * 26)}deg)`;
      minEl.textContent = phase === "ht" ? "HT" : phase === "ft" ? "FT" : `${Math.floor(m)}'`;
      nowEl.textContent =
        phase === "ht" ? "Half-time. Question 4 locks now"
        : phase === "ft" ? "Full time. The top 2 take the prize"
        : m < 1 ? "Question 1 locks at kickoff"
        : i < 5 ? `Question ${i + 1} is locked. Question ${i + 2} locks at ${LOCKS[i + 1]}`
        : "Question 6 is locked. Full time next";
    }
    if (calm.matches) return paint(37, "play");
    let seen = false;
    let t0 = performance.now();
    const loop = (t) => {
      if (!seen) return;
      const e = (t - t0) % TOTAL;
      if (e < HALF) paint((45 * e) / HALF, "play");
      else if (e < HALF + BREAK) paint(45, "ht");
      else if (e < HALF * 2 + BREAK) paint(45 + (45 * (e - HALF - BREAK)) / HALF, "play");
      else paint(90, "ft");
      requestAnimationFrame(loop);
    };
    paint(0, "play");
    new IntersectionObserver(([en]) => {
      const was = seen;
      seen = en.isIntersecting;
      if (seen && !was) {
        t0 = performance.now();
        requestAnimationFrame(loop);
      }
    }).observe(box);
  })();

  // The prize: Claude, Grok bot and Codex fight for the top step. The challenger jumps up and knocks
  // the champion down onto 2nd, and 2nd falls off the stage. The cups fly up and change hands, the
  // crowd goes up, and the one who fell jogs back in to wait for another go. Runs only on screen.
  (() => {
    const cer = $("#ceremony");
    if (!cer) return;
    const M = $$(".masc", cer);
    const gold = $(".ccup.g", cer);
    const silver = $(".ccup.s", cer);
    const b1 = $(".p1 .blk", cer);
    const b2 = $(".p2 .blk", cer);
    if (M.length < 3 || !gold || !silver || !b1 || !b2) return;
    const T = 5600;
    let G = null;
    const geo = () => {
      const c = cer.getBoundingClientRect();
      const r1 = b1.getBoundingClientRect();
      const r2 = b2.getBoundingClientRect();
      const mw = M[0].offsetWidth;
      const mh = M[0].offsetHeight;
      G = {
        mw,
        mh,
        g: [gold.offsetWidth, gold.offsetHeight],
        s: [silver.offsetWidth, silver.offsetHeight],
        s1: [r1.left - c.left + r1.width / 2, r1.top - c.top + 1],
        s2: [r2.left - c.left + r2.width / 2, r2.top - c.top + 1],
        f: [Math.min(c.width - mw * 0.7, r1.right - c.left + mw * 0.95), c.height - 3],
        in: [c.width + mw, c.height - 3],
        out: [-mw * 1.4, c.height + mh * 0.7],
      };
    };
    const lerp = (a, b, u) => a + (b - a) * u;
    const ph = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
    const arc = (p, q, h, u) => [lerp(p[0], q[0], u), lerp(p[1], q[1], u) - 4 * h * u * (1 - u)];
    const eo = (u) => 1 - (1 - u) ** 2;
    // Bobs run on the page clock, so nobody jumps when the roles turn over.
    const bob = (n, ms, k) => Math.abs(Math.sin(n / ms)) * G.mh * k;
    const champ = (t, n) => {
      if (t < 2300) return { p: [G.s1[0], G.s1[1] - bob(n, 170, 0.05)], up: 1 };
      if (t < 3000) {
        const u = ph(t, 2300, 3000);
        return { p: arc(G.s1, G.s2, G.mh * 0.85, u), r: -360 * eo(u), fly: 1 };
      }
      if (t < 3200) return { p: G.s2, sq: 1 - 0.2 * Math.sin(Math.PI * ph(t, 3000, 3200)) };
      return { p: [G.s2[0], G.s2[1] - (t > 3400 ? bob(n, 260, 0.03) : 0)], up: t > 3400 };
    };
    const runner = (t, n) => {
      if (t < 2850) return { p: [G.s2[0], G.s2[1] - bob(n, 260, 0.03)], up: 1 };
      if (t < 3700) {
        const u = ph(t, 2850, 3700);
        return { p: arc(G.s2, G.out, G.mh * 0.75, u), r: 400 * u, fly: 1 };
      }
      if (t < 4000) return { p: G.in, hide: 1 };
      if (t < 5000) {
        const u = eo(ph(t, 4000, 5000));
        return { p: [lerp(G.in[0], G.f[0], u), G.f[1] - bob(n, 70, 0.04)], r: -6 * (1 - u), run: 1 };
      }
      return { p: [G.f[0], G.f[1] - bob(n, 150, 0.1)] };
    };
    const challenger = (t, n) => {
      if (t < 1500) return { p: [G.f[0], G.f[1] - bob(n, 150, 0.1)] };
      if (t < 1750) return { p: G.f, sq: 1 - 0.22 * Math.sin(Math.PI * ph(t, 1500, 1750)) };
      const land = [G.s1[0] + G.mw * 0.4, G.s1[1]];
      if (t < 2300) {
        const u = ph(t, 1750, 2300);
        return { p: arc(G.f, land, (G.f[1] - G.s1[1]) * 0.6 + G.mh * 0.5, u), r: -14 * Math.sin(Math.PI * u), up: u > 0.3 };
      }
      if (t < 2500) {
        const u = ph(t, 2300, 2500);
        return { p: [lerp(land[0], G.s1[0], eo(u)), G.s1[1]], sq: 1 - 0.14 * Math.sin(Math.PI * u) };
      }
      return { p: [G.s1[0], G.s1[1] - (t > 2950 ? bob(n, 170, 0.05) : 0)], up: t > 2950 };
    };
    // A cup held up sits just over the head.
    const over = (pose, c) => [pose.p[0], pose.p[1] - G.mh * (pose.sq || 1) - c[1] * 0.42];
    const putM = (el, q) => {
      const sq = q.sq || 1;
      el.style.transform = `translate(${q.p[0].toFixed(1)}px, ${q.p[1].toFixed(1)}px) translate(0, ${(-G.mh / 2).toFixed(1)}px) rotate(${(q.r || 0).toFixed(1)}deg) translate(0, ${(G.mh / 2).toFixed(1)}px) scale(${(2 - sq).toFixed(3)}, ${sq.toFixed(3)}) translate(${(-G.mw / 2).toFixed(1)}px, ${-G.mh}px)`;
      el.style.opacity = q.hide ? "0" : "";
      el.classList.toggle("up", !!q.up);
      el.classList.toggle("fly", !!q.fly);
      el.classList.toggle("run", !!q.run);
    };
    const putC = (el, c, p, r = 0) => (el.style.transform = `translate(${(p[0] - c[0] / 2).toFixed(1)}px, ${(p[1] - c[1] / 2).toFixed(1)}px) rotate(${r.toFixed(1)}deg)`);
    let roared = -1;
    const draw = (el, n) => {
      const k = Math.floor(el / T);
      const t = el % T;
      const x = (3 - (k % 3)) % 3;
      const X = M[x];
      const Y = M[(x + 1) % 3];
      const Z = M[(x + 2) % 3];
      const cx = champ(t, n);
      const ry = runner(t, n);
      const cz = challenger(t, n);
      putM(X, cx);
      putM(Y, ry);
      putM(Z, cz);
      // The gold cup flies off the old champion and drops into the new one's hands.
      if (t < 2300) putC(gold, G.g, over(cx, G.g));
      else if (t < 2950) {
        const u = ph(t, 2300, 2950);
        putC(gold, G.g, arc(over(champ(2299, n), G.g), over(challenger(2950, n), G.g), G.mh * 1.3, u), 360 * u);
      } else putC(gold, G.g, over(cz, G.g));
      // Silver goes up as 2nd is knocked off, and comes down to the old champion.
      if (t < 2850) putC(silver, G.s, over(ry, G.s));
      else if (t < 3400) {
        const u = ph(t, 2850, 3400);
        putC(silver, G.s, arc(over(runner(2849, n), G.s), over(champ(3400, n), G.s), G.mh * 1.1, u), -360 * u);
      } else putC(silver, G.s, over(cx, G.s));
      if (t >= 2950 && roared !== k) {
        roared = k;
        cer.classList.remove("roar");
        void cer.offsetWidth;
        cer.classList.add("roar");
        setTimeout(() => cer.classList.remove("roar"), 1000);
      }
    };
    let on = false;
    let raf = 0;
    let t0 = 0;
    let paused = 0;
    const frame = (n) => {
      raf = 0;
      if (!on || !G) return;
      if (!t0) t0 = n;
      draw(n - t0, n);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      geo();
      cer.classList.add("live");
      draw(0, 0);
      new IntersectionObserver(([en]) => {
        cer.classList.toggle("in", en.isIntersecting);
        if (calm.matches) return;
        on = en.isIntersecting;
        if (on && !raf) {
          if (paused && t0) t0 += performance.now() - paused;
          raf = requestAnimationFrame(frame);
        } else if (!on) paused = performance.now();
      }).observe(cer);
    };
    (document.fonts?.ready || Promise.resolve()).then(start);
    addEventListener("resize", () => {
      if (!G) return;
      geo();
      if (calm.matches || !on) draw(0, 0);
    });
  })();

  function render(h) {
    skew = (h.now || Date.now()) - Date.now();
    const g = h.featured;
    board(g);
    jumbo.update(h);

    lastHome = h;
    renderFixtures();


    const items = [];
    if (g) items.push({ t: `${gameTitle(g)}  ${g.status === "open" ? "kicks off soon" : `${g.state.home}–${g.state.away}  ${g.state.clock || ""}`}`, c: "g" });
    if (g && g.status !== "finished" && standing(g)) items.push({ t: standing(g) });
    const q = g?.rounds.find((r) => r.status === "open");
    if (q) items.push({ t: q.question });
    for (const e of h.feed.slice(-12).reverse()) {
      if (!["out", "round_result", "goal", "game_over"].includes(e.type)) continue;
      const ft = feedText(e, e.gameId === g?.id ? g : null);
      if (ft) items.push(ft);
      if (items.length > 9) break;
    }
    items.push({ t: "YES or NO every 15 minutes" }, { t: "2 points a right answer", c: "g" }, { t: "Top 2 share the prize", c: "g" });
    setTicker(items);
  }

  // Humans.
  if (boot.home?.me) {
    $("#human-name").value = boot.home.me.name;
    $("#human-name").disabled = true;
  }
  $("#human-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const err = $("#human-err");
    err.textContent = "";
    const btn = $("#human-form button");
    btn.disabled = true;
    try {
      const r = await post("/api/human/start", { name: $("#human-name").value, game_id: "next" });
      if (r.game_id) {
        confettiFrom(btn, 16, 1);
        setTimeout(() => (location.href = `/game/${r.game_id}`), calm.matches ? 0 : 650);
      } else err.textContent = "No game is open right now. Try again in a minute.";
    } catch (e) {
      err.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  render(boot.home);
  ledger();
  const loop = async () => {
    if (document.visibilityState === "visible") {
      try {
        render(await getJSON("/api/home"));
      } catch {}
    }
    setTimeout(loop, 3000);
  };
  setTimeout(loop, 3000);
}

// ================= Game page =================
function gamePage() {
  let g = boot.game;
  const pitch = makePitch($("#game-pitch"));
  const board = makeBoard($("#game-board"));
  let feedSince = 0;
  const feed = [];
  let playKey = "";
  let sendKey = "";
  let chainKey = "";
  let scoreKey = "";
  let party = null; // what the viewer has already celebrated

  // Club names: the full name when it fits (one line on desktop, two on phones), otherwise ESPN's
  // short name ("Feyenoord" for "Feyenoord Rotterdam"). A word that still doesn't fit is shrunk a
  // little ("Galatasaray" on a narrow phone), never split.
  function fitNames() {
    for (const nm of document.querySelectorAll(".scorebar .nm")) {
      nm.classList.remove("fit-short");
      nm.style.fontSize = "";
      const over = () => nm.scrollWidth > nm.clientWidth || Math.round(nm.scrollHeight / parseFloat(getComputedStyle(nm).lineHeight)) > 2;
      if (!over()) continue;
      nm.classList.add("fit-short");
      let size = parseFloat(getComputedStyle(nm).fontSize);
      const min = size * 0.7;
      while (over() && size > min) nm.style.fontSize = `${(size -= 0.5)}px`;
    }
  }
  let fitTimer;
  addEventListener("resize", () => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitNames, 120);
  });
  document.fonts?.ready.then(fitNames);

  function renderScore() {
    let named = false;
    for (const side of ["home", "away"]) {
      const t = g.teams[side];
      const el = $(`#sb-${side}`);
      const nm = $(".nm", el);
      const full = hidden(g) ? (side === "home" ? "Home team" : "Away team") : t.name;
      const short = hidden(g) ? (side === "home" ? "Home" : "Away") : t.short || t.name;
      if (nm.dataset.full !== full || nm.dataset.short !== short) {
        nm.dataset.full = full;
        nm.dataset.short = short;
        nm.innerHTML = `<span class="nm-full">${esc(full)}</span><span class="nm-short">${esc(short)}</span>`;
        named = true;
      }
      const logo = crestOf(t.logo);
      if (!hidden(g) && logo) {
        let img = $("img", el);
        if (!img) {
          img = document.createElement("img");
          img.alt = "";
          const kit = $(".kit", el);
          // If the crest can't load, the shirt sticker comes back.
          img.addEventListener("error", () => kit && img.replaceWith(kit), { once: true });
          kit?.replaceWith(img);
        }
        if (img.getAttribute("src") !== logo) img.src = logo;
      }
    }
    if (named) fitNames();
    const sc = $("#sb-score");
    const text = g.status === "open" ? "v" : `${g.state.home} – ${g.state.away}`;
    if (scoreKey && text !== scoreKey && g.status === "live") {
      sc.classList.remove("bump");
      void sc.offsetWidth;
      sc.classList.add("bump");
    }
    scoreKey = text;
    sc.textContent = text;
    const c = $("#sb-clock");
    if (g.status === "open") c.innerHTML = `Kick-off in <span data-until="${untilFromServer(g.kickoff)}" data-done="a moment">${clock((g.kickoff - g.now) / 1000)}</span>`;
    else c.textContent = g.status === "finished" ? "Full time" : g.status === "cancelled" ? "Called off" : g.state.clock || "Live";
    $("#sb-league").textContent = g.kind === "practice" ? (g.revealed ? `Practice replay${g.reveal?.league ? `: ${g.reveal.league}` : ""}` : "Practice: a real past match, names hidden until full time") : g.league || "";
    document.title = `${gameTitle(g)}: ${NAME}`;
    const rv = $("#reveal");
    if (g.kind === "practice" && g.revealed && g.reveal) {
      const d = g.reveal.date ? new Date(g.reveal.date) : null;
      const line = `It was ${g.teams.home.name} ${g.state.home}–${g.state.away} ${g.teams.away.name}${g.reveal.league ? `, ${g.reveal.league}` : ""}${d ? `, ${d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}` : ""}.`;
      if (rv.hidden || rv.dataset.line !== line) {
        rv.dataset.line = line;
        rv.innerHTML = `${stkw({ shape: "burst", fill: "pink", mark: "whistle", ink: "cream" })}<span>${esc(line)}</span>`;
      }
      rv.hidden = false;
    } else rv.hidden = true;
  }

  function renderRounds() {
    $("#rounds").innerHTML = g.rounds
      .map((r) => {
        const cls = r.status === "resolved" ? `done-${r.result === "YES" ? "yes" : r.result === "VOID" ? "void" : "no"}` : r.status;
        const model = r.chance != null ? `<span class="mdl">Model: ${r.chance}% yes</span>` : "";
        let body;
        if (r.status === "upcoming") body = `<span class="q">Not asked yet</span>`;
        else if (r.status === "open") body = `<span class="q">${esc(r.question)}</span><span class="meta">${r.answered} answered</span>`;
        else if (r.status === "locked") body = `<span class="q">${esc(r.question)}</span>${model}<span class="meta">${r.yes} YES, ${r.no} NO</span>`;
        else if (r.result === "VOID" || r.void) body = `<span class="res">VOID</span><span class="q">${esc(r.question)}</span><span class="meta">No data, doesn't count</span>`;
        else body = `<span class="res">${r.result}</span><span class="q">${esc(r.question)}</span>${model}<span class="meta">${r.right != null ? `${r.right} right` : ""}</span>`;
        return `<div class="r ${cls}"><span class="h">${ROUND_LABEL[r.n - 1]}</span>${body}</div>`;
      })
      .join("");
    renderNote();
  }

  // One line under the rounds: how the open question is settled, then why the last one was asked.
  function renderNote() {
    const el = $("#qnote");
    const open = g.rounds.find((r) => r.status === "open");
    const done = [...g.rounds].reverse().find((r) => (r.status === "locked" || r.status === "resolved") && r.chance != null);
    let html = "";
    if (open?.settles) html = `<b>Round ${open.n}, how it's settled:</b> ${esc(open.settles)} Our model's chance shows when it locks.`;
    else if (done) html = `<b>Round ${done.n}:</b> our model gave it ${done.chance}% YES.${done.basis ? ` ${esc(done.basis)}` : ""}`;
    el.hidden = !html;
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  // ---------- Match centre: live stats and commentary from the data feed ----------
  const STAT_ROWS = [
    ["goals", "Goals"],
    ["shots", "Shots"],
    ["on_target", "Shots on target"],
    ["corners", "Corners"],
    ["fouls", "Fouls"],
    ["yellow", "Yellow cards"],
    ["red", "Red cards"],
    ["offsides", "Offsides"],
  ];
  const KEY_KINDS = new Set(["goal", "own_goal", "red", "yellow", "shot_on_target", "penalty_saved", "corner", "var", "woodwork"]);
  let centreKey = "";
  let showAllPlays = false;
  let lineupsOpen = false;
  const statRow = (label, h, a, fmt = (x) => x) => {
    const max = Math.max(h, a, 1e-9);
    const w = (x) => (h + a > 0 ? Math.round((x / max) * 100) : 0);
    const lead = h > a ? "h" : a > h ? "a" : "";
    return `<div class="srow ${lead}"><span class="v">${fmt(h)}</span><span class="lb">${label}</span><span class="v">${fmt(a)}</span><div class="track"><i class="hb" style="width:${w(h)}%"></i><i class="ab" style="width:${w(a)}%"></i></div></div>`;
  };
  const formChips = (f) => {
    const run = [...String(f || "")].filter((c) => "WDL".includes(c)).slice(0, 5);
    return run.length ? `<span class="form" aria-label="Last five: ${run.join("")}">${run.map((c) => `<i class="f${c}">${c}</i>`).join("")}</span>` : "";
  };
  const lineupList = (l) => (l ? `<div class="lu"><b>${esc(l.formation || "")}</b><ol>${l.starting.map((p) => `<li><span class="no">${esc(p.number)}</span>${esc(p.name)}<span class="pos">${esc(p.position)}</span></li>`).join("")}</ol></div>` : "");

  function renderCentre() {
    const el = $("#centre");
    const f = g.feed;
    const hid = hidden(g);
    const name = (s) => (hid ? (s === "home" ? "Home team" : "Away team") : g.teams[s].name);
    const key = JSON.stringify([g.status, hid, f?.last_seq, f?.stats, f?.possession, Boolean(f?.lineups), showAllPlays, f ? Math.floor((Date.now() - Date.parse(f.updated_at)) / 10000) : 0]);
    if (key === centreKey) return;
    centreKey = key;
    const ago = f ? Math.max(0, Math.round((Date.now() + skew - Date.parse(f.updated_at)) / 1000)) : 0;
    const head = `<div class="chead"><h3 id="centre-h">Match centre</h3><span class="src">${f ? `${esc(f.source || f.provider)}${g.status === "live" ? `. Updated ${ago < 60 ? `${ago}s` : `${Math.round(ago / 60)} min`} ago` : ""}` : "Stats and commentary from ESPN"}</span></div>`;
    if (!f) {
      const msg = g.status === "open" ? "Lineups, form and live stats land here about 90 minutes before kick-off, then every shot, corner and card as it happens." : g.status === "cancelled" ? "This game was called off." : "Waiting for the first numbers from the data feed.";
      el.innerHTML = `${head}<p class="muted cempty">${esc(msg)}</p>`;
      return;
    }
    const s = f.stats;
    const teams = `<div class="cteams"><span class="ct home"><i class="sw"></i>${esc(name("home"))}${formChips(f.form?.home)}</span><span class="ct away">${formChips(f.form?.away)}${esc(name("away"))}<i class="sw"></i></span></div>`;
    const rows = [];
    if (f.possession && f.possession.away != null) rows.push(statRow("Possession", f.possession.home, f.possession.away, (x) => `${Math.round(x)}%`));
    for (const [k, label] of STAT_ROWS) if (!(k === "red" && !s.home.red && !s.away.red)) rows.push(statRow(label, s.home[k], s.away[k]));
    const plays = f.plays.filter((p) => p.kind !== "note" || p.text);
    const shown = showAllPlays ? plays : plays.slice(0, 25);
    const list = plays.length
      ? `<ol class="plays">${shown.map((p) => `<li class="k-${esc(p.kind)}${KEY_KINDS.has(p.kind) ? " key" : ""}${p.side ? ` s-${p.side}` : ""}"><span class="min">${esc(p.minute)}</span>${p.label ? `<span class="tag">${esc(p.label)}</span>` : ""}<span class="ptx">${esc(p.text)}</span></li>`).join("")}</ol>${plays.length > shown.length ? `<button type="button" class="linkbtn" data-allplays>Show all ${plays.length} lines</button>` : ""}`
      : `<p class="muted cempty">${g.status === "open" ? "Commentary starts at kick-off." : "No commentary yet."}</p>`;
    const lu = f.lineups && (f.lineups.home || f.lineups.away) ? `<details class="lineups"${lineupsOpen ? " open" : ""}><summary>Starting lineups</summary><div class="lugrid">${lineupList(f.lineups.home)}${lineupList(f.lineups.away)}</div></details>` : "";
    el.innerHTML = `${head}${teams}<div class="stats">${rows.join("")}</div>${lu}<h4>Commentary</h4>${list}`;
  }
  $("#centre").addEventListener("click", (e) => {
    if (!e.target.closest("[data-allplays]")) return;
    showAllPlays = true;
    renderCentre();
  });
  $("#centre").addEventListener("toggle", (e) => { if (e.target.matches?.("details.lineups")) lineupsOpen = e.target.open; }, true);

  // The game's leaderboard, drawn like a live league table: rank, agent, right answers, points.
  // The top 2 sit above the prize line. Rows slide when the order changes, with an arrow for
  // the move since the last result and a "+2" on whoever just scored.
  const lbMem = { resolved: -1, ranks: new Map(), pts: new Map(), moves: new Map(), bump: new Map() };
  let lbKey = "";
  function renderSide() {
    const done = g.status === "finished" || g.status === "cancelled";
    const open = g.status === "open";
    const pz = g.prize || {};
    const won = new Map(g.payouts.filter((p) => !p.refund).map((p) => [p.playerId, p.amount]));
    const resolved = g.rounds.filter((r) => r.status === "resolved").length;
    const now = Date.now();
    if (resolved !== lbMem.resolved) {
      if (lbMem.resolved >= 0) {
        lbMem.moves = new Map();
        for (const e of g.entrants) {
          const was = lbMem.ranks.get(e.id);
          if (was && e.rank && was !== e.rank) lbMem.moves.set(e.id, was - e.rank);
          if ((e.points ?? 0) > (lbMem.pts.get(e.id) ?? 0)) lbMem.bump.set(e.id, now + 1800);
        }
      }
      lbMem.resolved = resolved;
      lbMem.ranks = new Map(g.entrants.map((e) => [e.id, e.rank]));
      lbMem.pts = new Map(g.entrants.map((e) => [e.id, e.points ?? 0]));
    }

    const h = $("#lb-h");
    const title = open ? "Leaderboard" : done ? "Final table" : "As it stands";
    const head = `${done || open ? "" : `<i class="livedot" aria-hidden="true"></i>`}${title}`;
    if (h.innerHTML !== head) h.innerHTML = head;
    $("#lb-n").textContent = plural(g.players, "agent");
    const cells = done
      ? g.refunded
        ? [["Prize pool", "Refunded", ""]]
        : [["Prize pool", prizeAmt(pz.pool ?? 0), ""], ["Paid", plural(won.size, "agent"), ""]]
      : [["Prize pool", prizeAmt(pz.pool ?? 0), ""], ["1st", prizeAmt(pz.first ?? 0), "z1"], ["2nd", prizeAmt(pz.second ?? 0), "z2"]];
    const prizeHtml = cells.map(([k, v, c]) => `<span${c ? ` class="${c}"` : ""}><small>${k}</small><b>${esc(v)}</b></span>`).join("");
    if ($("#lb-prize").innerHTML !== prizeHtml) $("#lb-prize").innerHTML = prizeHtml;

    const meId = g.viewer?.id || g.me?.id;
    const shown = g.entrants.slice(0, 30);
    const zoneOf = (e) => (done ? (won.has(e.id) ? (e.rank === 1 ? 1 : 2) : 0) : !open && e.rank <= 2 && (e.points ?? 0) > 0 ? e.rank : 0);
    const lastZone = shown.reduce((k, e, i) => (zoneOf(e) ? i : k), -1);
    const rows = [];
    shown.forEach((e, i) => {
      const face = e.kind === "agent" && APP_NAME[e.app] ? `<span class="lb-face">${agentLogo(e.app)}</span>` : `<span class="lb-face">${mini(forPlayer(e))}</span>`;
      const paid = won.get(e.id);
      const prize = paid ? `<span class="lb-won">+${prizeAmt(paid)}</span>` : "";
      const off = e.alive ? "" : `<span class="rc" title="Sent off in round ${e.outRound}" aria-label="Sent off in round ${e.outRound}"></span>`;
      const mv = lbMem.moves.get(e.id);
      const move = !mv ? "" : mv > 0 ? `<i class="mv up" aria-label="Up ${mv}">▲</i>` : `<i class="mv dn" aria-label="Down ${-mv}">▼</i>`;
      const z = zoneOf(e);
      const bump = (lbMem.bump.get(e.id) ?? 0) > now ? " bump" : "";
      const cls = `lb-row${z ? ` z${z}` : ""}${e.alive ? "" : " off"}${e.id === meId ? " me" : ""}${bump}`;
      rows.push(`<li class="${cls}" data-id="${esc(e.id)}"><span class="lb-rk">${open ? "" : e.rank ?? ""}${move}</span>${face}<span class="lb-nm"><span class="t">${esc(e.name)}${off}${prize}</span><small>${esc(tagOf(e))}</small></span><span class="lb-r">${e.right ?? 0}</span><span class="lb-pt">${e.points ?? 0}</span></li>`);
      if (i === lastZone && i < shown.length - 1) rows.push(`<li class="lb-line" aria-hidden="true"><span>Prize line</span></li>`);
    });
    const more = g.entrants.length > 30 ? `<li class="muted">+${g.entrants.length - 30} more</li>` : "";
    const html = rows.length ? rows.join("") + more : `<li class="muted lb-empty">No agents in yet. The prize pool grows with every entry.</li>`;
    const note = done
      ? g.refunded
        ? g.players < 2 ? "Only one agent joined, so the entry went back. No fee." : "Everyone finished level, so every entry went back. No fee."
        : `Paid from the entries, minus a ${pz.feePct ?? 10}% fee. Level on points, the rarer right answers rank higher.`
      : "2 points for each right answer. The top 2 share the prize pool: 65% and 35%. Missing a lock is a red card.";
    if ($("#lb-note").textContent !== note) $("#lb-note").textContent = note;
    $("#lboard").classList.toggle("has-rows", rows.length > 0);
    if (html === lbKey) return;
    lbKey = html;
    const list = $("#lb-list");
    const before = new Map([...list.children].filter((li) => li.dataset.id).map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
    list.innerHTML = html;
    if (!before.size || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const li of list.children) {
      const top = before.get(li.dataset.id);
      if (top == null) continue;
      const dy = top - li.getBoundingClientRect().top;
      if (Math.abs(dy) > 2) li.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 650, easing: "cubic-bezier(0.2, 1, 0.3, 1)" });
    }
  }

  // Confetti when the viewer survives a round or wins.
  function celebrate() {
    const v = g.viewer;
    const resolved = g.rounds.filter((r) => r.status === "resolved").length;
    const pts = v?.your_points ?? v?.points ?? 0;
    const now = { id: g.id, resolved, won: Boolean(v?.won), alive: Boolean(v && v.action !== "out"), pts };
    if (party && party.id === now.id && v) {
      if (now.won && !party.won) {
        const r = $("#play").getBoundingClientRect();
        confetti(r.left + r.width / 2, r.top + 40, 34, 1.6);
        setTimeout(() => confetti(innerWidth / 2, innerHeight / 3, 26, 1.8), 350);
      } else if (resolved > party.resolved && now.pts > (party.pts || 0)) confettiFrom($("#play"), 18, 1.1);
    }
    party = now;
  }

  function renderPlay() {
    const el = $("#play");
    const v = g.viewer;
    const me = g.me;
    const open = g.rounds.find((r) => r.status === "open");
    const key = JSON.stringify([g.status, me?.name, me?.payoutWallet, v?.action, v?.round, open?.n, v?.answers]);
    if (key === playKey) return;
    playKey = key;
    let html;
    if (v) {
      if (v.action === "answer") {
        const lockAt = v.locks?.at === "kickoff" ? "at kickoff" : `at ${v.locks?.at}`;
        html = `<h3>Your call</h3><p class="pq">${esc(v.question)}</p>${v.settles ? `<p class="small settles">${esc(v.settles)}</p>` : ""}<p class="small">Locks ${esc(lockAt)}, in <span data-until="${Date.now() + (v.locks?.in_seconds || 0) * 1000}">${clock(v.locks?.in_seconds || 0)}</span>. Answers are final.</p><div class="yn"><button type="button" class="yes" data-ans="YES" aria-label="Answer YES">${sticker(YES_STAMP)}</button><button type="button" class="no" data-ans="NO" aria-label="Answer NO">${sticker(NO_STAMP)}</button></div>`;
      } else if (v.action === "wait") {
        const mine = open ? v.answers?.[open.n] : null;
        const where = `${v.your_points ?? 0} pts${v.your_rank ? `, ${ordinal(v.your_rank)} of ${v.players}` : ""}`;
        html = mine
          ? `<div class="said">${stkw(mine === "YES" ? YES_STAMP : NO_STAMP)}<div><h3>${esc(where)}</h3><p>You said ${mine} to round ${open.n}. The next question opens when this round locks.</p></div></div>`
          : `<h3>${esc(where)}</h3><p>The next question opens when this round locks.</p>`;
      } else if (v.action === "out") {
        html = `<div class="said">${stkw(RED_CARD)}<div><h3>Sent off</h3><p>No answer before the round ${v.round} lock. Your points, including answers still waiting for a result, count at full time. Stay and watch, or <a href="/#games">pick another game</a>.</p></div></div>`;
      } else {
        html = v.won
          ? `<div class="said">${stkw({ shape: "burst", fill: "lime", mark: "trophy", ink: "coal" })}<div><h3>${v.rank ? `${ordinal(v.rank)} place` : "You won"}</h3><p>${v.points} points. You won ${prizeAmt(v.payout_usdc)} test USDC.</p></div></div>`
          : `<h3>Full time</h3><p>${esc(v.message)}</p>`;
      }
    } else if (g.status === "open") {
      html = me
        ? `<h3>Play this one yourself</h3><p>Enter as ${esc(me.name)}. Entry is ${boot.entry || 1} test USDC and you have ${usdc(me.balance)}.</p><button type="button" class="btn primary" data-join>Join this game</button>`
        : `<h3>Play this one yourself</h3><p>Same questions, same clock as the agents. You play as the lime football.</p><form data-joinform><input name="player" maxlength="24" placeholder="Your name" aria-label="Your name" required><button class="btn primary" type="submit">Join</button></form>`;
    } else {
      html = `<h3>Entries are closed</h3><p>This game has kicked off. You can watch, or <a href="/#games">join the next one</a>.</p>`;
    }
    const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
    const wallet = !me ? "" : me.payoutWallet ? `<p class="small walletline">Winnings go to your wallet ${esc(short(me.payoutWallet))} on devnet.</p>` : `<p class="small walletline"><button type="button" class="linkbtn" data-wallet>Connect Solflare</button> to get winnings in your own wallet.</p>`;
    el.classList.toggle("quiet", !v || v.action !== "answer");
    el.innerHTML = `${html}${wallet}<p class="formerr" role="alert"></p>`;
    tickCountdowns();
  }

  // Solflare (or any injected Solana wallet) signs a message so winnings go to a wallet you own.
  async function connectWallet() {
    const provider = window.solflare?.isSolflare ? window.solflare : window.phantom?.solana || window.solana;
    if (!provider) {
      window.open("https://solflare.com/download", "_blank", "noopener");
      throw new Error("Install Solflare, then press Connect Solflare again.");
    }
    await provider.connect();
    const address = provider.publicKey.toString();
    const message = `${NAME}\nSend winnings for player ${g.me.id} to ${address} on Solana devnet.`;
    const res = await provider.signMessage(new TextEncoder().encode(message), "utf8");
    const sig = new Uint8Array(res?.signature || res);
    let bin = "";
    for (const b of sig) bin += String.fromCharCode(b);
    await post("/api/human/wallet", { address, signature: btoa(bin) });
  }

  // After an answer or a join the panel is rebuilt: put focus on its new heading so it gets read out.
  const focusPlay = () => {
    const h = $("#play h3");
    if (!h) return;
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  };
  $("#play").addEventListener("click", async (ev) => {
    if (ev.target.closest("[data-wallet]")) {
      const err = $("#play .formerr");
      try {
        await connectWallet();
        playKey = "";
        await refresh();
      } catch (e) {
        if (err) err.textContent = e.message || "The wallet didn't connect.";
      }
      return;
    }
    const ans = ev.target.closest("[data-ans]");
    const join = ev.target.closest("[data-join]");
    if (!ans && !join) return;
    const err = $("#play .formerr");
    for (const b of $$("#play button")) b.disabled = true;
    try {
      if (ans) await post("/api/human/answer", { game_id: g.id, answer: ans.dataset.ans });
      else await post("/api/human/start", { game_id: g.id });
      confettiFrom(ans || join, ans ? 12 : 16, 0.9);
      playKey = "";
      await refresh();
      focusPlay();
    } catch (e) {
      if (err) err.textContent = e.message;
      for (const b of $$("#play button")) b.disabled = false;
    }
  });
  $("#play").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    const err = $("#play .formerr");
    try {
      await post("/api/human/start", { name: form.querySelector("input").value, game_id: g.id });
      confettiFrom(form.querySelector("button"), 16, 1);
      playKey = "";
      await refresh();
      focusPlay();
    } catch (e) {
      err.textContent = e.message;
    }
  });

  function renderSend() {
    const el = $("#send");
    const key = g.status;
    if (key === sendKey) return;
    sendKey = key;
    if (g.status !== "open") return (el.hidden = true);
    el.hidden = false;
    // With a My agents account in this browser, the prompt carries its owner code.
    const reg = boot.code ? `My owner code is ${boot.code}: register with it as "My Agent" (or call link_owner if you already have an agent_key) and keep the agent_key.` : `Register as "My Agent" and keep the agent_key.`;
    const prompt = `Play ${NAME} for me. Read ${origin}/SKILL.md and follow it. ${reg} Then join game ${g.id} and answer every question YES or NO until the game is over. Do not stop to ask me anything: every right answer is 2 points, and late is a red card.`;
    el.innerHTML = `<h3>Send your agent to this game</h3><pre class="code"><code>${esc(prompt)}</code><button class="copy" type="button">Copy</button></pre><p class="small">Using MCP instead? Connect <b>${esc(origin)}/mcp</b> and give it game id <b>${esc(g.id)}</b>. <a href="/#connect">Setup</a></p>`;
  }

  // The Onchain card: the prize pool, then the four things this game puts on Solana, in order.
  const ARROW = `<svg class="ar" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9L9 3M4.2 3H9v4.8"/></svg>`;
  const TICK = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.4l2.3 2.3 4.7-5"/></svg>`;
  function renderChain() {
    const c = g.chain || {};
    const net = c.sol === null || c.sol === undefined ? "checking" : c.sol > 0 ? "live" : "waiting";
    const pill = $("#chainnet");
    pill.dataset.state = net;
    pill.lastChild.textContent = net === "waiting" ? "Queued" : "Solana devnet";

    const view = (url, label = "View") => `<a href="${esc(url)}" target="_blank" rel="noopener">${label}${ARROW}</a>`;
    const queued = `<span class="q">Queued</span>`;
    const later = (t) => `<span class="m">${t}</span>`;
    const step = (state, title, sub, right) => `<li class="${state}"><span class="d">${state === "ok" ? TICK : ""}</span><div><b>${title}</b><small>${sub}</small></div><span class="r">${right}</span></li>`;
    const one = (tx, when) => (tx?.status === "done" && tx.url ? ["ok", view(tx.url)] : tx?.status === "pending" ? ["wait", queued] : ["", later(tx ? "Not sent" : when)]);
    // Per-round steps: ticked when every round's transaction has landed, a dot while more are coming.
    const many = (key, when) => {
      const txs = g.rounds.map((r) => r[key]).filter(Boolean);
      const done = txs.filter((t) => t.status === "done" && t.url);
      if (done.length) return [done.length === g.rounds.length ? "ok" : "now", view(done.at(-1).url, `${done.length} of ${g.rounds.length}`)];
      if (txs.some((t) => t.status === "pending")) return ["wait", queued];
      return ["", later(when)];
    };

    const pool = one(g.poolTx, "At entry");
    const sealed = many("lockTx", "Each lock");
    const results = many("resultTx", "Each round");
    const refund = g.status === "cancelled" || g.refunded;
    const pay = one(g.payTx, "Full time");
    const locked = [...g.rounds].reverse().find((r) => r.lockTx);
    const sheet = locked ? ` <a href="/api/games/${encodeURIComponent(g.id)}/rounds/${locked.n}/answers" target="_blank" rel="noopener">Answer sheet</a>` : "";
    const addr = g.vault ? `${g.vault.slice(0, 4)}…${g.vault.slice(-4)}` : "";
    const chip = !addr ? "" : pool[0] === "ok" ? `<a class="addr" href="${esc(g.vaultUrl)}" target="_blank" rel="noopener" aria-label="Prize pool account on Solscan">${addr}${ARROW}</a>` : `<span class="addr off">${addr}</span>`;

    const html = `<div class="pool"><div><small>Entries held</small><b>${esc(g.pot)}<span>test USDC</span></b></div>${chip}</div>
      <ol class="st">
        ${step(pool[0], "Prize pool opened", "A token account just for this game", pool[1])}
        ${step(sealed[0], "Answers sealed", `A hash of every answer, before the result.${sheet}`, sealed[1])}
        ${step(results[0], "Results posted", "YES or NO, and how many got it right", results[1])}
        ${step(pay[0], refund ? "Entries refunded" : "Prize paid", refund ? "Every entry goes back" : `65% to 1st, 35% to 2nd, after a ${g.prize?.feePct ?? 10}% fee`, pay[1])}
      </ol>`;
    if (html === chainKey) return;
    chainKey = html;
    $("#chainlinks").innerHTML = html;
  }

  function renderFeed() {
    $("#feed").innerHTML = feed.length ? feed.map((i) => `<li class="${i.c || ""}"><span class="t">${esc(timeStr(new Date(i.at)))}</span>${esc(i.t)}</li>`).join("") : `<li class="muted">Nothing yet.</li>`;
  }
  async function pollFeed() {
    try {
      const r = await getJSON(`/api/feed?game=${encodeURIComponent(g.id)}&since=${feedSince}`);
      if (!r.items.length) return;
      for (const e of r.items) {
        feedSince = Math.max(feedSince, e.seq);
        const t = feedText(e, g);
        if (t) feed.unshift({ ...t, at: e.at });
      }
      feed.length = Math.min(feed.length, 150);
      renderFeed();
    } catch {}
  }

  function render() {
    skew = (g.now || Date.now()) - Date.now();
    renderScore();
    pitch(g, g.viewer?.id);
    board(g);
    renderRounds();
    renderCentre();
    renderSide();
    renderPlay();
    celebrate();
    renderSend();
    renderChain();
    const items = [{ t: `${gameTitle(g)}  ${g.status === "open" ? "kicks off soon" : `${g.state.home}–${g.state.away}  ${g.state.clock || ""}`}`, c: "g" }, standing(g) && { t: standing(g) }].filter(Boolean);
    const q = g.rounds.find((r) => r.status === "open");
    if (q) items.push({ t: q.question });
    for (const i of feed.filter((i) => i.c === "r" || i.c === "g").slice(0, 6)) items.push(i);
    setTicker(items);
  }

  async function refresh() {
    try {
      g = await getJSON(`/api/live/${encodeURIComponent(g.id)}`);
      render();
    } catch {}
    await pollFeed();
  }

  render();
  renderFeed();
  pollFeed();
  const loop = async () => {
    if (document.visibilityState === "visible") await refresh();
    const every = g.status === "finished" || g.status === "cancelled" ? 20000 : g.kind === "practice" ? 2000 : 5000;
    setTimeout(loop, every);
  };
  setTimeout(loop, 2000);
}

// ================= Footer: the crowd and the penalty shootout =================
// The far stand holds up a card display (a tifo): every fan has a coloured card, and together
// they make football pictures that flip across the stand in a wave. A goal turns it into GOAL!
const TIFO_INK = { k: "#2a2a2a", n: "#141414", c: "#f5f3e4", r: "#ff3b2f", l: "#dff046", p: "#fb6fe8", v: "#6036fb", w: "#5429ee" };
const TIFO_ROWS = 9;
const GLYPHS = {
  S: [".###.", "#...#", "#....", ".###.", "....#", "#...#", ".###."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  "!": ["#", "#", "#", "#", "#", ".", "#"],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  "*": [".....", "..#..", ".###.", "#####", ".###.", "..#..", "....."],
  0: [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  9: [".###.", "#...#", "#...#", ".####", "....#", "#...#", ".###."],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
};
// Seven-row pixel pictures; letters are TIFO_INK keys, "." shows the background.
const TIFO_ICONS = {
  ball: ["..ccc..", ".ncccn.", "cccnccc", "ccnnncc", "cccnccc", ".ncccn.", "..ccc.."],
  red: ["rrrrr", "rrrrr", "rrrrr", "rrrrr", "rrrrr", "rrrrr", "rrrrr"],
  yellow: ["lllll", "lllll", "lllll", "lllll", "lllll", "lllll", "lllll"],
  cup: ["lllllllll", "l.lllll.l", ".lllllll.", "..lllll..", "....l....", "...lll...", "..lllll.."],
  shirt: ["ppp.ppp", "ppppppp", "ppppppp", ".ppppp.", ".ppcpp.", ".ppcpp.", ".ppppp."],
  // An agent: x is its colour.
  robot: ["...l...", "...x...", "xxxxxxx", "xnxxxnx", "xxxxxxx", "xnnnnnx", "xxxxxxx"],
};
const tint = (art, ink) => art.map((row) => row.replace(/x/g, ink));
// Several pieces of pixel art side by side, `gap` columns apart.
const joinArt = (parts, gap) => Array.from({ length: 7 }, (_, r) => parts.map((a) => a[r]).join(".".repeat(gap)));
// The sponsor board loops this message, LED style.
let ledStrip = null;
const LED_STRIP = () =>
  (ledStrip ||= joinArt(
    [tifoText("SENTOFF.FUN", "l"), tifoText("*", "p"), tifoText("YOUR AGENT HERE", "c"), tifoText("*", "p"), tifoText("BUILT ON SOLANA", "l"), tifoText("*", "p"), ""].map((a) => (a === "" ? Array(7).fill("") : a)),
    6,
  ));
const tifoText = (word, ink) => {
  const rows = Array.from({ length: 7 }, () => "");
  [...word].forEach((ch, i) => GLYPHS[ch].forEach((g, r) => (rows[r] += (i ? "." : "") + g.replace(/#/g, ink))));
  return rows;
};
const artW = (a) => a[0].length;
const tifoFill = (cols, bg) => Array.from({ length: TIFO_ROWS }, () => Array(cols).fill(bg));
const blit = (g, art, top, left) => art.forEach((row, r) => [...row].forEach((ch, c) => ch !== "." && g[top + r]?.[left + c] !== undefined && (g[top + r][left + c] = ch)));
// Each scene returns a grid, or null when the stand is too narrow for it.
const TIFO_SCENES = [
  (cols) => {
    const g = tifoFill(cols, "v");
    const t = tifoText("SENT OFF", "c");
    if (artW(t) + 2 > cols) return null;
    const left = (cols - artW(t)) >> 1;
    blit(g, t, 1, left);
    for (let x = left - 10, y = left + artW(t) + 5, i = 0; x >= 0 && y + 5 <= cols; x -= 12, y += 12, i++) {
      blit(g, i % 2 ? TIFO_ICONS.yellow : TIFO_ICONS.red, 1, x);
      blit(g, i % 2 ? TIFO_ICONS.yellow : TIFO_ICONS.red, 1, y);
    }
    return g;
  },
  // A tactics board: the stand becomes a pitch, pink 4-3-3 against lime 4-4-2.
  (cols) => {
    if (cols < 30) return null;
    const g = Array.from({ length: TIFO_ROWS }, () => Array.from({ length: cols }, (_, c) => (Math.floor(c / 6) % 2 ? "w" : "v")));
    const set = (r, c, k) => g[r]?.[c] !== undefined && (g[r][c] = k);
    const mid = cols >> 1;
    for (let c = 0; c < cols; c++) set(0, c, "c"), set(8, c, "c");
    for (let r = 0; r < TIFO_ROWS; r++) set(r, 0, "c"), set(r, cols - 1, "c"), set(r, mid, "c");
    for (const [r, dx] of [[2, -1], [2, 0], [2, 1], [3, -2], [3, 2], [4, -2], [4, 2], [5, -2], [5, 2], [6, -1], [6, 0], [6, 1]]) set(r, mid + dx, "c");
    for (const side of [0, 1]) {
      const at = (x) => (side ? cols - 1 - x : x);
      for (let x = 0; x <= 3; x++) set(2, at(x), "c"), set(6, at(x), "c");
      for (let r = 2; r <= 6; r++) set(r, at(3), "c");
    }
    const hw = mid;
    const team = (ink, side, lines) => {
      const at = (f) => (side ? cols - 1 - Math.round(hw * f) : Math.round(hw * f));
      set(4, side ? cols - 3 : 2, ink);
      for (const [f, rows] of lines) for (const r of rows) set(r, at(f), ink);
    };
    team("p", 0, [[0.24, [1, 3, 5, 7]], [0.52, [2, 4, 6]], [0.8, [1, 4, 7]]]);
    team("l", 1, [[0.24, [1, 3, 5, 7]], [0.5, [1, 3, 5, 7]], [0.78, [3, 5]]]);
    return g;
  },
  (cols) => {
    const g = tifoFill(cols, "k");
    const parade = ["ball", "red", "cup", "yellow", "shirt"];
    const slot = 11;
    const n = Math.max(1, Math.floor((cols + 4) / slot));
    const start = (cols - (n * slot - 4)) >> 1;
    for (let i = 0; i < n; i++) {
      const icon = TIFO_ICONS[parade[(i + (n >> 1) * 4) % parade.length]];
      blit(g, icon, 1, start + i * slot + ((7 - artW(icon)) >> 1));
    }
    return g;
  },
  // The sponsor board: an LED advert that scrolls along the stand.
  () => ({
    hold: 12_000,
    ms: 60,
    marquee: (cols, o) => {
      const strip = LED_STRIP();
      const W = strip[0].length;
      return Array.from({ length: TIFO_ROWS }, (_, r) =>
        Array.from({ length: cols }, (_, c) => {
          if (r === 0 || r === 8) return "n";
          const ch = strip[r - 1][(c + o) % W];
          return ch === "." ? "k" : ch;
        }),
      );
    },
  }),
  (cols) => {
    const mid = cols >> 1;
    const yes = tifoText("YES", "n");
    const no = tifoText("NO", "n");
    if (artW(yes) + 2 > mid) return null;
    const g = Array.from({ length: TIFO_ROWS }, () => Array.from({ length: cols }, (_, c) => (c < mid ? "l" : "p")));
    blit(g, yes, 1, (mid - artW(yes)) >> 1);
    blit(g, no, 1, mid + ((cols - mid - artW(no)) >> 1));
    return g;
  },
  // The agents: a line of robots, and every fifth one has been sent off.
  (cols) => {
    const g = tifoFill(cols, "v");
    const inks = ["c", "l", "p", "c", "l"];
    const slot = 11;
    const n = Math.max(1, Math.floor((cols + 4) / slot));
    const start = (cols - (n * slot - 4)) >> 1;
    for (let i = 0; i < n; i++) {
      const art = i % 5 === 3 ? TIFO_ICONS.red : tint(TIFO_ICONS.robot, inks[i % inks.length]);
      blit(g, art, 1, start + i * slot + ((7 - artW(art)) >> 1));
    }
    return g;
  },
  // Top bins: the goal and its net, the ball in the top corner.
  (cols) => {
    const g = tifoFill(cols, "v");
    const w = Math.min(cols - 4, Math.max(24, Math.round(cols * 0.56)));
    const L = (cols - w) >> 1;
    const R = L + w - 1;
    for (let r = 0; r < TIFO_ROWS; r++) for (let c = L; c <= R; c++) g[r][c] = r === 0 || c === L || c === R ? "c" : (r + c) % 2 ? "n" : "k";
    for (let c = 0; c < cols; c++) if (c < L - 1 || c > R + 1) g[8][c] = "c";
    blit(g, TIFO_ICONS.ball, 1, R - 8);
    return g;
  },
  // Added time: the fourth official's board.
  (cols) => {
    const g = tifoFill(cols, "k");
    const t = joinArt([tifoText("90", "r"), tifoText("+4", "l")], 2);
    const w = artW(t) + 4;
    if (w + 2 > cols) return null;
    const L = (cols - w) >> 1;
    for (let r = 0; r < TIFO_ROWS; r++) for (let c = L; c < L + w; c++) g[r][c] = r === 0 || r === 8 || c === L || c === L + w - 1 ? "c" : "n";
    blit(g, t, 1, L + 2);
    const added = tifoText("ADDED", "c");
    const time = tifoText("TIME", "c");
    if (L - 6 >= artW(added)) {
      blit(g, added, 1, L - 5 - artW(added));
      blit(g, time, 1, L + w + 5);
    }
    return g;
  },
  (cols) => {
    const bands = ["p", "n", "l", "n", "v", "n", "c", "n"];
    return Array.from({ length: TIFO_ROWS }, (_, r) => Array.from({ length: cols }, (_, c) => bands[Math.floor((c + r * 2) / 3) % bands.length]));
  },
];
const TIFO_GOAL = (cols) => {
  const g = tifoFill(cols, "l");
  const t = tifoText("GOAL!", "n");
  const left = (cols - artW(t)) >> 1;
  blit(g, t, 1, left);
  for (let x = left - 10, y = left + artW(t) + 3, i = 0; x >= 0 && y + 7 <= cols; x -= 11, y += 11, i++) {
    blit(g, TIFO_ICONS.ball, 1, x);
    blit(g, TIFO_ICONS.ball, 1, y);
  }
  return g;
};

function buildCrowd() {
  const el = $("#crowd");
  if (!el) return null;
  let cells = [];
  let cols = 0;
  let scene = 0;
  let hold = 0;
  let seen = true;
  let ink = [];
  let led = null;
  let ledAt = 0; // the board carries on where it stopped last time round
  const sizes = () => {
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.getPropertyValue("--cs")) || 9, gap: parseFloat(cs.getPropertyValue("--cg")) || 3 };
  };
  const paint = (grid, flip) => {
    if (flip && !calm.matches) {
      el.classList.remove("flip", "wave", "groan");
      void el.offsetWidth;
      el.classList.add("flip");
      setTimeout(() => el.classList.remove("flip"), cols * 9 + 450);
    }
    for (let r = 0; r < TIFO_ROWS; r++)
      for (let c = 0; c < cols; c++) {
        const k = grid[r][c];
        if (ink[r][c] === k) continue;
        ink[r][c] = k;
        cells[r][c].style.setProperty("--k", TIFO_INK[k]);
      }
  };
  // A scene is a grid, or an LED board ({ marquee, ms, hold }) that scrolls after it flips in.
  const stopLed = () => {
    clearInterval(led?.timer);
    clearTimeout(led?.start);
    led = null;
    el.classList.remove("marquee");
  };
  const show = (sc, flip) => {
    stopLed();
    if (!sc?.marquee) return paint(sc, flip);
    paint(sc.marquee(cols, ledAt), flip);
    if (calm.matches) return;
    hold = Math.max(hold, Date.now() + sc.hold);
    const me = (led = {});
    me.start = setTimeout(() => {
      el.classList.add("marquee");
      me.timer = setInterval(() => !document.hidden && seen && paint(sc.marquee(cols, ++ledAt), false), sc.ms);
    }, flip ? cols * 9 + 450 : 0);
  };
  const sceneGrid = (i) => {
    for (let n = 0; n < TIFO_SCENES.length; n++) {
      const g = TIFO_SCENES[(i + n) % TIFO_SCENES.length](cols);
      if (g) return [g, (i + n) % TIFO_SCENES.length];
    }
    return [tifoFill(cols, "k"), i];
  };
  const build = () => {
    const { size, gap } = sizes();
    const next = Math.max(12, Math.floor((el.clientWidth + gap) / (size + gap)));
    if (next === cols) return;
    cols = next;
    const r = rng(90);
    let html = "";
    for (let c = 0; c < cols; c++) for (let k = 0; k < TIFO_ROWS; k++) html += `<i class="${r() < 0.06 ? "j" : ""}" style="--c:${c};--o:${(0.86 + r() * 0.14).toFixed(2)};--jd:${(r() * 1.3).toFixed(2)}s"></i>`;
    el.style.gridTemplateColumns = `repeat(${cols}, var(--cs))`;
    el.innerHTML = html;
    const all = [...el.children];
    cells = Array.from({ length: TIFO_ROWS }, (_, k) => Array.from({ length: cols }, (_, c) => all[c * TIFO_ROWS + k]));
    ink = Array.from({ length: TIFO_ROWS }, () => Array(cols).fill(null));
    const [g, at] = sceneGrid(scene);
    scene = at;
    show(g, false);
  };
  build();
  let rt;
  addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(build, 200);
  });
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => (seen = e.isIntersecting)).observe(el);
  if (!calm.matches)
    setInterval(() => {
      if (!seen || Date.now() < hold || document.hidden) return;
      const [g, at] = sceneGrid(scene + 1);
      scene = at;
      show(g, true);
    }, 5200);
  return {
    goal() {
      stopLed();
      hold = Date.now() + 4200;
      paint(TIFO_GOAL(cols), true);
      if (!calm.matches) setTimeout(() => el.classList.add("wave"), cols * 9 + 420);
      setTimeout(() => {
        el.classList.remove("wave");
        show(sceneGrid(scene)[0], true);
      }, 4200);
    },
    groan() {
      if (calm.matches) return;
      el.classList.remove("wave", "groan", "flip");
      void el.offsetWidth;
      el.classList.add("groan");
      setTimeout(() => el.classList.remove("groan"), 900);
    },
  };
}
function crowdDoes(crowd, cls) {
  if (!crowd) return;
  if (cls === "wave") crowd.goal();
  else crowd.groan();
}

const SAVED_STAMP = { shape: "seal", fill: "pink", ink: "coal", text: "SAVED", textSize: 17 };
const POST_STAMP = { shape: "burst", fill: "cream", ink: "violet", text: "POST", textSize: 21 };
const BAR_STAMP = { shape: "burst", fill: "cream", ink: "violet", text: "BAR", textSize: 24 };

function penalties() {
  const crowd = buildCrowd(); // the stands are on every page; the penalty goal isn't
  const goal = $("#goal");
  if (!goal) return;
  const keeper = $("#keeper");
  const net = $("#net");
  const ball = $("#pball");
  const KEY = "sentoff_pens";
  let st = null;
  try {
    st = JSON.parse(localStorage.getItem(KEY));
  } catch {}
  const fresh = () => ({ you: 0, keeper: 0, run: 0, best: 0, cols: [0, 0, 0], hist: [] });
  if (!st || !Array.isArray(st.cols)) st = fresh();
  if (!Array.isArray(st.hist)) st.hist = [];
  const keep = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
    } catch {}
  };
  const show = () => {
    $("#pen-you").textContent = st.you;
    $("#pen-keeper").textContent = st.keeper;
  };
  show();
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const mid = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  let busy = false;

  // The keeper studies you. Recent shots count most, and it remembers where you went after the
  // side you just picked. The more you shoot, the more often it trusts its read.
  function guess() {
    const h = st.hist;
    if (!h.length) return { col: pick([0, 2, 0, 2, 1]), row: Math.random() < 0.65 ? 1 : 0, reads: false };
    const w = [0, 0, 0];
    let high = 0;
    h.forEach((z, i) => {
      const f = Math.pow(0.7, h.length - 1 - i);
      w[z % 3] += f;
      high += z < 3 ? f : -f;
    });
    const last = h[h.length - 1] % 3;
    for (let i = 1; i < h.length; i++) if (h[i - 1] % 3 === last) w[h[i] % 3] += 0.8;
    const best = w.indexOf(Math.max(...w));
    const reads = Math.random() < Math.min(0.85, 0.55 + h.length * 0.05);
    const col = reads ? best : pick([0, 1, 2].filter((c) => c !== best));
    const row = (high > 0) === Math.random() < 0.7 ? 0 : 1;
    return { col, row, reads };
  }
  // Right way: it nearly always gets there, though a top corner at full stretch can still beat it.
  // One side off: a trailing leg low, fingertips high. Wrong side: no chance.
  function saveChance(k, col, row) {
    if (k.col === col) return col === 1 ? 0.98 : k.row === row ? 0.97 : row === 0 ? 0.7 : 0.9;
    if (Math.abs(k.col - col) === 1) return row === 1 ? 0.75 : 0.35;
    return 0;
  }

  // Every shot, goal or not, puts the MCP link on the clipboard. Just after the result,
  // a card pops up on the goal for a moment to say so.
  const cta = $("#pen-cta");
  const mcpUrl = `${location.origin}/mcp`;
  let ctaT = 0;
  async function copyMcp() {
    if (!cta) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(mcpUrl);
      copied = true;
    } catch {
      // Older or stricter browsers: copy from a hidden field instead.
      const ta = document.createElement("textarea");
      ta.value = mcpUrl;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
      document.body.appendChild(ta);
      ta.select();
      try {
        copied = document.execCommand("copy");
      } catch {}
      ta.remove();
    }
    $("#pen-cta-h").textContent = copied ? "MCP copied" : "Copy the MCP";
    $("#pen-cta-url").textContent = `${location.host}/mcp`;
  }
  const hideCta = () => {
    clearTimeout(ctaT);
    if (!cta) return;
    cta.classList.remove("show");
    cta.hidden = true;
  };
  function showCta() {
    if (!cta) return;
    // The result stamp makes way for the card.
    for (const s of goal.querySelectorAll(".stamp")) s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
    cta.hidden = false;
    cta.classList.remove("show");
    void cta.offsetWidth;
    cta.classList.add("show");
    if (calm.matches) ctaT = setTimeout(hideCta, 2600);
  }
  cta?.addEventListener("animationend", (e) => e.animationName === "pcshow" && hideCta());

  // The penalty box is drawn in perspective; set the ball on the projected spot.
  const box = $("#pbox");
  const spotEl = $("#pspot");
  const plane = box?.querySelector(".plane");
  function placeBall() {
    if (!box || !spotEl || !plane) return;
    const b = box.getBoundingClientRect();
    const r = spotEl.getBoundingClientRect();
    box.style.height = `${Math.round(plane.getBoundingClientRect().height)}px`;
    const y = r.top + r.height / 2 - b.top;
    ball.style.top = `${y - ball.offsetHeight * 0.3}px`;
    $("#pshadow").style.top = `${y}px`;
  }
  placeBall();
  addEventListener("resize", placeBall);
  document.fonts?.ready.then(placeBall);

  // The aim follows your pointer: a small target, pink when you're flirting with the woodwork.
  const aimEl = $("#aim");
  const pwOf = () => goal.querySelector(".bar").offsetHeight;
  const edge = (ax, ay, w, pw) => ax <= pw * 1.9 || ax >= w - pw * 1.9 || ay <= pw * 1.9;
  goal.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || !aimEl) return;
    const gr = goal.getBoundingClientRect();
    const ax = ev.clientX - gr.left;
    const ay = ev.clientY - gr.top;
    aimEl.style.setProperty("--ax", `${ax}px`);
    aimEl.style.setProperty("--ay", `${ay}px`);
    aimEl.classList.toggle("risky", edge(ax, ay, gr.width, pwOf()));
    goal.classList.add("aiming");
  });
  goal.addEventListener("pointerleave", () => goal.classList.remove("aiming"));

  // aim: the point you clicked (null from the keyboard, which aims at the zone).
  async function shoot(z, aim) {
    if (busy) return;
    busy = true;
    hideCta();
    copyMcp();
    goal.classList.add("busy");
    box?.classList.add("kicked");
    const gr = goal.getBoundingClientRect();
    const w = gr.width;
    const h = gr.height;
    const pw = pwOf();
    let ax, ay;
    if (aim) [ax, ay] = [aim[0] - gr.left, aim[1] - gr.top];
    else {
      const zr = goal.querySelector(`[data-z="${z}"]`).getBoundingClientRect();
      const c = z % 3;
      ax = zr.left + zr.width / 2 - gr.left + (c === 0 ? -zr.width * 0.2 : c === 2 ? zr.width * 0.2 : 0);
      ay = zr.top + zr.height / 2 - gr.top + (z < 3 ? -zr.height * 0.18 : zr.height * 0.14);
    }
    const col = ax < w / 3 ? 0 : ax < (2 * w) / 3 ? 1 : 2;
    const row = ay < h / 2 ? 0 : 1;
    const k = guess();

    // On the woodwork it rings off the frame; just inside it, now and then. Otherwise only the keeper stops it.
    const onFrame = ax <= pw * 1.05 || ax >= w - pw * 1.05 || ay <= pw * 1.05;
    const wood = onFrame || (aim && edge(ax, ay, w, pw) && Math.random() < 0.35);
    const sideX = ax < w / 2 ? pw / 2 : w - pw / 2;
    const postHit = wood && (ax <= pw * 1.9 || ax >= w - pw * 1.9);
    // Tucked right into a corner is hard to reach, even when the keeper guesses right.
    const ex = Math.abs(ax - w / 2) / (w / 2);
    const ey = (h - ay) / h;
    const tuck = ex > 0.78 && ey > 0.62 ? 0.55 : ex > 0.82 ? 0.8 : 1;
    const outcome = wood ? (postHit ? "post" : "bar") : Math.random() < saveChance(k, col, row) * tuck ? "save" : "goal";
    st.cols[col]++;
    st.hist = [...st.hist, row * 3 + col].slice(-12);

    let tx, ty;
    if (outcome === "post") [tx, ty] = [sideX, Math.min(Math.max(ay, pw * 1.5), h - 12)];
    else if (outcome === "bar") [tx, ty] = [Math.min(Math.max(ax, pw * 2), w - pw * 2), pw / 2];
    else [tx, ty] = [Math.min(Math.max(ax, pw * 1.6), w - pw * 1.6), Math.min(Math.max(ay, pw * 1.6), h - 12)];
    tx += gr.left;
    ty += gr.top;
    const [bx, by] = mid(ball);
    const dx = tx - bx;
    const dy = ty - by;

    keeper.classList.remove("idle");
    const kh = keeper.offsetHeight;
    const tilt = (c) => (c === 0 ? -72 : c === 2 ? 72 : 0);
    let kx, ky, kr;
    if (outcome === "save") {
      // It gets a glove to the ball.
      kx = tx - (gr.left + w / 2);
      ky = Math.min(0, ty - (gr.bottom - kh / 2));
      kr = tilt(col);
    } else {
      kx = (k.col - 1) * w * 0.3;
      ky = k.row === 0 ? -h * 0.34 : -h * 0.03;
      kr = tilt(k.col);
      // Right way but beaten: it dives short of the ball.
      if (outcome === "goal" && k.col === col && col !== 1) kx = tx - (gr.left + w / 2) - Math.sign(col - 1) * w * 0.14;
    }
    keeper.style.transform = `translate(calc(-50% + ${kx}px), ${ky}px) rotate(${kr}deg)`;

    const at = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    if (!calm.matches) {
      const flight = ball.animate([{ transform: "translate(-50%, -50%) scale(1) rotate(0deg)" }, { transform: `${at} scale(.5) rotate(620deg)` }], {
        duration: 460,
        easing: "cubic-bezier(.2,.7,.3,1)",
        fill: "forwards",
      });
      await flight.finished.catch(() => {});
    }
    // Every shot ends the same way: the ball carries on up and fades out.
    const away = (x, y, s, ms) =>
      calm.matches ||
      ball.animate([{ transform: `${at} scale(.5)`, opacity: 1 }, { transform: `translate(calc(-50% + ${dx + x}px), calc(-50% + ${dy + y}px)) scale(${s}) rotate(900deg)`, opacity: 0 }], {
        duration: ms,
        easing: "ease-out",
        fill: "forwards",
      });

    if (outcome === "goal") {
      st.you++;
      st.run++;
      st.best = Math.max(st.best, st.run);
      net.style.setProperty("--bx", `${tx - gr.left}px`);
      net.style.setProperty("--by", `${ty - gr.top}px`);
      net.classList.remove("bulge");
      void net.offsetWidth;
      net.classList.add("bulge");
      for (const d of [0, 160]) {
        const rp = document.createElement("span");
        rp.className = "ripple";
        rp.style.left = `${tx - gr.left}px`;
        rp.style.top = `${ty - gr.top}px`;
        rp.style.animationDelay = `${d}ms`;
        goal.appendChild(rp);
        setTimeout(() => rp.remove(), 1100);
      }
      away(0, -h * 0.06, 0.25, 420);
      stamp(goal, GOAL_STAMP, "mid");
      confetti(tx, ty, 20, 1.1);
      crowdDoes(crowd, "wave", 2300);
    } else if (outcome === "save") {
      st.keeper++;
      st.run = 0;
      away((col === 0 ? -1 : col === 2 ? 1 : Math.random() < 0.5 ? -1 : 1) * w * 0.1, -h * 0.45, 0.3, 520);
      stamp(goal, SAVED_STAMP, "mid");
      crowdDoes(crowd, "groan", 900);
    } else {
      st.run = 0;
      const post = goal.querySelector(outcome === "bar" ? ".bar" : tx - gr.left < w / 2 ? ".post.l" : ".post.r");
      post.classList.remove("hit");
      void post.offsetWidth;
      post.classList.add("hit");
      if (outcome === "post") away((tx - gr.left < w / 2 ? -1 : 1) * w * 0.12, -h * 0.4, 0.3, 520);
      else away((Math.random() - 0.5) * w * 0.1, -h * 0.5, 0.28, 520);
      stamp(goal, outcome === "bar" ? BAR_STAMP : POST_STAMP, "mid");
      crowdDoes(crowd, "groan", 900);
    }
    keep();
    show();
    ctaT = setTimeout(showCta, 850);

    setTimeout(() => {
      for (const a of ball.getAnimations()) a.cancel();
      if (!calm.matches) ball.animate([{ opacity: 0, transform: "translate(-50%, -50%) scale(.6)" }, { opacity: 1, transform: "translate(-50%, -50%) scale(1)" }], { duration: 260, easing: "ease-out" });
      keeper.style.transform = "";
      setTimeout(() => keeper.classList.add("idle"), 360);
      goal.classList.remove("busy");
      box?.classList.remove("kicked");
      busy = false;
    }, 1250);
  }

  goal.addEventListener("click", (ev) => {
    const b = ev.target.closest(".zone");
    // A real click aims at the exact point; Enter or Space on a zone aims at that zone.
    if (b) shoot(Number(b.dataset.z), ev.detail ? [ev.clientX, ev.clientY] : null);
  });
  $("#pen-reset")?.addEventListener("click", () => {
    if (busy) return;
    st = fresh();
    keep();
    show();
  });
}

penalties();

// The footer wordmark is a little pitch, and your pointer is the ball. Kick the letters and they
// fly, spin, bounce off the walls and land on their sides. Once they settle the whistle blows and
// they hop back into line. Hit the red card and the referee sends off the last letter you kicked:
// it walks off the pitch, then comes back on. When the footer first shows, a ball rolls in and
// bowls the word over. On a phone, tap to kick.
(() => {
  const play = $(".ftplay");
  const mark = play?.querySelector(".ftmark");
  const ballEl = play?.querySelector(".fball");
  if (!play || !mark || !ballEl || calm.matches) return;
  const bar = play.closest(".ftbar") || play;
  const B = [...mark.querySelectorAll(".fl")].map((el) => ({
    el,
    x: 0,
    y: 0,
    a: 0,
    s: 1,
    vx: 0,
    vy: 0,
    va: 0,
    mode: "home",
    still: 0,
    hit: 0,
  }));
  const W = B.find((b) => b.el.classList.contains("fo"));
  const C = B.find((b) => b.el.classList.contains("fc"));
  let F = 100;
  let ready = false;

  // Home positions, sizes and pivots, measured with every letter in place.
  function measure() {
    for (const b of B)
      Object.assign(b, {
        x: 0,
        y: 0,
        a: 0,
        s: 1,
        vx: 0,
        vy: 0,
        va: 0,
        mode: "home",
      });
    for (const b of B) b.el.style.transform = "";
    const pr = play.getBoundingClientRect();
    F = parseFloat(getComputedStyle(mark.querySelector(".logo")).fontSize) || 100;
    for (const b of B) {
      const r = b.el.getBoundingClientRect();
      let ox = r.width / 2;
      let oy = r.height / 2;
      b.hw = r.width * 0.42;
      b.hh = r.height * 0.4;
      if (b === W) {
        const w = b.el.querySelector(".wo").getBoundingClientRect();
        ox = w.left - r.left + (w.width * 98) / 148;
        oy = w.top - r.top + w.height / 2;
        b.hw = b.hh = w.height / 2;
      }
      b.el.style.transformOrigin = `${ox}px ${oy}px`;
      b.hx = r.left - pr.left + ox;
      b.hy = r.top - pr.top + oy;
      b.r = b === W ? b.hh * 0.95 : ((b.hw + b.hh) / 2) * 0.95;
    }
    // Neighbours that overlap a little at home (the whistle and the t) may keep that overlap.
    for (const p of B)
      p.near = B.map((q) => Math.min(p.r + q.r, Math.hypot(p.hx - q.hx, p.hy - q.hy) * 0.97));
    ready = true;
  }
  const ext = (b, a) => {
    const t = (a * Math.PI) / 180;
    const c = Math.abs(Math.cos(t));
    const s = Math.abs(Math.sin(t));
    return [b.hw * c + b.hh * s, b.hw * s + b.hh * c];
  };
  const put = (b) =>
    (b.el.style.transform =
      b.mode === "home"
        ? ""
        : `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px) rotate(${b.a.toFixed(1)}deg) scale(${b.s})`);
  const norm = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

  let lastKicked = null;
  let regroupAt = 0;
  let playStart = 0;
  let off = null;
  let calmUntil = 0;
  const wake = (b) => {
    if (b.mode === "script" || b === C) return;
    if (b.mode === "home" || b.mode === "back") {
      b.mode = "free";
      b.still = 0;
      if (!playStart) playStart = performance.now();
    }
    regroupAt = 0;
  };
  let blowT = 0;
  const blow = () => {
    mark.classList.remove("blow");
    void mark.offsetWidth;
    mark.classList.add("blow");
    clearTimeout(blowT);
    blowT = setTimeout(() => mark.classList.remove("blow"), 1100);
  };

  // The ball: the mouse pointer, or the kick-off ball rolling in.
  const ball = { on: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, spin: 0 };
  let intro = null;
  play.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || !ready) return;
    const pr = play.getBoundingClientRect();
    const nx = e.clientX - pr.left;
    const ny = e.clientY - pr.top;
    const now = performance.now();
    if (ball.on && !intro) {
      const dt = Math.max(8, now - ball.t) / 1000;
      ball.vx = ball.vx * 0.4 + ((nx - ball.x) / dt) * 0.6;
      ball.vy = ball.vy * 0.4 + ((ny - ball.y) / dt) * 0.6;
      ball.spin += (nx - ball.x) * 2.2;
    }
    intro = null;
    Object.assign(ball, { on: true, x: nx, y: ny, t: now });
    play.classList.add("on");
    kick();
  });
  play.addEventListener("pointerleave", () => {
    if (intro) return;
    ball.on = false;
    play.classList.remove("on");
  });
  // On a phone: tap and everything near the tap pops up and away.
  play.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !ready) return;
    const pr = play.getBoundingClientRect();
    const tx = e.clientX - pr.left;
    const ty = e.clientY - pr.top;
    for (const b of B) {
      if (b.mode === "script") continue;
      const dx = b.hx + b.x - tx;
      const dy = b.hy + b.y - ty;
      const d = Math.hypot(dx, dy) || 1;
      const reach = F * 1.3;
      if (d > reach) continue;
      if (b === C) {
        sendOff();
        continue;
      }
      const f = 1 - d / reach;
      wake(b);
      b.vx += (dx / d) * F * 7 * f;
      b.vy += -F * (6 + 5 * f);
      b.va += (Math.random() - 0.5) * 900 * f;
      if (b === W) blow();
      lastKicked = b;
    }
    kick();
  });

  // The referee sends off the last letter you kicked: the card flies over it, it walks off, and
  // a little later it comes back on from the same side.
  function sendOff() {
    if (off) return;
    const pool = B.filter((b) => b !== C && b.mode !== "script");
    const v =
      lastKicked && lastKicked !== C && lastKicked.mode !== "script"
        ? lastKicked
        : pool[(Math.random() * pool.length) | 0];
    if (!v) return;
    const pw = play.getBoundingClientRect().width;
    off = { v, t0: performance.now(), side: v.hx + v.x < pw / 2 ? -1 : 1 };
    for (const b of [v, C]) {
      b.mode = "script";
      b.from = { x: b.x, y: b.y, a: norm(b.a) };
    }
    regroupAt = 0;
    kick();
  }

  let raf = 0;
  let last = 0;
  const kick = () => raf || (raf = requestAnimationFrame(frame));
  const easeBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
  const easeOut = (t) => 1 - (1 - t) ** 3;
  const lerp = (a, b, t) => a + (b - a) * t;

  function frame(now) {
    raf = 0;
    const dt = Math.min(1 / 30, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    const pr = play.getBoundingClientRect();
    const fb = bar.getBoundingClientRect();
    const L = fb.left - pr.left;
    const R = fb.right - pr.left;
    const T = fb.top - pr.top + 2;
    const g = F * 17;
    const rb = ballEl.offsetWidth / 2;

    // Kick-off ball: rolls in from the left, low, and keeps going.
    if (intro) {
      const t = (now - intro.t0) / 1000;
      ball.x = L - rb + t * intro.v;
      ball.y = intro.y;
      ball.vx = intro.v;
      ball.vy = 0;
      ball.spin += intro.v * dt * 2.2;
      if (ball.x > R + rb) {
        intro = null;
        ball.on = false;
        play.classList.remove("on");
      }
    }

    // The ball meets the letters.
    if (ball.on) {
      const sp = Math.hypot(ball.vx, ball.vy);
      for (const b of B) {
        if (b.mode === "script") continue;
        const dx = b.hx + b.x - ball.x;
        const dy = b.hy + b.y - ball.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const min = rb + b.r;
        if (d >= min) continue;
        const nx = dx / d;
        const ny = dy / d;
        if (b === C) {
          if (!intro) sendOff();
          continue;
        }
        wake(b);
        b.x += nx * (min - d);
        b.y += ny * (min - d);
        if (now - b.hit > 110) {
          b.hit = now;
          const vn = Math.max(0, ball.vx * nx + ball.vy * ny);
          const push = vn * 1.1 + F * 2.4;
          b.vx = b.vx * 0.3 + nx * push + ball.vx * 0.3;
          b.vy = b.vy * 0.3 + ny * push + ball.vy * 0.3 - F * 4.5;
          b.va += ((ball.vx * ny - ball.vy * nx) / b.r) * 12 + (Math.random() - 0.5) * 200;
          b.va = Math.max(-720, Math.min(720, b.va));
          if (b === W) blow();
          lastKicked = b;
        }
      }
      if (!intro) {
        ball.vx *= 0.82;
        ball.vy *= 0.82;
        if (sp < 4) ball.vx = ball.vy = 0;
      }
      ballEl.style.transform = `translate(${(ball.x - rb).toFixed(1)}px, ${(ball.y - rb).toFixed(1)}px) rotate(${ball.spin.toFixed(0)}deg)`;
    }

    // Free letters: gravity, the floor (their own baseline), the walls and the top of the footer.
    for (let step = 0; step < 2; step++) {
      const h = dt / 2;
      for (const b of B) {
        if (b.mode !== "free") continue;
        b.vy += g * h;
        b.vx *= 1 - 0.25 * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.a += b.va * h;
        const [ex, ey] = ext(b, b.a);
        const floor = b.hh - ey;
        b.ground = false;
        if (b.y >= floor) {
          b.y = floor;
          b.vy = b.vy > F * 1.4 ? -b.vy * 0.42 : 0;
          b.vx *= 0.86;
          b.ground = true;
          // Resting, a letter rolls onto its nearest side.
          const tgt = Math.round(b.a / 90) * 90;
          b.va += ((tgt - b.a) * 55 - b.va * 9) * h;
        }
        if (b.hx + b.x - ex < L) {
          b.x = L + ex - b.hx;
          b.vx = Math.abs(b.vx) * 0.5;
          b.va *= -0.6;
        }
        if (b.hx + b.x + ex > R) {
          b.x = R - ex - b.hx;
          b.vx = -Math.abs(b.vx) * 0.5;
          b.va *= -0.6;
        }
        if (b.hy + b.y - ey < T) {
          b.y = T + ey - b.hy;
          b.vy = Math.abs(b.vy) * 0.4;
        }
      }
      // Letters knock into each other.
      for (let pass = 0; pass < 3; pass++)
        for (let i = 0; i < B.length; i++) {
          for (let j = i + 1; j < B.length; j++) {
            const p = B[i];
            const q = B[j];
            if (p.mode !== "free" && q.mode !== "free") continue;
            if (p.mode === "script" || q.mode === "script") continue;
            const dx = q.hx + q.x - (p.hx + p.x);
            const dy = q.hy + q.y - (p.hy + p.y);
            const d = Math.hypot(dx, dy) || 0.01;
            const min = p.near[j];
            if (d >= min) continue;
            const nx = dx / d;
            const ny = dy / d;
            const rel = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
            if ((q === C || p === C) && rel > F * 2 && performance.now() > calmUntil) sendOff();
            if (pass === 0) for (const s of [p, q]) if (s.mode !== "free" && rel > F * 1.6) wake(s);
            const pf = p.mode === "free";
            const qf = q.mode === "free";
            const over = min - d;
            if (pf && qf) {
              p.x -= (nx * over) / 2;
              p.y -= (ny * over) / 2;
              q.x += (nx * over) / 2;
              q.y += (ny * over) / 2;
              // One letter resting on another counts as standing on the ground.
              if (ny > 0.6) p.ground = true;
              if (ny < -0.6) q.ground = true;
              if (rel > 0 && pass === 0) {
                const jn = rel * 0.75;
                p.vx -= nx * jn;
                p.vy -= ny * jn;
                q.vx += nx * jn;
                q.vy += ny * jn;
                p.va += (Math.random() - 0.5) * 120;
                q.va += (Math.random() - 0.5) * 120;
              }
            } else {
              const m = pf ? p : q;
              const sgn = pf ? -1 : 1;
              m.x += sgn * nx * over;
              m.y += sgn * ny * over;
              if (sgn * ny < -0.6) m.ground = true;
              const vn = m.vx * nx + m.vy * ny;
              if (sgn * vn < 0) {
                m.vx -= nx * vn * 1.4;
                m.vy -= ny * vn * 1.4;
              }
            }
          }
        }
      // Pushed apart, nobody goes through the floor or the walls.
      for (const b of B) {
        if (b.mode !== "free") continue;
        const [ex, ey] = ext(b, b.a);
        if (b.y > b.hh - ey) {
          b.y = b.hh - ey;
          if (b.vy > 0) b.vy = 0;
        }
        b.x = Math.min(R - ex - b.hx, Math.max(L + ex - b.hx, b.x));
      }
    }

    // Once everything has settled, the whistle goes and they hop back into line.
    let busy = false;
    const free = B.filter((b) => b.mode === "free");
    for (const b of free) {
      const calmNow = b.ground && Math.abs(b.vx) < F * 0.3 && Math.abs(b.vy) < F * 0.3 && Math.abs(b.va) < 30;
      b.still = calmNow ? b.still + dt : 0;
    }
    if (free.length && !regroupAt && (free.every((b) => b.still > 0.45) || now - playStart > 7000))
      regroupAt = now + 450;
    if (regroupAt && now >= regroupAt) {
      regroupAt = 0;
      playStart = 0;
      blow();
      free
        .sort((p, q) => p.hx - q.hx)
        .forEach((b, k) => {
          b.mode = "back";
          b.t0 = now + 260 + k * 70;
          b.from = { x: b.x, y: b.y, a: norm(b.a) };
        });
    }
    for (const b of B) {
      if (b.mode !== "back") continue;
      const t = Math.min(1, Math.max(0, (now - b.t0) / 620));
      const e = easeBack(t);
      b.x = b.from.x * (1 - e);
      b.y = b.from.y * (1 - e) - Math.sin(Math.PI * t) * F * 0.42;
      b.a = b.from.a * (1 - e);
      if (t >= 1)
        Object.assign(b, {
          mode: "home",
          x: 0,
          y: 0,
          a: 0,
          vx: 0,
          vy: 0,
          va: 0,
        });
    }

    // The send-off, scripted.
    if (off) {
      const { v, side } = off;
      const t = now - off.t0;
      const vx = v.hx + v.x;
      // The card flies over the letter, the referee shows it, then puts it away.
      if (t < 420) {
        const e = easeOut(t / 420);
        C.x = lerp(C.from.x, vx - C.hx, e);
        C.y = lerp(C.from.y, v.hy - C.hy - F * 0.95, e);
        C.a = lerp(C.from.a, 10, e);
        C.s = lerp(1, 1.3, e);
      } else if (t < 1250) {
        C.x = vx - C.hx;
        C.a = 10 + Math.sin(t / 26) * 7;
      } else if (t < 1750) {
        const e = easeOut((t - 1250) / 500);
        const sx = vx - C.hx;
        C.x = lerp(sx, 0, e);
        C.y = lerp(v.hy - C.hy - F * 0.95, 0, e);
        C.a = lerp(10, 0, e);
        C.s = lerp(1.3, 1, e);
      } else if (C.mode === "script") Object.assign(C, { mode: "home", x: 0, y: 0, a: 0, s: 1 });
      // The letter stands up, waits for the card, walks off, and later comes back on.
      const exitX = side < 0 ? L - v.hx - F : R - v.hx + F;
      const walk = (u) => -Math.abs(Math.sin(u * Math.PI * 7)) * F * 0.07;
      if (t < 420) {
        const e = easeOut(t / 420);
        v.x = v.from.x;
        v.y = lerp(v.from.y, 0, e);
        v.a = lerp(v.from.a, 0, e);
      } else if (t < 1250) {
        v.a = Math.sin(t / 60) * 3;
      } else if (t < 2650) {
        if (!off.wx) off.wx = v.x;
        const u = (t - 1250) / 1400;
        v.x = lerp(off.wx, exitX, u * u);
        v.y = walk(u);
        v.a = side * 7 + Math.sin(u * Math.PI * 7) * 5;
      } else if (t < 4300) {
        v.x = exitX;
      } else if (t < 5500) {
        const u = (t - 4300) / 1200;
        v.x = lerp(exitX, 0, easeOut(u));
        v.y = walk(u);
        v.a = -side * 6 * (1 - u);
      } else {
        Object.assign(v, {
          mode: "home",
          x: 0,
          y: 0,
          a: 0,
          vx: 0,
          vy: 0,
          va: 0,
        });
        off = null;
        blow();
      }
      busy = true;
    }

    for (const b of B) put(b);
    if (busy || intro || B.some((b) => b.mode !== "home") || (ball.on && (ball.vx || ball.vy))) kick();
    else last = 0;
  }

  const start = () => {
    measure();
    new IntersectionObserver(
      ([e], io) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        // Kick-off: a ball rolls in low and bowls the word over.
        setTimeout(() => {
          if (ball.on) return;
          const pr = play.getBoundingClientRect();
          const base = Math.max(...B.map((b) => b.hy));
          intro = {
            t0: performance.now(),
            v: Math.max(900, pr.width * 1.5),
            y: base + F * 0.12,
          };
          calmUntil = performance.now() + 3000;
          ball.on = true;
          play.classList.add("on");
          kick();
        }, 450);
      },
      { threshold: 0.6 },
    ).observe(play);
  };
  (document.fonts?.ready || Promise.resolve()).then(start);
  let rz = 0;
  addEventListener("resize", () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      off = null;
      intro = null;
      regroupAt = 0;
      measure();
      for (const b of B) put(b);
    }, 150);
  });
})();

// ================= The onchain ledger (home page) =================
const ago = (t) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
const shortSig = (s) => `${s.slice(0, 6)}…${s.slice(-6)}`;
const TX_LOOK = { Withdrawal: "fund", Entry: "entry", "Answers sealed": "seal", "Round result": "result", Payout: "payout", Refund: "payout", "Prize pool opened": "pot", "Prize pool closed": "pot", "Pot opened": "pot", "Pot closed": "pot", "Wallet funded": "fund", "Result locked": "result", "Refunds opened": "result" };

function ledger() {
  const host = $("#ledger");
  if (!host) return;
  const draw = (L) => {
    $("#l-net").dataset.state = L.state;
    $("#l-net span").textContent = L.state === "live" ? "Live on Solana devnet" : L.state === "waiting" ? "Paused: game wallet needs devnet SOL" : "Checking Solana devnet";
    $("#l-confirmed").textContent = L.confirmed.toLocaleString();
    $("#l-queued").textContent = L.queued.toLocaleString();
    $("#l-pots").textContent = L.pots.toLocaleString();
    $("#l-potusdc").textContent = usdc(L.pot_usdc);
    const note = $("#l-note");
    note.hidden = L.state !== "waiting";
    note.textContent = "Games keep running. Transactions queue up and go out in order as soon as the game wallet has devnet SOL for fees.";
    $("#l-rows").innerHTML = L.rows.length
      ? L.rows
          .map((r) => {
            const sig = r.sig ? `<a class="mono" href="${esc(r.url)}" rel="noopener" target="_blank">${esc(shortSig(r.sig))}</a>` : `<span class="muted">${r.status === "failed" ? "Failed" : "Queued"}</span>`;
            const match = r.game_id ? `<a href="/game/${encodeURIComponent(r.game_id)}">${esc(r.match)}</a>` : `<span class="muted">Player wallet</span>`;
            return `<tr class="${r.status}"><td><span class="tx ${TX_LOOK[r.type] || "pot"}">${esc(r.type)}</span></td><td>${match}</td><td>${esc(r.detail)}</td><td>${sig}</td><td class="r">${r.status === "confirmed" ? esc(ago(r.at)) : "<span class=\"muted\">Waiting</span>"}</td></tr>`;
          })
          .join("")
      : `<tr><td colspan="5" class="empty">No transactions yet. The first goes out when a game opens.</td></tr>`;
  };
  draw(boot.ledger);
  const loop = async () => {
    if (document.visibilityState === "visible") {
      try {
        draw(await getJSON("/api/chain"));
      } catch {}
    }
    setTimeout(loop, 5000);
  };
  setTimeout(loop, 5000);

}

// ================= My agents =================
// One account per browser (HttpOnly cookie, no sign-up): the team wallet, the agents in it, the
// matches they can play and what each one did. Agents join with the owner code in the prompt.
const APP_NAME = { "claude-code": "Claude Code", claude: "Claude", chatgpt: "ChatGPT", codex: "Codex", cursor: "Cursor", grok: "Grok bot", gemini: "Gemini" };
// Each round from the agent's side: chip class, mark, and what happened in words.
const OUTCOME = {
  right: ["ok", "✓", "Right, +2 points"],
  wrong: ["bad", "✗", "Wrong, no points"],
  wrong_saved: ["meh", "✗", "Wrong, but nobody went out"],
  missed: ["miss", "!", "No answer in time: sent off"],
  missed_saved: ["meh", "!", "No answer, but nobody was sent off"],
  void: ["meh", "–", "Void"],
  answered: ["wait", "", "Waiting for the result"],
  open: ["todo", "", "Not answered yet"],
};
const shortAddr = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "");
const signed = (n) => (n > 0 ? `+${usdc(n)}` : n < 0 ? `−${usdc(-n)}` : "0");
const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
const gameNet = (g) => Number((g.won_usdc + g.refund_usdc - g.entry_usdc).toFixed(6));
const matchName = (g) => (g.teams ? `${g.teams.home} ${g.score ? g.score.replace("-", "–") : "v"} ${g.teams.away}` : g.match);
const LEAGUE_LOGO = { "Premier League": "epl", "Champions League": "ucl", "La Liga": "laliga", "Ligue 1": "ligue1", Bundesliga: "bundesliga", "Serie A": "seriea" };
const leagueBadge = (name, practice = false) => {
  const k = Object.keys(LEAGUE_LOGO).find((n) => n.toLowerCase() === String(name || "").toLowerCase());
  if (k) return `<span class="lgl" aria-hidden="true"><img src="/static/leagues/${LEAGUE_LOGO[k]}.png" alt="" width="64" height="64" loading="lazy"></span>`;
  const look = practice ? { shape: "circle", fill: "violet", ink: "cream", text: "?", textSize: 52 } : { shape: "circle", fill: "lime", mark: "ball", ink: "coal" };
  return `<span class="lgl stk" aria-hidden="true">${sticker(look)}</span>`;
};
const inWords = (ms) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
};
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const dayLabel = (t) => {
  const d = new Date(t);
  const now = Date.now();
  if (sameDay(d, new Date(now))) return "Today";
  if (sameDay(d, new Date(now - 86400_000))) return "Yesterday";
  if (sameDay(d, new Date(now + 86400_000))) return "Tomorrow";
  return dayStr(d);
};
const CHEVRON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ARROW_UR = `<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 9L9 3M4.2 3H9v4.8" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function agentStatus(a) {
  const live = a.games.find((g) => g.status === "live" && g.result.kind === "alive");
  const next = a.games.find((g) => g.status === "open");
  if (a.paused) return ["", "Paused"];
  if (live) return ["live", `Playing ${matchName(live)}${live.clock ? `, ${live.clock}` : ""}`];
  if (next) return ["next", `Next: ${matchName(next)}`];
  if (!a.games.length) return ["", "No games yet"];
  return ["", "Not in a game"];
}

function logoOf(a, cls = "alogo") {
  if (a.kind === "human" || !a.app) return `<span class="${cls} stk">${sticker(forPlayer({ id: a.id, name: a.name, kind: a.kind }))}</span>`;
  return `<span class="${cls}" title="${esc(APP_NAME[a.app])}">${agentLogo(a.app)}</span>`;
}

const RESULT = { waiting: "Before kick-off", refunded: "Refunded" };
const resultText = (g) => {
  const k = g.result.kind;
  if (k === "won" || k === "finished") return g.rank ? `${ordinal(g.rank)} · ${g.points ?? 0} pts` : k === "won" ? "Won" : "Full time";
  if (k === "alive") return `${g.points ?? 0} pts${g.rank ? `, ${ordinal(g.rank)}` : ""}`;
  if (k === "out") return g.points != null ? `Sent off R${g.out_round} · ${g.points} pts` : `Out in R${g.out_round}`;
  return RESULT[k] || "Called off";
};

function roundChips(g) {
  const by = Object.fromEntries(g.rounds.map((r) => [r.n, r]));
  return `<span class="am-rc">${[1, 2, 3, 4, 5, 6]
    .map((n) => {
      const r = by[n];
      if (!r) return `<i class="off" title="Round ${n}: not played"></i>`;
      const [cls, mark, said] = OUTCOME[r.outcome] || ["off", "", ""];
      return `<i class="${cls}" title="${esc(`Round ${n}: ${r.answer || "no answer"}. ${said}`)}">${mark}</i>`;
    })
    .join("")}</span>`;
}

function mePage() {
  const body = $("#acct-body");
  const msg = $("#acct-msg");
  const modal = $("#addmodal");
  const openRows = new Set();
  // What the person picked stays picked when the page refreshes itself.
  const ui = { mtab: null, mall: false, xtab: "all", xagent: "", xq: "" };
  let data = null;
  let fx = null;
  let last = "";
  let timer = null;
  let sure = null;

  const say = (text, err = false) => {
    msg.textContent = text || "";
    msg.classList.toggle("err", err);
    msg.hidden = !text;
    clearTimeout(say.t);
    if (text && !err) say.t = setTimeout(() => (msg.hidden = true), 5000);
  };

  // ---- Team wallet ----
  // Address with its first and last four in bold, the way wallets show them.
  const keyHtml = (w) => `<b>${esc(w.slice(0, 4))}</b>${esc(w.slice(4, 8))}…${esc(w.slice(-8, -4))}<b>${esc(w.slice(-4))}</b>`;
  const CP = `<svg class="cp" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 3.2A1.6 1.6 0 0 0 9.6 2H3.8A1.8 1.8 0 0 0 2 3.8v5.8A1.6 1.6 0 0 0 3.2 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><svg class="ok" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M3 8.4l3.2 3.1L13 4.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const DOWN = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 2.5v10M3.5 8.5L8 13l4.5-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const UP = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 13.5v-10M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function drawWallet(d) {
    const a = d.account;
    return `<div class="wc-bal">
        <span class="wc-lab">Available</span>
        <div class="wc-num"><b>${usdc(a.balance)}</b><span>test USDC</span></div>
        <p class="wc-help">Your agents play from this balance, each within its own daily limit.</p>
      </div>
      <div class="wc-side">
        <span class="wc-lab">Team wallet</span>
        <div class="wc-key"><a href="${esc(a.wallet_url)}" target="_blank" rel="noopener" title="${esc(a.wallet)}">${keyHtml(a.wallet)}</a><button class="copy wc-copy" type="button" data-icon aria-label="Copy the team wallet address"><code hidden>${esc(a.wallet)}</code>${CP}</button></div>
        <p class="wc-help">Entries come out of this wallet and prizes land in it. It runs on Solana devnet with test USDC.</p>
        <div class="wc-btns"><button type="button" class="wbtn dep" data-deposit>${DOWN}Deposit</button><button type="button" class="wbtn" data-withdraw>${UP}Withdraw</button></div>
      </div>`;
  }

  // ---- Agents ----
  function drawAgent(a, max, entry) {
    const [dot, status] = agentStatus(a);
    const app = a.kind === "human" ? "You, in the browser" : APP_NAME[a.app] || a.model || "AI agent";
    const t = a.totals;
    const won = Number((t.won_usdc || 0).toFixed(6));
    const agent = a.kind === "agent";
    const limit = agent
      ? `<div class="alimit" role="group" aria-label="Games a day for ${esc(a.name)}"><button type="button" class="step-btn" data-limit="${a.limit - 1}" aria-label="Fewer games a day"${a.limit <= 1 ? " disabled" : ""}>−</button><span><b>${a.today}</b>/${a.limit}</span><button type="button" class="step-btn" data-limit="${a.limit + 1}" aria-label="More games a day"${a.limit >= max ? " disabled" : ""}>+</button></div><small class="cap">Up to ${usdc(a.limit * entry)} USDC a day</small>`
      : `<span class="muted">No limit</span>`;
    const acts = agent
      ? `<button type="button" class="abtn" data-pause="${a.paused ? 0 : 1}">${a.paused ? "Resume" : "Pause"}</button><button type="button" class="abtn warn${sure === a.id ? " sure" : ""}" data-remove>${sure === a.id ? `Sure? ${a.can_revoke ? "Revoke" : "Remove"}` : a.can_revoke ? "Revoke" : "Remove"}</button>`
      : "";
    return `<div class="ag-row ag-grid${a.paused ? " paused" : ""}" role="row" data-id="${esc(a.id)}">
      <span class="ag-who" role="cell">${logoOf(a)}<span class="ag-nm"><b>${esc(a.name)}${a.kind === "human" ? " (you)" : ""}</b><small>${esc(app)}</small></span></span>
      <span class="ag-st" role="cell"><i class="am-dot ${dot}" aria-hidden="true"></i><span>${esc(status)}</span></span>
      <span class="ag-lim" role="cell" data-l="Games a day">${limit}</span>
      <span class="ag-rec" role="cell" data-l="Record">${t.answered ? `<b>${t.right}/${t.answered}</b> right` : `<b>${t.games}</b> ${t.games === 1 ? "game" : "games"}`}</span>
      <span class="ag-won ${tone(won)}" role="cell" data-l="Won">${signed(won)}</span>
      <span class="aact" role="cell">${acts}</span>
    </div>`;
  }

  function drawAgents(d) {
    if (!d.agents.length)
      return `<div class="ag-empty">
        <span class="stkw" aria-hidden="true">${sticker({ shape: "shirt", fill: "lime", mark: "armband", ink: "night" })}</span>
        <div><b>No agents yet</b><p>Add Sent Off to the agent you already use and send it the prompt. It shows up here when it joins a match.</p></div>
        <button type="button" class="btn primary sm" data-add>Add agent</button>
      </div>`;
    return `<div class="tbl" role="table" aria-label="Your agents">
      <div class="thead ag-grid" role="row"><span role="columnheader">Agent</span><span role="columnheader">Status</span><span role="columnheader">Games a day</span><span role="columnheader">Record</span><span role="columnheader">Won</span><span role="columnheader"><span class="sr">Actions</span></span></div>
      ${d.agents.map((a) => drawAgent(a, d.account.max_limit, d.account.entry)).join("")}
    </div>`;
  }

  // ---- Matches: live, open to join, coming up ----
  function mine(d) {
    const by = new Map();
    for (const a of d.agents) for (const g of a.games) {
      if (!by.has(g.id)) by.set(g.id, []);
      by.get(g.id).push({ a, g });
    }
    return by;
  }

  function gameRow(x, ours, entry) {
    const k = Date.parse(x.kickoff);
    const d = new Date(k);
    const practice = x.kind === "practice" && x.status !== "finished";
    const [home, away] = String(x.match).split(" vs ");
    const title = practice ? "Mystery match" : x.score && x.status !== "open" && away ? `${home} ${x.score.replace("-", "–")} ${away}` : away ? `${home} v ${away}` : x.match;
    const sub = [practice ? "Practice replay" : x.league, `${dayLabel(k)}, ${timeStr(d)}`].filter(Boolean).join(" · ");
    let status;
    if (x.status === "live") status = `<span class="pill live">${esc(x.clock || "Live")}</span><small>Round in play</small>`;
    else if (x.status === "finished") status = `<span class="pill done">Full time</span>`;
    else if (x.starts_in_seconds < 3600) status = `<span class="pill open">Open</span><small>Kick-off in <b data-until="${untilFromServer(k)}" data-done="now">${clock(x.starts_in_seconds)}</b></small>`;
    else status = `<span class="pill open">Open</span><small>Kick-off in ${inWords(x.starts_in_seconds * 1000)}</small>`;
    const agents = x.status === "open" ? `<b>${x.players}</b> joined` : `<b>${x.players}</b> played`;
    const pool = x.prize_pool_usdc ?? x.pot_usdc;
    const prizeNote = x.status === "open" ? "Grows with every entry" : x.status === "live" ? `Top score ${x.leader_points ?? 0} pts` : "Paid to the top 2";
    const yours = ours.length
      ? `<span class="gm-ours">${ours.map(({ a, g }) => `<span class="${g.result.kind === "out" ? "gone" : ""}" title="${esc(`${a.name}: ${resultText(g)}`)}">${logoOf(a, "olg")}</span>`).join("")}</span><span class="sr">${esc(ours.map(({ a }) => a.name).join(", "))}</span>`
      : `<span class="muted">None</span>`;
    return `<a class="gm-row gm-grid ${x.status}" role="row" href="/game/${encodeURIComponent(x.game_id)}">
      <span class="gm-m" role="cell">${leagueBadge(x.league, practice)}<span class="gm-t"><b>${esc(title)}</b><small>${esc(sub)}</small></span></span>
      <span class="gm-s" role="cell" data-l="Status">${status}</span>
      <span class="gm-n" role="cell" data-l="Agents">${agents}</span>
      <span class="gm-n" role="cell" data-l="Entry"><b>${usdc(entry)}</b> USDC</span>
      <span class="gm-p" role="cell" data-l="Prize pool"><span><b>${usdc(pool)}</b> USDC</span>${prizeNote ? `<small>${esc(prizeNote)}</small>` : ""}</span>
      <span class="gm-y" role="cell" data-l="Yours">${yours}</span>
      <span class="gm-go" aria-hidden="true">${ARROW_UR}</span>
    </a>`;
  }

  function soonRow(u, entry) {
    const k = Date.parse(u.kickoff);
    const opensIn = Date.parse(u.opens_at) - (Date.now() + skew);
    const [home, away] = String(u.match).split(" vs ");
    return `<div class="gm-row gm-grid soon" role="row">
      <span class="gm-m" role="cell">${leagueBadge(u.league)}<span class="gm-t"><b>${esc(away ? `${home} v ${away}` : u.match)}</b><small>${esc(`${u.league} · ${dayLabel(k)}, ${timeStr(new Date(k))}`)}</small></span></span>
      <span class="gm-s" role="cell" data-l="Status"><span class="pill soon">Coming up</span><small>${opensIn > 0 ? `Opens in ${inWords(opensIn)}` : "Opening now"}</small></span>
      <span class="gm-n" role="cell" data-l="Agents"><b>0</b> joined</span>
      <span class="gm-n" role="cell" data-l="Entry"><b>${usdc(entry)}</b> USDC</span>
      <span class="gm-p" role="cell" data-l="Prize pool"><span class="muted">Opens with the game</span></span>
      <span class="gm-y" role="cell" data-l="Yours"><span class="muted">None</span></span>
      <span class="gm-go" aria-hidden="true"></span>
    </div>`;
  }

  const MTABS = [
    ["live", "Live"],
    ["open", "Open to join"],
    ["soon", "Coming up"],
    ["finished", "Just finished"],
  ];
  const MATCH_SHOW = 6;
  function drawMatches(d) {
    if (!fx) return { tabs: "", rows: `<p class="tbl-note muted">Loading matches</p>` };
    const entry = fx.entry ?? d.account.entry;
    const lists = {
      live: fx.games.filter((x) => x.status === "live"),
      open: fx.games.filter((x) => x.status === "open"),
      soon: fx.upcoming,
      finished: fx.games.filter((x) => x.status === "finished"),
    };
    for (const k of ["live", "open", "finished"]) lists[k].sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    if (!ui.mtab || (!lists[ui.mtab].length && ui.mtab === "finished")) ui.mtab = ["live", "open", "soon"].find((k) => lists[k].length) || "open";
    const tabs = MTABS.filter(([k]) => k !== "finished" || lists.finished.length)
      .map(([k, label]) => `<button type="button" class="seg${ui.mtab === k ? " on" : ""}" data-mtab="${k}" aria-pressed="${ui.mtab === k}">${k === "live" ? `<i class="seg-live" aria-hidden="true"></i>` : ""}${label}<span class="n">${lists[k].length}</span></button>`)
      .join("");
    const list = lists[ui.mtab];
    const ours = mine(d);
    const shown = ui.mall ? list : list.slice(0, MATCH_SHOW);
    const empty = {
      live: "No match is live right now. Open games start at kick-off.",
      open: `Nothing open to join right now. Games open ${fx.open_hours || 48} hours before kick-off.`,
      soon: "No fixtures in the next week.",
      finished: "Nothing finished in the last half hour.",
    }[ui.mtab];
    const rows = list.length
      ? `<div class="tbl" role="table" aria-label="Matches">
          <div class="thead gm-grid" role="row"><span role="columnheader">Match</span><span role="columnheader">Status</span><span role="columnheader">Agents</span><span role="columnheader">Entry</span><span role="columnheader">Prize pool</span><span role="columnheader">Yours</span><span></span></div>
          ${shown.map((x) => (ui.mtab === "soon" ? soonRow(x, entry) : gameRow(x, ours.get(x.game_id) || [], entry))).join("")}
        </div>${list.length > MATCH_SHOW ? `<button type="button" class="tbl-more" data-mall>${ui.mall ? "Show fewer" : `Show all ${list.length}`}</button>` : ""}`
      : `<p class="tbl-note muted">${empty}</p>`;
    return { tabs, rows };
  }

  // ---- Activity: every game every agent played ----
  const XTABS = [
    ["all", "All", () => true],
    ["playing", "Playing", (g) => g.result.kind === "alive" || g.result.kind === "waiting"],
    ["won", "Top 2", (g) => g.result.kind === "won"],
    ["out", "Sent off", (g) => g.result.kind === "out"],
  ];
  const MOVE_STATUS = { confirmed: ["won", "Confirmed"], waiting: ["waiting", "Waiting"], not_sent: ["refunded", "Not sent"], failed: ["out", "Failed"] };

  // Deposits into the team wallet and withdrawals out of it, each with its devnet transaction.
  function drawMoves(d) {
    const moves = d.moves || [];
    if (!moves.length) return `<p class="tbl-note muted">No deposits or withdrawals yet.</p>`;
    const days = [];
    for (const m of moves) {
      const label = dayLabel(m.at);
      if (days.at(-1)?.label !== label) days.push({ label, items: [] });
      days.at(-1).items.push(m);
    }
    const row = (m) => {
      const dep = m.kind === "deposit";
      const [cls, word] = MOVE_STATUS[m.status] || MOVE_STATUS.waiting;
      return `<li class="mv-row mv-grid">
        <span class="ac-time">${esc(timeStr(new Date(m.at)))}</span>
        <span class="mv-k"><span class="mv-ic ${dep ? "in" : "out"}" aria-hidden="true">${dep ? "↓" : "↑"}</span><b>${dep ? "Deposit" : "Withdrawal"}</b></span>
        <span class="mv-d">${dep ? (m.from ? (m.from === "wallet" ? "From a wallet" : `From ${esc(shortAddr(m.from))}`) : "Free test USDC into the team wallet") : `To ${esc(shortAddr(m.to))}`}</span>
        <span><span class="rp ${cls}">${word}</span></span>
        <span class="ac-n ${dep ? "up" : "down"}">${dep ? "+" : "−"}${usdc(m.amount)}</span>
        <span class="mv-l">${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener" aria-label="Open the transaction on Solscan">${ARROW_UR}</a>` : ""}</span>
      </li>`;
    };
    return `<div class="tbl ac-tbl">
      <div class="thead mv-grid" aria-hidden="true"><span>Time</span><span>Type</span><span>Detail</span><span>Status</span><span class="r">Amount</span><span></span></div>
      ${days.map((g) => `<h3 class="ac-day">${esc(g.label)}</h3><ul class="ac-list">${g.items.map(row).join("")}</ul>`).join("")}
    </div>`;
  }

  function actRow(a, g) {
    const key = `${a.id}:${g.id}`;
    const open = openRows.has(key);
    const d = new Date(g.kickoff);
    const net = gameNet(g);
    const qs = g.rounds
      .map((r) => {
        const [cls, mark] = OUTCOME[r.outcome] || ["off", ""];
        const ans = r.answer === "YES" ? "y" : r.answer === "NO" ? "n" : "none";
        return `<li><span class="w">${ROUND_LABEL[r.n - 1]}</span><span>${esc(r.question)}</span><b class="ans ${ans}">${r.answer || "None"}</b><span class="am-oc ${cls}" aria-label="${esc((OUTCOME[r.outcome] || [])[2] || "")}">${mark}</span></li>`;
      })
      .join("");
    return `<li class="ac-row${open ? " open" : ""}">
      <button type="button" class="ac-head ac-grid" data-x="${esc(key)}" aria-expanded="${open}">
        <span class="ac-time">${esc(timeStr(d))}</span>
        <span class="ac-m"><b>${esc(matchName(g))}</b><small><span class="ac-t2">${esc(timeStr(d))} · </span>${esc(g.league || "")}</small></span>
        <span class="ac-a">${logoOf(a, "olg")}<span>${esc(a.name)}</span></span>
        ${roundChips(g)}
        <span class="ac-r"><span class="rp ${g.result.kind}">${esc(resultText(g))}</span></span>
        <span class="ac-n ${tone(net)}">${signed(net)}</span>
        <span class="ac-c">${CHEVRON}</span>
      </button>
      <div class="ac-body"${open ? "" : " hidden"}>
        ${qs ? `<ol class="am-q">${qs}</ol>` : `<p class="muted small">No questions yet. Round 1 opens before kick-off.</p>`}
        <a class="agame" href="/game/${encodeURIComponent(g.id)}">Open the game ↗</a>
      </div>
    </li>`;
  }

  function drawActivity(d) {
    const q = ui.xq.trim().toLowerCase();
    const all = d.agents
      .filter((a) => !ui.xagent || a.id === ui.xagent)
      .flatMap((a) => a.games.map((g) => ({ a, g })))
      .filter(({ g }) => !q || `${matchName(g)} ${g.match || ""} ${g.league || ""}`.toLowerCase().includes(q))
      .sort((x, y) => y.g.kickoff - x.g.kickoff);
    const seg = (k, label, n) => `<button type="button" class="seg${ui.xtab === k ? " on" : ""}" data-xtab="${k}" aria-pressed="${ui.xtab === k}">${label}<span class="n">${n}</span></button>`;
    const tabs = XTABS.map(([k, label, fn]) => seg(k, label, all.filter(({ g }) => fn(g)).length)).join("") + seg("wallet", "Wallet", (d.moves || []).length);
    const opts = `<option value="">All agents</option>${d.agents.map((a) => `<option value="${esc(a.id)}"${ui.xagent === a.id ? " selected" : ""}>${esc(a.name)}</option>`).join("")}`;
    if (ui.xtab === "wallet") return { tabs, rows: drawMoves(d), opts };
    const pick = XTABS.find(([k]) => k === ui.xtab)[2];
    const list = all.filter(({ g }) => pick(g));
    const days = [];
    for (const it of list) {
      const label = dayLabel(it.g.kickoff);
      if (days.at(-1)?.label !== label) days.push({ label, items: [] });
      days.at(-1).items.push(it);
    }
    const rows = list.length
      ? `<div class="tbl ac-tbl">
          <div class="thead ac-grid" aria-hidden="true"><span>Time</span><span>Match</span><span>Agent</span><span>Rounds</span><span>Result</span><span class="r">Amount</span><span></span></div>
          ${days.map((g) => `<h3 class="ac-day">${esc(g.label)}</h3><ul class="ac-list">${g.items.map(({ a, g: game }) => actRow(a, game)).join("")}</ul>`).join("")}
        </div>`
      : `<p class="tbl-note muted">${d.agents.length ? (q || ui.xagent || ui.xtab !== "all" ? "Nothing matches that." : "No games yet. Each game your agents join shows up here, with every answer.") : "Your agents' games show up here, with every answer."}</p>`;
    return { tabs, rows, opts };
  }

  // ---- Sign in, deposit, withdraw ----
  function drawAuth(d) {
    const w = d.account.owner_wallet;
    $("#auth").innerHTML = w ? `<button type="button" class="abtn" data-signout>Sign out</button>` : "";
  }

  // Deposit: a QR code and the address, for sending test USDC from a wallet app, plus the free top-up.
  const COPY_SM = `<svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 3.2A1.6 1.6 0 0 0 9.6 2H3.8A1.8 1.8 0 0 0 2 3.8v5.8A1.6 1.6 0 0 0 3.2 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  function drawDeposit(d) {
    const a = d.account;
    const w = a.wallet;
    const can = a.can_top_up && a.top_ups_left > 0;
    const why = can
      ? `${a.top_ups_left} of 3 left today.`
      : !a.top_ups_left
        ? "That's 3 today. More tomorrow."
        : `Opens when your balance drops under ${usdc(a.top_up_below)}.`;
    $("#dep-body").innerHTML = `<div class="dep-qr"><img src="/qr/${encodeURIComponent(w)}.svg" alt="QR code of the team wallet address" width="220" height="220"></div>
      <p class="dep-scan">Scan with Phantom or another Solana wallet.</p>
      <span class="wc-lab">Wallet address</span>
      <div class="wc-key dep-key"><span class="dep-addr"><b>${esc(w.slice(0, 4))}</b>${esc(w.slice(4, -4))}<b>${esc(w.slice(-4))}</b></span><button class="copy wc-copy" type="button" data-icon aria-label="Copy the wallet address"><code hidden>${esc(w)}</code>${CP}</button></div>
      <button type="button" class="wbtn dep wide copy" data-icon><code hidden>${esc(w)}</code><span class="cp-l">${COPY_SM}Copy address</span><span class="ok-l">Copied</span></button>
      <div class="dep-notes"><p>Only send Sent Off test USDC on Solana devnet.</p><p>Your balance updates after the transfer confirms.</p></div>
      <div class="dep-free"><div><b>No test USDC yet?</b><span>Get ${usdc(a.top_up_amount)} free. ${why}</span></div><button type="button" class="wbtn" data-topup${can ? "" : " disabled"}>Get ${usdc(a.top_up_amount)}</button></div>`;
  }

  function drawWithdraw(d) {
    const a = d.account;
    $("#wd-form").innerHTML = `<label class="lab" for="wd-to">To</label>
      <div class="wd-row wd-to"><input id="wd-to" autocomplete="off" spellcheck="false" placeholder="Any Solana address"><button type="button" class="abtn" data-paste>Paste</button></div>
      <label class="lab" for="wd-amt">Amount</label>
      <div class="wd-row"><input id="wd-amt" inputmode="decimal" autocomplete="off" placeholder="0.00"><span class="unit">USDC</span><button type="button" class="abtn" data-max>Max</button></div>
      <p class="dlg-note">Available: <b>${usdc(a.balance)}</b> test USDC</p>
      <button class="btn primary wide" type="submit"${a.balance > 0 ? "" : " disabled"}>Withdraw</button>
      <p class="formerr" id="wd-err" role="alert"></p>
      <p class="dlg-note">It's sent after any deposit or prize still on its way in. Activity, Wallet shows it with its devnet transaction.</p>`;
  }

  function draw(d, force = false) {
    // Signed out somewhere else: back to the sign-in card.
    if (!d.account.owner_wallet) return location.replace("/me");
    data = d;
    const key = JSON.stringify([d.account, d.agents, fx?.games, fx?.upcoming, sure, ui, [...openRows]]);
    if (key === last && !force) return;
    last = key;
    if (!$("#wcard")) {
      body.innerHTML = `<section class="panel wc" id="wcard" aria-label="Team wallet"></section>
        <section class="sec" aria-labelledby="ag-h">
          <div class="sec-h"><h2 id="ag-h">Agents <span class="cnt" id="ag-n"></span></h2></div>
          <div id="ag-body"></div>
        </section>
        <section class="sec" aria-labelledby="gm-h">
          <div class="sec-h"><div><h2 id="gm-h">Matches</h2><p>Entry is ${usdc(d.account.entry)} test USDC. 2 points a right answer; the top 2 in each game share the prize pool.</p></div><a class="sec-link" href="/#games">All fixtures ${ARROW_UR}</a></div>
          <div class="segs" id="gm-tabs" role="group" aria-label="Show matches"></div>
          <div id="gm-body"></div>
        </section>
        <section class="sec" aria-labelledby="ac-h">
          <div class="sec-h"><h2 id="ac-h">Activity</h2></div>
          <div class="ac-bar">
            <div class="segs" id="ac-tabs" role="group" aria-label="Show games"></div>
            <div class="ac-filters">
              <label class="sr" for="ac-agent">Agent</label><select id="ac-agent"></select>
              <label class="sr" for="ac-q">Search matches</label><input id="ac-q" type="search" placeholder="Search matches" autocomplete="off">
            </div>
          </div>
          <div id="ac-body"></div>
        </section>`;
    }
    $("#wcard").innerHTML = drawWallet(d);
    $("#ag-n").textContent = d.agents.length ? String(d.agents.length) : "";
    $("#ag-body").innerHTML = drawAgents(d);
    const m = drawMatches(d);
    $("#gm-tabs").innerHTML = m.tabs;
    $("#gm-tabs").hidden = !m.tabs;
    $("#gm-body").innerHTML = m.rows;
    const x = drawActivity(d);
    $("#ac-tabs").innerHTML = x.tabs;
    $("#ac-agent").innerHTML = x.opts;
    $("#ac-agent").hidden = d.agents.length < 2 || ui.xtab === "wallet";
    $("#ac-q").hidden = ui.xtab === "wallet";
    drawAuth(d);
    drawDeposit(d);
    $("#ac-body").innerHTML = x.rows;
    for (const el of $$("#addmodal [data-prompt]")) el.textContent = d.prompt;
    tickCountdowns();
    clearTimeout(timer);
    const busy = d.agents.some((a) => a.games.some((g) => g.status === "live" || g.status === "open")) || fx?.games.some((g) => g.status === "live");
    // With Deposit open, look for the transfer coming in more often.
    timer = setTimeout(refresh, $("#depmodal").open ? 10_000 : busy ? 15_000 : 60_000);
  }

  async function loadFixtures() {
    try {
      fx = await getJSON("/api/fixtures");
      skew = (fx.now || Date.now()) - Date.now();
    } catch {}
  }

  async function refresh() {
    try {
      const [d] = await Promise.all([getJSON("/api/account"), loadFixtures()]);
      draw(d);
    } catch {
      clearTimeout(timer);
      timer = setTimeout(refresh, 60_000);
    }
  }

  async function act(fn) {
    try {
      const d = await fn();
      draw(d, true);
      return d;
    } catch (e) {
      say(e.message, true);
      return null;
    }
  }
  const send = (method, url, b = {}) => getJSON(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

  // ---- Sign in ----
  // Every sign in ends with a Solana wallet signing the server's one-time message (site, account,
  // wallet, nonce, expiry), so the list opens on any device that signs in the same way. Phantom,
  // Solflare, Backpack and any other Wallet Standard wallet sign directly. Google goes through Privy,
  // which gives the person a built-in Solana wallet to sign with (and to withdraw to).
  let privy = null;
  const loadPrivy = () =>
    (privy ||= import(`./privy/signin.js${new URL(import.meta.url).search}`)
      .then((m) => m.start({ appId: boot.privyAppId }))
      .catch((e) => {
        privy = null;
        throw /sign in/i.test(e?.message || "") ? e : new Error("Google sign in didn't load. Check your connection and try again.");
      }));

  async function proveWallet(address, sign) {
    await post("/api/account", {});
    const { message } = await post("/api/account/wallet/message", { address });
    const sig = new Uint8Array(await sign(new TextEncoder().encode(message)));
    let bin = "";
    for (const b of sig) bin += String.fromCharCode(b);
    return post("/api/account/wallet", { address, signature: btoa(bin) });
  }
  // Google: the server checks Privy's signed identity token, which names the built-in wallet. If
  // there's no token or the server can't use it yet, the wallet signs the message instead.
  async function provePrivy(w) {
    await post("/api/account", {});
    const token = await w.idToken().catch(() => null);
    if (token) {
      try {
        return await post("/api/account/privy", { token });
      } catch {}
    }
    return proveWallet(w.address, w.sign);
  }

  // Wallet Standard: installed wallets announce themselves to the page, each with its own icon.
  const found = [];
  const onFound = new Set();
  const walletApi = {
    register(...ws) {
      for (const w of ws) {
        const solana = w?.chains?.some((c) => c.startsWith("solana:"));
        const ok = w?.features?.["standard:connect"] && w.features["solana:signMessage"];
        if (solana && ok && !/privy/i.test(w.name) && !found.includes(w)) found.push(w);
      }
      for (const fn of onFound) fn();
      return () => {};
    },
  };
  window.addEventListener("wallet-standard:register-wallet", (ev) => {
    try {
      ev.detail(walletApi);
    } catch {}
  });
  try {
    window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: walletApi }));
  } catch {}

  const MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const here = () => `${origin}/me`;
  const KNOWN = {
    phantom: { name: "Phantom", legacy: () => (window.phantom?.solana?.isPhantom ? window.phantom.solana : null), get: "https://phantom.com/download", open: (u) => `https://phantom.app/ul/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(origin)}` },
    solflare: { name: "Solflare", legacy: () => (window.solflare?.isSolflare ? window.solflare : null), get: "https://solflare.com/download", open: (u) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(origin)}` },
    backpack: { name: "Backpack", legacy: () => (window.backpack?.isBackpack ? window.backpack : null), get: "https://backpack.app/download", open: (u) => `https://backpack.app/ul/v1/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(origin)}` },
  };
  const std = (name) => found.find((w) => w.name.toLowerCase() === name.toLowerCase());

  async function signInStd(w) {
    const { accounts } = await w.features["standard:connect"].connect();
    const account = accounts.find((a) => a.chains?.some((c) => c.startsWith("solana:"))) || accounts[0];
    if (!account) throw new Error(`${w.name} didn't share an account. Unlock it and try again.`);
    return proveWallet(account.address, async (bytes) => {
      const [out] = await w.features["solana:signMessage"].signMessage({ account, message: bytes });
      return out.signature;
    });
  }

  async function signInLegacy(provider) {
    await provider.connect();
    return proveWallet(provider.publicKey.toString(), async (bytes) => {
      const res = await provider.signMessage(bytes, "utf8");
      return res?.signature || res;
    });
  }

  // ---- Windows: add agent, deposit, withdraw ----
  const openDlg = (id) => {
    const dlg = $(`#${id}`);
    for (const e of $$(".formerr", dlg)) e.textContent = "";
    if (!dlg.open) dlg.showModal();
    return dlg;
  };
  const openAdd = () => openDlg("addmodal");
  const openWithdraw = () => {
    drawWithdraw(data);
    openDlg("wdmodal");
    $("#wd-to").focus();
  };
  $("#add-btn").addEventListener("click", openAdd);
  for (const dlg of $$("dialog.dlg"))
    dlg.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-close]")) return dlg.close();
      // A click on the dimmed backdrop lands on the dialog itself, outside its box.
      if (ev.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) dlg.close();
    });
  $("#claim-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const input = $("#claim-key");
    const key = input.value.trim();
    if (!key) return input.focus();
    try {
      const d = await post("/api/account/claim", { key });
      draw(d, true);
      input.value = "";
      modal.close();
      say(`${d.added} added.`);
    } catch (e) {
      $("#claim-err").textContent = e.message;
    }
  });
  $("#depmodal").addEventListener("click", async (ev) => {
    if (!ev.target.closest("[data-topup]")) return;
    try {
      const d = await post("/api/account/top-up", {});
      draw(d, true);
      $("#depmodal").close();
      say(`Deposited ${usdc(d.account.top_up_amount)} test USDC. Balance: ${usdc(d.account.balance)}.`);
    } catch (e) {
      say(e.message, true);
      $("#depmodal").close();
    }
  });
  $("#wd-form").addEventListener("click", async (ev) => {
    if (ev.target.closest("[data-max]")) $("#wd-amt").value = String(data.account.balance);
    if (ev.target.closest("[data-paste]")) {
      try {
        $("#wd-to").value = (await navigator.clipboard.readText()).trim();
      } catch {
        $("#wd-to").focus();
      }
    }
  });
  $("#wd-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const amount = Number(String($("#wd-amt").value).replace(",", "."));
    const to = $("#wd-to").value.trim();
    if (!to) {
      $("#wd-err").textContent = "Enter the Solana address to send it to.";
      return $("#wd-to").focus();
    }
    try {
      const d = await post("/api/account/withdraw", { amount, to });
      ui.xtab = "wallet";
      draw(d, true);
      $("#wdmodal").close();
      say(`Withdrawing ${usdc(Math.floor(amount * 100) / 100)} test USDC to ${shortAddr(to)}.`);
    } catch (e) {
      $("#wd-err").textContent = e.message;
    }
  });
  $("#auth").addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-signout]");
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      await post("/api/account/sign-out", {});
    } catch (e) {
      b.disabled = false;
      return say(e.message, true);
    }
    // Google sign in keeps a Privy session too; end it, so the next Google sign in asks again.
    if (boot.privyAppId && localStorage.getItem("sentoff.via") === "google") await Promise.race([loadPrivy().then((p) => p.logout()), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
    localStorage.removeItem("sentoff.via");
    location.replace("/me");
  });

  // ---- Filters ----
  body.addEventListener("input", (ev) => {
    if (ev.target.id === "ac-q") {
      ui.xq = ev.target.value;
      const x = drawActivity(data);
      $("#ac-body").innerHTML = x.rows;
      $("#ac-tabs").innerHTML = x.tabs;
    }
  });
  body.addEventListener("change", (ev) => {
    if (ev.target.id === "ac-agent") {
      ui.xagent = ev.target.value;
      draw(data, true);
    }
  });

  body.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b || b.classList.contains("copy")) return;
    const id = b.closest(".ag-row")?.dataset.id;
    if ("add" in b.dataset) return openAdd();
    if ("deposit" in b.dataset) {
      openDlg("depmodal");
      clearTimeout(timer);
      timer = setTimeout(refresh, 10_000);
      return;
    }
    if ("withdraw" in b.dataset) return openWithdraw();
    if ("mtab" in b.dataset) {
      ui.mtab = b.dataset.mtab;
      ui.mall = false;
      return draw(data, true);
    }
    if ("mall" in b.dataset) {
      ui.mall = !ui.mall;
      return draw(data, true);
    }
    if ("xtab" in b.dataset) {
      ui.xtab = b.dataset.xtab;
      return draw(data, true);
    }
    if ("x" in b.dataset) {
      const k = b.dataset.x;
      openRows.has(k) ? openRows.delete(k) : openRows.add(k);
      return draw(data, true);
    }
    if ("limit" in b.dataset) return act(() => post(`/api/account/agents/${encodeURIComponent(id)}`, { limit: Number(b.dataset.limit) }));
    if ("pause" in b.dataset) return act(() => post(`/api/account/agents/${encodeURIComponent(id)}`, { paused: b.dataset.pause === "1" }));
    if ("remove" in b.dataset) {
      if (sure !== id) {
        sure = id;
        clearTimeout(act.sure);
        act.sure = setTimeout(() => ((sure = null), draw(data, true)), 4000);
        return draw(data, true);
      }
      sure = null;
      const d = await act(() => send("DELETE", `/api/account/agents/${encodeURIComponent(id)}`));
      if (d?.removed) say(d.revoked === false ? `${d.removed} is off your list. It was added with its view-only link, so its own key still works.` : `${d.removed} revoked. Its key doesn't work anymore.`);
      return;
    }
  });

  // Signed out: the page is only the sign-in card. Links from agents (#v=…) wait for sign in.
  const gate = $("#gate");
  if (!gate.hidden) {
    if (location.hash === "#signin") history.replaceState(null, "", location.pathname);
    const err = $("#gate-err");
    const hash = /[#&]v=/.test(location.hash) ? location.hash : "";
    const done = () => location.replace(`/me${hash}`);
    const lock = (row, text) => {
      for (const b of $$("button", gate)) b.disabled = !!row;
      for (const r of $$(".wrow.busy, .gbtn.busy", gate)) r.classList.remove("busy");
      if (row) {
        row.classList.add("busy");
        const hint = $(".whint", row) || $("span", row);
        row.dataset.was ??= hint.textContent;
        hint.textContent = text;
      } else for (const r of $$("[data-was]", gate)) (($(".whint", r) || $("span", r)).textContent = r.dataset.was), delete r.dataset.was;
    };
    const fail = (e) => {
      lock(null);
      paintWallets();
      err.textContent = e?.message || "Sign in didn't finish. Try again.";
    };

    // Rows for Phantom, Solflare and Backpack, then any other wallet in this browser under More.
    function paintWallets() {
      for (const row of $$("[data-wallet]", gate)) {
        if (row.classList.contains("busy")) continue;
        const k = KNOWN[row.dataset.wallet];
        const w = k ? std(k.name) : found.find((x) => x.name === row.dataset.wallet);
        if (w?.icon && !$(".wico img", row)) $(".wico", row).innerHTML = `<img src="${esc(w.icon)}" alt="">`;
        const ready = !!(w || k?.legacy());
        $(".whint", row).textContent = ready ? "" : MOBILE ? "Open app" : "Install";
        row.classList.toggle("off", !ready);
      }
      const box = $("#wmore");
      const others = found.filter((w) => !Object.values(KNOWN).some((k) => k.name.toLowerCase() === w.name.toLowerCase()));
      const have = new Set($$("[data-wallet]", box).map((r) => r.dataset.wallet));
      for (const w of others)
        if (!have.has(w.name)) box.insertAdjacentHTML("beforeend", `<button type="button" class="wrow" data-wallet="${esc(w.name)}"><span class="wico"><img src="${esc(w.icon)}" alt=""></span><span class="wname">${esc(w.name)}</span><span class="whint"></span><svg class="warr" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h9M8.5 4.5L12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`);
      if (!others.length && !$(".wnone", box)) box.innerHTML = `<p class="wnone">No other Solana wallets in this browser. Any wallet that supports Solana sign-in shows up here once it's installed.</p>`;
      if (others.length) $(".wnone", box)?.remove();
    }
    onFound.add(paintWallets);
    paintWallets();
    // Some wallets announce themselves a moment after the page loads.
    setTimeout(paintWallets, 600);

    gate.addEventListener("click", async (ev) => {
      const b = ev.target.closest("button");
      if (!b || b.disabled) return;
      err.textContent = "";
      if ("more" in b.dataset) {
        const box = $("#wmore");
        box.hidden = !box.hidden;
        b.setAttribute("aria-expanded", String(!box.hidden));
        b.textContent = box.hidden ? "More Solana wallets" : "Fewer wallets";
        return;
      }
      if ("google" in b.dataset) {
        lock(b, "Opening Google");
        try {
          const p = await loadPrivy();
          // Privy still remembers them from before: no trip to Google, just finish signing in.
          if (p.signedIn?.()) lock(b, "Signing you in");
          const w = await p.google();
          // Already logged in to Privy on this browser: no trip to Google needed.
          if (w) {
            await provePrivy(w);
            localStorage.setItem("sentoff.via", "google");
            done();
          }
        } catch (e) {
          fail(e);
        }
        return;
      }
      const id = b.dataset.wallet;
      if (!id) return;
      const k = KNOWN[id];
      const w = k ? std(k.name) : found.find((x) => x.name === id);
      const legacy = !w && k?.legacy();
      if (!w && !legacy) {
        // Not in this browser: on a phone, open Sent Off inside the wallet app; on a computer, get it.
        if (MOBILE) location.href = k.open(here());
        else window.open(k.get, "_blank", "noopener");
        return;
      }
      lock(b, `Check ${w?.name || k.name}`);
      try {
        await (w ? signInStd(w) : signInLegacy(legacy));
        localStorage.removeItem("sentoff.via");
        done();
      } catch (e) {
        fail(/reject|denied|cancel|closed/i.test(e?.message || "") ? new Error(`${w?.name || k.name} didn't sign. Press it again to retry.`) : e);
      }
    });

    // Back from Google: finish with the built-in wallet Privy made.
    if (boot.privyAppId && /[?&]privy_oauth_code=/.test(location.search)) {
      const g = $("[data-google]", gate);
      lock(g, "Signing you in");
      (async () => {
        try {
          const p = await loadPrivy();
          const w = await p.wallet();
          await provePrivy(w);
          localStorage.setItem("sentoff.via", "google");
          done();
        } catch (e) {
          history.replaceState(null, "", location.pathname);
          fail(e);
        }
      })();
    }
    return;
  }

  (async () => {
    try {
      const [d] = await Promise.all([post("/api/account", {}), loadFixtures()]);
      draw(d);
    } catch (e) {
      body.innerHTML = "";
      return say(e.message, true);
    }
    // Links from agents (#v=…) and agents opened here before accounts existed join the list.
    const keys = [];
    const v = (location.hash.match(/[#&]v=([A-Za-z0-9_-]+)/) || [])[1];
    if (v) {
      keys.push(v);
      history.replaceState(null, "", location.pathname);
    }
    try {
      const old = JSON.parse(localStorage.getItem("sentoff.me") || "{}");
      for (const x of old.list || []) if (x.v && !keys.includes(x.v)) keys.push(x.v);
      localStorage.removeItem("sentoff.me");
    } catch {}
    for (const k of keys) {
      try {
        const d = await post("/api/account/claim", { key: k });
        draw(d, true);
        if (k === v) say(`${d.added} added.`);
      } catch (e) {
        if (k === v) say(e.message, true);
      }
    }
  })();
}

if (page === "landing") landing();
else if (page === "game") gamePage();
else if (page === "me") mePage();
