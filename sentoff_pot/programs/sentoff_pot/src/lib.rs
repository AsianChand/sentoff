//! Sent Off pot: one escrow per match.
//!
//! Entries go into a vault the program owns. The referee (the game server) decides who won, but
//! the program limits what it can do, so a stolen server key can't empty anyone's wallet:
//! - Players' USDC stays in their own wallet. A player signs a pass: how many games a day, the
//!   largest entry, and an end date. The referee can only enter games within that pass, and a
//!   prize or refund for such an entry can only go back to the wallet that signed it.
//! - The prizes plus the fee must add up to exactly the entries, and the fee is at most `FEE_PCT`.
//! - Prizes are held for `hold_secs` after the result. Until then the guardian, a key kept away
//!   from the server, can void the result and every entry goes back.
//! - The fee can only go to the treasury. The admin (a multisig on mainnet) sets the referee, the
//!   guardian and the treasury; the referee can't change any of them.
//! - If a pot is still unsettled 24 hours after kickoff, anyone can switch it to refunds.
use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, ApproveChecked, CloseAccount, Mint, Revoke, Token, TokenAccount, TransferChecked};

declare_id!("CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2");

/// How long after kickoff an unsettled pot can be switched to refunds by anyone.
pub const REFUND_AFTER_SECS: i64 = 24 * 60 * 60;

/// The most the referee can take as its fee at settle, in percent of the entries.
pub const FEE_PCT: u64 = 10;

/// How far from now a pot's kickoff can be when it opens (so the 24-hour refund can't be pushed away).
pub const KICKOFF_WINDOW_SECS: i64 = 60 * 24 * 60 * 60;

/// The longest a player's pass can last, and the most games a day it can allow.
pub const MAX_PASS_SECS: i64 = 90 * 24 * 60 * 60;
pub const MAX_PER_DAY: u16 = 50;
const DAY: i64 = 24 * 60 * 60;

/// How long prizes can be held for the guardian to check. Mainnet needs at least 30 minutes.
pub const MAX_HOLD_SECS: i64 = 48 * 60 * 60;
#[cfg(feature = "mainnet")]
pub const MIN_HOLD_SECS: i64 = 30 * 60;
#[cfg(not(feature = "mainnet"))]
pub const MIN_HOLD_SECS: i64 = 0;

/// On mainnet a pot can only hold USDC (build with `--features mainnet`).
#[cfg(feature = "mainnet")]
pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

#[program]
pub mod sentoff_pot {
    use super::*;

    /// Set the game up, once. Only the program's upgrade authority can.
    pub fn init_config(ctx: Context<InitConfig>, settings: Settings) -> Result<()> {
        #[cfg(feature = "mainnet")]
        require_keys_eq!(ctx.accounts.mint.key(), USDC_MINT, PotError::WrongMint);
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.authority.key();
        config.pending_admin = Pubkey::default();
        config.mint = ctx.accounts.mint.key();
        config.bump = ctx.bumps.config;
        config.apply(settings)
    }

    /// The admin changes the referee, guardian, treasury or limits, or pauses new entries.
    pub fn set_config(ctx: Context<SetConfig>, settings: Settings) -> Result<()> {
        ctx.accounts.config.apply(settings)
    }

