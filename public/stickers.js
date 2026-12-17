// Sticker badges in SVG: a shape, a fill and a football symbol. Used by the server-rendered
// pages and by the browser (players on the pitch, stamps, confetti, the penalty game).
export const C = { night: "#0c0c0c", coal: "#262626", pink: "#fb6fe8", lime: "#dff046", acc: "#9b85ff", violet: "#6036fb", cream: "#f5f3e4", red: "#ff3b2f" };

const r2 = (n) => Math.round(n * 100) / 100;
const pt = (cx, cy, r, deg) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
const poly = (pts) => pts.map(([x, y]) => `${r2(x)},${r2(y)}`).join(" ");
function ring(steps, radius) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const r = radius(t, i);
    pts.push([50 + r * Math.cos(t), 50 + r * Math.sin(t)]);
  }
  return poly(pts);
}
const starAt = (cx, cy, outer, inner, n = 5) => poly(Array.from({ length: n * 2 }, (_, i) => pt(cx, cy, i % 2 ? inner : outer, -90 + (180 / n) * i)));
const BURST = ring(44, (t, i) => (i % 2 ? 40 : 49));
const WAVY = ring(240, (t) => 44.5 + 4.5 * Math.cos(13 * t));
const SEAL = ring(360, (t) => 39 + 10 * Math.pow(1 - Math.abs(Math.sin(9 * t)), 5));
const SHIRT = "M33 12L16 21L4 40L19 50L24 44V90H76V44L81 50L96 40L84 21L67 12Q60 22 50 22Q40 22 33 12Z";

export const SHAPES = {
  circle: (c) => `<circle cx="50" cy="50" r="48" fill="${c}"/>`,
  burst: (c) => `<polygon points="${BURST}" fill="${c}" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`,
  wavy: (c) => `<polygon points="${WAVY}" fill="${c}"/>`,
  seal: (c) => `<polygon points="${SEAL}" fill="${c}"/>`,
  diamond: (c) => `<rect x="17" y="17" width="66" height="66" rx="13" transform="rotate(45 50 50)" fill="${c}"/>`,
  // A referee's card, held up at an angle, with a little shine.
  card: (c) => `<g transform="rotate(-10 50 50)"><rect x="24" y="11" width="52" height="78" rx="7" fill="${c}"/><path d="M31 17H45L31 47Z" fill="#fff" opacity=".22"/></g>`,
  shirt: (c) => `<path d="${SHIRT}" fill="${c}" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>`,
};

// A classic football: ink-coloured ball, patches and seams cut out in the sticker's fill.
export function ballGlyph(cx, cy, R, ink, fill) {
  const k = R / 27;
  const pent = (x, y, rr, start) => Array.from({ length: 5 }, (_, i) => pt(x, y, rr, start + 72 * i));
  const clampIn = ([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy);
    const m = R - 0.3;
    return d > m ? [cx + (dx * m) / d, cy + (dy * m) / d] : [x, y];
  };
  const lines = [];
  const patches = [];
  for (let i = 0; i < 5; i++) {
    const a = -90 + 72 * i;
    lines.push([pt(cx, cy, 10 * k, a), pt(cx, cy, 17 * k, a)]);
    const c = pt(cx, cy, 28.5 * k, a + 36);
    patches.push(pent(c[0], c[1], 9.5 * k, a + 36 + 180).map(clampIn));
  }
  for (let i = 0; i < 5; i++) {
    const j = lines[i][1];
    for (const p of [patches[i], patches[(i + 4) % 5]]) {
      let best = p[0];
      for (const q of p) if (Math.hypot(q[0] - j[0], q[1] - j[1]) < Math.hypot(best[0] - j[0], best[1] - j[1])) best = q;
      lines.push([j, best]);
    }
  }
  return (
    `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(R)}" fill="${ink}"/>` +
    `<polygon points="${poly(pent(cx, cy, 10 * k, -90))}" fill="${fill}" stroke="${fill}" stroke-width="${r2(1.2 * k)}" stroke-linejoin="round"/>` +
    patches.map((p) => `<polygon points="${poly(p)}" fill="${fill}"/>`).join("") +
    `<g stroke="${fill}" stroke-width="${r2(1.9 * k)}" stroke-linecap="round">${lines.map(([a, b]) => `<line x1="${r2(a[0])}" y1="${r2(a[1])}" x2="${r2(b[0])}" y2="${r2(b[1])}"/>`).join("")}</g>`
  );
}

const TXT = (x, y, size, fill, s) => `<text x="${x}" y="${y}" text-anchor="middle" font-family="Unbounded, sans-serif" font-weight="900" font-size="${size}" fill="${fill}">${s}</text>`;

