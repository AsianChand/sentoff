# sentoff_pot

The escrow program behind Sent Off. Every match gets its own prize pool. Entries go into a vault the program owns, and the game server (the referee) can only release them in the ways listed below.

Program ID (devnet): `CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2`

## What the program guarantees

- **Only real entrants get paid.** Each entry creates a ticket for that player. Payouts and refunds need a ticket, and a ticket pays once, then closes.
- **Winnings go where the player said.** The payout address is fixed when the player enters. The referee can't redirect it later.
- **Even split.** At full time the referee marks who is still standing and locks the result. Every winner gets the same share of the vault.
- **No stuck money.** If a prize pool is still unsettled 24 hours after kickoff, anyone can switch it to refunds, and every entrant can take their entry back without the referee.
- **Anyone can pay out.** Once a result is locked, anyone can send a winner their share. The money can only move from the vault to that winner's payout address.

What it doesn't guarantee: the referee still decides who survived each round. The answer sheets are hashed onchain at every lock (Memo program), so anyone can check the referee against its own record, and a sports data oracle is the next step.

## Instructions

| Instruction | Who signs | What it does |
|---|---|---|
| `open_pot(game, game_id, entry, kickoff)` | referee | Creates the pot account and its vault for one match |
| `enter(payout)` | player and referee | Moves the entry into the vault and creates the player's ticket |
| `mark_winner` | referee | Marks one ticket as still standing at full time |
| `settle` | referee | Locks the result: the vault splits evenly between marked winners |
| `cancel` | referee | Calls the match off: every entrant can claim a refund |
| `expire` | anyone | Opens refunds on a pot unsettled 24 hours after kickoff |
| `claim` | anyone | Pays a winner (or a refund) to the payout address fixed at entry, closes the ticket |
| `close_ticket` | referee | Closes a losing ticket after the result and returns its rent |
| `close_pot` | referee | Once every ticket is closed, sweeps rounding dust and closes the pot |

Addresses: pot `["pot", referee, sha256(game_id)]`, vault `["vault", pot]`, ticket `["ticket", pot, player]`.

## Build and test

```bash
anchor build
solana-test-validator --reset --bpf-program CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2 target/deploy/sentoff_pot.so
node ../scripts/pot-test.mjs
```

The test plays three pots end to end: a normal match with winners and a loser, a called-off match with refunds, and a referee that never settles. It also checks each refusal: a second entry, an entry without the referee, a stranger marking winners, a loser claiming, a payout to the wrong address, a double payout, closing with open tickets and forcing refunds too early.

The game server's client is [`src/pot.js`](../src/pot.js); the queue that sends each step is in [`src/chain.js`](../src/chain.js).