    /// Hand the admin role over in two steps, so it can't go to an address nobody can sign for.
    pub fn propose_admin(ctx: Context<SetConfig>, new_admin: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_admin = new_admin;
        Ok(())
    }
    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.new_admin.key();
        config.pending_admin = Pubkey::default();
        Ok(())
    }

    /// A player lets their agents enter games with USDC from their own wallet: up to `per_day`
    /// games a day, at most `max_entry` each and `allowance` in all, until `expires_at`.
    /// Signing again replaces the limits. `payer` covers the rent and gets it back at the end.
    pub fn set_pass(ctx: Context<SetPass>, per_day: u16, max_entry: u64, allowance: u64, expires_at: i64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(per_day >= 1 && per_day <= MAX_PER_DAY, PotError::BadPass);
        require!(max_entry > 0 && allowance >= max_entry, PotError::BadPass);
        require!(expires_at > now && expires_at <= now.saturating_add(MAX_PASS_SECS), PotError::BadPass);
        let pass = &mut ctx.accounts.pass;
        if pass.owner == Pubkey::default() {
            pass.payer = ctx.accounts.payer.key();
        }
        pass.owner = ctx.accounts.owner.key();
        pass.per_day = per_day;
        pass.max_entry = max_entry;
        pass.expires_at = expires_at;
        pass.bump = ctx.bumps.pass;
        // `day` and `used` stay as they are: a new pass doesn't reset today's count.
        token::approve_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                ApproveChecked {
                    to: ctx.accounts.owner_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    delegate: ctx.accounts.pass.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            allowance,
            ctx.accounts.mint.decimals,
        )?;
        emit!(PassSet { owner: ctx.accounts.owner.key(), per_day, max_entry, allowance, expires_at });
        Ok(())
    }

    /// The player takes their pass back. Works any time, without the server.
    pub fn close_pass(ctx: Context<ClosePass>) -> Result<()> {
        token::revoke(CpiContext::new(
            ctx.accounts.token_program.key(),
            Revoke { source: ctx.accounts.owner_token.to_account_info(), authority: ctx.accounts.owner.to_account_info() },
        ))?;
        emit!(PassClosed { owner: ctx.accounts.owner.key() });
        Ok(())
    }

    /// Open the pot for one match. `game` is sha256 of `game_id` and seeds the pot address.
    pub fn open_pot(ctx: Context<OpenPot>, game: [u8; 32], game_id: String, entry: u64, kickoff: i64) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.paused, PotError::Paused);
        require!(entry > 0, PotError::ZeroEntry);
        require!(entry <= config.max_entry, PotError::EntryTooBig);
        require!(!game_id.is_empty() && game_id.len() <= Pot::MAX_GAME_ID, PotError::BadGameId);
        let now = Clock::get()?.unix_timestamp;
        require!(kickoff > now.saturating_sub(KICKOFF_WINDOW_SECS) && kickoff < now.saturating_add(KICKOFF_WINDOW_SECS), PotError::BadKickoff);
        let hold_secs = config.hold_secs;
        let pot = &mut ctx.accounts.pot;
        pot.hold_secs = hold_secs;
        pot.referee = ctx.accounts.referee.key();
        pot.mint = ctx.accounts.mint.key();
        pot.game = game;
        pot.game_id = game_id;
        pot.entry = entry;
        pot.kickoff = kickoff;
        pot.status = Status::Open;
        pot.bump = ctx.bumps.pot;
        pot.vault_bump = ctx.bumps.vault;
        emit!(PotOpened { pot: pot.key(), game_id: pot.game_id.clone(), entry, kickoff });
        Ok(())
    }

    /// A player's agent enters with USDC straight from the player's own wallet, inside their pass.
    /// The player doesn't sign each game: the pass is the only thing that lets this move money.
    /// Winnings and refunds can only go back to the player's wallet.
    pub fn enter_with_pass(ctx: Context<EnterWithPass>, agent: Pubkey) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.paused, PotError::Paused);
        require!(ctx.accounts.pot.status == Status::Open, PotError::NotOpen);
        let entry = ctx.accounts.pot.entry;
        let now = Clock::get()?.unix_timestamp;
        let pass = &mut ctx.accounts.pass;
        require!(now < pass.expires_at, PotError::PassExpired);
        require!(entry <= pass.max_entry, PotError::EntryTooBig);
        let day = now.div_euclid(DAY);
        if pass.day != day {
            pass.day = day;
            pass.used = 0;
        }
        require!(pass.used < pass.per_day, PotError::DailyLimit);
        pass.used += 1;
        let owner = pass.owner;
        let bump = [pass.bump];
        let seeds: &[&[u8]] = &[b"pass", owner.as_ref(), &bump];
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.owner_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.pass.to_account_info(),
                },
                &[seeds],
            ),
            entry,
            ctx.accounts.mint.decimals,
        )?;
        let bump = ctx.bumps.ticket;
        ctx.accounts.pot.add_ticket(&mut ctx.accounts.ticket, agent, owner, bump)
    }

    /// A player pays the entry into the vault, signing it themselves. The referee co-signs, so only
    /// entries the game knows about get in. `payout` is fixed here: winnings and refunds can only
    /// go there.
    pub fn enter(ctx: Context<Enter>, payout: Pubkey) -> Result<()> {
        require!(!ctx.accounts.config.paused, PotError::Paused);
        require!(ctx.accounts.pot.status == Status::Open, PotError::NotOpen);
        #[cfg(feature = "mainnet")]
        require_keys_eq!(payout, ctx.accounts.player.key(), PotError::WrongPayout);
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.player_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.player.to_account_info(),
                },
            ),
            ctx.accounts.pot.entry,
            ctx.accounts.mint.decimals,
        )?;
        let player = ctx.accounts.player.key();
        let bump = ctx.bumps.ticket;
        ctx.accounts.pot.add_ticket(&mut ctx.accounts.ticket, player, payout, bump)
    }

    /// Set what one ticket wins at full time. Only a ticket exists for an entrant, so only
    /// entrants can win. Marking again replaces the amount; a prize of 0 unmarks the ticket.
    pub fn mark_winner(ctx: Context<MarkWinner>, prize: u64) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        let ticket = &mut ctx.accounts.ticket;
        pot.awarded = pot
            .awarded
            .checked_sub(ticket.prize)
            .and_then(|x| x.checked_add(prize))
            .ok_or(PotError::Overflow)?;
        match (ticket.won, prize > 0) {
            (false, true) => pot.winners = pot.winners.checked_add(1).ok_or(PotError::Overflow)?,
            (true, false) => pot.winners = pot.winners.checked_sub(1).ok_or(PotError::Overflow)?,
            _ => {}
        }
        ticket.prize = prize;
        ticket.won = prize > 0;
        Ok(())
    }

    /// Lock the result. The marked prizes plus `fee` must add up to exactly the entries paid in
    /// (tokens sent straight to the vault can't block it; close_pot sweeps them), and the fee can
    /// be at most `FEE_PCT` of the entries. No money moves yet: prizes and the fee are held until
    /// `release_at`, so the guardian can void a wrong result.
    pub fn settle(ctx: Context<Settle>, fee: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let vault = ctx.accounts.vault.amount;
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        require!(pot.winners > 0, PotError::NoWinners);
        let entries = pot.entry as u128 * pot.entrants as u128;
        require!(fee as u128 * 100 <= entries * FEE_PCT as u128, PotError::FeeTooHigh);
        let total = pot.awarded.checked_add(fee).ok_or(PotError::Overflow)?;
        require!(total as u128 == entries, PotError::AmountsDontAddUp);
        require!(vault >= total, PotError::VaultShort);
        pot.fee = fee;
        pot.release_at = now.checked_add(pot.hold_secs).ok_or(PotError::Overflow)?;
        pot.status = Status::Settled;
        emit!(Settled { pot: pot.key(), winners: pot.winners, awarded: pot.awarded, fee, release_at: pot.release_at });
        Ok(())
    }

    /// The guardian (or the admin) voids a result before its prizes are released, or stops an open
    /// pot. Every entry goes back in full and no fee is taken.
    pub fn void_pot(ctx: Context<VoidPot>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let signer = ctx.accounts.signer.key();
        require!(signer == ctx.accounts.config.guardian || signer == ctx.accounts.config.admin, PotError::NotGuardian);
        let pot = &mut ctx.accounts.pot;
        let held = pot.status == Status::Settled && now < pot.release_at;
        require!(pot.status == Status::Open || held, PotError::AlreadyReleased);
        pot.status = Status::Refunding;
        pot.fee = 0;
        emit!(RefundsOpen { pot: pot.key(), by: signer });
        Ok(())
    }

    /// Send the fee to the treasury once the prizes are released. Anyone can send it.
    pub fn take_fee(ctx: Context<TakeFee>) -> Result<()> {
        let pot = &ctx.accounts.pot;
        pot.released()?;
        let fee = pot.fee;
        require!(fee > 0, PotError::FeeTaken);
        pay_from_vault(pot, &ctx.accounts.vault, &ctx.accounts.treasury_token, &ctx.accounts.mint, &ctx.accounts.token_program, fee)?;
        ctx.accounts.pot.fee = 0;
        Ok(())
    }

    /// The referee calls the match off: every entrant can claim their entry back.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        pot.status = Status::Refunding;
        emit!(RefundsOpen { pot: pot.key(), by: ctx.accounts.referee.key() });
        Ok(())
    }

    /// Anyone can open refunds on a pot still unsettled 24 hours after kickoff.
    pub fn expire(ctx: Context<Expire>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        let now = Clock::get()?.unix_timestamp;
        require!(now > pot.kickoff.saturating_add(REFUND_AFTER_SECS), PotError::TooEarly);
        pot.status = Status::Refunding;
        emit!(RefundsOpen { pot: pot.key(), by: Pubkey::default() });
        Ok(())
    }

    /// Pay a winner's prize (or an entrant's refund) to the payout address fixed at entry.
    /// Anyone can send it; the money only goes one way. The ticket closes, so it pays once.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let pot = &ctx.accounts.pot;
        let due = match pot.status {
            Status::Settled => {
                pot.released()?;
                require!(ctx.accounts.ticket.won, PotError::NotWinner);
                ctx.accounts.ticket.prize
            }
            Status::Refunding => pot.entry,
            Status::Open => return err!(PotError::NotSettled),
        };
        // Strangers can only send it to the wallet's usual token account, where the player looks.
        let usual = get_associated_token_address(&ctx.accounts.ticket.payout, &pot.mint);
        require!(ctx.accounts.payout_token.key() == usual || ctx.accounts.referee.is_signer, PotError::WrongPayout);
        // Never pay short quietly: if the vault can't cover what's due, the claim fails.
        require!(ctx.accounts.vault.amount >= due, PotError::VaultShort);
        pay_from_vault(pot, &ctx.accounts.vault, &ctx.accounts.payout_token, &ctx.accounts.mint, &ctx.accounts.token_program, due)?;
        let pot = &mut ctx.accounts.pot;
        pot.claimed = pot.claimed.checked_add(1).ok_or(PotError::Overflow)?;
        pot.tickets = pot.tickets.checked_sub(1).ok_or(PotError::Overflow)?;
        emit!(Claimed { pot: pot.key(), player: ctx.accounts.ticket.player, payout: ctx.accounts.ticket.payout, amount: due });
        Ok(())
    }

    /// Once the prizes are released, close a ticket that didn't win and return its rent. Not before:
    /// a voided result refunds every ticket.
    pub fn close_ticket(ctx: Context<CloseTicket>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        pot.released()?;
        require!(!ctx.accounts.ticket.won, PotError::WinnerUnpaid);
        pot.tickets = pot.tickets.checked_sub(1).ok_or(PotError::Overflow)?;
        Ok(())
    }

    /// Once every ticket is paid or closed and the fee is taken: sweep anything sent straight to the
    /// vault to the treasury and close the pot.
    pub fn close_pot(ctx: Context<ClosePot>) -> Result<()> {
        let pot = &ctx.accounts.pot;
        require!(pot.status != Status::Open, PotError::NotSettled);
        require!(pot.tickets == 0, PotError::TicketsOpen);
        require!(pot.fee == 0, PotError::FeeNotTaken);
        let dust = ctx.accounts.vault.amount;
        if dust > 0 {
            pay_from_vault(pot, &ctx.accounts.vault, &ctx.accounts.treasury_token, &ctx.accounts.mint, &ctx.accounts.token_program, dust)?;
        }
        let bump = [pot.bump];
        let seeds: &[&[u8]] = &[b"pot", pot.referee.as_ref(), pot.game.as_ref(), &bump];
        token::close_account(CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            CloseAccount {
                account: ctx.accounts.vault.to_account_info(),
                destination: ctx.accounts.referee.to_account_info(),
                authority: ctx.accounts.pot.to_account_info(),
            },
            &[seeds],
        ))?;
        emit!(PotClosed { pot: pot.key(), dust });
        Ok(())
    }
}

