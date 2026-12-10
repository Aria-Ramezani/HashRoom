import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialGameState } from '../src/game/GameState';
import {
  buyCrypto,
  calculateBuyUsdForQty,
  calculateMaxBuyQuote,
  calculateMaxSellQuote,
  sellCrypto,
} from '../src/systems/MarketSystem';
import { saveGame, loadGame } from '../src/systems/SaveSystem';
import type { GameState } from '../src/types/game';
import {
  formatCompactUsd,
  formatExactUsd,
  formatNumber,
  formatUsd,
  setFormattingLocale,
} from '../src/utils/numberFormat';

describe('Trading Max Buy/Sell & Large Number Formatting', () => {
  let state: GameState;

  beforeEach(() => {
    setFormattingLocale('en');
    state = createInitialGameState();
  });

  it('buys with 100% of available funds including odd fractional cents without insufficient cash error', () => {
    state.cash = 1234.56789;
    const maxQuote = calculateMaxBuyQuote(state, 'PIXEL', 1);
    expect(maxQuote.usdToSpend).toBeLessThanOrEqual(state.cash);
    expect(maxQuote.usdToSpend).toBe(1234.56);

    const res = buyCrypto(state, 'PIXEL', maxQuote.usdToSpend);
    expect(res.ok).toBe(true);
    expect(state.cash).toBeGreaterThanOrEqual(0);
    expect(state.wallets.PIXEL).toBeGreaterThan(0);

    // Qty mode max buy also succeeds
    state.cash = 555.554;
    const maxQtyQuote = calculateMaxBuyQuote(state, 'BYTE', 1);
    const usdForQty = calculateBuyUsdForQty(state, 'BYTE', maxQtyQuote.coinAmount);
    expect(usdForQty.usdToSpend).toBeLessThanOrEqual(state.cash);
    const res2 = buyCrypto(state, 'BYTE', usdForQty.usdToSpend);
    expect(res2.ok).toBe(true);
  });

  it('sells 100% of holdings cleanly including very small decimal balances and immediately after another trade', () => {
    state.cash = 1000;
    const buy = buyCrypto(state, 'NOVA', 500);
    expect(buy.ok).toBe(true);

    // Immediate max sell
    const maxSell = calculateMaxSellQuote(state, 'NOVA', 1);
    expect(maxSell.coinAmount).toBe(state.wallets.NOVA);
    const sell = sellCrypto(state, 'NOVA', maxSell.coinAmount);
    expect(sell.ok).toBe(true);
    expect(state.wallets.NOVA).toBe(0);

    // Very small decimal balance with upward-rounding trap (e.g. 0.00014999 -> toFixed(4) would be 0.0002)
    state.wallets.FLUX = 0.00014999;
    const tinyQuote = calculateMaxSellQuote(state, 'FLUX', 1);
    expect(tinyQuote.coinAmount).toBeLessThanOrEqual(state.wallets.FLUX);
    const tinySell = sellCrypto(state, 'FLUX', tinyQuote.coinAmount);
    expect(tinySell.ok).toBe(true);
    expect(state.wallets.FLUX).toBe(0);
  });

  it('prevents duplicate execution on repeated fast clicks via idempotency key', () => {
    state.cash = 1000;
    const key = 'click_123';
    const first = buyCrypto(state, 'PIXEL', 200, key);
    const second = buyCrypto(state, 'PIXEL', 200, key);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(state.cash).toBe(800);
    expect(state.transactions).toHaveLength(1);
  });

  it('works reliably after save/load roundtrip and on high-value balances', () => {
    state.cash = 250_000_000.75;
    saveGame(state);
    const reloaded = loadGame()!;
    expect(reloaded).not.toBeNull();

    const maxBuy = calculateMaxBuyQuote(reloaded, 'LUMA', 1);
    const buyRes = buyCrypto(reloaded, 'LUMA', maxBuy.usdToSpend);
    expect(buyRes.ok).toBe(true);

    const maxSell = calculateMaxSellQuote(reloaded, 'LUMA', 1);
    const sellRes = sellCrypto(reloaded, 'LUMA', maxSell.coinAmount);
    expect(sellRes.ok).toBe(true);
    expect(reloaded.wallets.LUMA).toBe(0);
  });

  it('formats large monetary values up to quadrillions+ without scientific notation and supports Persian digits', () => {
    expect(formatCompactUsd(1250, 0)).toBe('$1,250');
    expect(formatCompactUsd(125_000, 0)).toBe('$125K');
    expect(formatCompactUsd(2_500_000)).toBe('$2.5M');
    expect(formatCompactUsd(18_700_000_000)).toBe('$18.7B');
    expect(formatCompactUsd(3_200_000_000_000)).toBe('$3.2T');
    expect(formatCompactUsd(125_000_000_000_000_000)).toBe('$125Q');
    expect(formatUsd(-84.2)).toBe('-$84.20');

    const hugeExact = formatExactUsd(1e24, 0);
    expect(hugeExact).not.toContain('e+');
    expect(hugeExact.startsWith('$1,000')).toBe(true);

    setFormattingLocale('fa');
    expect(formatNumber(1250, 0)).toBe('۱,۲۵۰');
    expect(formatCompactUsd(2_500_000)).toContain('میلیون');
    expect(formatCompactUsd(2_500_000)).toContain('۲.۵');
  });
});
