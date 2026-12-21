// The LED ticker at the top of the page: real scores (live, next up, latest results), drawn the
// same way on the server and in the browser. Without scores it falls back to the rules.
import { sticker, DECOR } from "./stickers.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const RULES = [
  ["YES or NO every 15 minutes", ""],
  ["2 points a right answer", "g"],
  ["Late is a red card", "r"],
  ["Top 2 share the prize", "g"],
];

const sep = (k) => `<span class="sep">${sticker(DECOR[k % DECOR.length])}</span>`;

// "Tue 20:00" in the reader's time zone (the server draws UTC until the page's script redraws it).
export const kickoffLabel = (iso, timeZone) => new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(iso));

function scoreItem(i, when) {
  const h = `<b class="tk-n">${esc(i.h)}</b>`;
  const a = `<b class="tk-n">${esc(i.a)}</b>`;
  if (i.s === "pre") return `<span class="tk pre"><i class="tk-t">${esc(when(i.ko))}</i>${h}<i class="tk-v">v</i>${a}</span>`;
  const score = `<b class="tk-s" data-s="${esc(i.id)}">${Number(i.hs)}–${Number(i.as)}</b>`;
  if (i.s === "ft") return `<span class="tk ft"><i class="tk-t">FT</i>${h}${score}${a}</span>`;
  return `<span class="tk live"><i class="tk-dot"></i>${h}${score}${a}<i class="tk-m" data-m="${esc(i.id)}">${esc(i.min)}</i></span>`;
}

// One run of the ticker (the track holds it twice so the scroll loops).
export function tickerRun(items, when) {
  if (!items?.length) return RULES.map(([t, c], k) => `<span class="${c}">${esc(t)}</span>${sep(k)}`).join("");
  return items.map((i, k) => scoreItem(i, when) + sep(k)).join("");
}

// What changes the ticker's layout (a match starting, ending or leaving); scores and minutes alone don't.
export const tickerShape = (items) => (items || []).map((i) => `${i.id}:${i.s}:${i.s === "pre" ? i.ko : ""}`).join("|");