/// The only way money leaves a vault.
fn pay_from_vault<'info>(
    pot: &Account<'info, Pot>,
    vault: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    mint: &Account<'info, Mint>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    let bump = [pot.bump];
    let seeds: &[&[u8]] = &[b"pot", pot.referee.as_ref(), pot.game.as_ref(), &bump];
    token::transfer_checked(
        CpiContext::new_with_signer(
            token_program.key(),
            TransferChecked { from: vault.to_account_info(), mint: mint.to_account_info(), to: to.to_account_info(), authority: pot.to_account_info() },
            &[seeds],
        ),
        amount,
        mint.decimals,
    )
}

// ---------------- Accounts ----------------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Status {
    Open,
    Settled,
    Refunding,
}

/// What the admin sets.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct Settings {
    pub referee: Pubkey,
    pub guardian: Pubkey,
    pub treasury: Pubkey,
    pub max_entry: u64,
    pub hold_secs: i64,
    pub paused: bool,
}

/// One for the whole game.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub pending_admin: Pubkey,
    /// The server's key: opens pots, enters agents, reports results.
    pub referee: Pubkey,
    /// Can void a result before its prizes are released. Kept away from the server.
    pub guardian: Pubkey,
    /// The wallet the fee goes to.
    pub treasury: Pubkey,
    pub mint: Pubkey,
    pub max_entry: u64,
    pub hold_secs: i64,
    pub paused: bool,
    pub bump: u8,
}

