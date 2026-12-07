import { sticker, forPlayer, DECOR, RED_CARD } from "./stickers.js";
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
    const code = btn.parentElement.querySelector("code");
    try {
      await navigator.clipboard.writeText(code.textContent);
      btn.textContent = "Copied";
      confettiFrom(btn, 6, 0.5);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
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
const whoIs = (e) => (e.kind === "house" ? e.style || "House bot" : e.kind === "human" ? "Plays in the browser" : APP_NAME[e.app] ? `${APP_NAME[e.app]} agent` : e.model || "AI agent");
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
        s = { id: g.id, picks: {}, out: null, done: [] };
        save();
      }
      return s;
    },
    pick(n, a) {
      s.picks[n] = a;
      save();
    },
    settle(n, out) {
      s.done.push(n);
      if (out) s.out = n;
      save();
    },
  };
}

// The pitch is the vote: YES end on the left, NO end on the right. Once a round locks, every player
// runs to the end it picked; when the answer lands, the wrong end is sent off.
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

    prevAlive = aliveIds;
    if (!g.players) empty("No players yet. Be the first sticker on the pitch.");
    else if (!alive.length) empty("Nobody left standing");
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
      if (r.status !== "resolved" || s.out || s.done.includes(r.n) || !s.picks[r.n]) continue;
      const out = (r.result === "YES" || r.result === "NO") && !r.rollover && s.picks[r.n] !== r.result;
      ghost.settle(r.n, out);
      fate = { id: g.id, n: r.n, out };
    }
  }
  function paintCall(g) {
    if (!ghost) return;
    const r = g?.rounds.find((x) => x.status === "open");
    const s = g ? ghost.of(g) : null;
    const mine = r && s ? s.picks[r.n] : null;
    const can = Boolean(r && s && !s.out && !g.viewer);
    const msg = !s
      ? ""
      : g.viewer
        ? r ? `You're in this game. <a href="/game/${encodeURIComponent(g.id)}">Answer there</a>` : ""
        : s.out
          ? `You'd be sent off in round ${s.out}. <a href="#connect">Send your agent</a>`
          : !r
            ? ""
            : mine
              ? `Your call: <b class="${mine === "YES" ? "y" : "n"}">${mine}</b>. Change it before the lock.`
              : fate && !fate.out && fate.n === r.n - 1
                ? `You got round ${fate.n} right. Your call?`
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
    else if (last) f("last").innerHTML = `Round ${last.n} answer: <b class="${last.result === "YES" ? "y" : "n"}">${last.result}</b>${last.rollover ? ", nobody out" : `, ${last.out} out`}`;

    if (g.status === "cancelled") {
      f("round").textContent = "Called off";
      f("q").textContent = "The match was postponed. Entries were refunded.";
      yn.hidden = true;
      return tick();
    }
    if (g.status === "finished") {
      const w = g.payouts.length;
      f("round").textContent = "Full time";
      f("q").textContent = w ? `${w} left standing. Each takes ${usdc(g.payouts[0].amount)} test USDC.` : "Nobody left standing.";
      yn.hidden = true;
      f("count").textContent = `${g.players} started`;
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
      f("count").textContent = `${answered} of ${g.alive} answered`;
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
      if (e.result === "VOID") return { t: `Round ${e.round} is void: the data feed couldn't settle it, so nobody goes.`, c: "g" };
      return e.rollover ? { t: `Round ${e.round}: the answer is ${e.result}. Everyone left got it wrong, so nobody goes.`, c: "g" } : { t: `Round ${e.round}: the answer is ${e.result}. ${e.out} sent off, ${e.left} left.`, c: "g" };
    case "out":
      return { t: `${e.name} sent off: ${e.reason === "wrong" ? "wrong answer" : "no answer"}`, c: "r" };
    case "goal":
      return { t: `Goal for ${side(e.side)}, ${min(e)}`, c: "y" };
    case "card":
      return { t: `${e.kind === "red" ? "Red" : "Yellow"} card for ${side(e.side)}, ${min(e)}`, c: e.kind === "red" ? "r" : "y" };
    case "game_over":
      return { t: `Full time. ${e.winners} left standing${e.winners ? `, ${usdc(e.share)} test USDC each` : ""}.`, c: "g" };
    case "game_cancelled":
      return { t: `Game called off: ${e.reason}`, c: "r" };
    default:
      return null;
  }
}

