import { MARKET_CONFIG } from '../data/balance';
import { COOLING_MAP } from '../data/cooling';
import { CRYPTO_IDS, CRYPTO_MAP, CRYPTOCURRENCIES } from '../data/cryptocurrencies';
import { DECORATION_MAP } from '../data/decorations';
import { FLOOR_MAP, ROOM_UPGRADE_MAP } from '../data/floors';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { PROPERTY_MAP } from '../data/properties';
import { RACK_MAP } from '../data/racks';
import { VEHICLE_MAP } from '../data/vehicles';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { formatDateLabel } from '../game/GameClock';
import { generateId } from '../game/GameState';
import type {
  CryptoId,
  GameState,
  MarketEvent,
  MarketTransaction,
} from '../types/game';
import { pushNotification } from './NotificationSystem';
import { floorToDecimals, roundUsd } from '../utils/numberFormat';
import { recordRevenue } from './StatsHelper';

const MAX_TRANSACTIONS = 100;
const COIN_DECIMALS = 8;
const processedTradeKeys = new WeakMap<GameState, Set<string>>();

function registerTradeIdempotency(state: GameState, key?: string): boolean {
  if (!key) return true;
  let set = processedTradeKeys.get(state);
  if (!set) {
    set = new Set<string>();
    processedTradeKeys.set(state, set);
  }
  if (set.has(key)) return false;
  set.add(key);
  if (set.size > 500) {
    const first = set.values().next().value;
    if (first !== undefined) set.delete(first);
  }
  return true;
}

export interface MaxBuyQuote {
  usdToSpend: number;
  fee: number;
  slippagePct: number;
  executionPrice: number;
  coinAmount: number;
}

export interface MaxSellQuote {
  coinAmount: number;
  grossUsd: number;
  fee: number;
  slippagePct: number;
  executionPrice: number;
  netUsd: number;
}

/**
 * Authoritative maximum-buy calculation accounting for available cash,
 * trading fees, slippage, and coin decimal precision.
 * Guaranteed to satisfy usdToSpend <= state.cash.
 */
export function calculateMaxBuyQuote(
  state: GameState,
  coin: CryptoId,
  fraction = 1,
): MaxBuyQuote {
  const safeCash = Math.max(0, Number.isFinite(state.cash) ? state.cash : 0);
  const clampedFraction = Math.max(0, Math.min(1, fraction));
  const rawCash = clampedFraction >= 1 ? safeCash : safeCash * clampedFraction;
  const usdToSpend = floorToDecimals(rawCash, 2);

  if (usdToSpend <= 0) {
    const spot = state.market[coin]?.currentPrice ?? 0;
    return { usdToSpend: 0, fee: 0, slippagePct: 0, executionPrice: spot, coinAmount: 0 };
  }

  const { slippagePct, executionPrice } = estimateTradeImpact(state, coin, 'BUY', usdToSpend);
  const fee = usdToSpend * MARKET_CONFIG.transactionFeeRate;
  const netUsd = Math.max(0, usdToSpend - fee);
  const coinAmount = executionPrice > 0 ? floorToDecimals(netUsd / executionPrice, COIN_DECIMALS) : 0;

  return {
    usdToSpend,
    fee,
    slippagePct,
    executionPrice,
    coinAmount,
  };
}

/**
 * Computes the USD cost required to buy `coinQty` coins including fee & slippage.
 */