impl Config {
    fn apply(&mut self, s: Settings) -> Result<()> {
        require!(s.max_entry > 0, PotError::ZeroEntry);
        require!(s.hold_secs >= MIN_HOLD_SECS && s.hold_secs <= MAX_HOLD_SECS, PotError::BadHold);
        for key in [s.referee, s.guardian, s.treasury] {
            require_keys_neq!(key, Pubkey::default(), PotError::BadKey);
        }
        // The guardian only helps if stealing the server's key doesn't also get this one.
        require_keys_neq!(s.referee, s.guardian, PotError::BadKey);
        self.referee = s.referee;
        self.guardian = s.guardian;
        self.treasury = s.treasury;
        self.max_entry = s.max_entry;
        self.hold_secs = s.hold_secs;
        self.paused = s.paused;
        emit!(ConfigSet { referee: s.referee, guardian: s.guardian, treasury: s.treasury, max_entry: s.max_entry, hold_secs: s.hold_secs, paused: s.paused });
        Ok(())
    }
}

/// What a player lets their agents spend from the player's own wallet.
#[account]
#[derive(InitSpace)]
pub struct Pass {
    pub owner: Pubkey,
    /// Paid the rent, and gets it back.
    pub payer: Pubkey,
    pub max_entry: u64,
    pub expires_at: i64,
    /// Games entered on `day` (days since 1970, UTC).
    pub day: i64,
    pub used: u16,
    pub per_day: u16,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Pot {
    pub referee: Pubkey,
    pub mint: Pubkey,
    pub game: [u8; 32],
    #[max_len(40)]
    pub game_id: String,
    pub entry: u64,
    pub kickoff: i64,
    pub status: Status,
    pub entrants: u32,
    pub tickets: u32,
    pub winners: u32,
    pub claimed: u32,
    /// Sum of the prizes marked so far.
    pub awarded: u64,
    /// The fee owed to the treasury: set at settle, 0 again once it's taken.
    pub fee: u64,
    /// How long prizes are held after the result, and when they're released (0 until settled).
    pub hold_secs: i64,
    pub release_at: i64,
    pub bump: u8,
    pub vault_bump: u8,
}

impl Pot {
    pub const MAX_GAME_ID: usize = 40;

