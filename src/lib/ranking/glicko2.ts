// Glicko-2 (Glickman, 2013): http://www.glicko.net/glicko/glicko2.pdf
// Pure functions, no I/O.

/**
 * Conversion factor between the familiar rating scale (1500/350) and the internal Glicko-2 scale.
 */
const Q = 173.7178; // converts between the Glicko scale (1500/350) and the internal Glicko-2 scale

/**
 * A Glicko-2 rating.
 */
export interface Glicko {
  rating: number;
  rd: number; // rating deviation (uncertainty)
  vol: number; // volatility
}
/**
 * One result used by an update: the opponent's rating at that time and whether we won.
 */
export interface GameResult {
  opponent: Glicko;
  score: number; // 1 = win, 0 = loss
}

/**
 * Starting rating of a player nobody knows yet.
 */
export const DEFAULT_GLICKO: Glicko = { rating: 1500, rd: 350, vol: 0.06 };
/**
 * Upper bound of the uncertainty (a brand new player's value).
 */
export const MAX_RD = 350;

/**
 * Grows a player's uncertainty after a period without playing: phi' = sqrt(phi^2 + periods * vol^2).
 *
 * @param p - the player's rating
 * @param periods - number of rating periods elapsed (may be fractional)
 * @returns the rating with an increased RD (capped at MAX_RD)
 */
export function inflateRd(p: Glicko, periods: number): Glicko {
  if (periods <= 0) return p;
  const phi = p.rd / Q;
  return { ...p, rd: Math.min(MAX_RD, Math.sqrt(phi * phi + periods * p.vol * p.vol) * Q) };
}

/**
 * Glicko-2 helper g(phi): reduces the weight of results against uncertain opponents.
 */
const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
/**
 * Glicko-2 helper E(mu, muJ, phiJ): expected score against an opponent (internal scale).
 */
const expected = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/**
 * Computes a player's new rating after one rating period (here: one event).
 * All games are treated as simultaneous, against the opponents' ratings at the start of the period.
 *
 * @param player - the player's rating before the period
 * @param games - results of the period; with none, the rating is returned unchanged
 * @param tau - volatility constraint (0.3 to 1.2; lower = steadier volatility)
 * @returns the updated rating
 */
export function updateGlicko(player: Glicko, games: GameResult[], tau = 0.5): Glicko {
  if (games.length === 0) return player;
  const mu = (player.rating - 1500) / Q;
  const phi = player.rd / Q;
  const sigma = player.vol;

  let vInv = 0;
  let deltaSum = 0;
  for (const { opponent, score } of games) {
    const muJ = (opponent.rating - 1500) / Q;
    const phiJ = opponent.rd / Q;
    const gj = g(phiJ);
    const e = expected(mu, muJ, phiJ);
    vInv += gj * gj * e * (1 - e);
    deltaSum += gj * (score - e);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  // New volatility (Illinois algorithm)
  const a = Math.log(sigma * sigma);
  /**
   * Function whose root gives the new volatility (step 5 of the algorithm, solved with the Illinois method).
   */
  const f = (x: number) => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0 && k < 100) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else { fA /= 2; }
    B = C;
    fB = fC;
  }
  const newSigma = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * deltaSum;

  return { rating: newMu * Q + 1500, rd: Math.min(MAX_RD, newPhi * Q), vol: newSigma };
}