export function calculateBuyUsdForQty(
  state: GameState,
  coin: CryptoId,
  coinQty: number,
): { usdToSpend: number; fee: number; slippagePct: number; executionPrice: number } {
  if (!Number.isFinite(coinQty) || coinQty <= 0) {
    const spot = state.market[coin]?.currentPrice ?? 0;
    return { usdToSpend: 0, fee: 0, slippagePct: 0, executionPrice: spot };
  }
  const spot = state.market[coin].currentPrice;
  const feeRate = MARKET_CONFIG.transactionFeeRate;
  // Two-pass fixed-point estimate for slippage-adjusted USD required
  let estUsd = (coinQty * spot) / Math.max(0.01, 1 - feeRate);
  let impact = estimateTradeImpact(state, coin, 'BUY', estUsd);
  estUsd = (coinQty * impact.executionPrice) / Math.max(0.01, 1 - feeRate);
  impact = estimateTradeImpact(state, coin, 'BUY', estUsd);
  const exactUsd = (coinQty * impact.executionPrice) / Math.max(0.01, 1 - feeRate);

  // If within 1 cent of available cash (e.g. from MAX Qty button), snap cleanly to available cash
  const maxQuote = calculateMaxBuyQuote(state, coin, 1);
  if (Math.abs(coinQty - maxQuote.coinAmount) <= 1e-8 || (exactUsd > state.cash && exactUsd - state.cash <= 0.02)) {
    return {
      usdToSpend: maxQuote.usdToSpend,
      fee: maxQuote.fee,
      slippagePct: maxQuote.slippagePct,
      executionPrice: maxQuote.executionPrice,
    };
  }

  const usdToSpend = roundUsd(exactUsd);
  return {
    usdToSpend,
    fee: usdToSpend * feeRate,
    slippagePct: impact.slippagePct,
    executionPrice: impact.executionPrice,
  };
}

/**
 * Authoritative maximum-sell calculation using exact wallet holdings without rounding upward.
 */
export function calculateMaxSellQuote(
  state: GameState,
  coin: CryptoId,
  fraction = 1,
): MaxSellQuote {
  const held = Math.max(0, Number.isFinite(state.wallets[coin]) ? state.wallets[coin] : 0);
  const clampedFraction = Math.max(0, Math.min(1, fraction));
  const coinAmount = clampedFraction >= 1 ? held : floorToDecimals(held * clampedFraction, COIN_DECIMALS);

  if (coinAmount <= 0) {
    const spot = state.market[coin]?.currentPrice ?? 0;
    return { coinAmount: 0, grossUsd: 0, fee: 0, slippagePct: 0, executionPrice: spot, netUsd: 0 };
  }

  const spot = state.market[coin].currentPrice;
  const { slippagePct, executionPrice } = estimateTradeImpact(state, coin, 'SELL', coinAmount * spot);
  const grossUsd = coinAmount * executionPrice;
  const fee = grossUsd * MARKET_CONFIG.transactionFeeRate;
  const netUsd = Math.max(0, grossUsd - fee);

  return {
    coinAmount,
    grossUsd,
    fee,
    slippagePct,
    executionPrice,
    netUsd,
  };
}

interface MarketEventTemplate {
  key: string;
  title: string;
  description: string;
  targetAll: boolean;
  driftModifier: number;
  volatilityMultiplier: number;
  sentimentShift: number;
  minHours: number;
  maxHours: number;
  severity: 'info' | 'success' | 'warning';
}

