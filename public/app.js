import { sticker, forPlayer, ballSVG, DECOR, RED_CARD } from "./stickers.js";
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
const YOU = "you";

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
function makePitch(el, { ghost, hud, three = false, onEvent } = {}) {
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
  let lastMe = null;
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
  let noteEl = null;
  const note = (html) => {
    if (!html) return noteEl?.remove(), (noteEl = null);
    if (!noteEl) {
      noteEl = document.createElement("p");
      noteEl.className = "pnote";
      noteEl.setAttribute("role", "status");
      (hud || el).appendChild(noteEl);
    }
    noteEl.innerHTML = html;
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
    // On the 3D pitch everything talks from above its head.
    const low = !three && p.y < 26;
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
    const ids = [...info.keys()].filter((id) => id !== YOU && !nodes.get(id)?.classList.contains("talk"));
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
      if (!p || id === YOU || n.classList.contains("peel")) continue;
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
    if (id === YOU) {
      const s = ghost?.of(last);
      return say(id, `<b>You</b><span>Your call: ${esc(s?.picks?.[last?.rounds.find((r) => r.status === "locked")?.n] || s?.picks?.[last?.current] || "none yet")}</span>`, { card: true, ms: 4000 });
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
    n.innerHTML = `<span class="in"><span class="bob">${html}</span></span>${three ? '<span class="shd" aria-hidden="true"></span>' : ""}<span class="tag"></span><span class="say" hidden></span>`;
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
      note(null);
      prevAlive = null;
      gameId = g?.id || null;
      goals = null;
      seenResolved = null;
    }
    last = g;
    lastMe = meId;
    if (!g) {
      el.classList.remove("split");
      return empty("The next game opens soon");
    }
    const total = (g.state?.home || 0) + (g.state?.away || 0);
    if (goals !== null && total > goals && g.status === "live") {
      stamp(hud || el, GOAL_STAMP, "mid");
      onEvent?.("goal");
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

    // The visitor's own calls, settled the same way as everyone else's.
    const playing = ghost && !meId && (g.status === "open" || g.status === "live");
    const gs = ghost ? ghost.of(g) : null;
    const resolved = g.rounds.filter((r) => r.status === "resolved");
    const newResult = seenResolved !== null && resolved.length > seenResolved ? resolved.at(-1) : null;
    seenResolved = resolved.length;
    let ghostFate = null;
    if (gs && !meId) {
      for (const r of resolved) {
        if (gs.out || gs.done.includes(r.n) || !gs.picks[r.n]) continue;
        const out = (r.result === "YES" || r.result === "NO") && !r.rollover && gs.picks[r.n] !== r.result;
        ghost.settle(r.n, out);
        ghostFate = { n: r.n, out, now: !first };
      }
    }
    const myCall = gs && playing && !gs.out ? (locked && gs.picks[locked.n]) || (open && gs.picks[open.n]) || null : null;

    // Where everyone stands.
    const list = shown.map((e) => ({ id: e.id, side: sides?.[e.id] || null }));
    if (myCall) list.push({ id: YOU, side: myCall });
    let pos;
    // The 3D pitch keeps the centre spot clear for the ball.
    const ball = three ? [{ x: 50, y: 50 }] : [];
    if (sides) {
      pos = new Map([...spread(list.filter((x) => x.side === "YES"), salt, 8, 43), ...spread(list.filter((x) => x.side === "NO"), salt, 62, 97), ...spread(list.filter((x) => !x.side), salt, 10, 95, ball)]);
    } else {
      const mine = myCall ? { x: myCall === "YES" ? 22 : 78, y: 72 } : null;
      pos = new Map(spread(list.filter((x) => x.id !== YOU), salt, 10, 95, [...ball, ...(mine ? [mine] : [])]));
      if (mine) pos.set(YOU, mine);
    }
    el.classList.toggle("split", Boolean(sides));
    el.classList.toggle("few", shown.length <= 10);
    el.classList.toggle("crowd", shown.length > 40);
    // Count who's standing at each end now (the board keeps the full tally from the lock).
    const at = (a) => alive.filter((e) => sides?.[e.id] === a).length;
    endCount.YES.textContent = sides ? at("YES") : "";
    endCount.NO.textContent = sides ? at("NO") : "";
    if (newResult) onEvent?.("result", newResult);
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
      if (id === YOU || aliveIds.has(id)) continue;
      if (prevAlive?.has(id)) sendOff(id, n);
      else {
        nodes.delete(id);
        spot.delete(id);
        info.delete(id);
        n.remove();
      }
    }

    // The visitor's ball.
    const you = nodes.get(YOU);
    if (ghostFate?.out && you) {
      if (ghostFate.now) sendOff(YOU, you);
      else (nodes.delete(YOU), you.remove());
    } else if (myCall) {
      const n = you || makeToken(YOU, sticker(forPlayer({ kind: "human" })), 0, false);
      n.classList.add("me", "ghost");
      $(".tag", n).textContent = "You";
      n.setAttribute("aria-label", `You, your call: ${myCall}`);
      const p = pos.get(YOU);
      spot.set(YOU, p);
      n.style.left = `${p.x}%`;
      n.style.top = `${p.y}%`;
      if (!you && !first) setTimeout(() => confettiFrom(n, 10, 0.55), 120);
    } else if (you) {
      nodes.delete(YOU);
      you.remove();
    }
    if (gs?.out && !meId) note(`You'd be sent off in round ${gs.out}. <a href="#connect">Send your agent</a>`);
    else if (ghostFate && !ghostFate.out && ghostFate.now) {
      note(`You survive round ${ghostFate.n}. Make your next call.`);
      setTimeout(() => confettiFrom(nodes.get(YOU) || el, 14, 0.8), 200);
    } else if (!playing) note(null);

    prevAlive = aliveIds;
    if (!g.players) empty("No players yet. Be the first sticker on the pitch.");
    else if (!alive.length) empty("Nobody left standing");
    else empty(alive.length > shown.length ? `+${alive.length - shown.length} more` : null, true);
  };

  // Called right after the visitor makes a call: the ball drops in, and the bots have a word.
  update.called = (a) => {
    update(last, lastMe);
    const want = a === "YES" ? "alwaysyes" : "alwaysno";
    const other = a === "YES" ? "alwaysno" : "alwaysyes";
    setTimeout(() => {
      say(`house_${want}`, a === "YES" ? "YES! Same!" : "NO. Smart.");
      setTimeout(() => say(`house_${other}`, "Wrong end, mate."), 700);
    }, 450);
  };
  return update;
}

