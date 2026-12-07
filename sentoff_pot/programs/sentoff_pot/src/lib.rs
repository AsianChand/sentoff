//! Sent Off pot: one escrow per match.
//!
//! Entries go into a vault the program owns. The referee (the game server) decides who
//! survived, but the program limits what it can do with the money:
//! - it can only pay players who entered, to the payout address each fixed when entering;
//! - every winner gets the same share, and nobody is paid twice;
//! - if a pot is still unsettled 24 hours after kickoff, anyone can switch it to refunds,
//!   and every entrant can take their entry back without the referee.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, TransferChecked};

declare_id!("CsVqP65mrM6vJ2v6ccawezvtrMFgz7N3aP85MxYWzYn2");

/// How long after kickoff an unsettled pot can be switched to refunds by anyone.
pub const REFUND_AFTER_SECS: i64 = 24 * 60 * 60;

#[program]
pub mod sentoff_pot {
    use super::*;

    /// Open the pot for one match. `game` is sha256 of `game_id` and seeds the pot address.
    pub fn open_pot(ctx: Context<OpenPot>, game: [u8; 32], game_id: String, entry: u64, kickoff: i64) -> Result<()> {
        require!(entry > 0, PotError::ZeroEntry);
        require!(!game_id.is_empty() && game_id.len() <= Pot::MAX_GAME_ID, PotError::BadGameId);
        let pot = &mut ctx.accounts.pot;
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

    /// A player pays the entry into the vault. The referee co-signs, so only entries the game
    /// knows about get in. `payout` is fixed here: winnings and refunds can only go there.
    pub fn enter(ctx: Context<Enter>, payout: Pubkey) -> Result<()> {
        require!(ctx.accounts.pot.status == Status::Open, PotError::NotOpen);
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
        let pot = &mut ctx.accounts.pot;
        pot.entrants = pot.entrants.checked_add(1).ok_or(PotError::Overflow)?;
        pot.tickets = pot.tickets.checked_add(1).ok_or(PotError::Overflow)?;
        let ticket = &mut ctx.accounts.ticket;
        ticket.pot = pot.key();
        ticket.player = ctx.accounts.player.key();
        ticket.payout = payout;
        ticket.won = false;
        ticket.bump = ctx.bumps.ticket;
        emit!(Entered { pot: pot.key(), player: ticket.player, payout });
        Ok(())
    }

    /// Mark one ticket as still standing at full time. Marking twice changes nothing.
    pub fn mark_winner(ctx: Context<MarkWinner>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        let ticket = &mut ctx.accounts.ticket;
        if !ticket.won {
            ticket.won = true;
            pot.winners = pot.winners.checked_add(1).ok_or(PotError::Overflow)?;
        }
        Ok(())
    }

    /// Lock the result: the vault splits evenly between the marked winners.
    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        require!(pot.winners > 0, PotError::NoWinners);
        pot.share = ctx.accounts.vault.amount / pot.winners as u64;
        pot.status = Status::Settled;
        emit!(Settled { pot: pot.key(), winners: pot.winners, share: pot.share });
        Ok(())
    }