const MARKET_EVENT_TEMPLATES: MarketEventTemplate[] = [
  {
    key: 'bullMarket',
    title: 'Bull Market',
    description: 'Broad market optimism is driving crypto prices upward.',
    targetAll: true,
    driftModifier: 0.03,
    volatilityMultiplier: 1.4,
    sentimentShift: 0.35,
    minHours: 6,
    maxHours: 12,
    severity: 'success',
  },
  {
    key: 'marketCrash',
    title: 'Market Crash',
    description: 'Panic selling across exchanges is pushing prices down.',
    targetAll: true,
    driftModifier: -0.035,
    volatilityMultiplier: 1.6,
    sentimentShift: -0.4,
    minHours: 4,
    maxHours: 8,
    severity: 'warning',
  },
  {
    key: 'difficultySpike',
    title: 'Difficulty Spike',
    description: 'Network hash competition surged, adding price volatility.',
    targetAll: false,
    driftModifier: 0.01,
    volatilityMultiplier: 1.3,
    sentimentShift: 0.1,
    minHours: 6,
    maxHours: 10,
    severity: 'info',
  },
  {
    key: 'investorHype',
    title: 'Investor Hype',
    description: 'Institutional buyers are accumulating this coin rapidly.',
    targetAll: false,
    driftModifier: 0.045,
    volatilityMultiplier: 1.5,
    sentimentShift: 0.45,
    minHours: 4,
    maxHours: 8,
    severity: 'success',
  },
  {
    key: 'negativeNews',
    title: 'Negative News',
    description: 'Regulatory rumors are weighing heavily on sentiment.',
    targetAll: false,
    driftModifier: -0.04,
    volatilityMultiplier: 1.5,
    sentimentShift: -0.45,
    minHours: 4,
    maxHours: 8,
    severity: 'warning',
  },
  {
    key: 'unexpectedRecovery',
    title: 'Unexpected Recovery',
    description: 'Strong dip buying has sparked a sharp rebound.',
    targetAll: false,
    driftModifier: 0.035,
    volatilityMultiplier: 1.3,
    sentimentShift: 0.3,
    minHours: 4,
    maxHours: 8,
    severity: 'success',
  },
  {
    key: 'liquidityCrunch',
    title: 'Exchange Liquidity Crunch',
    description: 'Thin order books across major venues are amplifying price swings.',
    targetAll: true,
    driftModifier: -0.02,
    volatilityMultiplier: 1.75,
    sentimentShift: -0.25,
    minHours: 4,
    maxHours: 7,
    severity: 'warning',
  },
  {
    key: 'protocolHalving',
    title: 'Protocol Halving Hype',
    description: 'Anticipated block reward reduction is tightening future supply.',
    targetAll: false,
    driftModifier: 0.05,
    volatilityMultiplier: 1.35,
    sentimentShift: 0.5,
    minHours: 6,
    maxHours: 12,
    severity: 'success',
  },
  {
    key: 'whaleSellOff',
    title: 'Whale Sell-Off',
    description: 'A large early holder liquidated reserves on the open market.',
    targetAll: false,
    driftModifier: -0.048,
    volatilityMultiplier: 1.65,
    sentimentShift: -0.5,
    minHours: 3,
    maxHours: 6,
    severity: 'warning',
  },
];

function sampleStandardNormal(): number {
  const u1 = Math.max(1e-7, Math.random());
  const u2 = Math.random();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.max(-2.75, Math.min(2.75, z));
}

function spawnRandomMarketEvent(state: GameState): void {
  const template =
    MARKET_EVENT_TEMPLATES[
      Math.floor(Math.random() * MARKET_EVENT_TEMPLATES.length)
    ];
  const coin: CryptoId | 'ALL' = template.targetAll
    ? 'ALL'
    : CRYPTO_IDS[Math.floor(Math.random() * CRYPTO_IDS.length)];

  const durationHours =
    template.minHours +
    Math.floor(Math.random() * (template.maxHours - template.minHours + 1));

  const event: MarketEvent = {
    id: generateId('mevt'),
    title: coin === 'ALL' ? template.title : `${coin} ${template.title}`,
    description: template.description,
    titleKey: `marketEvents.${template.key}.title`,
    descriptionKey: `marketEvents.${template.key}.desc`,
    coin,
    driftModifier: template.driftModifier,
    volatilityMultiplier: template.volatilityMultiplier,
    remainingMinutes: durationHours * 60,
  };

  state.activeMarketEvents.push(event);

  for (const c of CRYPTO_IDS) {
    if (coin === 'ALL' || coin === c) {
      const m = state.market[c];
      m.sentiment = Math.max(-1, Math.min(1, m.sentiment + template.sentimentShift));
    }
  }

  pushNotification(
    state,
    `Market Event: ${event.title}`,
    event.description,
    template.severity,
    {
      titleKey: 'notif.marketEventTitle',
      titleVars: { coin: coin === 'ALL' ? 'common.allMarket' : coin, event: `marketEvents.${template.key}.title` },
      messageKey: `marketEvents.${template.key}.desc`,
    },
  );
}

/**
 * Estimates slippage percentage and effective execution price for a trade of tradeUsd.
 */