// ================= Landing =================
function landing() {
  const board = makeBoard($("#hero-board"), { ghost: makeGhost() });

  // Fixtures: league tabs on top, then one plain list: time, match, league, status.
  const LEAGUES = ["Premier League", "Champions League", "La Liga", "Ligue 1", "Bundesliga", "Serie A"];
  const LEAGUE_LOGO = { "Premier League": "epl", "Champions League": "ucl", "La Liga": "laliga", "Ligue 1": "ligue1", Bundesliga: "bundesliga", "Serie A": "seriea" };
  const badge = (k) => (LEAGUE_LOGO[k] ? `<span class="lgl" aria-hidden="true"><img src="/static/leagues/${LEAGUE_LOGO[k]}.png" alt="" width="64" height="64" loading="lazy"></span>` : `<span class="lgl q" aria-hidden="true">?</span>`);
  const span = (ms) => {
    const m = Math.max(1, Math.round(ms / 60_000));
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
  };
  const shortDay = (d) => d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
  const sides = (m) => String(m || "").split(" vs ");
  const scoreline = (h, a, mid) => (a ? `<span class="th">${esc(h)}</span>${mid}<span class="ta">${esc(a)}</span>` : `<span class="th solo">${esc(h)}</span>`);
  const leagueOf = (x) => (x.kind === "practice" ? "Practice" : LEAGUES.find((n) => n.toLowerCase() === String(x.league || "").toLowerCase()) || x.league || "Other");
  const lgCell = (k) => `<span class="ml">${badge(k)}<span>${esc(k)}</span></span>`;
  function gameRow(x) {
    const d = new Date(Date.parse(x.kickoff));
    const mystery = x.kind === "practice" && x.status !== "finished";
    const [h, a] = mystery ? ["Mystery match", ""] : sides(x.match);
    let when;
    if (x.status === "live") when = `<span class="mt live"><i aria-hidden="true"></i>${esc(x.clock || "Live")}</span>`;
    else if (x.status === "finished") when = `<span class="mt">FT</span>`;
    else if (x.starts_in_seconds < 3600) when = `<span class="mt"><span data-until="${untilFromServer(Date.parse(x.kickoff))}" data-done="Now">${clock(x.starts_in_seconds)}</span><small>to kick-off</small></span>`;
    else when = `<span class="mt">${esc(timeStr(d))}<small>${esc(shortDay(d))}</small></span>`;
    const mid = x.status !== "open" && x.score ? `<b class="sc">${esc(x.score)}</b>` : `<i class="v">v</i>`;
    const right = x.status === "open" ? `${x.players} in` : x.status === "live" ? `${x.alive} left` : "Done";
    return `<a class="mrow ${x.status}" href="/game/${encodeURIComponent(x.game_id)}">${when}<span class="mm">${scoreline(h, a, mid)}</span>${lgCell(leagueOf(x))}<span class="mn">${right}</span></a>`;
  }
  function soonRow(u) {
    const d = new Date(Date.parse(u.kickoff));
    const [h, a] = sides(u.match);
    const opensIn = Date.parse(u.opens_at) - (Date.now() + skew);
    return `<div class="mrow soon"><span class="mt">${esc(timeStr(d))}<small>${esc(shortDay(d))}</small></span><span class="mm">${scoreline(h, a, `<i class="v">v</i>`)}</span>${lgCell(u.league)}<span class="mn">${opensIn > 0 ? `Opens in ${span(opensIn)}` : "Opening"}</span></div>`;
  }

  const LIST_SHOW = 8;
  let lgPick = "All";
  let showAll = false;
  let lastHome = null;

  function renderFixtures() {
    const games = lastHome?.games || [];
    const order = { live: 0, open: 1, finished: 2 };
    const rows = [...games].sort((a, b) => order[a.status] - order[b.status] || Date.parse(a.kickoff) - Date.parse(b.kickoff));
    const by = new Map(LEAGUES.map((n) => [n, []]));
    for (const x of rows) {
      const k = leagueOf(x);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(x);
    }
    // A league with nothing open yet shows its next fixtures as "Opens in".
    const soon = new Map();
    for (const u of lastHome?.upcoming || []) {
      if (by.get(u.league)?.length) continue;
      if (!soon.has(u.league)) soon.set(u.league, []);
      soon.get(u.league).push(u);
    }
    const count = (k) => (by.get(k)?.length || 0) + (soon.get(k)?.length || 0);
    if (lgPick !== "All" && !count(lgPick)) lgPick = "All";
    const tabs = ["All", ...[...by.keys()].filter((k) => count(k))];
    const total = tabs.slice(1).reduce((n, k) => n + count(k), 0);
    $("#lgtabs").innerHTML = tabs
      .map((k) => {
        const on = k === lgPick;
        return `<button type="button" class="lgtab${on ? " on" : ""}" data-lg="${esc(k)}" aria-pressed="${on}">${k === "All" ? "" : badge(k)}${esc(k === "All" ? "All" : k)}<span class="n">${k === "All" ? total : count(k)}</span></button>`;
      })
      .join("");

    const pick = (list) => (lgPick === "All" ? list : list.filter((x) => leagueOf(x) === lgPick));
    const now = pick(rows.filter((x) => x.status !== "finished"));
    const later = [...soon.entries()].filter(([k]) => lgPick === "All" || k === lgPick).flatMap(([, u]) => u).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    const done = pick(rows.filter((x) => x.status === "finished"));
    const list = [...now.map(gameRow), ...later.map(soonRow), ...done.map(gameRow)];
    const shown = showAll ? list : list.slice(0, LIST_SHOW);
    const more = list.length > shown.length ? `<button type="button" class="fxmore" data-more>Show all ${list.length} games</button>` : "";
    $("#fixtures").innerHTML = list.length ? `<div class="fxlist">${shown.join("")}</div>${more}` : `<p class="fxnote">No matches open right now. Games open ${boot.liveOpenHours || 48} hours before kick-off.</p>`;
    tickCountdowns();
  }

  $("#games")?.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-more]")) {
      showAll = true;
      return renderFixtures();
    }
    const b = ev.target.closest("[data-lg]");
    if (!b) return;
    lgPick = b.dataset.lg;
    showAll = false;
    renderFixtures();
  });

  function render(h) {
    skew = (h.now || Date.now()) - Date.now();
    const g = h.featured;
    board(g);
    $("#hero-match").textContent = g ? `${gameTitle(g)}${g.status === "live" ? `, ${g.state.clock || "live"}` : g.status === "open" ? ", open to join" : ", full time"}` : "Next game";
    $("#hero-open").href = g ? `/game/${g.id}` : "/";
    $(".livedot")?.toggleAttribute("hidden", !g || g.status !== "live");
    lastHome = h;
    renderFixtures();
  }

  // People: "Or play it yourself" opens a name field under the card.
  const open = $("#human-open");
  open.addEventListener("click", () => {
    const form = $("#human-form");
    form.hidden = !form.hidden;
    open.setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) ($("#human-name").disabled ? $("#human-form button") : $("#human-name")).focus();
  });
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

  function renderScore() {
    for (const side of ["home", "away"]) {
      const t = g.teams[side];
      const el = $(`#sb-${side}`);
      $(".nm", el).textContent = hidden(g) ? (side === "home" ? "Home team" : "Away team") : t.name;
      if (!hidden(g) && t.logo) {
        let img = $("img", el);
        if (!img) {
          img = document.createElement("img");
          img.alt = "";
          $(".kit", el)?.replaceWith(img);
        }
        if (img.getAttribute("src") !== t.logo) img.src = t.logo;
      }
    }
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
        else if (r.result === "VOID") body = `<span class="res">VOID</span><span class="q">${esc(r.question)}</span><span class="meta">No data, nobody out</span>`;
        else body = `<span class="res">${r.result}</span><span class="q">${esc(r.question)}</span>${model}<span class="meta">${r.rollover ? "Nobody out" : `${r.out} out`}</span>`;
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
  const formChips = (f) => (f ? `<span class="form" aria-label="Last five: ${esc(f)}">${[...f].map((c) => `<i class="f${c}">${c}</i>`).join("")}</span>` : "");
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

  function renderSide() {
    $("#alive").textContent = g.alive;
    $("#alive-of").textContent = `of ${g.players} still in`;
    $("#potline").textContent = g.status === "finished" && g.payouts.length ? `Prize of ${usdc(g.pot)} test USDC shared ${g.payouts.length} ways` : `Prize: ${usdc(g.pot)} test USDC`;
    const out = g.entrants.filter((e) => !e.alive).sort((a, b) => b.outRound - a.outRound || (a.name < b.name ? -1 : 1));
    $("#bench").innerHTML = out.length ? out.map((e) => `<li>${mini(forPlayer(e))}${esc(e.name)}<span class="rc" aria-hidden="true"></span><span class="why">Round ${e.outRound}, ${e.outReason === "wrong" ? "wrong" : "no answer"}</span></li>`).join("") : `<li class="muted">Nobody yet.</li>`;
  }

  // Confetti when the viewer survives a round or wins.
  function celebrate() {
    const v = g.viewer;
    const resolved = g.rounds.filter((r) => r.status === "resolved").length;
    const now = { id: g.id, resolved, won: Boolean(v?.won), alive: Boolean(v && v.action !== "out") };
    if (party && party.id === now.id && v) {
      if (now.won && !party.won) {
        const r = $("#play").getBoundingClientRect();
        confetti(r.left + r.width / 2, r.top + 40, 34, 1.6);
        setTimeout(() => confetti(innerWidth / 2, innerHeight / 3, 26, 1.8), 350);
      } else if (resolved > party.resolved && now.alive) confettiFrom($("#play"), 18, 1.1);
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
        html = mine
          ? `<div class="said">${stkw(mine === "YES" ? YES_STAMP : NO_STAMP)}<div><h3>You're still in</h3><p>You said ${mine} to round ${open.n}. The next question opens when this round locks.</p></div></div>`
          : `<h3>You're still in</h3><p>The next question opens when this round locks.</p>`;
      } else if (v.action === "out") {
        html = `<div class="said">${stkw(RED_CARD)}<div><h3>You're out</h3><p>Sent off in round ${v.round}: ${v.reason === "wrong" ? "wrong answer" : "no answer"}. Stay and watch, or <a href="/#games">pick another game</a>.</p></div></div>`;
      } else {
        html = v.won
          ? `<div class="said">${stkw({ shape: "burst", fill: "lime", mark: "trophy", ink: "coal" })}<div><h3>You survived</h3><p>You won ${usdc(v.payout_usdc)} test USDC.</p></div></div>`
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
    const prompt = `Play ${NAME} for me. Read ${origin}/SKILL.md and follow it. ${reg} Then join game ${g.id} and answer every question YES or NO until the game is over. Do not stop to ask me anything; late is out.`;
    el.innerHTML = `<h3>Send your agent to this game</h3><pre class="code"><code>${esc(prompt)}</code><button class="copy" type="button">Copy</button></pre><p class="small">Using MCP instead? Connect <b>${esc(origin)}/mcp</b> and give it game id <b>${esc(g.id)}</b>. <a href="/#connect">Setup</a></p>`;
  }

  function renderChain() {
    const c = g.chain || {};
    const parts = [];
    parts.push(`<p><a href="${esc(g.vaultUrl)}" target="_blank" rel="noopener">Prize pool on Solscan</a></p>`);
    const link = (tx, label) => (tx?.url ? `<a href="${esc(tx.url)}" target="_blank" rel="noopener">${label}</a>` : tx ? `<span class="muted">${label} queued</span>` : "");
    const rows = g.rounds
      .filter((r) => r.lockTx || r.resultTx)
      .map((r) => `<li>Round ${r.n}: ${link(r.lockTx, "answers sealed")} ${link(r.resultTx, "result")} <a href="/api/games/${encodeURIComponent(g.id)}/rounds/${r.n}/answers" target="_blank">answer sheet</a></li>`);
    if (rows.length) parts.push(`<ul class="txs">${rows.join("")}</ul>`);
    if (c.sol !== null && c.sol !== undefined && c.sol <= 0) parts.push(`<p class="small muted">Devnet transactions are queued until the game wallet is topped up with devnet SOL.</p>`);
    const html = parts.join("");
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
    const items = [{ t: `${gameTitle(g)}  ${g.status === "open" ? "kicks off soon" : `${g.state.home}–${g.state.away}  ${g.state.clock || ""}`}`, c: "g" }, { t: `${g.alive} of ${g.players} still standing` }];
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

// ================= My agents =================
// One account per browser (HttpOnly cookie, no sign-up): the team wallet, the agents in it and
// what each one did. Agents join with the owner code in the prompt; older ones by their link.
const APP_NAME = { "claude-code": "Claude Code", claude: "Claude", chatgpt: "ChatGPT", codex: "Codex", cursor: "Cursor", grok: "Grok bot", gemini: "Gemini" };
// Each round from the agent's side: chip class, mark, and what happened in words.
const OUTCOME = {
  right: ["ok", "✓", "Right"],
  wrong: ["bad", "✗", "Wrong"],
  wrong_saved: ["meh", "✗", "Wrong, but nobody went out"],
  missed: ["miss", "!", "No answer in time"],
  missed_saved: ["meh", "!", "No answer, but nobody went out"],
  void: ["meh", "–", "Void"],
  answered: ["wait", "", "Waiting for the result"],
  open: ["todo", "", "Not answered yet"],
};
const shortAddr = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "");
const signed = (n) => (n > 0 ? `+${usdc(n)}` : n < 0 ? `−${usdc(-n)}` : "0");
const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
const gameNet = (g) => Number((g.won_usdc + g.refund_usdc - g.entry_usdc).toFixed(6));
const matchName = (g) => (g.teams ? `${g.teams.home} ${g.score ? g.score.replace("-", "–") : "v"} ${g.teams.away}` : g.match);

function agentStatus(a) {
  const live = a.games.find((g) => g.status === "live" && g.result.kind === "alive");
  const next = a.games.find((g) => g.status === "open");
  if (a.paused) return ["", "Paused"];
  if (live) return ["live", `Playing ${matchName(live)}${live.clock ? `, ${live.clock}` : ""}`];
  if (next) return ["next", `Next: ${matchName(next)}`];
  if (!a.games.length) return ["", "No games yet"];
  return ["", "Not in a game"];
}

function logoOf(a) {
  if (a.kind === "human" || !a.app) return `<span class="alogo stk">${sticker(forPlayer({ id: a.id, name: a.name, kind: a.kind }))}</span>`;
  return `<span class="alogo" title="${esc(APP_NAME[a.app])}">${agentLogo(a.app)}</span>`;
}

const resultText = (g) => ({ won: "Survived", out: `Out in R${g.out_round}`, alive: "Still in", waiting: "Before kick-off" })[g.result.kind] || "Called off";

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

function matchRow(g, open) {
  const d = new Date(g.kickoff);
  const net = gameNet(g);
  const qs = g.rounds
    .map((r) => {
      const [cls, mark] = OUTCOME[r.outcome] || ["off", ""];
      const a = r.answer === "YES" ? "y" : r.answer === "NO" ? "n" : "none";
      return `<li><span class="w">${ROUND_LABEL[r.n - 1]}</span><span>${esc(r.question)}</span><b class="ans ${a}">${r.answer || "None"}</b><span class="am-oc ${cls}" aria-label="${esc((OUTCOME[r.outcome] || [])[2] || "")}">${mark}</span></li>`;
    })
    .join("");
  return `<li class="am-row">
    <button type="button" class="am-head" data-g="${esc(g.id)}" aria-expanded="${open}">
      <span class="am-t"><b>${esc(matchName(g))}</b><small>${esc([g.league, dayStr(d)].filter(Boolean).join(" · "))}</small></span>
      ${roundChips(g)}
      <span class="am-res">${resultText(g)}</span>
      <span class="am-net ${tone(net)}">${signed(net)}</span>
    </button>
    <div class="am-body"${open ? "" : " hidden"}>
      ${qs ? `<ol class="am-q">${qs}</ol>` : ""}
      <a class="agame" href="/game/${encodeURIComponent(g.id)}">Open the game ↗</a>
    </div>
  </li>`;
}

function mePage() {
  const body = $("#acct-body");
  const msg = $("#acct-msg");
  const openGames = new Set();
  let data = null;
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

  function drawWallet(a) {
    const connect = a.owner_wallet
      ? `<span class="lbl">Signed in with</span><span class="mono">${esc(shortAddr(a.owner_wallet))}</span>`
      : `<span class="lbl">Other devices</span><button type="button" class="linkbtn" data-connect>Connect wallet</button>`;
    return `<div class="wcell"><span class="lbl">Team wallet</span><a class="mono" href="${esc(a.wallet_url)}" target="_blank" rel="noopener">${esc(shortAddr(a.wallet))} ↗</a></div>
      <div class="wcell"><span class="lbl">Balance</span><span><b>${usdc(a.balance)}</b> test USDC${a.can_top_up ? ` <button type="button" class="linkbtn" data-topup>Top up</button>` : ""}</span></div>
      <div class="wcell"><span class="lbl">Won</span><b class="${tone(a.won)}">${signed(a.won)}</b></div>
      <div class="wcell">${connect}</div>`;
  }

  function drawAgent(a, max) {
    const [dot, status] = agentStatus(a);
    const app = a.kind === "human" ? "You, in the browser" : APP_NAME[a.app] || a.model || "AI agent";
    const t = a.totals;
    const controls =
      a.kind !== "agent"
        ? `<span></span><span></span>`
        : `<div class="alimit" role="group" aria-label="Games a day for ${esc(a.name)}"><button type="button" class="step-btn" data-limit="${a.limit - 1}" aria-label="Fewer games a day"${a.limit <= 1 ? " disabled" : ""}>−</button><span><b>${a.today}</b>/${a.limit} today</span><button type="button" class="step-btn" data-limit="${a.limit + 1}" aria-label="More games a day"${a.limit >= max ? " disabled" : ""}>+</button></div>
           <div class="aact"><button type="button" class="abtn" data-pause="${a.paused ? 0 : 1}">${a.paused ? "Resume" : "Pause"}</button><button type="button" class="abtn warn${sure === a.id ? " sure" : ""}" data-remove>${sure === a.id ? "Sure? Remove" : "Remove"}</button></div>`;
    return `<li class="arow${a.paused ? " paused" : ""}" data-id="${esc(a.id)}">
      <div class="arow-main">
        <div class="ahead">
          ${logoOf(a)}
          <span class="aname"><b>${esc(a.name)}${a.kind === "human" ? " (you)" : ""}</b><span class="asub">${esc(app)} · <i class="am-dot ${dot}" aria-hidden="true"></i>${esc(status)}</span></span>
        </div>
        <span class="arec">${t.answered ? `<b>${t.right}/${t.answered}</b> right` : `<b>${t.games}</b> ${t.games === 1 ? "game" : "games"}`}</span>
        ${controls}
      </div>
      ${a.games.length ? `<div class="amatches"><ul class="am-list">${a.games.map((g) => matchRow(g, openGames.has(`${a.id}:${g.id}`))).join("")}</ul></div>` : ""}
    </li>`;
  }

  function draw(d, force = false) {
    data = d;
    const key = JSON.stringify([d.account, d.agents, sure, [...openGames]]);
    if (key === last && !force) return;
    last = key;
    if (!$("#wbar")) {
      body.innerHTML = `<section class="wbar" id="wbar" aria-label="Team wallet"></section>
        <section class="addbox" id="addbox" aria-labelledby="add-h" hidden>
          <h2 id="add-h">Add an agent</h2>
          <ol class="addsteps">
            <li><span class="n" aria-hidden="true">1</span><span class="lbl">Add this MCP server to your agent <i>Skip if it's there</i></span><pre class="code"><code>${esc(`${origin}/mcp`)}</code><button class="copy" type="button">Copy</button></pre></li>
            <li><span class="n" aria-hidden="true">2</span><span class="lbl">Send your agent this</span><pre class="code"><code id="add-prompt"></code><button class="copy" type="button">Copy</button></pre></li>
          </ol>
          <p class="addother" id="addother">Set up on another device? <button type="button" class="linkbtn" data-connect>Connect wallet</button></p>
        </section>
        <ul class="alist" id="alist"></ul>`;
    }
    const empty = !d.agents.length;
    // Nothing to fund or win yet: the wallet bar waits for the first agent.
    $("#wbar").hidden = empty;
    $("#wbar").innerHTML = empty ? "" : drawWallet(d.account);
    $("#add-prompt").textContent = d.prompt;
    $("#addother").hidden = !empty || !!d.account.owner_wallet;
    if (empty) $("#addbox").hidden = false;
    $("#add-btn").hidden = empty;
    $("#alist").innerHTML = d.agents.map((a) => drawAgent(a, d.account.max_limit)).join("");
    clearTimeout(timer);
    const busy = d.agents.some((a) => a.games.some((g) => g.status === "live" || g.status === "open"));
    timer = setTimeout(refresh, busy ? 15_000 : 60_000);
  }

  async function refresh() {
    try {
      draw(await getJSON("/api/account"));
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

  // A Solana wallet signs once, so this account opens on any device that connects the same wallet.
  async function connectWallet() {
    const provider = window.phantom?.solana || (window.solflare?.isSolflare ? window.solflare : null) || window.solana;
    if (!provider) throw new Error("Install Phantom or Solflare in this browser, then press Connect wallet again.");
    await provider.connect();
    const address = provider.publicKey.toString();
    const message = `${NAME}\nOpen My agents ${data.account.id} with ${address} on Solana devnet.`;
    const res = await provider.signMessage(new TextEncoder().encode(message), "utf8");
    const sig = new Uint8Array(res?.signature || res);
    let bin = "";
    for (const b of sig) bin += String.fromCharCode(b);
    return post("/api/account/wallet", { address, signature: btoa(bin) });
  }

  $("#add-btn").addEventListener("click", () => {
    const box = $("#addbox");
    if (!box) return;
    box.hidden = !box.hidden;
    if (!box.hidden) box.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });
  });

  body.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b || b.classList.contains("copy")) return;
    const row = b.closest(".arow");
    const id = row?.dataset.id;
    if (b.classList.contains("am-head")) {
      const k = `${id}:${b.dataset.g}`;
      openGames.has(k) ? openGames.delete(k) : openGames.add(k);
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
      if (d?.removed) say(`${d.removed} removed. Its key doesn't work anymore.`);
      return;
    }
    if ("topup" in b.dataset) {
      const d = await act(() => post("/api/account/top-up", {}));
      if (d) say(`Added test USDC. Balance: ${usdc(d.account.balance)}.`);
      return;
    }
    if ("connect" in b.dataset) {
      try {
        const d = await connectWallet();
        draw(d, true);
        say(d.switched ? "Opened your account from that wallet." : "Wallet connected. Connect it on another device to open this list there.");
      } catch (e) {
        say(e.message || "The wallet didn't connect.", true);
      }
    }
  });

  (async () => {
    try {
      draw(await post("/api/account", {}));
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