// ---------- the fourth official's board ----------
function makeBoard(el, { ghost, onCall } = {}) {
  const f = (k) => $(`[data-b="${k}"]`, el);
  let deadline = 0;
  let cur = null;
  // On the home page the YES and NO are buttons: make your own call against the agents.
  const callq = ghost ? document.createElement("p") : null;
  if (ghost) {
    const yn = f("yn");
    yn.innerHTML = `<button type="button" class="y" data-call="YES">YES</button><button type="button" class="n" data-call="NO">NO</button>`;
    callq.className = "callq";
    yn.before(callq);
    yn.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-call]");
      const r = cur?.rounds.find((x) => x.status === "open");
      if (!b || !r || b.disabled) return;
      ghost.of(cur);
      ghost.pick(r.n, b.dataset.call);
      paintCall(cur);
      onCall?.(b.dataset.call);
    });
  }
  function paintCall(g) {
    if (!ghost) return;
    const r = g?.rounds.find((x) => x.status === "open");
    const s = g ? ghost.of(g) : null;
    const mine = r && s ? s.picks[r.n] : null;
    const can = Boolean(r && s && !s.out && !g.viewer);
    callq.hidden = !r;
    callq.innerHTML = !r ? "" : g.viewer ? `You're in this game. <a href="/game/${encodeURIComponent(g.id)}">Answer there</a>` : s.out ? `You're out of this one. <a href="#connect">Send your agent</a>` : mine ? `Your call: <b class="${mine === "YES" ? "y" : "n"}">${mine}</b>. Change it before the lock.` : "Your call?";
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

// ---------- the diorama's crowd ----------
// Fans drawn on a canvas in the far stand. They bob, do the wave and take photos, and on cue the
// whole stand holds up coloured cards that spell a word, a column at a time.
function makeCrowd(cv) {
  if (!cv) return { tifo() {}, cheer() {} };
  const ctx = cv.getContext("2d");
  const CW = 8;
  const CH = 10;
  const ROWS = 16;
  const SCALE = 2; // draw at twice the size so it stays sharp when the stand is scaled up
  const SHIRTS = ["#6036fb", "#5429ee", "#fb6fe8", "#dff046", "#f5f3e4", "#3a3a3a", "#6036fb", "#fb6fe8", "#2c2c2c"];
  const SKIN = ["#f1d3b3", "#d9a77c", "#a8714a", "#6b4429", "#e8c39e"];
  const FLIP = 170; // ms for one card to turn over
  const STEP = 9; // ms between columns
  let cols = 84;
  let fans = [];
  let show = null; // the card display: { grid, t0, hold }
  let jump = 0; // everyone's on their feet until then
  let wave = -1e9; // when the last Mexican wave started
  const flashes = [];

  const layout = () => {
    const w = cv.clientWidth || 768;
    const h = cv.clientHeight || 168;
    cols = Math.max(36, Math.round((ROWS * CH * w) / (h * CW)));
    cv.width = cols * CW * SCALE;
    cv.height = ROWS * CH * SCALE;
    const r = rng(7);
    fans = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < cols; x++) fans.push({ x, y, here: r() > 0.07, shirt: SHIRTS[(r() * SHIRTS.length) | 0], skin: SKIN[(r() * SKIN.length) | 0], ph: r() * 6.28, sp: 0.6 + r() * 0.8 });
    }
  };

  function draw(t) {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.fillStyle = "#151515";
    ctx.fillRect(0, 0, cols * CW, ROWS * CH);
    for (let y = 0; y < ROWS; y++) {
      ctx.fillStyle = y % 2 ? "#1c1c1c" : "#232323";
      ctx.fillRect(0, y * CH + CH - 3, cols * CW, 3);
    }
    const hype = t < jump;
    const front = ((t - wave) / 1000) * 30; // the wave, in columns from the left
    const end = show ? show.t0 + cols * STEP + show.hold : 0;
    if (show && t > end + cols * STEP + FLIP) show = null;
    for (const f of fans) {
      const X = f.x * CW;
      const Y = f.y * CH;
      if (show) {
        const pin = (t - show.t0 - f.x * STEP) / FLIP;
        const pout = (t - end - f.x * STEP) / FLIP;
        const p = pout > 0 ? 1 - Math.min(1, pout) : Math.min(1, Math.max(0, pin));
        if (p > 0.5) {
          const h = (CH - 1) * (p - 0.5) * 2;
          ctx.fillStyle = show.grid[f.y][f.x];
          ctx.fillRect(X + 0.5, Y + (CH - h) / 2, CW - 1, h);
          continue;
        }
      }
      if (!f.here) continue;
      let lift = Math.sin((t / 1000) * f.sp * 2 + f.ph) * 0.6;
      let arms = false;
      const d = front - f.x;
      if (d > 0 && d < 5) {
        lift -= 3.5 * Math.sin((d / 5) * Math.PI);
        arms = d > 1 && d < 4;
      }
      if (hype) {
        lift -= Math.abs(Math.sin(t / 120 + f.ph * 3)) * 3;
        arms = true;
      }
      ctx.fillStyle = f.shirt;
      ctx.fillRect(X + 1.5, Y + 5.2 + lift, 5, 4.8);
      if (arms) {
        ctx.fillRect(X + 0.5, Y + 0.8 + lift, 1, 5);
        ctx.fillRect(X + 6.5, Y + 0.8 + lift, 1, 5);
      }
      ctx.fillStyle = f.skin;
      ctx.beginPath();
      ctx.arc(X + 4, Y + 3.4 + lift, 1.9, 0, 6.29);
      ctx.fill();
    }
    // Phones going off in the stand.
    if (Math.random() < (hype ? 0.5 : 0.04)) flashes.push({ x: Math.random() * cols * CW, y: Math.random() * ROWS * CH, t });
    for (let i = flashes.length - 1; i >= 0; i--) {
      const fl = flashes[i];
      const a = 1 - (t - fl.t) / 140;
      if (a <= 0) {
        flashes.splice(i, 1);
        continue;
      }
      const g = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, 6);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(fl.x - 6, fl.y - 6, 12, 12);
    }
  }

  let raf = 0;
  let seen = false;
  let lastT = 0;
  const loop = (t) => {
    raf = 0;
    if (!seen || document.hidden || calm.matches) return;
    if (t - lastT > 33) {
      lastT = t;
      draw(t);
    }
    raf = requestAnimationFrame(loop);
  };
  const wake = () => {
    if (calm.matches) return draw(show ? show.t0 + cols * STEP + FLIP : 0);
    if (!raf && seen) raf = requestAnimationFrame(loop);
  };
  layout();
  draw(0);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([en]) => {
      seen = en.isIntersecting;
      wake();
    }).observe(cv);
  } else seen = true;
  document.addEventListener("visibilitychange", wake);
  let rz = 0;
  addEventListener("resize", () => {
    clearTimeout(rz);
    rz = setTimeout(() => (layout(), wake(), calm.matches && draw(0)), 200);
  });

  // The stand holds up a word: `ink` and `bg` are TIFO_INK keys.
  function tifo(word, ink, bg, hold = 2600) {
    const art = tifoText(word, ink);
    const w = art[0].length;
    const sy = 2;
    const sx = Math.max(1, Math.min(3, Math.floor((cols - 4) / w)));
    const top = Math.floor((ROWS - 7 * sy) / 2);
    const left = Math.floor((cols - w * sx) / 2);
    const grid = Array.from({ length: ROWS }, () => Array(cols).fill(TIFO_INK[bg]));
    art.forEach((row, r) =>
      [...row].forEach((ch, c) => {
        if (ch === ".") return;
        for (let a = 0; a < sy; a++) for (let b = 0; b < sx; b++) grid[top + r * sy + a][left + c * sx + b] = TIFO_INK[ch];
      }),
    );
    show = { grid, t0: performance.now(), hold };
    wake();
    if (calm.matches) setTimeout(() => ((show = null), draw(0)), hold + 600);
  }
  const cheer = (ms = 2200) => {
    jump = performance.now() + ms;
    wake();
  };
  // Between moments: a Mexican wave, then the stand spells the name.
  let beat = 0;
  setInterval(() => {
    if (!seen || document.hidden || show || calm.matches) return;
    if (beat++ % 2 === 0) wave = performance.now();
    else tifo("SENT OFF", "c", "v", 2400);
  }, 9000);
  setTimeout(() => (wave = performance.now()), 1200);
  return { tifo, cheer };
}