export function estimateTradeImpact(
  state: GameState,
  coin: CryptoId,
  side: 'BUY' | 'SELL',
  tradeUsd: number,
): { slippagePct: number; executionPrice: number } {
  const marketState = state.market[coin];
  const spot = marketState.currentPrice;
  const liquidityDepth = Math.max(25_000, marketState.volume24h * 0.08);
  const rawSlippage = (Math.max(0, tradeUsd) / liquidityDepth) * 0.5;
  const slippagePct = Math.min(MARKET_CONFIG.maxSlippagePct, rawSlippage);
  const executionPrice =
    side === 'BUY' ? spot * (1 + slippagePct) : spot * (1 - slippagePct);
  return {
    slippagePct,
    executionPrice: Math.max(0.0001, executionPrice),
  };
}

/**
 * Updates crypto prices using logarithmic returns:
 *   NewPrice = PrevPrice * exp(Return)
 * driven by trend, momentum, supply/demand pressure, NPC trading, mining supply,
 * sentiment, volatility, and active market events with expiration.
 */
export function tickMarket(
  state: GameState,
  hoursElapsed: number,
  triggerEvents = true,
): void {
  if (hoursElapsed <= 0) return;

  const minutesElapsed = hoursElapsed * 60;
  state.activeMarketEvents = state.activeMarketEvents
    .map((ev) => ({
      ...ev,
      remainingMinutes: ev.remainingMinutes - minutesElapsed,
    }))
    .filter((ev) => ev.remainingMinutes > 0);

  if (
    triggerEvents &&
    state.activeMarketEvents.length < MARKET_CONFIG.maxActiveEvents &&
    Math.random() < MARKET_CONFIG.eventChancePerHour * hoursElapsed
  ) {
    spawnRandomMarketEvent(state);
  }

  const isMidnight = state.time.hour === 0 && state.time.minute === 0;

  for (const crypto of CRYPTOCURRENCIES) {
    const marketState = state.market[crypto.id];
    const prevPrice = Math.max(crypto.minPrice, marketState.currentPrice);

    let eventDrift = 0;
    let volMult = 1;
    for (const ev of state.activeMarketEvents) {
      if (ev.coin === 'ALL' || ev.coin === crypto.id) {
        eventDrift += ev.driftModifier;
        volMult *= ev.volatilityMultiplier;
      }
    }

    // Simulated NPC trading activity
    if (Math.random() < MARKET_CONFIG.npcTradeChancePerHour * hoursElapsed) {
      const npcBias = marketState.sentiment * 0.35 + marketState.momentum * 2.0;
      const npcDirection = Math.random() < 0.5 + Math.tanh(npcBias) * 0.25 ? 1 : -1;
      const npcTradeUsd =
        crypto.initialVolume24h * (0.002 + Math.random() * 0.008);
      marketState.netOrderFlow += npcDirection * npcTradeUsd;
      marketState.volume24h =
        marketState.volume24h * 0.985 + npcTradeUsd * 1.2;
    } else {
      // Mean-revert 24h volume gently toward baseline
      marketState.volume24h =
        marketState.volume24h * 0.992 + crypto.initialVolume24h * 0.008;
    }

    // 1. Fundamental log-mean-reversion trend
    const trend = Math.log(crypto.initialPrice / prevPrice) * 0.035;

    // 2. Momentum from recent log returns
    const momentumDrive = marketState.momentum * 0.35;

    // 3. Supply / demand order flow pressure
    const liquidityScale = Math.max(10_000, marketState.volume24h * 0.05);
    const orderFlowDrive =
      Math.tanh(marketState.netOrderFlow / liquidityScale) * 0.025;

    // 4. Mining supply dilution pressure
    const supplyRatio =
      marketState.circulatingSupply / Math.max(1, crypto.maxSupply);
    const miningSupplyPressure = -0.004 * (1 - supplyRatio * 0.5);

    // 5. Sentiment component (decays gently toward 0)
    marketState.sentiment = Math.max(
      -1,
      Math.min(1, marketState.sentiment * Math.exp(-0.08 * hoursElapsed)),
    );
    const sentimentDrive = marketState.sentiment * 0.015;

    // 6. Stochastic volatility shock (scaled by sqrt(dt))
    const randomShock =
      sampleStandardNormal() *
      crypto.volatility *
      0.55 *
      volMult *
      Math.sqrt(hoursElapsed);

    const driftReturn =
      (trend +
        momentumDrive +
        orderFlowDrive +
        miningSupplyPressure +
        sentimentDrive +
        eventDrift) *
      hoursElapsed;

    const totalLogReturn = Math.max(-0.35, Math.min(0.35, driftReturn + randomShock));
    const unclampedPrice = prevPrice * Math.exp(totalLogReturn);
    const nextPrice = Math.min(
      crypto.maxPrice,
      Math.max(crypto.minPrice, unclampedPrice),
    );

    marketState.currentPrice = Number(nextPrice.toFixed(4));

    const actualLogReturn = Math.log(marketState.currentPrice / prevPrice);
    marketState.momentum = Math.max(
      -0.15,
      Math.min(0.15, marketState.momentum * 0.8 + actualLogReturn * 0.2),
    );
    marketState.netOrderFlow *= Math.exp(-0.5 * hoursElapsed);
    marketState.marketCap = Number(
      (marketState.currentPrice * marketState.circulatingSupply).toFixed(2),
    );
    marketState.networkHashrate = Math.round(
      crypto.networkHashrate *
        (0.85 + 0.15 * (marketState.currentPrice / crypto.initialPrice)),
    );

    const lastPoint = marketState.history[marketState.history.length - 1];
    if (
      !lastPoint ||
      state.time.totalMinutes - lastPoint.timestampMinutes >= 60
    ) {
      marketState.history.push({
        timestampMinutes: state.time.totalMinutes,
        price: marketState.currentPrice,
      });
      if (marketState.history.length > MARKET_CONFIG.maxHistoryPoints) {
        marketState.history.splice(
          0,
          marketState.history.length - MARKET_CONFIG.maxHistoryPoints,
        );
      }
    }

    if (isMidnight) {
      marketState.previousDayPrice = marketState.currentPrice;
    }
  }
}

