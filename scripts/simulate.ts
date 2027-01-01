/**
 * Plays basic strategy through the real game engine and compares the result with the
 * published house edge.   node scripts/simulate.ts [millions of rounds] [seed] [--fresh]
 *
 * By default the shoe is dealt to the cut card, as in the game. --fresh shuffles before
 * every round, which is the assumption behind published figures. The cut card alone costs
 * a basic-strategy player about 0.02 points, so the two differ slightly.
 */
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Draw, Shoe } from '../src/engine/shoe.ts';
import { Round } from '../src/engine/round.ts';

// casinogamessimulator.com/blackjack/strategy/6-deck-dealer-stands-soft-17/ (total-dependent
// chart, 6 decks, S17, double after split, late surrender, no resplitting aces).
const PUBLISHED = 0.334;

interface Tally { rounds: number; sum: number; sumSq: number; wagered: number; }

function play(rounds: number, seed: number, fresh: boolean): Tally {
  const t: Tally = { rounds, sum: 0, sumSq: 0, wagered: 0 };
  let n = 0;
  let shoe = new Shoe(seed * 0x100000000);
  for (let i = 0; i < rounds; i++) {
    if (fresh ? i > 0 : shoe.needsShuffle) shoe = new Shoe(seed * 0x100000000 + ++n);
    const draw = new Draw(shoe, shoe.pos);
    const round = new Round({ draw, seats: [{ seat: 1, bet: 2, rate: 0 }] });
    round.run();
    shoe.pos = draw.pos;
    const net = round.net(1) / 2;
    t.sum += net;
    t.sumSq += net * net;
    for (const r of round.results) t.wagered += r.bet / 2;
  }
  return t;
}

if (isMainThread) {
  const fresh = process.argv.includes('--fresh');
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const millions = Number(args[0] ?? 200);
  const seed = Number(args[1] ?? 20270101);
  const cores = Math.max(1, availableParallelism() - 1);
  const per = Math.ceil((millions * 1e6) / cores);
  const t0 = Date.now();
  const parts = await Promise.all(
    Array.from({ length: cores }, (_, i) =>
      new Promise<Tally>((res, rej) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { per, seed: (seed + i) % 1_000_000, fresh } });
        w.once('message', res);
        w.once('error', rej);
      }),
    ),
  );
  const s = parts.reduce((a, b) => ({
    rounds: a.rounds + b.rounds, sum: a.sum + b.sum, sumSq: a.sumSq + b.sumSq, wagered: a.wagered + b.wagered,
  }));
  const mean = s.sum / s.rounds;
  const sd = Math.sqrt(s.sumSq / s.rounds - mean * mean);
  const se = sd / Math.sqrt(s.rounds);
  const edge = -mean * 100;
  console.log(`Shoe:                ${fresh ? 'shuffled before every round' : 'dealt to the cut card (75%)'}`);
  console.log(`Rounds:              ${s.rounds.toLocaleString('en-US')} (${((Date.now() - t0) / 1000).toFixed(0)} s on ${cores} threads)`);
  console.log(`House edge:          ${edge.toFixed(4)}% of the initial bet`);
  console.log(`95% margin of error: +/- ${(1.96 * se * 100).toFixed(4)} points`);
  console.log(`Published:           ${PUBLISHED}%  (difference ${(edge - PUBLISHED).toFixed(4)} points, ${((edge - PUBLISHED) / (se * 100)).toFixed(1)} standard errors)`);
  console.log(`Std deviation:       ${sd.toFixed(4)} bets per round; average total bet ${(s.wagered / s.rounds).toFixed(4)}`);
} else {
  const { per, seed, fresh } = workerData as { per: number; seed: number; fresh: boolean };
  parentPort!.postMessage(play(per, seed, fresh));
}