    /// The referee calls the match off: every entrant can claim their entry back.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        pot.status = Status::Refunding;
        pot.share = pot.entry;
        emit!(RefundsOpen { pot: pot.key(), by_referee: true });
        Ok(())
    }

    /// Anyone can open refunds on a pot still unsettled 24 hours after kickoff.
    pub fn expire(ctx: Context<Expire>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Open, PotError::NotOpen);
        let now = Clock::get()?.unix_timestamp;
        require!(now > pot.kickoff.saturating_add(REFUND_AFTER_SECS), PotError::TooEarly);
        pot.status = Status::Refunding;
        pot.share = pot.entry;
        emit!(RefundsOpen { pot: pot.key(), by_referee: false });
        Ok(())
    }

    /// Pay a winner's share (or an entrant's refund) to the payout address fixed at entry.
    /// Anyone can send it; the money only goes one way. The ticket closes, so it pays once.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        match ctx.accounts.pot.status {
            Status::Settled => require!(ctx.accounts.ticket.won, PotError::NotWinner),
            Status::Refunding => {}
            Status::Open => return err!(PotError::NotSettled),
        }
        let amount = ctx.accounts.pot.share.min(ctx.accounts.vault.amount);
        let referee = ctx.accounts.pot.referee;
        let game = ctx.accounts.pot.game;
        let bump = [ctx.accounts.pot.bump];
        let seeds: &[&[u8]] = &[b"pot", referee.as_ref(), game.as_ref(), &bump];
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.payout_token.to_account_info(),
                    authority: ctx.accounts.pot.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        let pot = &mut ctx.accounts.pot;
        pot.claimed = pot.claimed.checked_add(1).ok_or(PotError::Overflow)?;
        pot.tickets = pot.tickets.saturating_sub(1);
        emit!(Claimed { pot: pot.key(), player: ctx.accounts.ticket.player, payout: ctx.accounts.ticket.payout, amount });
        Ok(())
    }

    /// After the result, close a ticket that didn't win and return its rent.
    pub fn close_ticket(ctx: Context<CloseTicket>) -> Result<()> {
        let pot = &mut ctx.accounts.pot;
        require!(pot.status == Status::Settled, PotError::NotSettled);
        require!(!ctx.accounts.ticket.won, PotError::WinnerUnpaid);
        pot.tickets = pot.tickets.saturating_sub(1);
        Ok(())
    }

    /// Once every ticket is paid or closed: sweep rounding dust to the referee and close the pot.
    pub fn close_pot(ctx: Context<ClosePot>) -> Result<()> {
        require!(ctx.accounts.pot.status != Status::Open, PotError::NotSettled);
        require!(ctx.accounts.pot.tickets == 0, PotError::TicketsOpen);
        let referee = ctx.accounts.pot.referee;
        let game = ctx.accounts.pot.game;
        let bump = [ctx.accounts.pot.bump];
        let seeds: &[&[u8]] = &[b"pot", referee.as_ref(), game.as_ref(), &bump];
        let dust = ctx.accounts.vault.amount;
        if dust > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.referee_token.to_account_info(),
                        authority: ctx.accounts.pot.to_account_info(),
                    },
                    &[seeds],
                ),
                dust,
                ctx.accounts.mint.decimals,
            )?;
        }
        token::close_account(CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            CloseAccount {
                account: ctx.accounts.vault.to_account_info(),
                destination: ctx.accounts.referee.to_account_info(),
                authority: ctx.accounts.pot.to_account_info(),
            },
            &[seeds],
        ))?;
        emit!(PotClosed { pot: ctx.accounts.pot.key(), dust });
        Ok(())
    }
}

// ---------------- Accounts ----------------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Status {
    Open,
    Settled,
    Refunding,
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
    pub share: u64,
    pub bump: u8,
    pub vault_bump: u8,
}

impl Pot {
    pub const MAX_GAME_ID: usize = 40;
}

#[account]
#[derive(InitSpace)]
pub struct Ticket {
    pub pot: Pubkey,
    pub player: Pubkey,
    pub payout: Pubkey,
    pub won: bool,
    pub bump: u8,
}

#[derive(Accounts)]
#[instruction(game: [u8; 32])]
pub struct OpenPot<'info> {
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

#[derive(Accounts)]
pub struct Enter<'info> {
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
    #[account(mut, has_one = referee @ PotError::NotReferee, has_one = mint, close = referee)]
    pub pot: Account<'info, Pot>,
    #[account(mut, seeds = [b"vault", pot.key().as_ref()], bump = pot.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = referee)]
    pub referee_token: Account<'info, TokenAccount>,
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
    pub share: u64,
}

#[event]
pub struct RefundsOpen {
    pub pot: Pubkey,
    pub by_referee: bool,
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
}