/**
 * Buys cryptocurrency using USD cash, applying transaction fee, slippage/price impact,
 * and updating cost basis / average entry price.
 */
export function buyCrypto(
  state: GameState,
  coin: CryptoId,
  usdAmount: number,
  idempotencyKey?: string,
): { ok: boolean; error?: string; slippagePct?: number; coinAmount?: number; totalCash?: number } {
  if (!Number.isFinite(usdAmount) || usdAmount <= 0) {
    return { ok: false, error: 'Enter a valid USD amount.' };
  }
  const safeCash = Math.max(0, Number.isFinite(state.cash) ? state.cash : 0);
  // Allow only tiny IEEE-754 representation epsilon (1e-9), never actual overdraft
  if (usdAmount > safeCash + 1e-9) {
    return { ok: false, error: 'Insufficient cash.' };
  }
  if (!registerTradeIdempotency(state, idempotencyKey)) {
    return { ok: false, error: 'Duplicate trade request ignored.' };
  }

  const actualUsd = Math.min(safeCash, usdAmount);
  if (actualUsd <= 0) {
    return { ok: false, error: 'Enter a valid USD amount.' };
  }

  const def = CRYPTO_MAP[coin];
  const marketState = state.market[coin];
  const { slippagePct, executionPrice } = estimateTradeImpact(
    state,
    coin,
    'BUY',
    actualUsd,
  );

  const fee = actualUsd * MARKET_CONFIG.transactionFeeRate;
  const netUsd = Math.max(0, actualUsd - fee);
  const coinAmount = netUsd / executionPrice;

  state.cash = Math.max(0, Number((safeCash - actualUsd).toFixed(8)));
  state.wallets[coin] = Math.max(0, (state.wallets[coin] ?? 0) + coinAmount);
  state.stats.totalTrades += 1;

  // Update portfolio cost basis
  const position = state.portfolio[coin];
  position.costBasisUsd += actualUsd;
  position.boughtAmount = Math.max(0, (position.boughtAmount ?? 0) + coinAmount);
  position.avgEntryPrice =
    state.wallets[coin] > 0 ? position.costBasisUsd / state.wallets[coin] : 0;

  // Apply market impact
  marketState.netOrderFlow += actualUsd;
  marketState.volume24h += actualUsd;
  const impactedPrice = Math.min(
    def.maxPrice,
    Math.max(def.minPrice, marketState.currentPrice * Math.exp(slippagePct * 0.35)),
  );
  marketState.currentPrice = Number(impactedPrice.toFixed(4));
  marketState.marketCap = Number(
    (marketState.currentPrice * marketState.circulatingSupply).toFixed(2),
  );

  const tx: MarketTransaction = {
    id: generateId('tx'),
    timestampMinutes: state.time.totalMinutes,
    dateLabel: formatDateLabel(state.time),
    type: 'BUY',
    coin,
    amount: coinAmount,
    pricePerCoin: executionPrice,
    fee,
    slippagePct,
    totalCash: actualUsd,
  };
  state.transactions.unshift(tx);
  if (state.transactions.length > MAX_TRANSACTIONS) {
    state.transactions.length = MAX_TRANSACTIONS;
  }

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true, slippagePct, coinAmount, totalCash: actualUsd };
}

