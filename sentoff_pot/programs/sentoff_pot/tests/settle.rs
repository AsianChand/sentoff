//! Settle tests for the pot program on LiteSVM: fixed prizes, the fee cap, refunds.
//! `anchor build` writes target/deploy/sentoff_pot.so first; then `anchor test` (or `cargo test`).
use anchor_lang::{
    prelude::Pubkey,
    solana_program::{instruction::Instruction, program_pack::Pack, system_instruction, system_program},
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::token::{spl_token, TokenAccount};
use litesvm::LiteSVM;
use sentoff_pot::{accounts, instruction, Pot, Status, FEE_PCT};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

const ENTRY: u64 = 1_000_000; // 1 test USDC
const START: u64 = 5 * ENTRY; // each player's balance before entering
const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/sentoff_pot.so");

struct Player {
    kp: Keypair,
    token: Pubkey,
    payout_token: Pubkey,
}

struct Env {
    svm: LiteSVM,
    referee: Keypair,
    mint: Pubkey,
    fee_token: Pubkey,
}

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        svm.add_program_from_file(sentoff_pot::ID, SO).expect("run `anchor build` first");
        let referee = Keypair::new();
        svm.airdrop(&referee.pubkey(), 100_000_000_000).unwrap();
        let mint = Keypair::new();
        let mut env = Env { svm, referee, mint: mint.pubkey(), fee_token: Pubkey::default() };
        let len = spl_token::state::Mint::LEN;
        let rent = env.svm.minimum_balance_for_rent_exemption(len);
        let r = env.referee.pubkey();
        env.send(
            &[
                system_instruction::create_account(&r, &mint.pubkey(), rent, len as u64, &spl_token::ID),
                spl_token::instruction::initialize_mint2(&spl_token::ID, &mint.pubkey(), &r, None, 6).unwrap(),
            ],
            &[&mint],
        )
        .unwrap();
        env.fee_token = env.token_account(&r, 0);
        env
    }

    /// Send with the referee paying (and signing). Err carries the error and the logs.
    fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(), String> {
        let mut all = vec![&self.referee];
        all.extend_from_slice(signers);
        let tx = Transaction::new_signed_with_payer(ixs, Some(&self.referee.pubkey()), &all, self.svm.latest_blockhash());
        let res = self.svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?}\n{}", e.err, e.meta.logs.join("\n")));
        self.svm.expire_blockhash();
        res
    }

    fn token_account(&mut self, owner: &Pubkey, amount: u64) -> Pubkey {
        let acc = Keypair::new();
        let len = spl_token::state::Account::LEN;
        let rent = self.svm.minimum_balance_for_rent_exemption(len);
        let r = self.referee.pubkey();
        let mut ixs = vec![
            system_instruction::create_account(&r, &acc.pubkey(), rent, len as u64, &spl_token::ID),
            spl_token::instruction::initialize_account3(&spl_token::ID, &acc.pubkey(), &self.mint, owner).unwrap(),
        ];
        if amount > 0 {
            ixs.push(spl_token::instruction::mint_to(&spl_token::ID, &self.mint, &acc.pubkey(), &r, &[], amount).unwrap());
        }
        self.send(&ixs, &[&acc]).unwrap();
        acc.pubkey()
    }

    fn balance(&self, token: &Pubkey) -> u64 {
        let acc = self.svm.get_account(token).unwrap();
        TokenAccount::try_deserialize(&mut acc.data.as_slice()).unwrap().amount
    }

    fn pot(&self, game: [u8; 32]) -> Pubkey {
        Pubkey::find_program_address(&[b"pot", self.referee.pubkey().as_ref(), &game], &sentoff_pot::ID).0
    }
    fn vault(&self, game: [u8; 32]) -> Pubkey {
        Pubkey::find_program_address(&[b"vault", self.pot(game).as_ref()], &sentoff_pot::ID).0
    }
    fn ticket(&self, game: [u8; 32], player: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(&[b"ticket", self.pot(game).as_ref(), player.as_ref()], &sentoff_pot::ID).0
    }
    fn state(&self, game: [u8; 32]) -> Pot {
        let acc = self.svm.get_account(&self.pot(game)).unwrap();
        Pot::try_deserialize(&mut acc.data.as_slice()).unwrap()
    }

    fn ix(&self, accounts: impl ToAccountMetas, data: impl InstructionData) -> Instruction {
        Instruction { program_id: sentoff_pot::ID, accounts: accounts.to_account_metas(None), data: data.data() }
    }

    /// Open a pot. `kickoff` is a unix time; LiteSVM's clock starts near 0.
    fn open(&mut self, game: [u8; 32], kickoff: i64) {
        let ix = self.ix(
            accounts::OpenPot {
                referee: self.referee.pubkey(),
                mint: self.mint,
                pot: self.pot(game),
                vault: self.vault(game),
                token_program: spl_token::ID,
                system_program: system_program::ID,
            },
            instruction::OpenPot { game, game_id: "test".into(), entry: ENTRY, kickoff },
        );
        self.send(&[ix], &[]).unwrap();
    }

    /// A player with test USDC enters. Their payout address is a separate wallet of theirs.
    fn enter(&mut self, game: [u8; 32]) -> Player {
        let kp = Keypair::new();
        let token = self.token_account(&kp.pubkey(), START);
        let payout = Keypair::new().pubkey();
        let payout_token = self.token_account(&payout, 0);
        let ix = self.ix(
            accounts::Enter {
                pot: self.pot(game),
                vault: self.vault(game),
                ticket: self.ticket(game, &kp.pubkey()),
                player: kp.pubkey(),
                player_token: token,
                mint: self.mint,
                referee: self.referee.pubkey(),
                token_program: spl_token::ID,
                system_program: system_program::ID,
            },
            instruction::Enter { payout },
        );
        self.send(&[ix], &[&kp]).unwrap();
        Player { kp, token, payout_token }
    }

    fn mark(&self, game: [u8; 32], player: &Pubkey, prize: u64) -> Instruction {
        self.ix(
            accounts::MarkWinner { pot: self.pot(game), ticket: self.ticket(game, player), referee: self.referee.pubkey() },
            instruction::MarkWinner { prize },
        )
    }

    fn settle(&self, game: [u8; 32], fee: u64) -> Instruction {
        self.ix(
            accounts::Settle {
                pot: self.pot(game),
                vault: self.vault(game),
                fee_token: self.fee_token,
                mint: self.mint,
                referee: self.referee.pubkey(),
                token_program: spl_token::ID,
            },
            instruction::Settle { fee },
        )
    }

    fn cancel(&self, game: [u8; 32]) -> Instruction {
        self.ix(accounts::Cancel { pot: self.pot(game), referee: self.referee.pubkey() }, instruction::Cancel {})
    }

    fn expire(&self, game: [u8; 32]) -> Instruction {
        self.ix(accounts::Expire { pot: self.pot(game) }, instruction::Expire {})
    }

    fn claim(&self, game: [u8; 32], player: &Pubkey, payout_token: &Pubkey) -> Instruction {
        self.ix(
            accounts::Claim {
                pot: self.pot(game),
                vault: self.vault(game),
                ticket: self.ticket(game, player),
                payout_token: *payout_token,
                mint: self.mint,
                referee: self.referee.pubkey(),
                token_program: spl_token::ID,
            },
            instruction::Claim {},
        )
    }

    fn close_ticket(&self, game: [u8; 32], player: &Pubkey) -> Instruction {
        self.ix(
            accounts::CloseTicket { pot: self.pot(game), ticket: self.ticket(game, player), referee: self.referee.pubkey() },
            instruction::CloseTicket {},
        )
    }

    fn close_pot(&self, game: [u8; 32]) -> Instruction {
        self.ix(
            accounts::ClosePot {
                pot: self.pot(game),
                vault: self.vault(game),
                referee_token: self.fee_token,
                mint: self.mint,
                referee: self.referee.pubkey(),
                token_program: spl_token::ID,
            },
            instruction::ClosePot {},
        )
    }
}