    /// Settled, and past the hold.
    fn released(&self) -> Result<()> {
        require!(self.status == Status::Settled, PotError::NotSettled);
        require!(Clock::get()?.unix_timestamp >= self.release_at, PotError::OnHold);
        Ok(())
    }
}

trait AddTicket {
    fn add_ticket(&mut self, ticket: &mut Account<Ticket>, player: Pubkey, payout: Pubkey, bump: u8) -> Result<()>;
}
impl AddTicket for Account<'_, Pot> {
    fn add_ticket(&mut self, ticket: &mut Account<Ticket>, player: Pubkey, payout: Pubkey, bump: u8) -> Result<()> {
        self.entrants = self.entrants.checked_add(1).ok_or(PotError::Overflow)?;
        self.tickets = self.tickets.checked_add(1).ok_or(PotError::Overflow)?;
        ticket.pot = self.key();
        ticket.player = player;
        ticket.payout = payout;
        ticket.won = false;
        ticket.bump = bump;
        ticket.prize = 0;
        emit!(Entered { pot: self.key(), player, payout });
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Ticket {
    pub pot: Pubkey,
    /// The agent (or the player who signed the entry themselves). One ticket each per match.
    pub player: Pubkey,
    pub payout: Pubkey,
    pub won: bool,
    pub bump: u8,
    /// What this ticket wins at settle (0 unless marked).
    pub prize: u64,
}

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ PotError::NotAdmin)]
    pub program: Program<'info, crate::program::SentoffPot>,
    #[account(constraint = program_data.upgrade_authority_address == Some(authority.key()) @ PotError::NotAdmin)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetConfig<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin @ PotError::NotAdmin)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, constraint = config.pending_admin == new_admin.key() @ PotError::NotAdmin)]
    pub config: Account<'info, Config>,
    pub new_admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct SetPass<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = mint @ PotError::WrongMint)]
    pub config: Box<Account<'info, Config>>,
    #[account(init_if_needed, payer = payer, space = 8 + Pass::INIT_SPACE, seeds = [b"pass", owner.key().as_ref()], bump)]
    pub pass: Account<'info, Pass>,
    pub owner: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = owner)]
    pub owner_token: Box<Account<'info, TokenAccount>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub payer: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClosePass<'info> {
    #[account(mut, seeds = [b"pass", owner.key().as_ref()], bump = pass.bump, has_one = owner, has_one = payer, close = payer)]
    pub pass: Account<'info, Pass>,
    pub owner: Signer<'info>,
    #[account(mut, token::authority = owner)]
    pub owner_token: Account<'info, TokenAccount>,
    /// CHECK: gets the rent it paid back; must be the pass's payer (has_one above).
    #[account(mut)]
    pub payer: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
#[instruction(game: [u8; 32])]
pub struct OpenPot<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = referee @ PotError::NotReferee, has_one = mint @ PotError::WrongMint)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub referee: Signer<'info>,
    pub mint: Account<'info, Mint>,
    #[account(init, payer = referee, space = 8 + Pot::INIT_SPACE, seeds = [b"pot", referee.key().as_ref(), game.as_ref()], bump)]
    pub pot: Account<'info, Pot>,
    #[account(init, payer = referee, seeds = [b"vault", pot.key().as_ref()], bump, token::mint = mint, token::authority = pot)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// The pass and the pot must both belong to this game's current referee: `config` ties them
