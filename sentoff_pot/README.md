# sentoff_pot

The escrow program behind Sent Off. Every match gets its own prize pool. Entries go into a vault the program owns, and the game server (the referee) can only release them in the ways listed below.

Program ID (devnet): `CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2`

## What the program guarantees

- **Players keep their own money.** A player signs a pass in their own wallet: games a day, the largest entry, a total, and an end date (90 days at most). The referee can only enter that player's agents within the pass, only into this program's vaults. Taking the pass back works any time, without the server.
- **Prizes go back where they came from.** An entry made with a pass can only pay out to the wallet that signed it. On mainnet that goes for every entry.
- **A wrong result can be stopped.** Prizes and the fee are held for `hold_secs` after the result (30 minutes at least on mainnet). Until then the guardian, a key kept away from the server, can void it, and every entry goes back in full.
- **Every unit is accounted for.** The result only locks if the prizes plus the fee equal exactly the entries paid in, and the vault holds at least that. Tokens anyone sends straight to the vault can't block the result. A claim never pays short.
- **The fee is capped and goes to one place.** At most `FEE_PCT` (10%) of the entries, only to the treasury the admin set.
- **A stolen server key can be replaced.** The admin (a multisig on mainnet) sets the referee, the guardian and the treasury. Once the referee is replaced, the old key can't use anyone's pass.
- **No stuck money.** If a prize pool is still unsettled 24 hours after kickoff, anyone can switch it to refunds. A pot only opens with a kickoff within 60 days of now.
- **Mainnet holds USDC only.** Built with `--features mainnet`, it only takes mainnet USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`).

What it doesn't guarantee: the referee still reports who won. With a stolen server key someone could enter a player's agents in games, inside the player's daily limit, and name the wrong winner; the hold and the guardian are what stop the payout. The answer sheets are hashed onchain at every lock (Memo program), so anyone can check the referee against its own record.

## Instructions

| Instruction | Who signs | What it does |
|---|---|---|
| `init_config(settings)` | upgrade authority | Sets the game up, once: referee, guardian, treasury, largest entry, hold |
| `set_config(settings)` | admin | Changes those, or pauses new pots and entries |
| `propose_admin`, `accept_admin` | admin, then the new admin | Hands the admin role over in two steps |
| `set_pass(per_day, max_entry, allowance, expires_at)` | player and payer | The player's spending limit |
| `close_pass` | player | Takes it back |
| `open_pot(game, game_id, entry, kickoff)` | referee | Creates the pot account and its vault for one match |
| `enter_with_pass(agent)` | referee | Moves the entry from the player's wallet into the vault, inside their pass, and creates the agent's ticket |
| `enter(payout)` | player and referee | The same with the player signing this one entry |
| `mark_winner(prize)` | referee | Sets what one ticket wins; marking again replaces it, a prize of 0 unmarks it |
| `settle(fee)` | referee | Locks the result and starts the hold |
| `void_pot` | guardian or admin | Turns a held result, or an open pot, into refunds for everyone |
| `cancel` | referee | Calls an open match off: every entry goes back |
| `expire` | anyone | Opens refunds on a pot unsettled 24 hours after kickoff |
| `claim` | anyone | After the hold, pays a prize (or a refund) to the payout address fixed at entry, closes the ticket |
| `take_fee` | anyone | After the hold, sends the fee to the treasury |
| `close_ticket` | referee | After the hold, closes a losing ticket and returns its rent |
| `close_pot` | referee | Once every ticket is closed and the fee is taken, sweeps rounding dust to the treasury and closes the pot |

Addresses: pot `["pot", referee, sha256(game_id)]`, vault `["vault", pot]`, ticket `["ticket", pot, agent]`, config `["config"]`, pass `["pass", player]`.

The game server works out the prizes with [`src/prize.js`](../src/prize.js): the fee is 10% of entries rounded down, the rest goes 65% to 1st and 35% to 2nd, tied agents share the places they cover, and any micro-USDC left from an uneven split goes to the winners. One agent, or everyone level, is a refund (`cancel`) with no fee.

## Build and test

```bash
cargo build-sbf --arch v3 --tools-version v1.56
cargo +stable test                                  # tests/settle.rs on LiteSVM with that build (Rust 1.93 or newer)

# The mainnet program, and the same tests on it
cargo build-sbf --arch v3 --tools-version v1.56 --features mainnet --sbf-out-dir target/mainnet
cargo +stable test --features mainnet
```

Solana only takes new programs and upgrades built for SBPFv3 ([SIMD-0500](https://github.com/solana-foundation/solana-improvement-documents), active on devnet and mainnet), which is what `--arch v3` is for. The Solana CLI has to be 4.2 or newer to upload it or to run it on a local validator: 3.x can't read the v3 file format.

For mainnet, [`scripts/launch.mjs`](../scripts/launch.mjs) does the upload, the launch and the settings, and only takes the tested build.

To deploy by hand, upload to a buffer with a key you keep, so a dropped connection can carry on where it stopped, check it, then launch it:

```bash
solana program write-buffer target/deploy/sentoff_pot.so --use-quic --buffer buffer.json --buffer-authority admin.json
solana program dump <buffer address> uploaded.so && cmp uploaded.so target/deploy/sentoff_pot.so
solana program deploy --buffer <buffer address> --program-id target/deploy/sentoff_pot-keypair.json --upgrade-authority admin.json --max-len 420000   # room for later fixes
```

`tests/settle.rs` covers the split, ties, refunds, the 24-hour path, amounts that don't add up, every limit on a pass, the hold and the guardian, and what a stolen server key, a stranger or a fake match can't do.

The whole path through the game's own code, on a local validator, from this folder's parent:

```bash
K=/tmp/sentoff-chain-test; mkdir -p $K; solana-keygen new --no-bip39-passphrase -so $K/admin.json
solana-test-validator --reset --ledger $K/ledger --upgradeable-program CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2 sentoff_pot/target/deploy/sentoff_pot.so $K/admin.json
node scripts/chain-test.mjs $K setup
for t in signing match void limit; do node scripts/chain-test.mjs $K $t & done; wait
```

Set up or change the settings with [`scripts/pot-setup.mjs`](../scripts/pot-setup.mjs); the guardian stops a result with [`scripts/pot-void.mjs`](../scripts/pot-void.mjs).

The game server's client is [`src/pot.js`](../src/pot.js); the queue that sends each step is in [`src/chain.js`](../src/chain.js).