fn fails(res: Result<(), String>, error: &str) {
    match res {
        Ok(()) => panic!("should have failed with {error}"),
        Err(logs) => assert!(logs.contains(error), "expected {error}, got:\n{logs}"),
    }
}

/// What the referee may take from `n` entries: FEE_PCT, rounded down.
fn max_fee(n: u64) -> u64 {
    n * ENTRY * FEE_PCT / 100
}

#[test]
fn two_agents_split_the_pool_65_35_after_the_fee() {
    let mut env = Env::new();
    let g = [1; 32];
    env.open(g, 0);
    let a = env.enter(g);
    let b = env.enter(g);
    assert_eq!(env.balance(&env.vault(g)), 2 * ENTRY);

    // Entries 2, fee 10% = 0.2, pool 1.8: 1st 1.17, 2nd 0.63.
    let (first, second, fee) = (1_170_000, 630_000, 200_000);
    assert_eq!(fee, max_fee(2));
    let ixs = [env.mark(g, &a.kp.pubkey(), first), env.mark(g, &b.kp.pubkey(), second), env.settle(g, fee)];
    env.send(&ixs, &[]).unwrap();
    let s = env.state(g);
    assert_eq!((s.status, s.winners, s.awarded, s.fee), (Status::Settled, 2, first + second, fee));
    assert_eq!(env.balance(&env.fee_token), fee, "the fee goes to the fee destination at settle");
    assert_eq!(env.balance(&env.vault(g)), first + second, "the prizes stay in the vault");

    // Each prize only goes to the payout address its player fixed at entry.
    fails(env.send(&[env.claim(g, &a.kp.pubkey(), &a.token)], &[]), "WrongPayout");
    env.send(&[env.claim(g, &a.kp.pubkey(), &a.payout_token), env.claim(g, &b.kp.pubkey(), &b.payout_token)], &[]).unwrap();
    assert_eq!(env.balance(&a.payout_token), first);
    assert_eq!(env.balance(&b.payout_token), second);
    fails(env.send(&[env.claim(g, &a.kp.pubkey(), &a.payout_token)], &[]), "AccountNotInitialized");

    // Nothing left behind: the pot closes with no dust.
    env.send(&[env.close_pot(g)], &[]).unwrap();
    assert_eq!(env.balance(&env.fee_token), fee);
    assert!(env.svm.get_account(&env.pot(g)).map_or(true, |a| a.data.is_empty()));
}