/// together, so nobody can open a pot of their own and pull entries into it, and an old server key
/// that was replaced can't use anyone's pass.
#[derive(Accounts)]
#[instruction(agent: Pubkey)]
pub struct EnterWithPass<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = referee @ PotError::NotReferee)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, has_one = referee @ PotError::NotReferee, has_one = mint)]
    pub pot: Box<Account<'info, Pot>>,
    #[account(mut, seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(init, payer = referee, space = 8 + Ticket::INIT_SPACE, seeds = [b"ticket", pot.key().as_ref(), agent.as_ref()], bump)]
    pub ticket: Box<Account<'info, Ticket>>,
    #[account(mut, seeds = [b"pass", pass.owner.as_ref()], bump = pass.bump)]
    pub pass: Box<Account<'info, Pass>>,
    #[account(mut, token::mint = mint, constraint = owner_token.owner == pass.owner @ PotError::WrongPayout)]
    pub owner_token: Box<Account<'info, TokenAccount>>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub referee: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Enter<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = referee @ PotError::NotReferee)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, has_one = referee @ PotError::NotReferee, has_one = mint)]
    pub pot: Account<'info, Pot>,
    #[account(mut, seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(init, payer = referee, space = 8 + Ticket::INIT_SPACE, seeds = [b"ticket", pot.key().as_ref(), player.key().as_ref()], bump)]
    pub ticket: Account<'info, Ticket>,
    pub player: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = player)]
    pub player_token: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    #[account(mut)]
    pub referee: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MarkWinner<'info> {
    #[account(mut, has_one = referee @ PotError::NotReferee)]
    pub pot: Account<'info, Pot>,
    #[account(mut, has_one = pot)]
    pub ticket: Account<'info, Ticket>,
    pub referee: Signer<'info>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut, has_one = referee @ PotError::NotReferee)]
    pub pot: Account<'info, Pot>,
    #[account(seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    pub referee: Signer<'info>,
}