/**
 * Sells cryptocurrency for USD cash, applying transaction fee, slippage/price impact,
 * and recording realized PnL.
 */
export function sellCrypto(
  state: GameState,
  coin: CryptoId,
  coinAmount: number,
  idempotencyKey?: string,
): { ok: boolean; error?: string; realizedPnl?: number; slippagePct?: number; netUsd?: number } {
  if (!Number.isFinite(coinAmount) || coinAmount <= 0) {
    return { ok: false, error: 'Enter a valid coin amount.' };
  }
  const heldBefore = Math.max(0, Number.isFinite(state.wallets[coin]) ? state.wallets[coin] : 0);
  // Allow only tiny IEEE-754 representation epsilon (1e-10) so exact-balance sells never fail
  if (coinAmount > heldBefore + 1e-10) {
    return { ok: false, error: `Insufficient ${coin} balance.` };
  }
  if (!registerTradeIdempotency(state, idempotencyKey)) {
    return { ok: false, error: 'Duplicate trade request ignored.' };
  }

  const actualSellAmount = Math.min(heldBefore, coinAmount);
  if (actualSellAmount <= 0) {
    return { ok: false, error: `Insufficient ${coin} balance.` };
  }

  const def = CRYPTO_MAP[coin];
  const marketState = state.market[coin];
  const estGross = actualSellAmount * marketState.currentPrice;
  const { slippagePct, executionPrice } = estimateTradeImpact(
    state,
    coin,
    'SELL',
    estGross,
  );

  const grossUsd = actualSellAmount * executionPrice;
  const fee = grossUsd * MARKET_CONFIG.transactionFeeRate;
  const netUsd = Math.max(0, grossUsd - fee);

  // Realized PnL calculation & split Mining vs Manual Trading earnings
  const position = state.portfolio[coin];
  const sellFraction = heldBefore > 0 ? Math.min(1, actualSellAmount / heldBefore) : 0;
  const soldCostBasis = position.costBasisUsd * sellFraction;
  const realizedPnl = netUsd - soldCostBasis;
  const boughtHeld = Math.min(heldBefore, Math.max(0, position.boughtAmount ?? 0));
  const boughtSold = boughtHeld * sellFraction;
  const minedSold = Math.max(0, actualSellAmount - boughtSold);
  const pricePerSoldUnit = actualSellAmount > 0 ? netUsd / actualSellAmount : 0;
  const miningRevenue = minedSold * pricePerSoldUnit;
  const tradingNetProfit = boughtSold * pricePerSoldUnit - soldCostBasis;

  const remaining = heldBefore - actualSellAmount;
  const isFullSell = remaining <= 1e-12;

  position.costBasisUsd = isFullSell ? 0 : Math.max(0, position.costBasisUsd - soldCostBasis);
  position.boughtAmount = isFullSell ? 0 : Math.max(0, boughtHeld - boughtSold);
  position.realizedPnlUsd += realizedPnl;

  state.wallets[coin] = isFullSell ? 0 : Math.max(0, remaining);
  position.avgEntryPrice =
    state.wallets[coin] > 1e-10
      ? position.costBasisUsd / state.wallets[coin]
      : 0;

  state.cash = Number((state.cash + netUsd).toFixed(8));
  state.stats.totalCoinsSold[coin] += actualSellAmount;
  state.stats.totalMoneyEarned += netUsd;
  state.stats.currentDayRevenue += netUsd;
  if (state.stats.currentDayRevenue > state.stats.highestDailyRevenue) {
    state.stats.highestDailyRevenue = state.stats.currentDayRevenue;
  }
  state.stats.totalTrades += 1;
  if (miningRevenue > 0) {
    recordRevenue(state, 'mining', miningRevenue);
  }
  if (boughtSold > 0) {
    recordRevenue(state, 'manualTrading', tradingNetProfit);
  }

  // Apply market impact
  marketState.netOrderFlow -= grossUsd;
  marketState.volume24h += grossUsd;
  const impactedPrice = Math.min(
    def.maxPrice,
    Math.max(
      def.minPrice,
      marketState.currentPrice * Math.exp(-slippagePct * 0.35),
    ),
  );
  marketState.currentPrice = Number(impactedPrice.toFixed(4));
  marketState.marketCap = Number(
    (marketState.currentPrice * marketState.circulatingSupply).toFixed(2),
  );

  const tx: MarketTransaction = {
    id: generateId('tx'),
    timestampMinutes: state.time.totalMinutes,
    dateLabel: formatDateLabel(state.time),
    type: 'SELL',
    coin,
    amount: actualSellAmount,
    pricePerCoin: executionPrice,
    fee,
    slippagePct,
    realizedPnl,
    totalCash: netUsd,
  };
  state.transactions.unshift(tx);
  if (state.transactions.length > MAX_TRANSACTIONS) {
    state.transactions.length = MAX_TRANSACTIONS;
  }

  eventBus.emit('sound:play', { key: 'sell' });
  return { ok: true, realizedPnl, slippagePct, netUsd };
}

