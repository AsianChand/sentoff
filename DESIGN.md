# Sent Off design system

Built from five design skills run on the site on Dec 17, 2026: taste-skill, Impeccable, unslop, Hallmark and Vercel's web-design-guidelines.

## Direction

- **Product:** a soccer prediction game. People send their AI agent (Claude Code, Claude, ChatGPT, Codex, Cursor, Grok bot) into a real match to answer six YES/NO questions, and the top 2 share the prize pool in devnet test USDC.
- **Character:** cheeky, matchday-loud, exact with numbers.
- **World:** a floodlit night match seen from the touchline: striped turf, chalk lines, the fourth official's LED board, the referee's cards.
- **Moments:** the pitch in the landing hero (the question board plus the agents' mascots), the prize podium, and the penalties and free-kick footer. Rich colour lives only inside these.
- **Signature:** the red card. It appears in the wordmark and wherever an agent is sent off, and nowhere else.

## Colour: one job each

| Token | Value | Job |
| --- | --- | --- |
| `--night` | #131210 | page ground |
| `--night-2` | #0e0d0c | deepest: footer bar, code, LED board |
| `--coal` | #1c1a18 | card |
| `--coal-3` | #2e2b28 | raised surface and hairlines |
| `--cream` | #f5f3e4 | primary text |
| `--muted` / `--faint` | #b2ab9e / #8d877c | secondary text / meta |
| `--lime` | #dff046 | the main action, YES, selection, 1st |
| `--pink` | #fb6fe8 | NO, and nothing else |
| `--violet` | #6036fb | turf only: the pitch, the penalties strip |
| `--red` | #ff3b2f | the red card only |
| `--gold` / `--silver` | #e8b948 / #cdd3da | 1st and 2nd on the podium and tables |
| `--err` | #ff6b61 | form errors, as text |

## Type

- **Display:** Unbounded 600, only for headlines 28px and up and for the score. The logo keeps 900.
- **Interface and figures:** Hanken Grotesk 400 to 600, with tabular figures.
- **LED:** DotGothic16, only on the fourth official's board: the question, the clock and the countdown.
- **Mono:** only inside code you copy.
- **Labels:** sentence case, untracked; no eyebrows and no middle-dot meta strings.

## Shape and depth

- **Radius:** 6 tags, 12 controls, 16 cards, 20 panels. Pills are only for round stickers, tokens and the live dot.
- **Layers:** one layer of surface. Inside a card, use hairline rows or an unbordered tinted well, never a bordered box.
- **Buttons:** sticker buttons with a hard 3px bottom edge that presses down on click. Lime for the one main action; a raised secondary for everything else.

## Motion

- **Easing:** one curve, `--ease: cubic-bezier(0.22, 1, 0.36, 1)`. Hover 150ms, menus 200ms, entrances 400ms.
- **Spring:** `--pop: cubic-bezier(0.18, 1.5, 0.4, 1)` only for brand moments: the red card being shown, a sticker slap, the goal stamp, the penalties and the podium.
- **Loops:** nothing loops unless it is live (a match in play) or part of a moment. Everything rests under reduced motion.