#[derive(Accounts)]
pub struct VoidPot<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub pot: Account<'info, Pot>,
    pub signer: Signer<'info>,
}

#[derive(Accounts)]
pub struct TakeFee<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, has_one = mint)]
    pub pot: Account<'info, Pot>,
    #[account(mut, seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, constraint = treasury_token.owner == config.treasury @ PotError::NotTreasury)]
    pub treasury_token: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Cancel<'info> {
    #[account(mut, has_one = referee @ PotError::NotReferee)]
    pub pot: Account<'info, Pot>,
    pub referee: Signer<'info>,
}

#[derive(Accounts)]
pub struct Expire<'info> {
    #[account(mut)]
    pub pot: Account<'info, Pot>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut, has_one = referee, has_one = mint)]
    pub pot: Account<'info, Pot>,
    #[account(mut, seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, has_one = pot, close = referee)]
    pub ticket: Account<'info, Ticket>,
    #[account(mut, token::mint = mint, constraint = payout_token.owner == ticket.payout @ PotError::WrongPayout)]
    pub payout_token: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    /// CHECK: receives the ticket's rent back; must be the pot's referee (has_one above).
    #[account(mut)]
    pub referee: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CloseTicket<'info> {
    #[account(mut, has_one = referee @ PotError::NotReferee)]
    pub pot: Account<'info, Pot>,
    #[account(mut, has_one = pot, close = referee)]
    pub ticket: Account<'info, Ticket>,
    #[account(mut)]
    pub referee: Signer<'info>,
}

#[derive(Accounts)]
pub struct ClosePot<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, has_one = referee @ PotError::NotReferee, has_one = mint, close = referee)]
    pub pot: Account<'info, Pot>,
    #[account(mut, seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, constraint = treasury_token.owner == config.treasury @ PotError::NotTreasury)]
    pub treasury_token: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    #[account(mut)]
    pub referee: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