export interface CoinPnlInfo {
  held: number;
  currentValueUsd: number;
  costBasisUsd: number;
  avgEntryPrice: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
}

/**
 * Returns realized and unrealized PnL metrics for a single cryptocurrency.
 */
export function getCoinPnl(state: GameState, coin: CryptoId): CoinPnlInfo {
  const held = state.wallets[coin] ?? 0;
  const currentValueUsd = held * state.market[coin].currentPrice;
  const pos = state.portfolio?.[coin] ?? {
    costBasisUsd: 0,
    avgEntryPrice: 0,
    realizedPnlUsd: 0,
  };
  return {
    held,
    currentValueUsd,
    costBasisUsd: pos.costBasisUsd,
    avgEntryPrice: pos.avgEntryPrice,
    unrealizedPnlUsd: currentValueUsd - pos.costBasisUsd,
    realizedPnlUsd: pos.realizedPnlUsd,
  };
}

/**
 * Returns total USD value of all held cryptocurrencies at current market prices.
 */
export function getPortfolioValue(state: GameState): number {
  let total = 0;
  for (const coin of CRYPTO_IDS) {
    total += (state.wallets[coin] ?? 0) * state.market[coin].currentPrice;
  }
  return total;
}

/**
 * Returns aggregate realized & unrealized PnL across all 5 cryptocurrencies.
 */
export function getPortfolioPnlSummary(state: GameState): {
  currentValueUsd: number;
  totalCostBasisUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
} {
  let currentValueUsd = 0;
  let totalCostBasisUsd = 0;
  let realizedPnlUsd = 0;

  for (const coin of CRYPTO_IDS) {
    const info = getCoinPnl(state, coin);
    currentValueUsd += info.currentValueUsd;
    totalCostBasisUsd += info.costBasisUsd;
    realizedPnlUsd += info.realizedPnlUsd;
  }

  return {
    currentValueUsd,
    totalCostBasisUsd,
    unrealizedPnlUsd: currentValueUsd - totalCostBasisUsd,
    realizedPnlUsd,
  };
}

/**
 * Returns total business net worth: cash + crypto portfolio + depreciated equipment + owned floors.
 */