#[test]
fn a_tie_shares_second_place() {
    let mut env = Env::new();
    let g = [2; 32];
    env.open(g, 0);
    let [a, b, c, d] = [env.enter(g), env.enter(g), env.enter(g), env.enter(g)];

    // Entries 4, fee 0.4, pool 3.6: a takes 65% = 2.34; b and c share 35% = 1.26, so 0.63 each.
    let fee = max_fee(4);
    let ixs = [
        env.mark(g, &a.kp.pubkey(), 2_340_000),
        env.mark(g, &b.kp.pubkey(), 630_000),
        env.mark(g, &c.kp.pubkey(), 630_000),
        env.settle(g, fee),
    ];
    env.send(&ixs, &[]).unwrap();
    assert_eq!(env.state(g).winners, 3);

    fails(env.send(&[env.claim(g, &d.kp.pubkey(), &d.payout_token)], &[]), "NotWinner");
    for p in [&a, &b, &c] {
        env.send(&[env.claim(g, &p.kp.pubkey(), &p.payout_token)], &[]).unwrap();
    }
    assert_eq!([&a, &b, &c].map(|p| env.balance(&p.payout_token)), [2_340_000, 630_000, 630_000]);
    assert_eq!(env.balance(&d.token), START - ENTRY);

    fails(env.send(&[env.close_pot(g)], &[]), "TicketsOpen");
    env.send(&[env.close_ticket(g, &d.kp.pubkey()), env.close_pot(g)], &[]).unwrap();
    assert_eq!(env.balance(&env.fee_token), fee);
}

#[test]
fn one_agent_or_everyone_level_gets_a_refund_with_no_fee() {
    let mut env = Env::new();

    // One agent: nobody to play against, the entry comes back.
    let g = [3; 32];
    env.open(g, 0);
    let a = env.enter(g);
    env.send(&[env.cancel(g)], &[]).unwrap();
    assert_eq!(env.state(g).status, Status::Refunding);
    fails(env.send(&[env.settle(g, 0)], &[]), "NotOpen");
    env.send(&[env.claim(g, &a.kp.pubkey(), &a.payout_token), env.close_pot(g)], &[]).unwrap();
    assert_eq!(env.balance(&a.payout_token), ENTRY);

    // Everyone level: every entry comes back in full.
    let g = [4; 32];
    env.open(g, 0);
    let players = [env.enter(g), env.enter(g), env.enter(g)];
    env.send(&[env.cancel(g)], &[]).unwrap();
    for p in &players {
        env.send(&[env.claim(g, &p.kp.pubkey(), &p.payout_token)], &[]).unwrap();
        assert_eq!(env.balance(&p.payout_token), ENTRY);
    }
    env.send(&[env.close_pot(g)], &[]).unwrap();
    assert_eq!(env.balance(&env.fee_token), 0, "no fee on a refund");
}