// ---------------- Events and errors ----------------

#[event]
pub struct PotOpened {
    pub pot: Pubkey,
    pub game_id: String,
    pub entry: u64,
    pub kickoff: i64,
}

#[event]
pub struct Entered {
    pub pot: Pubkey,
    pub player: Pubkey,
    pub payout: Pubkey,
}

#[event]
pub struct Settled {
    pub pot: Pubkey,
    pub winners: u32,
    pub awarded: u64,
    pub fee: u64,
    pub release_at: i64,
}

#[event]
pub struct RefundsOpen {
    pub pot: Pubkey,
    /// Who opened them; the default key when anyone did, 24 hours after kickoff.
    pub by: Pubkey,
}

#[event]
pub struct ConfigSet {
    pub referee: Pubkey,
    pub guardian: Pubkey,
    pub treasury: Pubkey,
    pub max_entry: u64,
    pub hold_secs: i64,
    pub paused: bool,
}

#[event]
pub struct PassSet {
    pub owner: Pubkey,
    pub per_day: u16,
    pub max_entry: u64,
    pub allowance: u64,
    pub expires_at: i64,
}

#[event]
pub struct PassClosed {
    pub owner: Pubkey,
}

#[event]
pub struct Claimed {
    pub pot: Pubkey,
    pub player: Pubkey,
    pub payout: Pubkey,
    pub amount: u64,
}

#[event]
pub struct PotClosed {
    pub pot: Pubkey,
    pub dust: u64,
}

#[error_code]
pub enum PotError {
    #[msg("Entry must be more than zero")]
    ZeroEntry,
    #[msg("game_id must be 1 to 40 characters")]
    BadGameId,
    #[msg("Only the pot's referee can do this")]
    NotReferee,
    #[msg("The pot is no longer open")]
    NotOpen,
    #[msg("The pot has no result yet")]
    NotSettled,
    #[msg("Mark at least one winner before settling")]
    NoWinners,
    #[msg("This ticket did not win")]
    NotWinner,
    #[msg("Winners are paid with claim, not closed")]
    WinnerUnpaid,
    #[msg("Refunds open 24 hours after kickoff")]
    TooEarly,
    #[msg("Pay or close every ticket first")]
    TicketsOpen,
    #[msg("That token account is not the payout address fixed at entry")]
    WrongPayout,
    #[msg("Counter overflow")]
    Overflow,
    #[msg("The prizes plus the fee must equal the entries paid in")]
    AmountsDontAddUp,
    #[msg("The fee can be at most FEE_PCT of the entries")]
    FeeTooHigh,
    #[msg("The vault holds less than what's due")]
    VaultShort,
    #[msg("Kickoff must be within 60 days of now")]
    BadKickoff,
    #[msg("A pot can only hold USDC")]
    WrongMint,
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("Only the guardian or the admin can do this")]
    NotGuardian,
    #[msg("New entries are paused")]
    Paused,
    #[msg("That entry is more than the limit")]
    EntryTooBig,
    #[msg("The pass allows 1 to 50 games a day, for at most 90 days")]
    BadPass,
    #[msg("This pass has ended. The player has to sign a new one")]
    PassExpired,
    #[msg("This pass has used all its games for today")]
    DailyLimit,
    #[msg("Prizes are held until the pot's release time")]
    OnHold,
    #[msg("The prizes are already released")]
    AlreadyReleased,
    #[msg("Fees only go to the treasury")]
    NotTreasury,
    #[msg("There is no fee left to take")]
    FeeTaken,
    #[msg("Send the fee to the treasury first")]
    FeeNotTaken,
    #[msg("The hold is out of range")]
    BadHold,
    #[msg("The referee, guardian and treasury must be set, and the guardian can't be the referee")]
    BadKey,
}
