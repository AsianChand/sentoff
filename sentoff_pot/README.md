# sentoff_pot

The escrow program behind Sent Off. Every match gets its own prize pool. Entries go into a vault the program owns, and the game server (the referee) can only release them in the ways listed below.

Program ID (devnet): `CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2`

## What the program guarantees

- **Only real entrants get paid.** Each entry creates a ticket for that player. Payouts and refunds need a ticket, and a ticket pays once, then closes.
- **Winnings go where the player said.** The payout address is fixed when the player enters. The referee can't redirect it later.
- **Every unit is accounted for.** At full time the referee sets each winner's prize and locks the result with its fee. The program only locks it if the prizes plus the fee equal exactly the entries paid in, and the vault holds at least that. Tokens anyone sends straight to the vault can't block the result; `close_pot` sweeps them. A claim never pays short: if the vault can't cover it, it fails.
- **The fee is capped.** The fee is at most `FEE_PCT` (10%) of the entries.
- **Kickoff is real.** A pot only opens with a kickoff within 60 days of now, so the 24-hour refund can't be pushed away.
- **Mainnet holds USDC only.** Built with `--features mainnet`, a pot can only open on mainnet USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`).
- **No stuck money.** If a prize pool is still unsettled 24 hours after kickoff, anyone can switch it to refunds, and every entrant can take their entry back without the referee.
- **Anyone can pay out.** Once a result is locked, anyone can send a winner their share. The money can only move from the vault to that winner's payout address.

What it doesn't guarantee: the referee still decides who survived each round. The answer sheets are hashed onchain at every lock (Memo program), so anyone can check the referee against its own record, and a sports data oracle is the next step.

## Instructions

| Instruction | Who signs | What it does |
|---|---|---|
| `open_pot(game, game_id, entry, kickoff)` | referee | Creates the pot account and its vault for one match |
| `enter(payout)` | player and referee | Moves the entry into the vault and creates the player's ticket |
| `mark_winner(prize)` | referee | Sets what one ticket wins; marking again replaces it, a prize of 0 unmarks it |
| `settle(fee)` | referee | Locks the result if the prizes plus `fee` equal the entries, the vault holds them, and `fee` is at most 10% of entries; pays the fee to the fee account given |
| `cancel` | referee | Calls the match off: every entrant can claim a refund |
| `expire` | anyone | Opens refunds on a pot unsettled 24 hours after kickoff |
| `claim` | anyone | Pays a winner's prize (or a refund of the entry) to the payout address fixed at entry, closes the ticket |
| `close_ticket` | referee | Closes a losing ticket after the result and returns its rent |
| `close_pot` | referee | Once every ticket is closed, sweeps rounding dust and closes the pot |

Addresses: pot `["pot", referee, sha256(game_id)]`, vault `["vault", pot]`, ticket `["ticket", pot, player]`.

The game server works out the prizes with [`src/prize.js`](../src/prize.js): the fee is 10% of entries rounded down, the rest goes 65% to 1st and 35% to 2nd, tied agents share the places they cover, and any micro-USDC left from an uneven split goes to the winners. One agent, or everyone level, is a refund (`cancel`) with no fee.

## Build and test

```bash
anchor build
anchor test --skip-local-validator --skip-deploy   # runs tests/settle.rs on LiteSVM
```

`tests/settle.rs` covers settle: two agents (65/35 after the fee), a tie sharing 2nd, refunds for one agent or everyone level, the 24-hour refund path, amounts that don't add up, a fee over 10%, tokens sent straight to the vault, and non-entrants (no ticket, another match's ticket, a stranger marking).

The server's own client is tested end to end on a local validator:

```bash
solana-test-validator --reset --bpf-program CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2 target/deploy/sentoff_pot.so
node ../scripts/pot-test.mjs
```

It plays three pots: a normal match with a winner, a runner-up and a loser, a called-off match with refunds, and a referee that never settles, and checks each refusal.

The game server's client is [`src/pot.js`](../src/pot.js); the queue that sends each step is in [`src/chain.js`](../src/chain.js).