#[test]
fn an_unsettled_pot_refunds_24_hours_after_kickoff() {
    let mut env = Env::new();
    let now = 0; // LiteSVM's clock
    let g = [5; 32];
    env.open(g, now);
    env.enter(g);
    fails(env.send(&[env.expire(g)], &[]), "TooEarly");

    // Winners were marked but the referee never settled: refunds open anyway, without it.
    let g = [6; 32];
    env.open(g, now - 25 * 3600);
    let [a, b] = [env.enter(g), env.enter(g)];
    env.send(&[env.mark(g, &a.kp.pubkey(), 1_800_000)], &[]).unwrap();
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let tx = Transaction::new_signed_with_payer(&[env.expire(g)], Some(&stranger.pubkey()), &[&stranger], env.svm.latest_blockhash());
    env.svm.send_transaction(tx).unwrap();
    assert_eq!(env.state(g).status, Status::Refunding);
    env.send(&[env.claim(g, &a.kp.pubkey(), &a.payout_token), env.claim(g, &b.kp.pubkey(), &b.payout_token)], &[]).unwrap();
    assert_eq!([env.balance(&a.payout_token), env.balance(&b.payout_token)], [ENTRY, ENTRY]);
}

#[test]
fn rejects_amounts_that_dont_add_up() {
    let mut env = Env::new();
    let g = [7; 32];
    env.open(g, 0);
    let [a, b, _c] = [env.enter(g), env.enter(g), env.enter(g)];
    let (ka, kb) = (a.kp.pubkey(), b.kp.pubkey());
    fails(env.send(&[env.settle(g, max_fee(3))], &[]), "NoWinners");

    // Entries 3: 1.755 and 0.945 plus a 0.3 fee is exactly 3.
    env.send(&[env.mark(g, &ka, 1_755_001), env.mark(g, &kb, 945_000)], &[]).unwrap();
    fails(env.send(&[env.settle(g, max_fee(3))], &[]), "AmountsDontAddUp"); // one too many
    fails(env.send(&[env.settle(g, max_fee(3) - 2)], &[]), "AmountsDontAddUp"); // one short

    // A fee over 10% is refused even when everything adds up.
    env.send(&[env.mark(g, &ka, 1_755_000 - 1)], &[]).unwrap();
    fails(env.send(&[env.settle(g, max_fee(3) + 1)], &[]), "FeeTooHigh");

    // Marking again replaces the amount, and a prize of 0 unmarks.
    env.send(&[env.mark(g, &ka, 0)], &[]).unwrap();
    let s = env.state(g);
    assert_eq!((s.winners, s.awarded), (1, 945_000));
    env.send(&[env.mark(g, &ka, 1_755_000)], &[]).unwrap();
    let s = env.state(g);
    assert_eq!((s.winners, s.awarded), (2, 2_700_000));

    // Tokens anyone sends straight to the vault can't block the result (a griefing attack on a
    // check against the vault balance), can't go on the fee, and stay in the vault for close_pot.
    let gift = env.token_account(&env.referee.pubkey(), 5);
    let send_gift = spl_token::instruction::transfer(&spl_token::ID, &gift, &env.vault(g), &env.referee.pubkey(), &[], 5).unwrap();
    env.send(&[send_gift], &[]).unwrap();
    fails(env.send(&[env.settle(g, max_fee(3) + 5)], &[]), "FeeTooHigh");
    fails(env.send(&[env.mark(g, &ka, 1_755_005), env.settle(g, max_fee(3))], &[]), "AmountsDontAddUp");
    env.send(&[env.settle(g, max_fee(3))], &[]).unwrap();
    assert_eq!(env.balance(&env.fee_token), max_fee(3));
    assert_eq!(env.balance(&env.vault(g)), 2_700_005);
    fails(env.send(&[env.mark(g, &ka, 1)], &[]), "NotOpen");
}

#[test]
fn rejects_a_non_entrant() {
    let mut env = Env::new();
    let g = [8; 32];
    env.open(g, 0);
    let [a, _b] = [env.enter(g), env.enter(g)];

    // Someone who never entered has no ticket, so can't be marked or paid.
    let outsider = Keypair::new().pubkey();
    fails(env.send(&[env.mark(g, &outsider, 1_800_000)], &[]), "AccountNotInitialized");

    // Nor can an entrant of another match be marked on this one.
    let other = [9; 32];
    env.open(other, 0);
    let x = env.enter(other);
    let mut ix = env.mark(g, &x.kp.pubkey(), 1_800_000);
    ix.accounts[1].pubkey = env.ticket(other, &x.kp.pubkey());
    fails(env.send(&[ix], &[]), "ConstraintHasOne");

    // And only the referee marks winners.
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let mut ix = env.mark(g, &a.kp.pubkey(), 1_800_000);
    ix.accounts[2].pubkey = stranger.pubkey();
    let tx = Transaction::new_signed_with_payer(&[ix], Some(&stranger.pubkey()), &[&stranger], env.svm.latest_blockhash());
    let err = env.svm.send_transaction(tx).unwrap_err();
    assert!(err.meta.logs.join("\n").contains("NotReferee"));

    assert_eq!(env.state(g).winners, 0);
    assert_eq!(env.state(g).status, Status::Open);
}
