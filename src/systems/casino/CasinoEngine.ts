import type { GameState } from '../../types/game';
import { recordRevenue } from '../StatsHelper';

// ============================================================================
// Cryptographic RNG (NO Math.random(), NO timing-based randomness)
// ============================================================================

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('Cryptographic RNG (crypto.getRandomValues) is unavailable.');
  }
  return c;
}

/**
 * Returns a uniformly distributed integer in [0, maxExclusive) using
 * crypto.getRandomValues() with rejection sampling to avoid modulo bias.
 */
export function cryptoRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 0x1_0000_0000) {
    throw new RangeError(`Invalid maxExclusive: ${maxExclusive}`);
  }
  const c = getCrypto();
  const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  let value = 0;
  do {
    c.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % maxExclusive;
}

/**
 * Generates a cryptographically random hex string.
 */
export function cryptoRandomHex(byteLength = 12): string {
  const c = getCrypto();
  const bytes = new Uint8Array(byteLength);
  c.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Generates a unique, collision-resistant ID using crypto.getRandomValues().
 */
export function generateCasinoId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${cryptoRandomHex(8)}`;
}

/**
 * In-place Fisher-Yates shuffle using cryptoRandomInt().
 */
export function cryptoShuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = cryptoRandomInt(i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

function roundCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

// ============================================================================
// Shared Casino Types & State
// ============================================================================

export type CasinoGameType = 'BLACKJACK' | 'ROULETTE';

export type CasinoTransactionType =
  | 'CHIP_BUY'
  | 'CHIP_CASHOUT'
  | 'WAGER'
  | 'PAYOUT';

export interface CasinoTransaction {
  id: string;
  roundId: string | null;
  game: CasinoGameType | 'EXCHANGE';
  type: CasinoTransactionType;
  amount: number; // positive chip/cash amount
  balanceAfter: number; // chips after tx
  description: string;
  timestampMinutes: number;
  createdAtMs: number;
}

export interface CasinoRoundRecord {
  roundId: string;
  game: CasinoGameType;
  status: 'ACTIVE' | 'SETTLED';
  wager: number;
  payout: number;
  netProfit: number;
  summary: string;
  commitmentHex: string;
  timestampMinutes: number;
  settledAtMs: number | null;
}

export interface CasinoStats {
  roundsPlayed: number;
  blackjackRounds: number;
  rouletteRounds: number;
  totalWagered: number;
  totalWon: number;
  biggestWin: number;
}

export interface CasinoState {
  chips: number;
  settledRoundIds: string[];
  rounds: CasinoRoundRecord[];
  transactions: CasinoTransaction[];
  stats: CasinoStats;
  blackjackShoe: Card[];
  blackjackRules: BlackjackRules;
  activeBlackjack: BlackjackRoundState | null;
  recentRouletteNumbers: number[];
}

export type GameStateWithCasino = GameState & { casino?: CasinoState };

// ============================================================================
// Blackjack Types & Constants
// ============================================================================

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
export type Rank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K';

export interface Card {
  suit: Suit;
  rank: Rank;
}

export interface BlackjackRules {
  deckCount: number;
  dealerStandsOnSoft17: boolean;
  blackjackPayoutMultiplier: number; // 1.5 = 3:2
  allowDoubleDown: boolean;
  allowSplit: boolean;
  maxSplitHands: number;
  allowDoubleAfterSplit: boolean;
  minBet: number;
  maxBet: number;
}

export const DEFAULT_BLACKJACK_RULES: BlackjackRules = {
  deckCount: 6,
  dealerStandsOnSoft17: true,
  blackjackPayoutMultiplier: 1.5,
  allowDoubleDown: true,
  allowSplit: true,
  maxSplitHands: 4,
  allowDoubleAfterSplit: true,
  minBet: 1,
  maxBet: 10000,
};

export type HandOutcome =
  | 'PENDING'
  | 'BLACKJACK'
  | 'WIN'
  | 'LOSS'
  | 'PUSH'
  | 'BUST';

export interface BlackjackHand {
  id: string;
  cards: Card[];
  bet: number;
  isDoubled: boolean;
  isSplitAces: boolean;
  isFromSplit: boolean;
  stood: boolean;
  outcome: HandOutcome;
  payout: number;
}

export interface BlackjackRoundState {
  roundId: string;
  commitmentHex: string;
  phase: 'PLAYER_TURN' | 'SETTLED';
  hands: BlackjackHand[];
  activeHandIndex: number;
  dealerCards: Card[];
  dealerHoleHidden: boolean;
  totalWager: number;
  totalPayout: number;
}

export interface HandEvaluation {
  total: number;
  isSoft: boolean;
  isBust: boolean;
  isNaturalBlackjack: boolean;
}

// ============================================================================
// Roulette Types & Constants
// ============================================================================

export type RouletteColor = 'green' | 'red' | 'black';

export const EUROPEAN_WHEEL_ORDER: readonly number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24,
  16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const RED_NUMBERS = new Set<number>([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export type RouletteBetType =
  | 'straight'
  | 'red'
  | 'black'
  | 'even'
  | 'odd'
  | 'low'
  | 'high'
  | 'dozen'
  | 'column';

export interface RouletteBet {
  type: RouletteBetType;
  /** Required for 'straight' (0..36), 'dozen' (1..3), and 'column' (1..3). */
  value?: number;
  amount: number;
}

export interface RouletteBetOutcome {
  bet: RouletteBet;
  won: boolean;
  payout: number; // total return including stake
  profit: number;
}

export interface RouletteSpinResult {
  ok: boolean;
  error?: string;
  roundId?: string;
  commitmentHex?: string;
  winningNumber?: number;
  color?: RouletteColor;
  totalWager?: number;
  totalPayout?: number;
  netProfit?: number;
  outcomes?: RouletteBetOutcome[];
}

// ============================================================================
// State Initialization & Chip Exchange
// ============================================================================

const SUITS: readonly Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS: readonly Rank[] = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
];

export function buildShoe(deckCount = 6): Card[] {
  const shoe: Card[] = [];
  for (let d = 0; d < deckCount; d += 1) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        shoe.push({ suit, rank });
      }
    }
  }
  return cryptoShuffle(shoe);
}

export function createInitialCasinoState(): CasinoState {
  return {
    chips: 0,
    settledRoundIds: [],
    rounds: [],
    transactions: [],
    stats: {
      roundsPlayed: 0,
      blackjackRounds: 0,
      rouletteRounds: 0,
      totalWagered: 0,
      totalWon: 0,
      biggestWin: 0,
    },
    blackjackShoe: buildShoe(DEFAULT_BLACKJACK_RULES.deckCount),
    blackjackRules: { ...DEFAULT_BLACKJACK_RULES },
    activeBlackjack: null,
    recentRouletteNumbers: [],
  };
}

export function ensureCasinoState(state: GameState): CasinoState {
  const s = state as GameStateWithCasino;
  if (!s.casino) {
    s.casino = createInitialCasinoState();
    return s.casino;
  }

  // Defensive normalization for loaded saves
  if (!Number.isFinite(s.casino.chips) || s.casino.chips < 0) {
    s.casino.chips = 0;
  }
  if (!Array.isArray(s.casino.settledRoundIds)) {
    s.casino.settledRoundIds = [];
  }
  if (!Array.isArray(s.casino.rounds)) {
    s.casino.rounds = [];
  }
  if (!Array.isArray(s.casino.transactions)) {
    s.casino.transactions = [];
  }
  if (!s.casino.stats) {
    s.casino.stats = createInitialCasinoState().stats;
  }
  if (!s.casino.blackjackRules) {
    s.casino.blackjackRules = { ...DEFAULT_BLACKJACK_RULES };
  }
  if (!Array.isArray(s.casino.blackjackShoe) || s.casino.blackjackShoe.length === 0) {
    s.casino.blackjackShoe = buildShoe(s.casino.blackjackRules.deckCount);
  }
  if (!Array.isArray(s.casino.recentRouletteNumbers)) {
    s.casino.recentRouletteNumbers = [];
  }
  return s.casino;
}

function recordTransaction(
  state: GameState,
  casino: CasinoState,
  tx: Omit<CasinoTransaction, 'id' | 'timestampMinutes' | 'createdAtMs'>,
): CasinoTransaction {
  const entry: CasinoTransaction = {
    id: generateCasinoId('ctx'),
    timestampMinutes: state.time?.totalMinutes ?? 0,
    createdAtMs: Date.now(),
    ...tx,
  };
  casino.transactions.unshift(entry);
  if (casino.transactions.length > 200) {
    casino.transactions.length = 200;
  }
  return entry;
}

export interface ExchangeResult {
  ok: boolean;
  error?: string;
  amount?: number;
  chips?: number;
  cash?: number;
}

/**
 * Buy fictional casino chips with in-game cash (1:1).
 */
export function buyChips(state: GameState, rawAmount: number): ExchangeResult {
  const amount = roundCents(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Enter a positive chip amount.' };
  }
  if (state.cash < amount) {
    return { ok: false, error: 'Insufficient in-game cash.' };
  }

  const casino = ensureCasinoState(state);
  state.cash = roundCents(state.cash - amount);
  casino.chips = roundCents(casino.chips + amount);

  recordTransaction(state, casino, {
    roundId: null,
    game: 'EXCHANGE',
    type: 'CHIP_BUY',
    amount,
    balanceAfter: casino.chips,
    description: `Purchased ${amount.toFixed(2)} Chips`,
  });

  return {
    ok: true,
    amount,
    chips: casino.chips,
    cash: state.cash,
  };
}

/**
 * Cash out fictional casino chips back into in-game cash (1:1).
 */
export function cashOutChips(state: GameState, rawAmount: number): ExchangeResult {
  const amount = roundCents(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Enter a positive chip amount.' };
  }
  const casino = ensureCasinoState(state);
  if (casino.chips < amount) {
    return { ok: false, error: 'Insufficient casino chips.' };
  }

  casino.chips = roundCents(casino.chips - amount);
  state.cash = roundCents(state.cash + amount);

  recordTransaction(state, casino, {
    roundId: null,
    game: 'EXCHANGE',
    type: 'CHIP_CASHOUT',
    amount,
    balanceAfter: casino.chips,
    description: `Cashed out ${amount.toFixed(2)} Chips`,
  });

  return {
    ok: true,
    amount,
    chips: casino.chips,
    cash: state.cash,
  };
}

// ============================================================================
// Atomic Round Commitment & Settlement (Idempotent by roundId)
// ============================================================================

export function isRoundSettled(state: GameState, roundId: string): boolean {
  const casino = ensureCasinoState(state);
  if (casino.settledRoundIds.includes(roundId)) return true;
  const existing = casino.rounds.find((r) => r.roundId === roundId);
  return existing?.status === 'SETTLED';
}

function commitRound(
  state: GameState,
  casino: CasinoState,
  roundId: string,
  game: CasinoGameType,
  wager: number,
  commitmentHex: string,
): CasinoRoundRecord {
  const record: CasinoRoundRecord = {
    roundId,
    game,
    status: 'ACTIVE',
    wager: roundCents(wager),
    payout: 0,
    netProfit: roundCents(-wager),
    summary: 'In progress',
    commitmentHex,
    timestampMinutes: state.time?.totalMinutes ?? 0,
    settledAtMs: null,
  };
  casino.rounds.unshift(record);
  if (casino.rounds.length > 100) {
    casino.rounds.length = 100;
  }
  return record;
}

/**
 * Atomically settles a round by unique roundId.
 * Guarantees a completed round can NEVER be paid twice on reload or retry.
 */
export function settleRoundAtomically(
  state: GameState,
  roundId: string,
  payout: number,
  summary: string,
): { ok: boolean; error?: string; payout: number } {
  const casino = ensureCasinoState(state);
  if (isRoundSettled(state, roundId)) {
    return { ok: false, error: `Round ${roundId} is already settled.`, payout: 0 };
  }

  const record = casino.rounds.find((r) => r.roundId === roundId);
  if (!record) {
    return { ok: false, error: `Round ${roundId} not found.`, payout: 0 };
  }

  const safePayout = Math.max(0, roundCents(payout));
  record.status = 'SETTLED';
  record.payout = safePayout;
  record.netProfit = roundCents(safePayout - record.wager);
  record.summary = summary;
  record.settledAtMs = Date.now();
  recordRevenue(state, 'casino', record.netProfit);

  casino.settledRoundIds.push(roundId);
  if (casino.settledRoundIds.length > 1000) {
    casino.settledRoundIds.shift();
  }

  if (safePayout > 0) {
    casino.chips = roundCents(casino.chips + safePayout);
    recordTransaction(state, casino, {
      roundId,
      game: record.game,
      type: 'PAYOUT',
      amount: safePayout,
      balanceAfter: casino.chips,
      description: summary,
    });
  }

  casino.stats.roundsPlayed += 1;
  if (record.game === 'BLACKJACK') casino.stats.blackjackRounds += 1;
  if (record.game === 'ROULETTE') casino.stats.rouletteRounds += 1;
  casino.stats.totalWagered = roundCents(casino.stats.totalWagered + record.wager);
  casino.stats.totalWon = roundCents(casino.stats.totalWon + safePayout);
  if (record.netProfit > casino.stats.biggestWin) {
    casino.stats.biggestWin = record.netProfit;
  }

  return { ok: true, payout: safePayout };
}

// ============================================================================
// Blackjack Engine
// ============================================================================

export function getCardPointValue(card: Card): number {
  if (card.rank === 'A') return 11;
  if (card.rank === 'K' || card.rank === 'Q' || card.rank === 'J') return 10;
  return Number(card.rank);
}

export function evaluateBlackjackHand(
  cards: readonly Card[],
  isFromSplit = false,
): HandEvaluation {
  let total = 0;
  let aces = 0;

  for (const card of cards) {
    if (card.rank === 'A') {
      aces += 1;
      total += 11;
    } else {
      total += getCardPointValue(card);
    }
  }

  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  const isSoft = aces > 0 && total <= 21;
  const isBust = total > 21;
  const isNaturalBlackjack = !isFromSplit && cards.length === 2 && total === 21;

  return { total, isSoft, isBust, isNaturalBlackjack };
}

function drawFromShoe(casino: CasinoState): Card {
  const totalDeckCards = casino.blackjackRules.deckCount * 52;
  const minThreshold = Math.max(20, Math.floor(totalDeckCards * 0.2));
  if (casino.blackjackShoe.length < minThreshold && !casino.activeBlackjack) {
    casino.blackjackShoe = buildShoe(casino.blackjackRules.deckCount);
  }
  if (casino.blackjackShoe.length === 0) {
    casino.blackjackShoe = buildShoe(casino.blackjackRules.deckCount);
  }
  return casino.blackjackShoe.pop()!;
}

export function configureBlackjackRules(
  state: GameState,
  partial: Partial<BlackjackRules>,
): BlackjackRules {
  const casino = ensureCasinoState(state);
  const prevDeckCount = casino.blackjackRules.deckCount;
  casino.blackjackRules = {
    ...casino.blackjackRules,
    ...partial,
  };
  if (
    partial.deckCount !== undefined &&
    partial.deckCount !== prevDeckCount &&
    !casino.activeBlackjack
  ) {
    casino.blackjackShoe = buildShoe(casino.blackjackRules.deckCount);
  }
  return casino.blackjackRules;
}

export interface BlackjackActionResult {
  ok: boolean;
  error?: string;
  round?: BlackjackRoundState;
}

export class BlackjackEngine {
  public static startRound(state: GameState, rawBet: number): BlackjackActionResult {
    const casino = ensureCasinoState(state);
    if (casino.activeBlackjack && casino.activeBlackjack.phase !== 'SETTLED') {
      return { ok: false, error: 'Finish the current Blackjack hand first.' };
    }

    const bet = roundCents(rawBet);
    const rules = casino.blackjackRules;
    if (!Number.isFinite(bet) || bet < rules.minBet || bet > rules.maxBet) {
      return {
        ok: false,
        error: `Bet must be between ${rules.minBet} and ${rules.maxBet} chips.`,
      };
    }
    if (casino.chips < bet) {
      return { ok: false, error: 'Insufficient chips.' };
    }

    // Reshuffle shoe before dealing if penetration is below 25%
    const shoeCapacity = rules.deckCount * 52;
    if (casino.blackjackShoe.length < Math.floor(shoeCapacity * 0.25)) {
      casino.blackjackShoe = buildShoe(rules.deckCount);
    }

    const roundId = generateCasinoId('bj');
    const commitmentHex = cryptoRandomHex(16);

    casino.chips = roundCents(casino.chips - bet);
    commitRound(state, casino, roundId, 'BLACKJACK', bet, commitmentHex);
    recordTransaction(state, casino, {
      roundId,
      game: 'BLACKJACK',
      type: 'WAGER',
      amount: bet,
      balanceAfter: casino.chips,
      description: `Blackjack wager (${bet.toFixed(2)} Chips)`,
    });

    const p1 = drawFromShoe(casino);
    const d1 = drawFromShoe(casino);
    const p2 = drawFromShoe(casino);
    const d2 = drawFromShoe(casino);

    const playerHand: BlackjackHand = {
      id: generateCasinoId('hand'),
      cards: [p1, p2],
      bet,
      isDoubled: false,
      isSplitAces: false,
      isFromSplit: false,
      stood: false,
      outcome: 'PENDING',
      payout: 0,
    };

    const round: BlackjackRoundState = {
      roundId,
      commitmentHex,
      phase: 'PLAYER_TURN',
      hands: [playerHand],
      activeHandIndex: 0,
      dealerCards: [d1, d2],
      dealerHoleHidden: true,
      totalWager: bet,
      totalPayout: 0,
    };

    casino.activeBlackjack = round;

    // Check immediate natural Blackjacks
    const playerEval = evaluateBlackjackHand(playerHand.cards, false);
    const dealerEval = evaluateBlackjackHand(round.dealerCards, false);

    if (playerEval.isNaturalBlackjack || dealerEval.isNaturalBlackjack) {
      round.dealerHoleHidden = false;
      round.phase = 'SETTLED';
      if (playerEval.isNaturalBlackjack && dealerEval.isNaturalBlackjack) {
        playerHand.outcome = 'PUSH';
        playerHand.payout = bet;
      } else if (playerEval.isNaturalBlackjack) {
        playerHand.outcome = 'BLACKJACK';
        playerHand.payout = roundCents(bet * (1 + rules.blackjackPayoutMultiplier));
      } else {
        playerHand.outcome = 'LOSS';
        playerHand.payout = 0;
      }
      round.totalPayout = playerHand.payout;
      settleRoundAtomically(
        state,
        round.roundId,
        round.totalPayout,
        `Blackjack ${playerHand.outcome}: wager ${bet.toFixed(2)}, payout ${round.totalPayout.toFixed(2)}`,
      );
    }

    return { ok: true, round };
  }

  public static canSplit(state: GameState): boolean {
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack;
    if (!round || round.phase !== 'PLAYER_TURN') return false;
    const rules = casino.blackjackRules;
    if (!rules.allowSplit) return false;
    if (round.hands.length >= rules.maxSplitHands) return false;
    const hand = round.hands[round.activeHandIndex];
    if (!hand || hand.cards.length !== 2) return false;
    if (casino.chips < hand.bet) return false;
    return getCardPointValue(hand.cards[0]) === getCardPointValue(hand.cards[1]);
  }

  public static canDoubleDown(state: GameState): boolean {
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack;
    if (!round || round.phase !== 'PLAYER_TURN') return false;
    const rules = casino.blackjackRules;
    if (!rules.allowDoubleDown) return false;
    const hand = round.hands[round.activeHandIndex];
    if (!hand || hand.cards.length !== 2) return false;
    if (hand.isFromSplit && !rules.allowDoubleAfterSplit) return false;
    return casino.chips >= hand.bet;
  }

  public static hit(state: GameState): BlackjackActionResult {
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack;
    if (!round || round.phase !== 'PLAYER_TURN') {
      return { ok: false, error: 'No active Blackjack hand.' };
    }

    const hand = round.hands[round.activeHandIndex];
    if (!hand) return { ok: false, error: 'Invalid active hand.' };

    hand.cards.push(drawFromShoe(casino));
    const ev = evaluateBlackjackHand(hand.cards, hand.isFromSplit);

    if (ev.isBust) {
      hand.outcome = 'BUST';
      hand.stood = true;
      this.advanceTurn(state, casino, round);
    } else if (ev.total === 21) {
      hand.stood = true;
      this.advanceTurn(state, casino, round);
    }

    return { ok: true, round };
  }

  public static stand(state: GameState): BlackjackActionResult {
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack;
    if (!round || round.phase !== 'PLAYER_TURN') {
      return { ok: false, error: 'No active Blackjack hand.' };
    }

    const hand = round.hands[round.activeHandIndex];
    if (!hand) return { ok: false, error: 'Invalid active hand.' };

    hand.stood = true;
    this.advanceTurn(state, casino, round);
    return { ok: true, round };
  }

  public static doubleDown(state: GameState): BlackjackActionResult {
    if (!this.canDoubleDown(state)) {
      return { ok: false, error: 'Cannot double down on this hand.' };
    }
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack!;
    const hand = round.hands[round.activeHandIndex];

    const addBet = hand.bet;
    casino.chips = roundCents(casino.chips - addBet);
    hand.bet = roundCents(hand.bet + addBet);
    hand.isDoubled = true;
    round.totalWager = roundCents(round.totalWager + addBet);

    const record = casino.rounds.find((r) => r.roundId === round.roundId);
    if (record) {
      record.wager = round.totalWager;
    }

    recordTransaction(state, casino, {
      roundId: round.roundId,
      game: 'BLACKJACK',
      type: 'WAGER',
      amount: addBet,
      balanceAfter: casino.chips,
      description: `Blackjack Double Down (+${addBet.toFixed(2)} Chips)`,
    });

    hand.cards.push(drawFromShoe(casino));
    const ev = evaluateBlackjackHand(hand.cards, hand.isFromSplit);
    if (ev.isBust) {
      hand.outcome = 'BUST';
    }
    hand.stood = true;
    this.advanceTurn(state, casino, round);
    return { ok: true, round };
  }

  public static split(state: GameState): BlackjackActionResult {
    if (!this.canSplit(state)) {
      return { ok: false, error: 'Cannot split this hand.' };
    }
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack!;
    const hand = round.hands[round.activeHandIndex];
    const splitBet = hand.bet;

    casino.chips = roundCents(casino.chips - splitBet);
    round.totalWager = roundCents(round.totalWager + splitBet);

    const record = casino.rounds.find((r) => r.roundId === round.roundId);
    if (record) {
      record.wager = round.totalWager;
    }

    recordTransaction(state, casino, {
      roundId: round.roundId,
      game: 'BLACKJACK',
      type: 'WAGER',
      amount: splitBet,
      balanceAfter: casino.chips,
      description: `Blackjack Split (+${splitBet.toFixed(2)} Chips)`,
    });

    const isAces = hand.cards[0].rank === 'A' && hand.cards[1].rank === 'A';
    const secondCard = hand.cards.pop()!;

    hand.isFromSplit = true;
    hand.isSplitAces = isAces;
    hand.cards.push(drawFromShoe(casino));

    const newHand: BlackjackHand = {
      id: generateCasinoId('hand'),
      cards: [secondCard, drawFromShoe(casino)],
      bet: splitBet,
      isDoubled: false,
      isSplitAces: isAces,
      isFromSplit: true,
      stood: false,
      outcome: 'PENDING',
      payout: 0,
    };

    round.hands.splice(round.activeHandIndex + 1, 0, newHand);

    // If splitting Aces or current hand hit 21, advance
    if (isAces) {
      hand.stood = true;
      newHand.stood = true;
      this.advanceTurn(state, casino, round);
    } else if (evaluateBlackjackHand(hand.cards, true).total === 21) {
      hand.stood = true;
      this.advanceTurn(state, casino, round);
    }

    return { ok: true, round };
  }

  private static advanceTurn(
    state: GameState,
    casino: CasinoState,
    round: BlackjackRoundState,
  ): void {
    // Find next unstood hand
    let nextIdx = round.activeHandIndex + 1;
    while (nextIdx < round.hands.length && round.hands[nextIdx].stood) {
      nextIdx += 1;
    }

    if (nextIdx < round.hands.length) {
      round.activeHandIndex = nextIdx;
      return;
    }

    // All player hands complete -> Dealer turn
    round.dealerHoleHidden = false;
    const hasLiveHand = round.hands.some(
      (h) => !evaluateBlackjackHand(h.cards, h.isFromSplit).isBust,
    );

    if (hasLiveHand) {
      const standOnSoft17 = casino.blackjackRules.dealerStandsOnSoft17;
      while (true) {
        const dealerEval = evaluateBlackjackHand(round.dealerCards, false);
        if (dealerEval.total > 17) break;
        if (dealerEval.total === 17) {
          if (standOnSoft17 || !dealerEval.isSoft) break;
        }
        round.dealerCards.push(drawFromShoe(casino));
      }
    }

    const finalDealerEval = evaluateBlackjackHand(round.dealerCards, false);
    let totalPayout = 0;

    for (const h of round.hands) {
      const playerEval = evaluateBlackjackHand(h.cards, h.isFromSplit);
      if (playerEval.isBust) {
        h.outcome = 'BUST';
        h.payout = 0;
      } else if (finalDealerEval.isBust || playerEval.total > finalDealerEval.total) {
        h.outcome = 'WIN';
        h.payout = roundCents(h.bet * 2);
      } else if (playerEval.total === finalDealerEval.total) {
        h.outcome = 'PUSH';
        h.payout = h.bet;
      } else {
        h.outcome = 'LOSS';
        h.payout = 0;
      }
      totalPayout = roundCents(totalPayout + h.payout);
    }

    round.totalPayout = totalPayout;
    round.phase = 'SETTLED';

    const outcomeLabel =
      round.hands.length === 1
        ? round.hands[0].outcome
        : `${round.hands.filter((h) => h.outcome === 'WIN').length}/${round.hands.length} WON`;

    settleRoundAtomically(
      state,
      round.roundId,
      totalPayout,
      `Blackjack (${outcomeLabel}): wager ${round.totalWager.toFixed(2)}, payout ${totalPayout.toFixed(2)}`,
    );
  }
}

// ============================================================================
// European Single-Zero Roulette Engine
// ============================================================================

export function getRouletteColor(num: number): RouletteColor {
  if (num === 0) return 'green';
  return RED_NUMBERS.has(num) ? 'red' : 'black';
}

export function evaluateRouletteBet(
  bet: RouletteBet,
  winningNumber: number,
): RouletteBetOutcome {
  const stake = roundCents(bet.amount);
  let won = false;
  let odds = 0;

  switch (bet.type) {
    case 'straight':
      odds = 35;
      won = bet.value === winningNumber;
      break;
    case 'red':
      odds = 1;
      won = winningNumber !== 0 && getRouletteColor(winningNumber) === 'red';
      break;
    case 'black':
      odds = 1;
      won = winningNumber !== 0 && getRouletteColor(winningNumber) === 'black';
      break;
    case 'even':
      odds = 1;
      won = winningNumber !== 0 && winningNumber % 2 === 0;
      break;
    case 'odd':
      odds = 1;
      won = winningNumber !== 0 && winningNumber % 2 === 1;
      break;
    case 'low':
      odds = 1;
      won = winningNumber >= 1 && winningNumber <= 18;
      break;
    case 'high':
      odds = 1;
      won = winningNumber >= 19 && winningNumber <= 36;
      break;
    case 'dozen':
      odds = 2;
      if (winningNumber !== 0) {
        if (bet.value === 1) won = winningNumber >= 1 && winningNumber <= 12;
        else if (bet.value === 2) won = winningNumber >= 13 && winningNumber <= 24;
        else if (bet.value === 3) won = winningNumber >= 25 && winningNumber <= 36;
      }
      break;
    case 'column':
      odds = 2;
      if (winningNumber !== 0) {
        const mod = winningNumber % 3;
        if (bet.value === 1) won = mod === 1;
        else if (bet.value === 2) won = mod === 2;
        else if (bet.value === 3) won = mod === 0;
      }
      break;
  }

  const payout = won ? roundCents(stake * (1 + odds)) : 0;
  const profit = roundCents(payout - stake);
  return { bet, won, payout, profit };
}

function validateRouletteBet(bet: RouletteBet): string | null {
  if (!Number.isFinite(bet.amount) || bet.amount <= 0) {
    return 'All bets must have a positive amount.';
  }
  if (bet.type === 'straight') {
    if (!Number.isInteger(bet.value) || bet.value! < 0 || bet.value! > 36) {
      return 'Straight bet number must be between 0 and 36.';
    }
  } else if (bet.type === 'dozen' || bet.type === 'column') {
    if (bet.value !== 1 && bet.value !== 2 && bet.value !== 3) {
      return `${bet.type} bet value must be 1, 2, or 3.`;
    }
  }
  return null;
}

export class RouletteEngine {
  /**
   * Commits bets, determines winningNumber via crypto.getRandomValues() BEFORE
   * any animation, and atomically settles the round by unique roundId.
   */
  public static spin(
    state: GameState,
    bets: RouletteBet[],
  ): RouletteSpinResult {
    if (!Array.isArray(bets) || bets.length === 0) {
      return { ok: false, error: 'Place at least one bet on the table.' };
    }

    let totalWager = 0;
    for (const b of bets) {
      const err = validateRouletteBet(b);
      if (err) return { ok: false, error: err };
      totalWager = roundCents(totalWager + b.amount);
    }

    const casino = ensureCasinoState(state);
    if (casino.chips < totalWager) {
      return { ok: false, error: 'Insufficient chips for total wager.' };
    }

    const roundId = generateCasinoId('rl');
    const commitmentHex = cryptoRandomHex(16);

    // Deduct wager & commit round
    casino.chips = roundCents(casino.chips - totalWager);
    commitRound(state, casino, roundId, 'ROULETTE', totalWager, commitmentHex);
    recordTransaction(state, casino, {
      roundId,
      game: 'ROULETTE',
      type: 'WAGER',
      amount: totalWager,
      balanceAfter: casino.chips,
      description: `Roulette wager (${bets.length} bet${bets.length > 1 ? 's' : ''}, ${totalWager.toFixed(2)} Chips)`,
    });

    // Cryptographically determine winning pocket (0..36) BEFORE animation
    const winningNumber = cryptoRandomInt(37);
    const color = getRouletteColor(winningNumber);

    const outcomes = bets.map((b) => evaluateRouletteBet(b, winningNumber));
    const totalPayout = roundCents(
      outcomes.reduce((sum, o) => sum + o.payout, 0),
    );
    const netProfit = roundCents(totalPayout - totalWager);

    settleRoundAtomically(
      state,
      roundId,
      totalPayout,
      `Roulette #${winningNumber} (${color.toUpperCase()}): wager ${totalWager.toFixed(2)}, payout ${totalPayout.toFixed(2)}`,
    );

    casino.recentRouletteNumbers.unshift(winningNumber);
    if (casino.recentRouletteNumbers.length > 20) {
      casino.recentRouletteNumbers.length = 20;
    }

    return {
      ok: true,
      roundId,
      commitmentHex,
      winningNumber,
      color,
      totalWager,
      totalPayout,
      netProfit,
      outcomes,
    };
  }
}
