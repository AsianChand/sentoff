//! Tests for the pot program on LiteSVM: fixed prizes, the fee cap, refunds, player passes, the
//! hold, and what a stolen server key can't do.
//! `cargo build-sbf --arch v3 --tools-version v1.56` writes target/deploy/sentoff_pot.so first; then `cargo +stable test`.
//! The same tests run on the mainnet build: add `--features mainnet --sbf-out-dir target/mainnet` to
//! the build and `--features mainnet` to the test. There the money is the real USDC mint, prizes are
//! held for 30 minutes and an entry only pays back to whoever paid it.
use anchor_lang::{
    prelude::Pubkey,
    solana_program::{bpf_loader_upgradeable, clock::Clock, instruction::{AccountMeta, Instruction}, program_option::COption, program_pack::Pack, system_instruction, system_program},
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::associated_token::{self, get_associated_token_address};
use anchor_spl::token::{spl_token, TokenAccount};
use litesvm::LiteSVM;
use sentoff_pot::{accounts, instruction, Config, Pass, Pot, Settings, Status, FEE_PCT};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

const ENTRY: u64 = 1_000_000; // 1 test USDC
const START: u64 = 5 * ENTRY; // each player's balance before entering
#[cfg(not(feature = "mainnet"))]
const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/sentoff_pot.so");
#[cfg(feature = "mainnet")]
const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/mainnet/sentoff_pot.so");
const HOLD: i64 = if cfg!(feature = "mainnet") { 30 * 60 } else { 0 };

struct Player {
    kp: Keypair,
    token: Pubkey,
    payout_token: Pubkey,
}

/// Someone signed in with their own wallet: their agents play from it on a pass.
struct Owner {
    kp: Keypair,
    token: Pubkey,
}

struct Env {
    svm: LiteSVM,
    referee: Keypair,
    admin: Keypair,
    guardian: Keypair,
    treasury: Pubkey,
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
        // The admin is the program's upgrade authority: write it into the program data account.
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100_000_000_000).unwrap();
        let data_key = Self::program_data();
        let mut data = svm.get_account(&data_key).unwrap();
        data.data[12] = 1;
        data.data[13..45].copy_from_slice(admin.pubkey().as_ref());
        svm.set_account(data_key, data).unwrap();
        let mut env = Env { svm, referee, admin, guardian: Keypair::new(), treasury: Keypair::new().pubkey(), mint: mint.pubkey(), fee_token: Pubkey::default() };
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
        // The mainnet build only takes the real USDC mint: put this one at its address.
        #[cfg(feature = "mainnet")]
        {
            let ix = env.init_config(&env.admin.pubkey(), env.settings());
            let admin = env.admin.insecure_clone();
            fails(env.send(&[ix], &[&admin]), "WrongMint");
            let made = env.svm.get_account(&env.mint).unwrap();
            env.svm.set_account(sentoff_pot::USDC_MINT, made).unwrap();
            env.mint = sentoff_pot::USDC_MINT;
        }
        env.fee_token = env.token_account(&env.treasury.clone(), 0);
        let ix = env.init_config(&env.admin.pubkey(), env.settings());
        let admin = env.admin.insecure_clone();
        env.send(&[ix], &[&admin]).unwrap();
        env
    }

    fn program_data() -> Pubkey {
        Pubkey::find_program_address(&[sentoff_pot::ID.as_ref()], &bpf_loader_upgradeable::ID).0
    }
    fn settings(&self) -> Settings {
        Settings { referee: self.referee.pubkey(), guardian: self.guardian.pubkey(), treasury: self.treasury, max_entry: 5 * ENTRY, hold_secs: HOLD, paused: false }
    }
    fn init_config(&self, authority: &Pubkey, settings: Settings) -> Instruction {
        self.ix(
            accounts::InitConfig {
                authority: *authority,
                config: config(),
                mint: self.mint,
                program: sentoff_pot::ID,
                program_data: Self::program_data(),
                system_program: system_program::ID,
            },
            instruction::InitConfig { settings },
        )
    }
    fn set_config(&mut self, settings: Settings) -> Result<(), String> {
        let admin = self.admin.insecure_clone();
        let ix = self.ix(accounts::SetConfig { config: config(), admin: admin.pubkey() }, instruction::SetConfig { settings });
        self.send(&[ix], &[&admin])
    }
    fn hold(&mut self, hold_secs: i64) {
        let s = Settings { hold_secs, ..self.settings() };
        self.set_config(s).unwrap();
    }
    fn now(&self) -> i64 {
        self.svm.get_sysvar::<Clock>().unix_timestamp
    }
    fn wait(&mut self, secs: i64) {
        let mut c = self.svm.get_sysvar::<Clock>();
        c.unix_timestamp += secs;
        self.svm.set_sysvar(&c);
    }

    /// Past the hold, when prizes can go out.
    fn release(&mut self) {
        self.wait(HOLD);
    }

    /// The wallet's usual token account, holding START.
    fn owner(&mut self) -> Owner {
        let kp = Keypair::new();
        let token = self.ata(&kp.pubkey(), START);
        Owner { kp, token }
    }
    fn ata(&mut self, owner: &Pubkey, amount: u64) -> Pubkey {
        let r = self.referee.pubkey();
        let token = get_associated_token_address(owner, &self.mint);
        let create = Instruction {
            program_id: associated_token::ID,
            accounts: vec![
                AccountMeta::new(r, true),
                AccountMeta::new(token, false),
                AccountMeta::new_readonly(*owner, false),
                AccountMeta::new_readonly(self.mint, false),
                AccountMeta::new_readonly(system_program::ID, false),
                AccountMeta::new_readonly(spl_token::ID, false),
            ],
            data: vec![1],
        };
        let mut ixs = vec![create];
        if amount > 0 {
            ixs.push(spl_token::instruction::mint_to(&spl_token::ID, &self.mint, &token, &r, &[], amount).unwrap());
        }
        self.send(&ixs, &[]).unwrap();
        token
    }
    fn set_pass(&self, o: &Owner, per_day: u16, max_entry: u64, allowance: u64, expires_at: i64) -> Instruction {
        self.ix(
            accounts::SetPass {
                config: config(),
                pass: pass(&o.kp.pubkey()),
                owner: o.kp.pubkey(),
                owner_token: o.token,
                mint: self.mint,
                payer: self.referee.pubkey(),
                token_program: spl_token::ID,
                system_program: system_program::ID,
            },
            instruction::SetPass { per_day, max_entry, allowance, expires_at },
        )
    }
    fn close_pass(&self, o: &Owner) -> Instruction {
        self.ix(
            accounts::ClosePass { pass: pass(&o.kp.pubkey()), owner: o.kp.pubkey(), owner_token: o.token, payer: self.referee.pubkey(), token_program: spl_token::ID },
            instruction::ClosePass {},
        )
    }
    fn enter_with_pass(&self, game: [u8; 32], o: &Owner, agent: &Pubkey) -> Instruction {
        self.ix(
            accounts::EnterWithPass {
                config: config(),
                pot: self.pot(game),
                vault: self.vault(game),
                ticket: self.ticket(game, agent),
                pass: pass(&o.kp.pubkey()),
                owner_token: o.token,
                mint: self.mint,
                referee: self.referee.pubkey(),
                token_program: spl_token::ID,
                system_program: system_program::ID,
            },
            instruction::EnterWithPass { agent: *agent },
        )
    }
    fn void(&mut self, game: [u8; 32], signer: &Keypair) -> Result<(), String> {
        let ix = self.ix(accounts::VoidPot { config: config(), pot: self.pot(game), signer: signer.pubkey() }, instruction::VoidPot {});
        self.send(&[ix], &[signer])
    }
    fn take_fee(&self, game: [u8; 32]) -> Instruction {
        self.ix(
            accounts::TakeFee { config: config(), pot: self.pot(game), vault: self.vault(game), treasury_token: self.fee_token, mint: self.mint, token_program: spl_token::ID },
            instruction::TakeFee {},
        )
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
                config: config(),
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
        let elsewhere = Keypair::new().pubkey();
        let payout = if cfg!(feature = "mainnet") { kp.pubkey() } else { elsewhere };
        let payout_token = self.ata(&payout, 0);
        let enter = |env: &Self, payout: Pubkey| env.ix(
            accounts::Enter {
                config: config(),
                pot: env.pot(game),
                vault: env.vault(game),
                ticket: env.ticket(game, &kp.pubkey()),
                player: kp.pubkey(),
                player_token: token,
                mint: env.mint,
                referee: env.referee.pubkey(),
                token_program: spl_token::ID,
                system_program: system_program::ID,
            },
            instruction::Enter { payout },
        );
        if cfg!(feature = "mainnet") {
            fails(self.send(&[enter(self, elsewhere)], &[&kp]), "WrongPayout");
        }
        self.send(&[enter(self, payout)], &[&kp]).unwrap();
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
            accounts::Settle { pot: self.pot(game), vault: self.vault(game), referee: self.referee.pubkey() },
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
                config: config(),
                pot: self.pot(game),
                vault: self.vault(game),
                treasury_token: self.fee_token,
                mint: self.mint,
                referee: self.referee.pubkey(),
                token_program: spl_token::ID,
            },
            instruction::ClosePot {},
        )
    }
}

