import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialGameState } from '../src/game/GameState';
import {
  BlackjackEngine,
  buildShoe,
  buyChips,
  cashOutChips,
  configureBlackjackRules,
  cryptoRandomHex,
  cryptoRandomInt,
  DEFAULT_BLACKJACK_RULES,
  ensureCasinoState,
  EUROPEAN_WHEEL_ORDER,
  evaluateBlackjackHand,
  evaluateRouletteBet,
  getRouletteColor,
  isRoundSettled,
  RouletteEngine,
  settleRoundAtomically,
  type Card,
} from '../src/systems/casino/CasinoEngine';
import type { GameState } from '../src/types/game';

describe('Fictional Casino Engine (RNG, Chip Exchange, Blackjack & European Roulette)', () => {
  let state: GameState;

  beforeEach(() => {
    state = createInitialGameState();
    state.cash = 5000;
  });

  describe('1. Cryptographic RNG & Chip Exchange', () => {
    it('generates bounded integers and hex strings via crypto.getRandomValues', () => {
      const spy = vi.spyOn(Math, 'random');
      for (let i = 0; i < 100; i += 1) {
        const n = cryptoRandomInt(37);
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThan(37);
      }
      expect(cryptoRandomHex(16)).toMatch(/^[0-9a-f]{32}$/);
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('buys and cashes out fictional chips 1:1 with validation', () => {
      expect(buyChips(state, 0).ok).toBe(false);
      expect(buyChips(state, -50).ok).toBe(false);
      expect(buyChips(state, 6000).ok).toBe(false);

      const bought = buyChips(state, 1000);
      expect(bought.ok).toBe(true);
      expect(bought.chips).toBe(1000);
      expect(state.cash).toBe(4000);

      expect(cashOutChips(state, 1500).ok).toBe(false);
      const cashed = cashOutChips(state, 250);
      expect(cashed.ok).toBe(true);
      expect(cashed.chips).toBe(750);
      expect(state.cash).toBe(4250);

      const casino = ensureCasinoState(state);
      expect(casino.transactions.length).toBe(2);
      expect(casino.transactions[0].type).toBe('CHIP_CASHOUT');
      expect(casino.transactions[1].type).toBe('CHIP_BUY');
    });
  });

  describe('2. Blackjack Engine & Hand Evaluation', () => {
    it('builds a 6-deck shoe (312 cards) and evaluates soft/hard/natural hands', () => {
      const shoe = buildShoe(DEFAULT_BLACKJACK_RULES.deckCount);
      expect(shoe.length).toBe(312);

      const natural = evaluateBlackjackHand(
        [
          { suit: 'spades', rank: 'A' },
          { suit: 'hearts', rank: 'K' },
        ],
        false,
      );
      expect(natural.total).toBe(21);
      expect(natural.isNaturalBlackjack).toBe(true);
      expect(natural.isSoft).toBe(true);

      // Split 21 is NOT a natural blackjack
      const split21 = evaluateBlackjackHand(
        [
          { suit: 'spades', rank: 'A' },
          { suit: 'hearts', rank: 'K' },
        ],
        true,
      );
      expect(split21.total).toBe(21);
      expect(split21.isNaturalBlackjack).toBe(false);

      // Soft ace converts to 1 when over 21
      const converted = evaluateBlackjackHand([
        { suit: 'spades', rank: 'A' },
        { suit: 'hearts', rank: '9' },
        { suit: 'clubs', rank: '5' },
      ]);
      expect(converted.total).toBe(15);
      expect(converted.isSoft).toBe(false);
      expect(converted.isBust).toBe(false);
    });

    it('pays 3:2 on natural Blackjack and prevents double-settlement', () => {
      buyChips(state, 1000);
      const casino = ensureCasinoState(state);

      // Stack the top of the shoe (drawn with .pop() in order: p1, d1, p2, d2)
      const riggedTail: Card[] = [
        { suit: 'clubs', rank: '9' }, // d2
        { suit: 'hearts', rank: 'K' }, // p2
        { suit: 'diamonds', rank: '7' }, // d1
        { suit: 'spades', rank: 'A' }, // p1
      ];
      casino.blackjackShoe.push(...riggedTail);

      const res = BlackjackEngine.startRound(state, 100);
      expect(res.ok).toBe(true);
      expect(res.round!.phase).toBe('SETTLED');
      expect(res.round!.hands[0].outcome).toBe('BLACKJACK');
      expect(res.round!.totalPayout).toBe(250); // 100 stake + 150 (3:2)
      expect(casino.chips).toBe(1150);
      expect(isRoundSettled(state, res.round!.roundId)).toBe(true);

      // Attempting to settle the same roundId again must fail and pay 0
      const dup = settleRoundAtomically(state, res.round!.roundId, 250, 'Dup');
      expect(dup.ok).toBe(false);
      expect(dup.payout).toBe(0);
      expect(casino.chips).toBe(1150);
    });

    it('supports hit, stand, double down, split, and dealer soft-17 standing', () => {
      buyChips(state, 1000);
      const casino = ensureCasinoState(state);
      configureBlackjackRules(state, { dealerStandsOnSoft17: true });

      // Rig deal: Player gets 8 + 8, Dealer gets 6 + A (soft 17, stands)
      // On split: hand1 gets 10 (18), hand2 gets 9 (17)
      casino.blackjackShoe.push(
        { suit: 'spades', rank: '9' }, // hand2 draw
        { suit: 'clubs', rank: '10' }, // hand1 draw
        { suit: 'hearts', rank: 'A' }, // d2
        { suit: 'diamonds', rank: '8' }, // p2
        { suit: 'spades', rank: '6' }, // d1
        { suit: 'clubs', rank: '8' }, // p1
      );

      const start = BlackjackEngine.startRound(state, 100);
      expect(start.ok).toBe(true);
      expect(start.round!.phase).toBe('PLAYER_TURN');
      expect(BlackjackEngine.canSplit(state)).toBe(true);
      expect(BlackjackEngine.canDoubleDown(state)).toBe(true);

      const splitRes = BlackjackEngine.split(state);
      expect(splitRes.ok).toBe(true);
      expect(splitRes.round!.hands.length).toBe(2);
      expect(casino.chips).toBe(800);

      // Stand on hand 1 (total 18) -> moves to hand 2 (total 17)
      BlackjackEngine.stand(state);
      expect(splitRes.round!.activeHandIndex).toBe(1);

      // Stand on hand 2 (total 17) -> dealer has soft 17 and stands
      const finalRes = BlackjackEngine.stand(state);
      expect(finalRes.round!.phase).toBe('SETTLED');
      // Hand 1 (18 vs 17) = WIN (200), Hand 2 (17 vs 17) = PUSH (100) => 300 payout
      expect(finalRes.round!.totalPayout).toBe(300);
      expect(casino.chips).toBe(1100);
    });

    it('handles double down and bust properly', () => {
      buyChips(state, 500);
      const casino = ensureCasinoState(state);
      // Player: 10 + 6 = 16, double draws 10 => 26 (BUST)
      casino.blackjackShoe.push(
        { suit: 'spades', rank: '10' }, // double draw
        { suit: 'hearts', rank: '7' }, // d2
        { suit: 'diamonds', rank: '6' }, // p2
        { suit: 'clubs', rank: '10' }, // d1
        { suit: 'spades', rank: '10' }, // p1
      );

      const start = BlackjackEngine.startRound(state, 50);
      expect(start.ok).toBe(true);
      const dbl = BlackjackEngine.doubleDown(state);
      expect(dbl.ok).toBe(true);
      expect(dbl.round!.phase).toBe('SETTLED');
      expect(dbl.round!.hands[0].isDoubled).toBe(true);
      expect(dbl.round!.hands[0].outcome).toBe('BUST');
      expect(dbl.round!.totalPayout).toBe(0);
      expect(casino.chips).toBe(400);
    });
  });

  describe('3. European Single-Zero Roulette Engine', () => {
    it('defines a valid 37-pocket European wheel (0..36)', () => {
      expect(EUROPEAN_WHEEL_ORDER.length).toBe(37);
      const unique = new Set(EUROPEAN_WHEEL_ORDER);
      expect(unique.size).toBe(37);
      expect(getRouletteColor(0)).toBe('green');
      expect(getRouletteColor(1)).toBe('red');
      expect(getRouletteColor(2)).toBe('black');
    });

    it('calculates exact payouts for straight, dozen, column, and even-money bets', () => {
      // Straight 35:1 => 10 * 36 = 360
      expect(evaluateRouletteBet({ type: 'straight', value: 17, amount: 10 }, 17).payout).toBe(360);
      expect(evaluateRouletteBet({ type: 'straight', value: 17, amount: 10 }, 18).payout).toBe(0);

      // Dozens 2:1 => 10 * 3 = 30
      expect(evaluateRouletteBet({ type: 'dozen', value: 1, amount: 10 }, 12).payout).toBe(30);
      expect(evaluateRouletteBet({ type: 'dozen', value: 2, amount: 10 }, 13).payout).toBe(30);
      expect(evaluateRouletteBet({ type: 'dozen', value: 3, amount: 10 }, 36).payout).toBe(30);

      // Columns 2:1 => 10 * 3 = 30
      expect(evaluateRouletteBet({ type: 'column', value: 1, amount: 10 }, 4).payout).toBe(30);
      expect(evaluateRouletteBet({ type: 'column', value: 2, amount: 10 }, 5).payout).toBe(30);
      expect(evaluateRouletteBet({ type: 'column', value: 3, amount: 10 }, 6).payout).toBe(30);

      // Even-money 1:1 => 10 * 2 = 20
      expect(evaluateRouletteBet({ type: 'red', amount: 10 }, 1).payout).toBe(20);
      expect(evaluateRouletteBet({ type: 'black', amount: 10 }, 2).payout).toBe(20);
      expect(evaluateRouletteBet({ type: 'even', amount: 10 }, 2).payout).toBe(20);
      expect(evaluateRouletteBet({ type: 'odd', amount: 10 }, 1).payout).toBe(20);
      expect(evaluateRouletteBet({ type: 'low', amount: 10 }, 18).payout).toBe(20);
      expect(evaluateRouletteBet({ type: 'high', amount: 10 }, 19).payout).toBe(20);

      // Zero loses all outside bets
      expect(evaluateRouletteBet({ type: 'red', amount: 10 }, 0).payout).toBe(0);
      expect(evaluateRouletteBet({ type: 'even', amount: 10 }, 0).payout).toBe(0);
      expect(evaluateRouletteBet({ type: 'dozen', value: 1, amount: 10 }, 0).payout).toBe(0);
    });

    it('validates bets, spins atomically, and records history without double-payout', () => {
      buyChips(state, 500);
      const casino = ensureCasinoState(state);

      expect(RouletteEngine.spin(state, []).ok).toBe(false);
      expect(
        RouletteEngine.spin(state, [{ type: 'straight', value: 37, amount: 10 }]).ok,
      ).toBe(false);
      expect(
        RouletteEngine.spin(state, [{ type: 'red', amount: 600 }]).ok,
      ).toBe(false);

      const spin = RouletteEngine.spin(state, [
        { type: 'red', amount: 50 },
        { type: 'black', amount: 50 },
      ]);
      expect(spin.ok).toBe(true);
      expect(spin.winningNumber).toBeGreaterThanOrEqual(0);
      expect(spin.winningNumber).toBeLessThanOrEqual(36);
      expect(spin.totalWager).toBe(100);
      expect(casino.recentRouletteNumbers[0]).toBe(spin.winningNumber);
      expect(casino.stats.rouletteRounds).toBe(1);
      expect(isRoundSettled(state, spin.roundId!)).toBe(true);

      // Cannot settle the same roulette roundId twice
      const dup = settleRoundAtomically(state, spin.roundId!, 100, 'Dup');
      expect(dup.ok).toBe(false);
    });
  });
});