// Football symbols. c = ink, f = the sticker's fill (for cut-outs).
export const MARKS = {
  none: () => "",
  ball: (c, f) => ballGlyph(50, 50, 27, c, f),
  ballmove: (c, f) => `<g stroke="${c}" stroke-width="4" stroke-linecap="round"><line x1="15" y1="40" x2="31" y2="40"/><line x1="11" y1="52" x2="29" y2="52"/><line x1="17" y1="64" x2="31" y2="64"/></g>${ballGlyph(58, 52, 21, c, f)}`,
  card: (c) => `<rect x="35" y="27" width="30" height="44" rx="4" transform="rotate(-12 50 50)" fill="${c}"/>`,
  cards: (c) => `<rect x="27" y="29" width="27" height="39" rx="4" transform="rotate(-16 40 48)" fill="none" stroke="${c}" stroke-width="3.5"/><rect x="46" y="31" width="27" height="39" rx="4" transform="rotate(10 59 50)" fill="${c}"/>`,
  whistle: (c, f) => `<g transform="rotate(-18 50 50)"><rect x="43" y="38" width="33" height="15" rx="3" fill="${c}"/><circle cx="43" cy="56" r="16" fill="${c}"/><circle cx="43" cy="56" r="6" fill="${f}"/><rect x="51" y="38" width="8" height="5" fill="${f}"/><circle cx="26" cy="39" r="5.5" fill="none" stroke="${c}" stroke-width="3"/></g>`,
  goal: (c) => {
    let net = "";
    for (let x = 30; x <= 70; x += 5) net += `<line x1="${x}" y1="36" x2="${x}" y2="67"/>`;
    for (let y = 41; y <= 66; y += 5) net += `<line x1="26" y1="${y}" x2="74" y2="${y}"/>`;
    return `<g stroke="${c}" stroke-width="1.2" opacity=".8">${net}</g><path d="M24 68V32H76V68" fill="none" stroke="${c}" stroke-width="5.5" stroke-linejoin="round" stroke-linecap="round"/><line x1="15" y1="69" x2="85" y2="69" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
  },
  boot: (c, f) => `<g transform="rotate(-8 50 50)"><path d="M20 62V39Q20 31 28 31H40Q44 41 53 43L70 46Q81 48 81 56V60Q81 64 77 64H24Q20 64 20 62Z" fill="${c}"/><g fill="${c}"><rect x="25" y="63" width="6" height="7" rx="1.5"/><rect x="37" y="63" width="6" height="7" rx="1.5"/><rect x="57" y="63" width="6" height="7" rx="1.5"/><rect x="69" y="63" width="6" height="7" rx="1.5"/></g><g stroke="${f}" stroke-width="2.4" stroke-linecap="round"><line x1="43" y1="44" x2="47" y2="37"/><line x1="49" y1="46" x2="53" y2="39"/><line x1="55" y1="47" x2="59" y2="41"/><line x1="22" y1="57.5" x2="80" y2="57.5"/></g></g>`,
  glove: (c, f) => `<g fill="${c}"><rect x="35" y="27" width="8" height="26" rx="4"/><rect x="44" y="21" width="8" height="30" rx="4"/><rect x="53" y="22" width="8" height="30" rx="4"/><rect x="62" y="28" width="8" height="26" rx="4"/><rect x="34" y="41" width="36" height="27" rx="8"/><rect x="26" y="43" width="9" height="22" rx="4.5" transform="rotate(-35 30 55)"/><rect x="37" y="66" width="30" height="11" rx="2"/></g><line x1="37" y1="71.5" x2="67" y2="71.5" stroke="${f}" stroke-width="2.4"/>`,
  flag: (c) => `<line x1="36" y1="22" x2="36" y2="76" stroke="${c}" stroke-width="4" stroke-linecap="round"/><path d="M38 23Q52 18 68 25V44Q52 37 38 42Z" fill="${c}"/><path d="M24 76H80" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/><path d="M49 76A13 13 0 0 0 36 63" fill="none" stroke="${c}" stroke-width="2.5" stroke-dasharray="3 3"/>`,
  trophy: (c, f) => `<path d="M33 24H67V36Q67 55 50 57Q33 55 33 36Z" fill="${c}"/><path d="M34 29H25Q23 43 37 47M66 29H75Q77 43 63 47" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/><rect x="46.5" y="56" width="7" height="10" fill="${c}"/><rect x="35" y="65" width="30" height="8" rx="2" fill="${c}"/><polygon points="${starAt(50, 39, 7.5, 3.2)}" fill="${f}"/>`,
  shirt: (c) => `<path d="${SHIRT}" transform="translate(50 51) scale(.56) translate(-50 -51)" fill="${c}" stroke="${c}" stroke-width="5" stroke-linejoin="round"/>`,
  stopwatch: (c) => `<path d="M50 55L50 37A18 18 0 0 1 68 55Z" fill="${c}" opacity=".4"/><circle cx="50" cy="55" r="21" fill="none" stroke="${c}" stroke-width="4.5"/><rect x="45" y="22" width="10" height="7" rx="1.5" fill="${c}"/><rect x="48" y="28" width="4" height="6" fill="${c}"/><rect x="66" y="30" width="7" height="5" rx="1" transform="rotate(45 69.5 32.5)" fill="${c}"/><path d="M50 55V42M50 55L59 60" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/><circle cx="50" cy="55" r="3" fill="${c}"/>`,
  armband: (c, f) => `<rect x="20" y="36" width="60" height="28" rx="7" fill="${c}"/>${TXT(50, 59, 22, f, "C")}<line x1="27" y1="40" x2="27" y2="60" stroke="${f}" stroke-width="2"/><line x1="73" y1="40" x2="73" y2="60" stroke="${f}" stroke-width="2"/>`,
  sub: (c) => `<g fill="${c}"><rect x="33" y="44" width="9" height="30" rx="2"/><polygon points="24,46 37.5,26 51,46"/><rect x="58" y="26" width="9" height="30" rx="2"/><polygon points="49,54 62.5,74 76,54"/></g>`,
  floodlight: (c, f) => `<rect x="27" y="19" width="46" height="26" rx="3" fill="${c}"/><g fill="${f}">${[37, 50, 63].map((x) => `<circle cx="${x}" cy="27" r="4.2"/><circle cx="${x}" cy="37" r="4.2"/>`).join("")}</g><path d="M50 45V79M40 79H60M45 54L55 62M55 54L45 62M45 65L55 73M55 65L45 73" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`,
  scarf: (c, f) => `<g transform="rotate(-28 50 50) translate(50 50) scale(.86) translate(-50 -50)"><rect x="14" y="41" width="72" height="18" rx="2" fill="${c}"/><g fill="${f}">${[24, 38, 52, 66].map((x) => `<rect x="${x}" y="41" width="6" height="18"/>`).join("")}</g><g stroke="${c}" stroke-width="2.2" stroke-linecap="round">${[43, 47.5, 52, 56.5].map((y) => `<line x1="8" y1="${y}" x2="13" y2="${y}"/><line x1="87" y1="${y}" x2="92" y2="${y}"/>`).join("")}</g></g>`,
  cone: (c, f) => `<polygon points="50,22 66,68 34,68" fill="${c}"/><polygon points="44.4,38 55.6,38 58.4,46 41.6,46" fill="${f}"/><rect x="26" y="67" width="48" height="8" rx="2" fill="${c}"/>`,
  var: (c) => `<rect x="22" y="26" width="56" height="38" rx="4" fill="none" stroke="${c}" stroke-width="4"/>${TXT(50, 51, 13, c, "VAR")}<path d="M44 64V71M56 64V71M38 73H62" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`,
  tactics: (c) => `<g stroke="${c}" stroke-width="4" stroke-linecap="round" fill="none"><path d="M25 27L37 39M37 27L25 39"/><circle cx="68" cy="66" r="8"/><path d="M33 47Q35 69 55 68" stroke-dasharray="4 5"/><path d="M49 62L56 68L49 74"/></g>`,
  pitch: (c) => `<g fill="none" stroke="${c}" stroke-width="3"><rect x="17" y="29" width="66" height="44" rx="2"/><line x1="50" y1="29" x2="50" y2="73"/><circle cx="50" cy="51" r="8"/><rect x="17" y="40" width="10" height="22"/><rect x="73" y="40" width="10" height="22"/></g>`,
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

export function sticker({ shape = "circle", fill = "pink", mark = "ball", ink = "cream", text = null, textSize = 30, ty = null, label = "", cls = "" } = {}) {
  const f = C[fill] || fill;
  const i = C[ink] || ink;
  const y = ty ?? (shape === "shirt" ? 60 : 50) + textSize * 0.36;
  const body = text != null ? `<text x="50" y="${r2(y)}" text-anchor="middle" font-family="Unbounded, sans-serif" font-weight="800" font-size="${textSize}" fill="${i}">${esc(text)}</text>` : (MARKS[mark] || MARKS.ball)(i, f);
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : `aria-hidden="true"`;
  return `<svg class="stk ${cls}" viewBox="0 0 100 100" ${a11y}>${(SHAPES[shape] || SHAPES.circle)(f)}${body}</svg>`;
}

// The wordmark's O: a referee's whistle seen side-on. The ring is the letter, the mouthpiece reaches
// back into the word space, and the pea sits inside. Drawn in currentColor so it takes the text colour.
const MOUTH = "M2 6Q2 0 8 0H58V11H75V0H100V27H8Q2 27 2 21Z";
const whistleBody = (ink, pea) => `<path d="${MOUTH}" fill="${ink}"/><circle cx="98" cy="50" r="38" fill="none" stroke="${ink}" stroke-width="24"/><circle class="pea" cx="103" cy="57" r="11" fill="${pea}"/>`;
export const whistleO = () => `<svg class="wo" viewBox="0 0 148 100" aria-hidden="true">${whistleBody("currentColor", C.lime)}</svg>`;
export const cardGlyph = () => `<svg class="rc" viewBox="0 0 70 100" aria-hidden="true"><g transform="rotate(-12 35 50)"><rect x="9" y="6" width="52" height="80" rx="7" fill="${C.red}"/><path d="M16 12H31L16 44Z" fill="#fff" opacity=".25"/></g></svg>`;
// The fourth official's board: a coloured frame, a dark LED screen with the minutes, and a handle.
export function minuteBoard({ text, frame = "pink", led = "lime", label = "" }) {
  const f = C[frame] || frame;
  const l = C[led] || led;
  const t = (extra) => `<text x="50" y="51.5" text-anchor="middle" font-family="DotGothic16, monospace" font-size="21" fill="${l}"${extra}>${esc(text)}</text>`;
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : `aria-hidden="true"`;
  return `<svg class="stk mb" viewBox="0 0 100 100" ${a11y}><rect x="42" y="64" width="16" height="32" rx="4" fill="#3a3a3a"/><rect x="4" y="14" width="92" height="56" rx="10" fill="${f}"/><rect x="11" y="21" width="78" height="42" rx="5" fill="#0a0a0a"/>${t(` stroke="${l}" stroke-width="3" opacity=".28"`)}${t("")}</svg>`;
}

// Square mark for the favicon: the red card with the whistle on it.
export const markSVG = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="rotate(-12 50 50)"><rect x="22" y="6" width="56" height="88" rx="9" fill="${C.red}"/></g><g transform="translate(51 54) scale(.4) translate(-76 -50)">${whistleBody(C.cream, C.lime)}</g></svg>`;

// A plain match ball (white with dark patches) for the penalty game.
export const ballSVG = () => `<svg class="stk" viewBox="0 0 100 100" aria-hidden="true">${ballGlyph(50, 50, 47, C.cream, C.coal)}</svg>`;

// Shirt colours and number colours for agents. The pitch is matte black, so no coal shirts.
const KITS = [
  ["pink", "cream"],
  ["lime", "coal"],
  ["cream", "violet"],
  ["acc", "night"],
  ["pink", "coal"],
  ["cream", "pink"],
  ["violet", "cream"],
  ["violet", "lime"],
];
const HOUSE_MARKS = { favourite: "trophy", underdog: "boot", coinflip: "whistle", alwaysno: "card", alwaysyes: "flag", homefan: "scarf", awayfan: "floodlight", momentum: "ballmove" };

export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
  return h;
}

// Every player gets one sticker for life. Agents wear numbered shirts, humans are the purple
// football, house bots are coal badges.
export function forPlayer(p) {
  if (p.kind === "human") return { shape: "burst", fill: "acc", mark: "ball", ink: "coal" };
  if (p.kind === "house") return { shape: "circle", fill: "coal", mark: HOUSE_MARKS[String(p.id).replace(/^house_/, "")] || "whistle", ink: "cream" };
  const h = hashStr(String(p.id));
  const [fill, ink] = KITS[h % KITS.length];
  return { shape: "shirt", fill, ink, text: String(1 + ((h >>> 5) % 99)), textSize: 28 };
}

export const KEEPER = { shape: "shirt", fill: "lime", ink: "coal", text: "1", textSize: 32 };
export const RED_CARD = { shape: "card", fill: "red", mark: "none" };
export const YELLOW_CARD = { shape: "card", fill: "lime", mark: "none" };

// A loose set for decoration, the ticker and confetti.
export const DECOR = [
  { shape: "circle", fill: "pink", mark: "ball", ink: "cream" },
  RED_CARD,
  { shape: "circle", fill: "violet", mark: "whistle", ink: "cream" },
  { shape: "burst", fill: "lime", mark: "trophy", ink: "coal" },
  YELLOW_CARD,
  { shape: "circle", fill: "coal", mark: "goal", ink: "cream" },
  { shape: "seal", fill: "pink", mark: "boot", ink: "coal" },
  { shape: "circle", fill: "lime", mark: "stopwatch", ink: "coal" },
  { shape: "shirt", fill: "violet", ink: "cream", text: "10", textSize: 28 },
  { shape: "wavy", fill: "cream", mark: "flag", ink: "pink" },
  { shape: "circle", fill: "coal", mark: "floodlight", ink: "lime" },
  { shape: "diamond", fill: "violet", mark: "glove", ink: "cream" },
  { shape: "circle", fill: "cream", mark: "armband", ink: "violet" },
  { shape: "burst", fill: "pink", mark: "sub", ink: "cream" },
  { shape: "seal", fill: "violet", mark: "scarf", ink: "cream" },
  { shape: "circle", fill: "acc", mark: "cone", ink: "night" },
  { shape: "circle", fill: "pink", mark: "var", ink: "coal" },
  { shape: "wavy", fill: "lime", mark: "tactics", ink: "coal" },
];

// A trophy, drawn in polished metal: the 1st-place cup is gold with big ears, the 2nd-place cup is a
// silver classic. Ribbons hang off the handles.
const METAL = {
  gold: { stops: ["#8f6313", "#ffeaa6", "#e8b948", "#a8781f", "#dcae46"], shade: "#9a6d1a", star: "#6b4a0e" },
  silver: { stops: ["#6f7780", "#ffffff", "#cdd3da", "#8a929b", "#c3c9d0"], shade: "#7c848d", star: "#4d545c" },
};
let cupN = 0;
export function cupSVG({ metal = "gold", big = true, ribbons = null, label = "" } = {}) {
  const m = METAL[metal];
  const id = `cup-${metal}-${++cupN}`;
  const a11y = label ? `role="img" aria-label="${label}"` : `aria-hidden="true"`;
  const ears = big
    ? `<path d="M50 62 C14 52 4 92 22 116 C34 132 52 138 64 136" /><path d="M150 62 C186 52 196 92 178 116 C166 132 148 138 136 136" />`
    : `<path d="M52 66 C30 62 26 96 46 112 C54 118 62 120 68 120" /><path d="M148 66 C170 62 174 96 154 112 C146 118 138 120 132 120" />`;
  const rib = ribbons
    ? `<path d="M30 118 C22 140 22 166 30 190 L40 178 L49 188 C42 164 42 142 48 122 Z" fill="${ribbons[0]}"/><path d="M170 118 C178 140 178 166 170 190 L160 178 L151 188 C158 164 158 142 152 122 Z" fill="${ribbons[1]}"/>`
    : "";
  const stops = m.stops.map((c, i) => `<stop offset="${[0, 0.24, 0.48, 0.78, 1][i]}" stop-color="${c}"/>`).join("");
  return `<svg class="cup ${metal}" viewBox="0 0 200 250" ${a11y}>
  <defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient></defs>
  <g fill="none" stroke="url(#${id})" stroke-width="13" stroke-linecap="round">${ears}</g>${rib}
  <path d="M42 40 H158 C158 116 138 158 100 166 C62 158 42 116 42 40 Z" fill="url(#${id})"/>
  <path d="M62 52 C62 104 72 136 92 150" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="8" stroke-linecap="round"/>
  <rect x="34" y="30" width="132" height="18" rx="9" fill="url(#${id})" stroke="${m.shade}" stroke-width="2"/>
  <path d="M100 76 L107 92 L124 93 L111 104 L115 121 L100 112 L85 121 L89 104 L76 93 L93 92 Z" fill="${m.star}" opacity=".55"/>
  <rect x="90" y="164" width="20" height="30" fill="${m.shade}"/>
  <ellipse cx="100" cy="180" rx="17" ry="7" fill="url(#${id})"/>
  <path d="M64 194 H136 L146 224 H54 Z" fill="url(#${id})"/>
  <rect x="46" y="222" width="108" height="20" rx="5" fill="#141215" stroke="${m.shade}" stroke-width="3"/>
</svg>`;
}
export const cup1 = (label = "", ribbons = null) => cupSVG({ metal: "gold", big: true, ribbons, label });
export const cup2 = (label = "", ribbons = null) => cupSVG({ metal: "silver", big: false, ribbons, label });