fn config() -> Pubkey {
    Pubkey::find_program_address(&[b"config"], &sentoff_pot::ID).0
}
fn pass(owner: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"pass", owner.as_ref()], &sentoff_pot::ID).0
}

fn fails(res: Result<(), String>, error: &str) {
    match res {
        Ok(()) => panic!("should have failed with {error}"),
        Err(logs) => assert!(logs.contains(error), "expected {error}, got:\n{logs}"),
    }
}

/// Creating an account that exists. Devnet and mainnet say "already in use"; this LiteSVM's system
/// program doesn't know the newer create instruction Anchor uses, so it says "invalid instruction".
fn refuses_twice(res: Result<(), String>) {
    let logs = res.expect_err("should not be created twice");
    assert!(logs.contains("already in use") || logs.contains("invalid instruction data"), "got:\n{logs}");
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
    assert_eq!(env.balance(&env.fee_token), 0, "nothing moves at settle");
    env.release();
    env.send(&[env.take_fee(g)], &[]).unwrap();
    assert_eq!(env.balance(&env.fee_token), fee, "the fee goes to the treasury");
    assert_eq!(env.balance(&env.vault(g)), first + second, "the prizes stay in the vault");
    fails(env.send(&[env.take_fee(g)], &[]), "FeeTaken");

    // Each prize only goes to the payout address its player fixed at entry.
    fails(env.send(&[env.claim(g, &a.kp.pubkey(), &b.payout_token)], &[]), "WrongPayout");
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
    env.release();

    fails(env.send(&[env.claim(g, &d.kp.pubkey(), &d.payout_token)], &[]), "NotWinner");
    for p in [&a, &b, &c] {
        env.send(&[env.claim(g, &p.kp.pubkey(), &p.payout_token)], &[]).unwrap();
    }
    assert_eq!([&a, &b, &c].map(|p| env.balance(&p.payout_token)), [2_340_000, 630_000, 630_000]);
    assert_eq!(env.balance(&d.token), START - ENTRY);

    fails(env.send(&[env.close_pot(g)], &[]), "TicketsOpen");
    fails(env.send(&[env.close_ticket(g, &d.kp.pubkey()), env.close_pot(g)], &[]), "FeeNotTaken");
    env.send(&[env.close_ticket(g, &d.kp.pubkey()), env.take_fee(g), env.close_pot(g)], &[]).unwrap();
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
    env.release();
    env.send(&[env.take_fee(g)], &[]).unwrap();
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

// ---- Playing from your own wallet, on a pass ----

#[test]
fn agents_play_from_the_owners_wallet_and_prizes_go_back_to_it() {
    let mut env = Env::new();
    let g = [20; 32];
    env.open(g, 0);
    let o = env.owner();
    let (one, two) = (Keypair::new().pubkey(), Keypair::new().pubkey());
    fails(env.send(&[env.enter_with_pass(g, &o, &one)], &[]), "AccountNotInitialized"); // no pass, no entry

    let until = env.now() + 30 * 86_400;
    env.send(&[env.set_pass(&o, 5, ENTRY, 4 * ENTRY, until)], &[&o.kp]).unwrap();
    // Two of their agents in one match, and neither entry needs the owner's signature.
    env.send(&[env.enter_with_pass(g, &o, &one)], &[]).unwrap();
    env.send(&[env.enter_with_pass(g, &o, &two)], &[]).unwrap();
    assert_eq!(env.balance(&o.token), START - 2 * ENTRY);
    refuses_twice(env.send(&[env.enter_with_pass(g, &o, &one)], &[])); // one entry each
    assert_eq!((env.balance(&o.token), env.state(g).entrants), (START - 2 * ENTRY, 2));

    env.send(&[env.mark(g, &one, 1_800_000), env.settle(g, max_fee(2))], &[]).unwrap();
    env.release();
    env.send(&[env.claim(g, &one, &o.token)], &[]).unwrap();
    assert_eq!(env.balance(&o.token), START - 2 * ENTRY + 1_800_000);
}

#[test]
fn a_pass_stops_at_every_limit() {
    let mut env = Env::new();
    let o = env.owner();
    let now = env.now();
    let agent = || Keypair::new().pubkey();
    for (per_day, max, allow, until) in [(0, ENTRY, ENTRY, now + 60), (51, ENTRY, ENTRY, now + 60), (1, 0, ENTRY, now + 60), (1, ENTRY, ENTRY - 1, now + 60), (1, ENTRY, ENTRY, now), (1, ENTRY, ENTRY, now + 91 * 86_400)] {
        fails(env.send(&[env.set_pass(&o, per_day, max, allow, until)], &[&o.kp]), "BadPass");
    }

    // Games a day, and it starts again the next day.
    let g = [21; 32];
    env.open(g, now);
    env.send(&[env.set_pass(&o, 2, ENTRY, 3 * ENTRY, now + 30 * 86_400)], &[&o.kp]).unwrap();
    for _ in 0..2 {
        env.send(&[env.enter_with_pass(g, &o, &agent())], &[]).unwrap();
    }
    fails(env.send(&[env.enter_with_pass(g, &o, &agent())], &[]), "DailyLimit");
    env.wait(86_400);
    env.send(&[env.enter_with_pass(g, &o, &agent())], &[]).unwrap();
    // The total: three entries allowed in all. The third used up the approval, so the token program
    // no longer lets the pass move anything.
    fails(env.send(&[env.enter_with_pass(g, &o, &agent())], &[]), "owner does not match");
    assert_eq!(env.balance(&o.token), START - 3 * ENTRY);

    // The largest entry: this pass allows less than the match costs.
    env.wait(86_400);
    let until = env.now() + 3600;
    env.send(&[env.set_pass(&o, 5, ENTRY - 1, 5 * ENTRY, until)], &[&o.kp]).unwrap();
    fails(env.send(&[env.enter_with_pass(g, &o, &agent())], &[]), "EntryTooBig");

    // The end date.
    env.send(&[env.set_pass(&o, 5, ENTRY, 5 * ENTRY, until)], &[&o.kp]).unwrap();
    env.wait(3600);
    fails(env.send(&[env.enter_with_pass(g, &o, &agent())], &[]), "PassExpired");
}

#[test]
fn the_owner_can_take_the_pass_back() {
    let mut env = Env::new();
    let g = [22; 32];
    env.open(g, 0);
    let o = env.owner();
    let until = env.now() + 3600;
    env.send(&[env.set_pass(&o, 5, ENTRY, 5 * ENTRY, until)], &[&o.kp]).unwrap();
    env.send(&[env.close_pass(&o)], &[&o.kp]).unwrap();
    fails(env.send(&[env.enter_with_pass(g, &o, &Keypair::new().pubkey())], &[]), "AccountNotInitialized");
    let acc = env.svm.get_account(&o.token).unwrap();
    let t = spl_token::state::Account::unpack(&acc.data).unwrap();
    assert_eq!((t.delegate, t.delegated_amount), (COption::None, 0), "the wallet's approval is gone too");

    // Only its owner can sign or close a pass.
    let thief = env.owner();
    let mut ix = env.set_pass(&o, 50, ENTRY, 5 * ENTRY, until);
    ix.accounts[2].pubkey = thief.kp.pubkey();
    fails(env.send(&[ix], &[&thief.kp]), "ConstraintSeeds");
    let mut ix = env.set_pass(&thief, 50, ENTRY, 5 * ENTRY, until);
    ix.accounts[3].pubkey = o.token; // their pass, someone else's money
    fails(env.send(&[ix], &[&thief.kp]), "ConstraintTokenOwner");
}

#[test]
fn a_pass_only_works_for_the_real_game() {
    let mut env = Env::new();
    let o = env.owner();
    let victim = env.owner();
    let until = env.now() + 3600;
    for x in [&o, &victim] {
        env.send(&[env.set_pass(x, 5, ENTRY, 5 * ENTRY, until)], &[&x.kp]).unwrap();
    }
    let g = [23; 32];
    env.open(g, 0);

    // A stranger can't open a match of their own to pull entries into.
    let real = env.referee.insecure_clone();
    env.referee = Keypair::new();
    env.svm.airdrop(&env.referee.pubkey(), 10_000_000_000).unwrap();
    let fake = [24; 32];
    let ix = env.ix(
        accounts::OpenPot { config: config(), referee: env.referee.pubkey(), mint: env.mint, pot: env.pot(fake), vault: env.vault(fake), token_program: spl_token::ID, system_program: system_program::ID },
        instruction::OpenPot { game: fake, game_id: "fake".into(), entry: ENTRY, kickoff: 0 },
    );
    fails(env.send(&[ix], &[]), "NotReferee");
    env.referee = real;

    // One person's pass can't spend another person's USDC.
    let mut ix = env.enter_with_pass(g, &o, &Keypair::new().pubkey());
    ix.accounts[5].pubkey = victim.token;
    fails(env.send(&[ix], &[]), "WrongPayout");

    // Entries can't be larger than the game's own cap.
    let ix = env.ix(
        accounts::OpenPot { config: config(), referee: env.referee.pubkey(), mint: env.mint, pot: env.pot(fake), vault: env.vault(fake), token_program: spl_token::ID, system_program: system_program::ID },
        instruction::OpenPot { game: fake, game_id: "fake".into(), entry: 5 * ENTRY + 1, kickoff: 0 },
    );
    fails(env.send(&[ix], &[]), "EntryTooBig");

    // The admin replaces a stolen server key: the old one can't use anyone's pass again.
    let s = Settings { referee: Keypair::new().pubkey(), ..env.settings() };
    env.set_config(s).unwrap();
    fails(env.send(&[env.enter_with_pass(g, &o, &Keypair::new().pubkey())], &[]), "NotReferee");
}

// ---- A wrong result can be stopped before anyone is paid ----

#[test]
fn prizes_wait_and_the_guardian_can_void_the_result() {
    let mut env = Env::new();
    env.hold(1800);
    let g = [25; 32];
    let now = env.now();
    env.open(g, now);
    let (honest, thief) = (env.owner(), env.owner());
    let (a, b) = (Keypair::new().pubkey(), Keypair::new().pubkey());
    for (o, agent) in [(&honest, &a), (&thief, &b)] {
        env.send(&[env.set_pass(o, 5, ENTRY, 5 * ENTRY, now + 86_400)], &[&o.kp]).unwrap();
        env.send(&[env.enter_with_pass(g, o, agent)], &[]).unwrap();
    }

    // A stolen server key names itself the winner. Nothing can leave the vault during the hold.
    env.send(&[env.mark(g, &b, 1_800_000), env.settle(g, max_fee(2))], &[]).unwrap();
    fails(env.send(&[env.claim(g, &b, &thief.token)], &[]), "OnHold");
    fails(env.send(&[env.take_fee(g)], &[]), "OnHold");
    fails(env.send(&[env.close_ticket(g, &a)], &[]), "OnHold");
    fails(env.send(&[env.cancel(g)], &[]), "NotOpen");
    // Neither the server nor a stranger can void; the guardian can, and everyone gets their entry.
    let referee = env.referee.insecure_clone();
    fails(env.void(g, &referee), "NotGuardian");
    let guardian = env.guardian.insecure_clone();
    env.void(g, &guardian).unwrap();
    env.wait(1800);
    env.send(&[env.claim(g, &a, &honest.token), env.claim(g, &b, &thief.token), env.close_pot(g)], &[]).unwrap();
    assert_eq!([env.balance(&honest.token), env.balance(&thief.token), env.balance(&env.fee_token)], [START, START, 0]);

    // Once the hold is over the prizes are final: even the guardian can't take them back.
    let g = [26; 32];
    let now = env.now();
    env.open(g, now);
    for (o, agent) in [(&honest, &a), (&thief, &b)] {
        env.send(&[env.enter_with_pass(g, o, agent)], &[]).unwrap();
    }
    env.send(&[env.mark(g, &a, 1_800_000), env.settle(g, max_fee(2))], &[]).unwrap();
    env.wait(1799);
    fails(env.send(&[env.claim(g, &a, &honest.token)], &[]), "OnHold");
    env.wait(1);
    fails(env.void(g, &guardian), "AlreadyReleased");
    env.send(&[env.claim(g, &a, &honest.token), env.take_fee(g), env.close_ticket(g, &b), env.close_pot(g)], &[]).unwrap();
    assert_eq!(env.balance(&honest.token), START - ENTRY + 1_800_000);
    assert_eq!(env.balance(&env.fee_token), max_fee(2));
}

#[test]
fn the_fee_only_goes_to_the_treasury_and_prizes_to_the_usual_account() {
    let mut env = Env::new();
    let g = [27; 32];
    env.open(g, 0);
    let o = env.owner();
    let (a, b) = (Keypair::new().pubkey(), Keypair::new().pubkey());
    let until = env.now() + 3600;
    env.send(&[env.set_pass(&o, 5, ENTRY, 5 * ENTRY, until)], &[&o.kp]).unwrap();
    env.send(&[env.enter_with_pass(g, &o, &a), env.enter_with_pass(g, &o, &b)], &[]).unwrap();
    env.send(&[env.mark(g, &a, 1_800_000), env.settle(g, max_fee(2))], &[]).unwrap();
    env.release();

    let r = env.referee.pubkey();
    let servers = env.token_account(&r, 0);
    let mut ix = env.take_fee(g);
    ix.accounts[3].pubkey = servers;
    fails(env.send(&[ix], &[]), "NotTreasury");
    // A stranger can't send a prize to some other account of the winner's, where they won't look.
    let hidden = env.token_account(&o.kp.pubkey(), 0);
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let send = |env: &mut Env, to: &Pubkey| {
        let mut ix = env.claim(g, &a, to);
        ix.accounts[5].is_signer = false;
        let tx = Transaction::new_signed_with_payer(&[ix], Some(&stranger.pubkey()), &[&stranger], env.svm.latest_blockhash());
        env.svm.send_transaction(tx).map(|_| ()).map_err(|e| e.meta.logs.join("\n"))
    };
    fails(send(&mut env, &hidden), "WrongPayout");
    send(&mut env, &o.token).unwrap();
}

#[test]
fn only_the_admin_changes_the_settings() {
    let mut env = Env::new();
    let r = env.referee.insecure_clone();
    // Set up once, and only by the upgrade authority.
    refuses_twice(env.send(&[env.init_config(&r.pubkey(), env.settings())], &[]));
    let ix = env.ix(accounts::SetConfig { config: config(), admin: r.pubkey() }, instruction::SetConfig { settings: env.settings() });
    fails(env.send(&[ix], &[]), "NotAdmin");
    let bad = Settings { guardian: r.pubkey(), ..env.settings() };
    fails(env.set_config(bad), "BadKey"); // the server can't be its own guardian
    let bad = Settings { hold_secs: 48 * 3600 + 1, ..env.settings() };
    fails(env.set_config(bad), "BadHold");
    if cfg!(feature = "mainnet") {
        let bad = Settings { hold_secs: HOLD - 1, ..env.settings() };
        fails(env.set_config(bad), "BadHold"); // nobody can switch the hold off
    }

    // Paused: no new matches and no entries.
    let g = [28; 32];
    env.open(g, 0);
    let o = env.owner();
    let until = env.now() + 3600;
    env.send(&[env.set_pass(&o, 5, ENTRY, 5 * ENTRY, until)], &[&o.kp]).unwrap();
    let s = Settings { paused: true, ..env.settings() };
    env.set_config(s).unwrap();
    fails(env.send(&[env.enter_with_pass(g, &o, &Keypair::new().pubkey())], &[]), "Paused");

    // Handing the admin over takes both sides.
    let new = Keypair::new();
    let admin = env.admin.insecure_clone();
    let accept = |env: &Env, k: &Pubkey| env.ix(accounts::AcceptAdmin { config: config(), new_admin: *k }, instruction::AcceptAdmin {});
    fails(env.send(&[accept(&env, &new.pubkey())], &[&new]), "NotAdmin");
    let ix = env.ix(accounts::SetConfig { config: config(), admin: admin.pubkey() }, instruction::ProposeAdmin { new_admin: new.pubkey() });
    env.send(&[ix], &[&admin]).unwrap();
    env.send(&[accept(&env, &new.pubkey())], &[&new]).unwrap();
    let s = env.settings();
    fails(env.set_config(s), "NotAdmin");
    let acc = env.svm.get_account(&config()).unwrap();
    assert_eq!(Config::try_deserialize(&mut acc.data.as_slice()).unwrap().admin, new.pubkey());
    let acc = env.svm.get_account(&pass(&o.kp.pubkey())).unwrap();
    assert_eq!(Pass::try_deserialize(&mut acc.data.as_slice()).unwrap().owner, o.kp.pubkey());
}