export function getTotalBusinessValue(state: GameState): number {
  let total = state.cash + getPortfolioValue(state);

  // Include trader allocated cash & positions
  for (const trader of Object.values(state.traders ?? {})) {
    total += trader.allocatedCash ?? 0;
    for (const [coin, pos] of Object.entries(trader.positions ?? {})) {
      const price = state.market[coin as CryptoId]?.currentPrice ?? 0;
      total += (pos?.amount ?? 0) * price;
    }
  }

  for (const machine of Object.values(state.machinesById)) {
    const def = MACHINE_MAP[machine.definitionId];
    if (def) {
      total += def.price * (0.4 + 0.4 * (machine.durability / 100));
    }
  }

  for (const rack of state.inventory.racks) {
    const def = RACK_MAP[rack.definitionId];
    if (def) total += def.price * 0.6;
  }
  for (const cool of state.inventory.cooling) {
    const def = COOLING_MAP[cool.definitionId];
    if (def) total += def.price * 0.6;
  }
  for (const deco of state.inventory.decorations) {
    const def = DECORATION_MAP[deco.definitionId];
    if (def) total += def.price * 0.6;
  }
  for (const ws of state.inventory.workstations ?? []) {
    const def = WORKSTATION_MAP[ws.definitionId];
    if (def) total += def.price * 0.6;
  }
  for (const pwr of state.inventory.yardPower ?? []) {
    const def = POWER_EQUIPMENT_MAP[pwr.definitionId];
    if (def) total += def.price * 0.6;
  }

  for (const veh of state.vehicles ?? []) {
    const def = VEHICLE_MAP[veh.definitionId];
    if (def) total += def.price * 0.7;
  }

  const seenFloors = new Set<string>();
  const allProperties = state.properties ?? [];
  for (const prop of allProperties) {
    const propDef = PROPERTY_MAP[prop.definitionId];
    if (propDef) total += propDef.price;
    for (const yObj of prop.yard?.objects ?? []) {
      const pDef = POWER_EQUIPMENT_MAP[yObj.definitionId];
      if (pDef) total += pDef.price * (0.4 + 0.3 * (yObj.condition / 100));
      const dDef = DECORATION_MAP[yObj.definitionId];
      if (dDef) total += dDef.price * 0.6;
    }
    for (const floor of prop.floors) {
      seenFloors.add(floor.instanceId);
      const floorDef = FLOOR_MAP[floor.definitionId];
      if (floorDef) total += floorDef.price;
      for (const upgradeId of floor.upgrades) {
        const upg = ROOM_UPGRADE_MAP[upgradeId];
        if (upg) total += upg.price * 0.7;
      }
      for (const obj of floor.objects) {
        if (obj.category === 'rack') {
          const def = RACK_MAP[obj.definitionId];
          if (def) total += def.price * 0.6;
        } else if (obj.category === 'cooling') {
          const def = COOLING_MAP[obj.definitionId];
          if (def) total += def.price * 0.6;
        } else if (obj.category === 'workstation') {
          const def = WORKSTATION_MAP[obj.definitionId];
          if (def) total += def.price * 0.6;
        } else {
          const def = DECORATION_MAP[obj.definitionId];
          if (def) total += def.price * 0.6;
        }
      }
    }
  }

  for (const floor of state.floors) {
    if (seenFloors.has(floor.instanceId)) continue;
    const floorDef = FLOOR_MAP[floor.definitionId];
    if (floorDef) total += floorDef.price;

    for (const upgradeId of floor.upgrades) {
      const upg = ROOM_UPGRADE_MAP[upgradeId];
      if (upg) total += upg.price * 0.7;
    }

    for (const obj of floor.objects) {
      if (obj.category === 'rack') {
        const def = RACK_MAP[obj.definitionId];
        if (def) total += def.price * 0.6;
      } else if (obj.category === 'cooling') {
        const def = COOLING_MAP[obj.definitionId];
        if (def) total += def.price * 0.6;
      } else if (obj.category === 'workstation') {
        const def = WORKSTATION_MAP[obj.definitionId];
        if (def) total += def.price * 0.6;
      } else if (obj.category === 'decoration' || obj.category === 'wall_decor') {
        const def = DECORATION_MAP[obj.definitionId];
        if (def) total += def.price * 0.6;
      }
    }
  }

  return total;
}