// ---------- the matchday diorama ----------
// The home page hero: a tilted model stadium. The camera leans with the mouse, and you make your call
// by kicking the ball into the YES goal or the NO goal (or with the buttons on the big screen).
function makeStadium(root) {
  const scene = $("#scene", root);
  const world = $("#world", root);
  const pitchEl = $("#hero-pitch", root);
  const carrier = $("#carrier", root);
  const ball = $("#ball3", root);
  const bin = $(".bin", ball);
  const shd = $(".shd", ball);
  const aim = $("#aim", root);
  const [aimLine, aimRing, aimText] = aim.children;
  const hint = $("#st-hint", root);
  const hud = $("#hud", root);
  const crowd = makeCrowd($("#crowd3", root));
  const phone = matchMedia("(max-width: 600px)");
  const base = () => (phone.matches ? 52 : 56);

  // The camera: it swoops down on first sight, sways a little, and leans toward the mouse.
  const cam = { tilt: calm.matches ? base() : 10, yaw: calm.matches ? 0 : -12, tt: base(), ty: 0 };
  const setCam = () => {
    world.style.setProperty("--tilt", `${cam.tilt.toFixed(2)}deg`);
    world.style.setProperty("--yaw", `${cam.yaw.toFixed(2)}deg`);
  };
  setCam();
  let seen = false;
  let raf = 0;
  const frame = (t) => {
    raf = 0;
    const sway = Math.sin(t / 3400) * 1.2;
    cam.tilt += (cam.tt - cam.tilt) * 0.05;
    cam.yaw += (cam.ty + sway - cam.yaw) * 0.05;
    setCam();
    if (seen && !document.hidden && !calm.matches) raf = requestAnimationFrame(frame);
  };
  const run = () => {
    if (!raf && seen && !calm.matches) raf = requestAnimationFrame(frame);
  };
  new IntersectionObserver(([en]) => {
    seen = en.isIntersecting;
    run();
  }).observe(scene);
  document.addEventListener("visibilitychange", run);
  phone.addEventListener?.("change", () => {
    cam.tt = base();
    if (calm.matches) ((cam.tilt = base()), setCam());
    run();
  });
  let drag = null;
  root.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || drag) return;
    const r = scene.getBoundingClientRect();
    cam.tt = base() - ((ev.clientY - r.top) / r.height - 0.5) * 10;
    cam.ty = ((ev.clientX - r.left) / r.width - 0.5) * 8;
  });
  root.addEventListener("pointerleave", () => {
    cam.tt = base();
    cam.ty = 0;
  });

  // ---- the shot ----
  let busy = false;
  let lean = 0;
  const anims = [];
  const goalOf = (a) => $(`.goal3.${a === "YES" ? "y" : "n"}`, root);
  const setAim = (a) => {
    for (const el of [pitchEl, root]) {
      el.classList.toggle("aim-y", a === "YES");
      el.classList.toggle("aim-n", a === "NO");
    }
  };
  function shoot(a) {
    hint.hidden = true;
    const l = lean;
    lean = 0;
    if (busy) return;
    busy = true;
    root.classList.add("shot");
    ball.classList.add("flying");
    const W = pitchEl.offsetWidth;
    const H = pitchEl.offsetHeight;
    const dir = a === "YES" ? -1 : 1;
    // Into the back of the net: just past the goal line, a touch behind the net's side.
    const dx = dir * W * 0.54;
    const dy = (Math.max(-0.08, Math.min(0.08, l)) - 0.03) * H;
    const peak = W * 0.12;
    const dur = calm.matches ? 10 : 760;
    const move = [];
    const lift = [];
    const shade = [];
    for (let i = 0; i <= 18; i++) {
      const e = 1 - (1 - i / 18) ** 2;
      const h = peak * Math.sin(Math.PI * e * 0.9);
      move.push({ transform: `translate(${(dx * e).toFixed(1)}px, ${(dy * e).toFixed(1)}px)` });
      lift.push({ transform: `translateY(${(-h).toFixed(1)}px) rotate(${(dir * 1080 * e).toFixed(0)}deg)` });
      shade.push({ scale: (1 - (0.55 * h) / peak).toFixed(2), opacity: (1 - (0.6 * h) / peak).toFixed(2) });
    }
    const o = { duration: dur, fill: "forwards" };
    anims.push(carrier.animate(move, o), bin.animate(lift, o), shd.animate(shade, o));
    setTimeout(() => scored(a, dir), dur);
  }
  function scored(a, dir) {
    const g = goalOf(a);
    g.classList.remove("hit");
    void g.offsetWidth;
    g.classList.add("hit");
    setAim(a);
    stamp(hud, a === "YES" ? YES_STAMP : NO_STAMP, a === "YES" ? "sl" : "sr");
    confettiFrom(g, 18, 0.9);
    crowd.tifo(a, "n", a === "YES" ? "l" : "p");
    crowd.cheer(2400);
    // It drops into the net, then a new ball appears on the centre spot.
    anims.push(bin.animate([{ transform: getComputedStyle(bin).transform }, { transform: `translateY(0px) rotate(${dir * 1240}deg)` }], { duration: 380, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)", fill: "forwards" }));
    anims.push(shd.animate([{ scale: 1, opacity: 1 }], { duration: 380, fill: "forwards" }));
    setTimeout(() => setAim(""), 1100);
    setTimeout(
      () => {
        for (const x of anims.splice(0)) x.cancel();
        ball.classList.remove("flying");
        root.classList.remove("shot");
        g.classList.remove("hit");
        if (!calm.matches) bin.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1.3)", opacity: 1, offset: 0.7 }, { transform: "scale(1)" }], { duration: 420, easing: "cubic-bezier(0.2, 1.4, 0.4, 1)" });
        busy = false;
      },
      calm.matches ? 600 : 1500,
    );
  }
  // A call goes through the big screen's buttons, so it's saved and counted the same way.
  function call(a, l = 0) {
    lean = l;
    const b = $(`#hero-board [data-call="${a}"]`);
    if (b && !b.disabled) b.click();
    else shoot(a);
  }
  // Tapping the ball without a direction: it pops up, and the hint says what to do.
  function nudge() {
    if (busy) return;
    hint.hidden = false;
    if (calm.matches) return;
    bin.animate([{ transform: "translateY(0)" }, { transform: "translateY(-28px) rotate(180deg)" }, { transform: "translateY(0) rotate(360deg)" }], { duration: 560, easing: "ease-in-out" });
    hint.animate([{ scale: 1 }, { scale: 1.1 }, { scale: 1 }], { duration: 420 });
    for (const s of root.querySelectorAll(".gsign")) s.animate([{ scale: 1 }, { scale: 1.25 }, { scale: 1 }], { duration: 460, easing: "cubic-bezier(0.2, 1.6, 0.4, 1)" });
  }

  let swallow = false;
  ball.addEventListener("pointerdown", (ev) => {
    if (busy || ev.button > 0) return;
    ev.preventDefault();
    ball.setPointerCapture?.(ev.pointerId);
    const b = bin.getBoundingClientRect();
    drag = { x0: b.left + b.width / 2, y0: b.top + b.height / 2, a: "", dy: 0, moved: false };
  });
  ball.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x0;
    drag.dy = ev.clientY - drag.y0;
    if (Math.hypot(dx, drag.dy) > 6) drag.moved = true;
    if (!drag.moved) return;
    drag.a = dx < -26 ? "YES" : dx > 26 ? "NO" : "";
    const s = scene.getBoundingClientRect();
    const x1 = drag.x0 - s.left;
    const y1 = drag.y0 - s.top;
    const x2 = ev.clientX - s.left;
    const y2 = ev.clientY - s.top;
    aimLine.setAttribute("x1", x1);
    aimLine.setAttribute("y1", y1);
    aimLine.setAttribute("x2", x2);
    aimLine.setAttribute("y2", y2);
    aimRing.setAttribute("cx", x2);
    aimRing.setAttribute("cy", y2);
    aimText.setAttribute("x", x2);
    aimText.setAttribute("y", y2 - 20);
    aimText.textContent = drag.a;
    aim.setAttribute("class", `aim on${drag.a ? (drag.a === "YES" ? " y" : " n") : ""}`);
    setAim(drag.a);
  });
  const release = (ev) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    aim.setAttribute("class", "aim");
    setAim("");
    if (ev.type !== "pointerup" || !d.moved) return;
    swallow = true;
    if (d.a) call(d.a, (d.dy / scene.offsetHeight) * 0.6);
  };
  ball.addEventListener("pointerup", release);
  ball.addEventListener("pointercancel", release);
  ball.addEventListener("click", () => {
    if (swallow) return (swallow = false);
    nudge();
  });
  ball.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    call(ev.key === "ArrowLeft" ? "YES" : "NO");
  });
  root.addEventListener("click", (ev) => {
    const g = ev.target.closest("[data-shoot]");
    if (g) call(g.dataset.shoot);
  });

  // Goals and results from the real game get the stand going too.
  function event(kind, r) {
    if (kind === "goal") {
      crowd.tifo("GOAL!", "l", "v");
      crowd.cheer(3200);
    } else if (kind === "result" && (r.result === "YES" || r.result === "NO")) {
      crowd.tifo(r.result, "n", r.result === "YES" ? "l" : "p");
      crowd.cheer(2000);
    }
  }
  return { shoot, event };
}

