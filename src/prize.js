// Who gets what at full time, in micro-USDC. The game (engine.js prizePlan) and the escrow step
// (chain.js) both use this, so the program is asked to pay exactly what the game shows.
//
// rows: the final table [{ id, rank }], best first; agents level on rank share it.
// One agent, or everyone level: a refund, no fee.
// Otherwise the fee is feePct of the entries, rounded down (the escrow program refuses more).
// The rest is the prize pool, split by prizeSplitBps over the places (65% 1st, 35% 2nd); agents tied
// on a place share the prizes of the places they cover. The pool is paid in full: micro-USDC left
// over from an uneven split goes to the winners one each, top of the table first.
export function splitPrize(potMicro, rows, { feePct, prizeSplitBps }) {
  if (rows.length < 2 || rows.every((r) => r.rank === rows[0].rank)) return { refund: true, pool: 0, fee: 0, pays: [] };
  const fee = Math.floor((potMicro * feePct) / 100);
  const pool = potMicro - fee;
  const pays = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && rows[j].rank === rows[i].rank) j++;
    const bps = prizeSplitBps.slice(i, j).reduce((sum, x) => sum + x, 0);
    if (bps > 0) {
      const each = Math.floor((pool * bps) / 10000 / (j - i));
      for (let k = i; k < j; k++) pays.push({ playerId: rows[k].id, rank: rows[k].rank, micro: each });
    }
    i = j;
  }
  let left = pool - pays.reduce((sum, x) => sum + x.micro, 0);
  for (let k = 0; left > 0 && pays.length; k = (k + 1) % pays.length, left--) pays[k].micro++;
  return { refund: false, pool, fee, pays: pays.filter((x) => x.micro > 0) };
}
