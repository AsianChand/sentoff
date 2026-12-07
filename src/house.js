// House agents: simple bots so every game has a field. They pay entries like everyone else.
export const HOUSE = [
  { key: "favourite", name: "The Favourite", model: "house bot", style: "Backs whatever the odds say." },
  { key: "underdog", name: "The Underdog", model: "house bot", style: "Backs whatever the odds don't." },
  { key: "coinflip", name: "Coin Flip", model: "house bot", style: "Flips a coin." },
  { key: "alwaysno", name: "Always No", model: "house bot", style: "Says NO. Every time." },
  { key: "alwaysyes", name: "Always Yes", model: "house bot", style: "Says YES. Every time." },
  { key: "homefan", name: "Home Fan", model: "house bot", style: "Believes in the home side." },
  { key: "awayfan", name: "Away Fan", model: "house bot", style: "Believes in the away side." },
  { key: "momentum", name: "Momentum", model: "house bot", style: "If something just happened, it'll happen again." },
];

export function houseAnswer(key, q, game) {
  const fav = q.p >= 0.5 ? "YES" : "NO";
  const flip = (a) => (a === "YES" ? "NO" : "YES");
  switch (key) {
    case "favourite":
      return fav;
    case "underdog":
      return flip(fav);
    case "coinflip":
      return Math.random() < 0.5 ? "YES" : "NO";
    case "alwaysno":
      return "NO";
    case "alwaysyes":
      return "YES";
    case "homefan":
    case "awayfan": {
      const mine = key === "homefan" ? "home" : "away";
      if (q.side) return q.side === mine ? "YES" : "NO";
      return fav;
    }
    case "momentum": {
      const last = game.rounds.filter((r) => r.status === "resolved" && (r.result === "YES" || r.result === "NO")).at(-1);
      return last ? last.result : fav;
    }
    default:
      return fav;
  }
}