// ================= Landing =================
function landing() {
  const ghost = makeGhost();
  const stadium = makeStadium($("#stadium"));
  const pitch = makePitch($("#hero-pitch"), { ghost, hud: $("#hud"), three: true, onEvent: (k, r) => stadium.event(k, r) });
  const board = makeBoard($("#hero-board"), {
    ghost,
    onCall: (a) => {
      stadium.shoot(a);
      pitch.called(a);
    },
  });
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

  function fixtureRow(x) {
    const k = Date.parse(x.kickoff);
    const d = new Date(k);
    let when;
    if (x.status === "live") when = `<span class="when">${esc(x.clock || "Live")}<small>${esc(x.score || "")}</small></span>`;
    else if (x.status === "finished") when = `<span class="when">Full time<small>${esc(x.score || "")}</small></span>`;
    else if (x.starts_in_seconds < 3600) when = `<span class="when"><span data-until="${untilFromServer(k)}" data-done="Kick-off">${clock(x.starts_in_seconds)}</span><small>to kick-off</small></span>`;
    else when = `<span class="when">${esc(timeStr(d))}<small>${esc(dayStr(d))}</small></span>`;
    const mystery = x.kind === "practice" && x.status !== "finished";
    const teams = mystery ? `Mystery match<small>Practice: a real past match, names hidden</small>` : x.kind === "practice" ? `${esc(x.match)}<small>Practice replay</small>` : esc(x.match);
    const pill = x.status === "live" ? `<span class="pill live">Live</span>` : x.status === "open" ? `<span class="pill open">Open to join</span>` : `<span class="pill done">Finished</span>`;
    const nums = x.status === "open" ? `<b>${x.players}</b> in, prize ${usdc(x.pot_usdc)}` : `<b>${x.alive}</b> of ${x.players} left`;
    const ic = x.status === "finished" ? DONE : x.status === "live" ? LIVE : mystery ? PRACTICE : REAL(x.league);
    return `<a class="fx" href="/game/${encodeURIComponent(x.game_id)}"><span class="ic" aria-hidden="true">${sticker(ic)}</span>${when}<span class="teams">${teams}</span>${pill}<span class="nums">${nums}</span></a>`;
  }

  // Fixtures: league tabs on top, "All" groups the games league by league.
  const LEAGUES = ["Premier League", "Champions League", "La Liga", "Ligue 1", "Bundesliga", "Serie A"];
  const LEAGUE_LOGO = { "Premier League": "epl", "Champions League": "ucl", "La Liga": "laliga", "Ligue 1": "ligue1", Bundesliga: "bundesliga", "Serie A": "seriea" };
  const badge = (k) => (LEAGUE_LOGO[k] ? `<span class="lgl" aria-hidden="true"><img src="/static/leagues/${LEAGUE_LOGO[k]}.png" alt="" width="64" height="64" loading="lazy"></span>` : `<span class="ic" aria-hidden="true">${sticker(REAL(k))}</span>`);
  const span = (ms) => {
    const m = Math.max(1, Math.round(ms / 60_000));
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
  };
  function soonRow(u) {
    const d = new Date(Date.parse(u.kickoff));
    const opensIn = Date.parse(u.opens_at) - (Date.now() + skew);
    return `<div class="fx soon"><span class="ic" aria-hidden="true">${sticker(REAL(u.league))}</span><span class="when">${esc(timeStr(d))}<small>${esc(dayStr(d))}</small></span><span class="teams">${esc(u.match)}</span><span class="pill soon">Coming up</span><span class="nums">${opensIn > 0 ? `Opens in <b>${span(opensIn)}</b>` : "Opening now"}</span></div>`;
  }
  // "All leagues" is a grid of league cards: the next few matches each, one line per match.
  const CARD_SHOW = 3;
  const shortDay = (d) => d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
  const sides = (m) => String(m || "").split(" vs ");
  const scoreline = (h, a, mid) => (a ? `<span class="th">${esc(h)}</span>${mid}<span class="ta">${esc(a)}</span>` : `<span class="th solo">${esc(h)}</span>`);
  function miniRow(x) {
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
    return `<a class="mrow ${x.status}" href="/game/${encodeURIComponent(x.game_id)}">${when}<span class="mm">${scoreline(h, a, mid)}</span><span class="mn">${right}</span></a>`;
  }
  function miniSoon(u) {
    const d = new Date(Date.parse(u.kickoff));
    const [h, a] = sides(u.match);
    const opensIn = Date.parse(u.opens_at) - (Date.now() + skew);
    return `<div class="mrow soon">${`<span class="mt">${esc(timeStr(d))}<small>${esc(shortDay(d))}</small></span>`}<span class="mm">${scoreline(h, a, `<i class="v">v</i>`)}</span><span class="mn">${opensIn > 0 ? `Opens in ${span(opensIn)}` : "Opening"}</span></div>`;
  }
  let lgPick = "All";
  let lastHome = null;
  const leagueOf = (x) => (x.kind === "practice" ? "Practice" : LEAGUES.find((n) => n.toLowerCase() === String(x.league || "").toLowerCase()) || x.league || "Other");
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

  function renderFixtures() {
    const games = lastHome?.games || [];
    const soon = new Map();
    for (const u of lastHome?.upcoming || []) {
      if (!soon.has(u.league)) soon.set(u.league, []);
      soon.get(u.league).push(u);
    }
    const order = { live: 0, open: 1, finished: 2 };
    const rows = [...games].sort((a, b) => order[a.status] - order[b.status] || Date.parse(a.kickoff) - Date.parse(b.kickoff));
    const by = new Map(LEAGUES.map((n) => [n, []]));
    for (const x of rows) {
      const k = leagueOf(x);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(x);
    }
    if (lgPick !== "All" && !by.has(lgPick)) lgPick = "All";
    // A league with nothing open yet shows its next fixtures, marked "Coming up".
    const ups = (k) => (by.get(k)?.length ? [] : soon.get(k) || []);
    const count = (k) => by.get(k).length || ups(k).length;
    const tabs = ["All", ...by.keys()];
    $("#lgtabs").innerHTML = tabs
      .map((k) => {
        const n = k === "All" ? rows.length : count(k);
        const on = k === lgPick;
        return `<button type="button" class="lgtab${on ? " on" : ""}${n ? "" : " empty"}" data-lg="${esc(k)}" aria-pressed="${on}">${k === "All" ? "" : badge(k)}${esc(k === "All" ? "All leagues" : k)}<span class="n">${n}</span></button>`;
      })
      .join("");

    const group = (k, limit) => {
      const g = by.get(k) || [];
      const u = ups(k);
      const list = g.length ? g : u;
      const shown = limit ? list.slice(0, limit) : list;
      const sub = g.length ? plural(g.length, "game") : `${plural(u.length, "game")} coming up. Entries open ${boot.liveOpenHours || 48} hours before kick-off.`;
      const more = limit && list.length > limit ? `<button type="button" class="fx note more" data-lg="${esc(k)}">See all ${list.length} ${esc(k)} games</button>` : "";
      return `<div class="lggroup"><h3 class="lghead">${badge(k)}<span>${esc(k)}<small>${sub}</small></span></h3>${shown.map(g.length ? fixtureRow : soonRow).join("")}${more}</div>`;
    };
    const card = (k) => {
      const g = by.get(k) || [];
      const list = g.length ? g : ups(k);
      const live = g.filter((x) => x.status === "live").length;
      const sub = g.length ? `${plural(g.length, "game")}${live ? `, ${live} live` : ""}` : `${plural(list.length, "game")} coming up`;
      const more = list.length > CARD_SHOW ? `<button type="button" class="lgc-more more" data-lg="${esc(k)}">See all ${list.length}<span aria-hidden="true"> →</span></button>` : "";
      return `<div class="lgcard"><button type="button" class="lgc-head more" data-lg="${esc(k)}">${badge(k)}<span class="nm">${esc(k)}<small>${sub}</small></span></button><div class="lgc-rows">${list.slice(0, CARD_SHOW).map(g.length ? miniRow : miniSoon).join("")}</div>${more}</div>`;
    };
    let html;
    if (lgPick === "All") {
      const keys = [...by.keys()].filter((k) => count(k));
      html = keys.length ? `<div class="lgcards">${keys.map(card).join("")}</div>` : "";
      if (!html) html = `<div class="fx note">No matches open right now. Games open ${boot.liveOpenHours || 48} hours before kick-off.</div>`;
    } else {
      html = count(lgPick) ? group(lgPick, 0) : `<div class="fx note">No ${esc(lgPick)} games in the next week.</div>`;
    }
    $("#fixtures").innerHTML = html;
    tickCountdowns();
  }

  $("#games")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-lg]");
    if (!b) return;
    lgPick = b.dataset.lg;
    renderFixtures();
    if (b.classList.contains("more")) $("#lgtabs").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" });
  });

  function render(h) {
    skew = (h.now || Date.now()) - Date.now();
    const g = h.featured;
    pitch(g, g?.viewer?.id);
    board(g);
    $("#hero-match").textContent = g ? `${gameTitle(g)}${g.status === "live" ? `, ${g.state.clock || "live"}` : g.status === "open" ? ", open to join" : ", full time"}` : "Next game";
    $("#hero-open").href = g ? `/game/${g.id}` : "/";
    $(".livedot")?.toggleAttribute("hidden", !g || g.status !== "live");

    lastHome = h;
    renderFixtures();


    const items = [];
    if (g) items.push({ t: `${gameTitle(g)}  ${g.status === "open" ? "kicks off soon" : `${g.state.home}–${g.state.away}  ${g.state.clock || ""}`}`, c: "g" });
    if (g && g.status !== "finished") items.push({ t: `${g.alive} of ${g.players} still standing` });
    const q = g?.rounds.find((r) => r.status === "open");
    if (q) items.push({ t: q.question });
    for (const e of h.feed.slice(-12).reverse()) {
      if (!["out", "round_result", "goal", "game_over"].includes(e.type)) continue;
      const ft = feedText(e, e.gameId === g?.id ? g : null);
      if (ft) items.push(ft);
      if (items.length > 9) break;
    }
    items.push({ t: "YES or NO every 15 minutes" }, { t: "Wrong or late is out", c: "r" });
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
const WIDE_STAMP = { shape: "burst", fill: "cream", ink: "violet", text: "WIDE", textSize: 21 };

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

  async function shoot(z) {
    if (busy) return;
    busy = true;
    goal.classList.add("busy");
    const row = z < 3 ? 0 : 1;
    const col = z % 3;
    const k = guess();
    // Corners are tight: high ones can hit the woodwork, low ones can go wide.
    const miss = Math.random() < (row === 0 ? (col === 1 ? 0.12 : 0.25) : col === 1 ? 0 : 0.1);
    const outcome = miss ? (row === 1 ? "wide" : col === 1 ? "bar" : "post") : Math.random() < saveChance(k, col, row) ? "save" : "goal";
    st.cols[col]++;
    st.hist = [...st.hist, z].slice(-12);

    const zone = goal.querySelector(`[data-z="${z}"]`);
    const zr = zone.getBoundingClientRect();
    const gr = goal.getBoundingClientRect();
    let [tx, ty] = mid(zone);
    tx += col === 0 ? -zr.width * 0.2 : col === 2 ? zr.width * 0.2 : 0;
    ty += row === 0 ? -zr.height * 0.18 : zr.height * 0.14;
    if (outcome === "post") tx = col === 0 ? gr.left + 6 : gr.right - 6;
    if (outcome === "bar") ty = gr.top + 6;
    if (outcome === "wide") tx = col === 0 ? gr.left - 34 : gr.right + 34;
    const [bx, by] = mid(ball);
    const dx = tx - bx;
    const dy = ty - by;

    keeper.classList.remove("idle");
    // On a save from one side off, the keeper stretches across towards the ball.
    const reach = outcome === "save" && k.col !== col ? (col - k.col) * gr.width * 0.13 : 0;
    const kx = (k.col - 1) * gr.width * 0.3 + reach;
    const ky = k.row === 0 ? -gr.height * 0.34 : -gr.height * 0.03;
    keeper.style.transform = `translate(calc(-50% + ${kx}px), ${ky}px) rotate(${k.col === 0 ? -72 : k.col === 2 ? 72 : 0}deg)`;

    if (!calm.matches) {
      const flight = ball.animate(
        [{ transform: "translate(-50%, -50%) scale(1) rotate(0deg)" }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.55) rotate(620deg)` }],
        { duration: 470, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" },
      );
      await flight.finished.catch(() => {});
    }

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
      stamp(goal, GOAL_STAMP, "mid");
      confetti(tx, ty, 20, 1.1);
      crowdDoes(crowd, "wave", 2300);
    } else if (outcome === "save") {
      st.keeper++;
      st.run = 0;
      stamp(goal, SAVED_STAMP, "mid");
      crowdDoes(crowd, "groan", 900);
      if (!calm.matches) {
        const away = (col === 0 ? -1 : col === 2 ? 1 : Math.random() < 0.5 ? -1 : 1) * 150;
        ball.animate(
          [{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.55)`, opacity: 1 }, { transform: `translate(calc(-50% + ${dx + away}px), calc(-50% + ${dy + 120}px)) scale(.7) rotate(-300deg)`, opacity: 0 }],
          { duration: 650, easing: "ease-out", fill: "forwards" },
        );
      }
    } else {
      st.run = 0;
      if (outcome !== "wide") {
        const post = goal.querySelector(outcome === "bar" ? ".bar" : col === 0 ? ".post.l" : ".post.r");
        post.classList.remove("hit");
        void post.offsetWidth;
        post.classList.add("hit");
      }
      stamp(goal, outcome === "bar" ? BAR_STAMP : outcome === "wide" ? WIDE_STAMP : POST_STAMP, "mid");
      crowdDoes(crowd, "groan", 900);
      if (!calm.matches) {
        // Off the woodwork it rebounds towards you; wide, it carries on past the post.
        const end = outcome === "wide" ? `translate(calc(-50% + ${dx * 1.25}px), calc(-50% + ${dy * 1.05}px)) scale(.4) rotate(700deg)` : `translate(calc(-50% + ${dx * 0.4}px), calc(-50% + ${dy * 0.2}px)) scale(1.05) rotate(400deg)`;
        ball.animate([{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.55)`, opacity: 1 }, { transform: end, opacity: 0 }], { duration: 700, easing: "ease-out", fill: "forwards" });
      }
    }
    keep();
    show();

    setTimeout(() => {
      for (const a of ball.getAnimations()) a.cancel();
      if (!calm.matches) ball.animate([{ opacity: 0, transform: "translate(-50%, -50%) scale(.6)" }, { opacity: 1, transform: "translate(-50%, -50%) scale(1)" }], { duration: 260, easing: "ease-out" });
      keeper.style.transform = "";
      setTimeout(() => keeper.classList.add("idle"), 360);
      goal.classList.remove("busy");
      busy = false;
    }, 1500);
  }

  goal.addEventListener("click", (ev) => {
    const b = ev.target.closest(".zone");
    if (b) shoot(Number(b.dataset.z));
  });
  $("#pen-reset")?.addEventListener("click", () => {
    if (busy) return;
    st = fresh();
    keep();
    show();
  });
}

penalties();

// ================= The onchain ledger (home page) =================
const ago = (t) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
const shortSig = (s) => `${s.slice(0, 6)}…${s.slice(-6)}`;
const TX_LOOK = { Entry: "entry", "Answers sealed": "seal", "Round result": "result", Payout: "payout", Refund: "payout", "Prize pool opened": "pot", "Prize pool closed": "pot", "Pot opened": "pot", "Pot closed": "pot", "Wallet funded": "fund", "Result locked": "result", "Refunds opened": "result" };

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
