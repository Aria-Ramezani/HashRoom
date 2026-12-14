import { EMPLOYEE_CONFIG, MARKET_CONFIG } from '../data/balance';
import { CRYPTO_IDS, CRYPTO_MAP } from '../data/cryptocurrencies';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { formatDateLabel } from '../game/GameClock';
import { generateId } from '../game/GameState';
import type {
  CryptoId,
  EmployeeInstance,
  GameState,
  TraderCandidate,
  TraderMode,
  TraderPendingApproval,
  TraderProfile,
  TraderRiskProfile,
  TraderTradeLog,
} from '../types/game';
import {
  getFreeCompatibleWorkstations,
  getWorkstationSeatTile,
} from './EmployeeSystem';
import { estimateTradeImpact } from './MarketSystem';
import { pushNotification } from './NotificationSystem';
import { recordExpense, recordRevenue } from './StatsHelper';

const TRADER_NAMES = [
  'Navid Parsa',
  'Elena Vance',
  'Ramin Azizi',
  'Soren Lindqvist',
  'Tara Mehrabi',
  'Marcus Sterling',
  'Daria Kazemi',
  'Julian Reyes',
  'Arman Shirvani',
  'Clara Chen',
  'Cyrus Jamshidi',
  'Victor Navarro',
];

const STRATEGIES = [
  'Mean Reversion',
  'Momentum Breakout',
  'Volatility Scalp',
  'Swing Accumulation',
];

const RISK_PROFILES: TraderRiskProfile[] = [
  'conservative',
  'moderate',
  'balanced',
  'aggressive',
];

function createEmptyPositions(): TraderProfile['positions'] {
  return {
    PIXEL: { amount: 0, costBasisUsd: 0 },
    BYTE: { amount: 0, costBasisUsd: 0 },
    NOVA: { amount: 0, costBasisUsd: 0 },
    FLUX: { amount: 0, costBasisUsd: 0 },
    LUMA: { amount: 0, costBasisUsd: 0 },
  };
}

/**
 * Generates 4 distinct simulated trader candidates for a recruitment cycle.
 */
export function generateTraderCandidates(cycleIndex: number): TraderCandidate[] {
  const candidates: TraderCandidate[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < EMPLOYEE_CONFIG.candidatesPerCycle; i++) {
    const riskProfile = RISK_PROFILES[(cycleIndex + i) % RISK_PROFILES.length];
    const strategy = STRATEGIES[(cycleIndex * 3 + i) % STRATEGIES.length];

    let nameIdx = Math.floor(Math.random() * TRADER_NAMES.length);
    while (usedNames.has(TRADER_NAMES[nameIdx])) {
      nameIdx = (nameIdx + 1) % TRADER_NAMES.length;
    }
    const name = TRADER_NAMES[nameIdx];
    usedNames.add(name);

    // Tiered ranges aligned with risk profile
    const baseWin =
      riskProfile === 'conservative'
        ? 40 + Math.floor(Math.random() * 12)
        : riskProfile === 'moderate'
          ? 46 + Math.floor(Math.random() * 14)
          : riskProfile === 'balanced'
            ? 50 + Math.floor(Math.random() * 16)
            : 54 + Math.floor(Math.random() * 18);

    const minCapital =
      riskProfile === 'conservative'
        ? 1000 + Math.floor(Math.random() * 3) * 500
        : riskProfile === 'moderate'
          ? 2500 + Math.floor(Math.random() * 4) * 500
          : riskProfile === 'balanced'
            ? 5000 + Math.floor(Math.random() * 5) * 1000
            : 10000 + Math.floor(Math.random() * 6) * 2000;

    const commissionRate = Number(
      (
        0.03 +
        Math.max(0, (baseWin - 40) * 0.0018) +
        (riskProfile === 'aggressive' ? 0.015 : 0)
      ).toFixed(3),
    );

    const coinCount = 2 + (i % 3);
    const shuffled = [...CRYPTO_IDS].sort(() => Math.random() - 0.5);

    candidates.push({
      id: generateId('tcand'),
      name,
      spriteVariant: 'cap_worker',
      winRate: baseWin,
      strategy,
      riskProfile,
      minCapital,
      commissionRate: Math.min(0.12, commissionRate),
      experienceLevel: Math.min(5, 1 + Math.floor((baseWin - 38) / 8)),
      preferredCoins: shuffled.slice(0, coinCount),
      expectedFrequencyHours: riskProfile === 'aggressive' ? 2 : riskProfile === 'balanced' ? 3 : 4,
      maxDrawdownPct:
        riskProfile === 'conservative'
          ? 8
          : riskProfile === 'moderate'
            ? 14
            : riskProfile === 'balanced'
              ? 22
              : 35,
    });
  }

  return candidates;
}

/**
 * Ensures recruitment has an initial set of 4 candidates without resetting active timer.
 */
export function ensureTraderCandidatesInitialized(state: GameState): void {
  if (!state.traderRecruitment) {
    state.traderRecruitment = {
      candidates: generateTraderCandidates(0),
      remainingSeconds: EMPLOYEE_CONFIG.traderRefreshIntervalSeconds,
      cycleCount: 1,
    };
    return;
  }
  if (state.traderRecruitment.candidates.length === 0) {
    const cycle = state.traderRecruitment.cycleCount;
    state.traderRecruitment.candidates = generateTraderCandidates(cycle);
    state.traderRecruitment.cycleCount = cycle + 1;
  }
}

/**
 * Advances the 5-minute active-gameplay recruitment refresh timer (pauses when game speed === 0).
 */
export function tickTraderRecruitmentTimer(
  state: GameState,
  activeRealSeconds: number,
): boolean {
  if (!Number.isFinite(activeRealSeconds) || activeRealSeconds <= 0) return false;
  if (state.time.speed === 0) return false;

  ensureTraderCandidatesInitialized(state);
  state.traderRecruitment.remainingSeconds -= activeRealSeconds;

  let refreshed = false;
  while (state.traderRecruitment.remainingSeconds <= 0) {
    state.traderRecruitment.remainingSeconds += EMPLOYEE_CONFIG.traderRefreshIntervalSeconds;
    const cycle = state.traderRecruitment.cycleCount;
    state.traderRecruitment.candidates = generateTraderCandidates(cycle);
    state.traderRecruitment.cycleCount = cycle + 1;
    refreshed = true;
  }

  if (refreshed) {
    pushNotification(
      state,
      'New Trader Candidates',
      '4 new crypto trader applicants are now available for recruitment.',
      'info',
      {
        titleKey: 'notif.traderCandsTitle',
        messageKey: 'notif.traderCandsMsg',
      },
    );
  }
  return refreshed;
}

/**
 * Hires a trader candidate, checks free trader desk & minimum capital, and spawns them in-world.
 */
export function hireTraderCandidate(
  state: GameState,
  candidateId: string,
  initialCapital?: number,
): { ok: boolean; employee?: EmployeeInstance; error?: string } {
  ensureTraderCandidatesInitialized(state);
  const candIdx = state.traderRecruitment.candidates.findIndex((c) => c.id === candidateId);
  if (candIdx < 0) {
    return { ok: false, error: 'Trader candidate is no longer available.' };
  }
  const cand = state.traderRecruitment.candidates[candIdx];

  const prop =
    state.properties.find((p) => p.instanceId === state.activePropertyId) ??
    state.properties[0];

  const freeDesks = getFreeCompatibleWorkstations(state, 'trader');
  // Prefer dedicated trader desks over generic office desks
  freeDesks.sort((a, b) => {
    const aAdv = WORKSTATION_MAP[a.workstation.definitionId]?.compatibleRole === 'trader' ? 0 : 1;
    const bAdv = WORKSTATION_MAP[b.workstation.definitionId]?.compatibleRole === 'trader' ? 0 : 1;
    return aAdv - bAdv;
  });

  if (freeDesks.length === 0) {
    return {
      ok: false,
      error: 'No free Trader Workstation available. Buy and place a Trader Desk first.',
    };
  }

  const capital = initialCapital ?? cand.minCapital;
  if (capital < cand.minCapital) {
    return {
      ok: false,
      error: `Minimum required trading capital is $${cand.minCapital.toLocaleString()}.`,
    };
  }
  if (state.cash < capital) {
    return {
      ok: false,
      error: `Insufficient cash. Need $${capital.toLocaleString()} for trader capital allocation.`,
    };
  }

  state.cash = Math.max(0, Number((state.cash - capital).toFixed(8)));
  state.traderRecruitment.candidates.splice(candIdx, 1);

  const assigned = freeDesks[0];
  const empId = generateId('emp');
  const seat = getWorkstationSeatTile(assigned.floor, assigned.workstation);
  const salaryMonthly = 450 + cand.experienceLevel * 120;
  const emp: EmployeeInstance = {
    instanceId: empId,
    name: cand.name,
    role: 'trader',
    spriteVariant: 'cap_worker',
    propertyId: prop?.instanceId ?? state.activePropertyId,
    floorId: assigned.floor.instanceId,
    workstationId: assigned.workstation.instanceId,
    gridX: seat.x,
    gridY: seat.y,
    targetX: seat.x,
    targetY: seat.y,
    path: [],
    facing: 'front',
    animState: 'trade',
    taskType: 'trading',
    targetMachineId: null,
    targetRackId: null,
    repairProgress: 0,
    skill: cand.experienceLevel * 2,
    repairSpeed: 0,
    moveSpeed: 2.4,
    efficiency: 1 + cand.experienceLevel * 0.04,
    experience: cand.experienceLevel * 50,
    morale: 100,
    salaryMonthly,
    totalPaid: 0,
    unpaidWages: 0,
    hiredAtMinutes: state.time.totalMinutes,
    history: [
      {
        timestampMinutes: state.time.totalMinutes,
        dateLabel: formatDateLabel(state.time),
        summary: `Hired as Crypto Trader ($${capital.toLocaleString()} capital, ${(cand.commissionRate * 100).toFixed(1)}% comm).`,
      },
    ],
  };

  assigned.workstation.assignedEmployeeId = empId;
  state.employees.push(emp);

  state.traders[empId] = {
    employeeId: empId,
    winRate: cand.winRate,
    strategy: cand.strategy,
    riskProfile: cand.riskProfile,
    minCapital: cand.minCapital,
    commissionRate: cand.commissionRate,
    allocatedCash: capital,
    paused: false,
    mode: 'auto',
    preferredCoins: [...cand.preferredCoins],
    maxExposurePct: cand.riskProfile === 'aggressive' ? 75 : cand.riskProfile === 'balanced' ? 55 : 40,
    maxLossThresholdPct: cand.maxDrawdownPct,
    peakEquityUsd: capital,
    positions: createEmptyPositions(),
    realizedPnl: 0,
    collectedProfit: 0,
    totalCommissionsPaid: 0,
    tradesCount: 0,
    winsCount: 0,
    lossesCount: 0,
    nextTradeAtMinutes: state.time.totalMinutes + cand.expectedFrequencyHours * 60,
    pendingApprovals: [],
    tradeLog: [],
  };

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Trader Hired',
    `${cand.name} started at their trading desk with $${capital.toLocaleString()} allocated.`,
    'success',
    {
      titleKey: 'notif.traderHiredTitle',
      messageKey: 'notif.traderHiredMsg',
      messageVars: { name: cand.name, capital: capital.toLocaleString() },
    },
  );
  return { ok: true, employee: emp };
}

export function allocateTraderCapital(
  state: GameState,
  employeeId: string,
  amountUsd: number,
): { ok: boolean; error?: string } {
  const trader = state.traders[employeeId];
  if (!trader) return { ok: false, error: 'Trader not found.' };
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return { ok: false, error: 'Enter a positive USD amount.' };
  }
  if (state.cash < amountUsd) {
    return { ok: false, error: 'Insufficient company cash.' };
  }
  state.cash = Math.max(0, Number((state.cash - amountUsd).toFixed(8)));
  trader.allocatedCash = Number((trader.allocatedCash + amountUsd).toFixed(8));
  trader.peakEquityUsd = Math.max(trader.peakEquityUsd, getTraderEquityUsd(state, trader));
  return { ok: true };
}

export function withdrawTraderCapital(
  state: GameState,
  employeeId: string,
  amountUsd: number,
): { ok: boolean; error?: string } {
  const trader = state.traders[employeeId];
  if (!trader) return { ok: false, error: 'Trader not found.' };
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return { ok: false, error: 'Enter a positive USD amount.' };
  }
  if (trader.allocatedCash < amountUsd) {
    return { ok: false, error: 'Insufficient uncommitted capital in trader account.' };
  }
  trader.allocatedCash = Math.max(0, Number((trader.allocatedCash - amountUsd).toFixed(8)));
  state.cash = Number((state.cash + amountUsd).toFixed(8));
  return { ok: true };
}

export function setTraderMode(state: GameState, employeeId: string, mode: TraderMode): boolean {
  const trader = state.traders[employeeId];
  if (!trader) return false;
  trader.mode = mode;
  return true;
}

export function toggleTraderPause(state: GameState, employeeId: string): boolean {
  const trader = state.traders[employeeId];
  if (!trader) return false;
  trader.paused = !trader.paused;
  return true;
}

export function setTraderRiskProfile(
  state: GameState,
  employeeId: string,
  riskProfile: TraderRiskProfile,
): boolean {
  const trader = state.traders[employeeId];
  if (!trader) return false;
  trader.riskProfile = riskProfile;
  return true;
}

export function getTraderEquityUsd(state: GameState, trader: TraderProfile): number {
  let equity = trader.allocatedCash;
  for (const coin of CRYPTO_IDS) {
    const pos = trader.positions[coin];
    if (pos && pos.amount > 0) {
      equity += pos.amount * state.market[coin].currentPrice;
    }
  }
  return equity;
}

function getWorkstationPositionForEmployee(
  _state: GameState,
  emp: EmployeeInstance,
): { x: number; y: number } {
  return { x: emp.gridX, y: emp.gridY };
}

/**
 * Executes a simulated trader BUY or SELL against real market quotes, slippage, and fees,
 * and pays commission ONLY on positive net realized profit.
 */
export function executeTraderOrder(
  state: GameState,
  emp: EmployeeInstance,
  trader: TraderProfile,
  coin: CryptoId,
  side: 'BUY' | 'SELL',
  usdOrCoinAmount: number,
  mode: TraderMode,
): { ok: boolean; realizedPnl?: number; error?: string } {
  const def = CRYPTO_MAP[coin];
  const marketState = state.market[coin];
  if (!def || !marketState) return { ok: false, error: 'Invalid coin.' };

  if (side === 'BUY') {
    const usdToSpend = Math.min(trader.allocatedCash, usdOrCoinAmount);
    if (usdToSpend < 10) return { ok: false, error: 'Insufficient allocated cash.' };

    const { slippagePct, executionPrice } = estimateTradeImpact(state, coin, 'BUY', usdToSpend);
    const fee = usdToSpend * MARKET_CONFIG.transactionFeeRate;
    const netUsd = Math.max(0, usdToSpend - fee);
    const coinAmount = netUsd / executionPrice;

    trader.allocatedCash = Math.max(0, Number((trader.allocatedCash - usdToSpend).toFixed(8)));
    const pos = trader.positions[coin];
    pos.amount += coinAmount;
    pos.costBasisUsd += usdToSpend;

    marketState.netOrderFlow += usdToSpend * 0.4;
    marketState.volume24h += usdToSpend;
    const impacted = Math.min(
      def.maxPrice,
      Math.max(def.minPrice, marketState.currentPrice * Math.exp(slippagePct * 0.2)),
    );
    marketState.currentPrice = Number(impacted.toFixed(4));

    trader.tradesCount += 1;
    const log: TraderTradeLog = {
      id: generateId('tlog'),
      traderId: emp.instanceId,
      timestampMinutes: state.time.totalMinutes,
      dateLabel: formatDateLabel(state.time),
      coin,
      side: 'BUY',
      coinAmount,
      pricePerCoin: executionPrice,
      fee,
      totalUsd: usdToSpend,
      realizedPnl: 0,
      commissionPaid: 0,
      mode,
    };
    trader.tradeLog.unshift(log);
    if (trader.tradeLog.length > 60) trader.tradeLog.length = 60;
    return { ok: true, realizedPnl: 0 };
  }

  // SELL
  const pos = trader.positions[coin];
  if (!pos || pos.amount <= 1e-9) {
    return { ok: false, error: 'No position to sell.' };
  }
  const coinToSell = Math.min(pos.amount, usdOrCoinAmount);
  const { slippagePct, executionPrice } = estimateTradeImpact(
    state,
    coin,
    'SELL',
    coinToSell * marketState.currentPrice,
  );
  const grossUsd = coinToSell * executionPrice;
  const fee = grossUsd * MARKET_CONFIG.transactionFeeRate;
  const netUsd = Math.max(0, grossUsd - fee);

  const fraction = Math.min(1, coinToSell / pos.amount);
  const costSold = pos.costBasisUsd * fraction;
  const rawRealizedPnl = netUsd - costSold;

  // Commission charged ONLY on positive net realized profit, never on losses
  const commissionPaid =
    rawRealizedPnl > 0 ? Number((rawRealizedPnl * trader.commissionRate).toFixed(4)) : 0;
  const netAfterCommission = Math.max(0, netUsd - commissionPaid);
  const realizedPnlAfterComm = rawRealizedPnl - commissionPaid;

  const remaining = pos.amount - coinToSell;
  if (remaining <= 1e-10) {
    pos.amount = 0;
    pos.costBasisUsd = 0;
  } else {
    pos.amount = remaining;
    pos.costBasisUsd = Math.max(0, pos.costBasisUsd - costSold);
  }

  trader.allocatedCash = Number((trader.allocatedCash + netAfterCommission).toFixed(8));
  trader.realizedPnl = Number((trader.realizedPnl + realizedPnlAfterComm).toFixed(4));
  trader.totalCommissionsPaid = Number((trader.totalCommissionsPaid + commissionPaid).toFixed(4));
  state.stats.totalCommissionsPaid = Number(
    ((state.stats.totalCommissionsPaid ?? 0) + commissionPaid).toFixed(4),
  );
  if (commissionPaid > 0) {
    recordExpense(state, 'commissions', commissionPaid);
  }
  recordRevenue(state, 'traders', realizedPnlAfterComm, {
    addToTotalEarned: realizedPnlAfterComm > 0,
    addToDailyRevenue: realizedPnlAfterComm > 0,
  });

  trader.tradesCount += 1;
  if (realizedPnlAfterComm >= 0) trader.winsCount += 1;
  else trader.lossesCount += 1;

  marketState.netOrderFlow -= grossUsd * 0.4;
  marketState.volume24h += grossUsd;
  const impacted = Math.min(
    def.maxPrice,
    Math.max(def.minPrice, marketState.currentPrice * Math.exp(-slippagePct * 0.2)),
  );
  marketState.currentPrice = Number(impacted.toFixed(4));

  const log: TraderTradeLog = {
    id: generateId('tlog'),
    traderId: emp.instanceId,
    timestampMinutes: state.time.totalMinutes,
    dateLabel: formatDateLabel(state.time),
    coin,
    side: 'SELL',
    coinAmount: coinToSell,
    pricePerCoin: executionPrice,
    fee,
    totalUsd: netAfterCommission,
    realizedPnl: realizedPnlAfterComm,
    commissionPaid,
    mode,
  };
  trader.tradeLog.unshift(log);
  if (trader.tradeLog.length > 60) trader.tradeLog.length = 60;

  emp.history.unshift({
    timestampMinutes: state.time.totalMinutes,
    dateLabel: formatDateLabel(state.time),
    summary: `Closed ${coin} (${realizedPnlAfterComm >= 0 ? '+' : ''}$${realizedPnlAfterComm.toFixed(2)}).`,
  });
  if (emp.history.length > 30) emp.history.length = 30;

  const deskPos = getWorkstationPositionForEmployee(state, emp);
  eventBus.emit('trader:floatingPnl', {
    traderId: emp.instanceId,
    name: emp.name,
    pnl: realizedPnlAfterComm,
    totalPnl: trader.realizedPnl,
    coin,
    deskX: deskPos.x,
    deskY: deskPos.y,
  });

  return { ok: true, realizedPnl: realizedPnlAfterComm };
}

export function approveTraderOrder(
  state: GameState,
  employeeId: string,
  approvalId: string,
): { ok: boolean; error?: string } {
  const emp = state.employees.find((e) => e.instanceId === employeeId);
  const trader = state.traders[employeeId];
  if (!emp || !trader) return { ok: false, error: 'Trader not found.' };

  const idx = trader.pendingApprovals.findIndex((p) => p.id === approvalId);
  if (idx < 0) return { ok: false, error: 'Pending trade proposal not found.' };

  const [prop] = trader.pendingApprovals.splice(idx, 1);
  return executeTraderOrder(
    state,
    emp,
    trader,
    prop.coin,
    prop.side,
    prop.amountUsdOrCoin,
    'approval',
  );
}

export function rejectTraderOrder(
  state: GameState,
  employeeId: string,
  approvalId: string,
): boolean {
  const trader = state.traders[employeeId];
  if (!trader) return false;
  const idx = trader.pendingApprovals.findIndex((p) => p.id === approvalId);
  if (idx < 0) return false;
  trader.pendingApprovals.splice(idx, 1);
  return true;
}

/**
 * Steps autonomous trading decisions for all hired traders.
 * Traders can experience both winning and losing trades driven by market state & skill.
 */
export function tickTraders(state: GameState): void {
  for (const emp of state.employees) {
    if (emp.role !== 'trader') continue;
    const trader = state.traders[emp.instanceId];
    if (!trader || trader.paused) continue;
    if (emp.taskType === 'walking_to_desk') continue;

    // Drawdown safety check
    const equity = getTraderEquityUsd(state, trader);
    trader.peakEquityUsd = Math.max(trader.peakEquityUsd, equity);
    if (trader.peakEquityUsd > 0) {
      const ddPct = ((trader.peakEquityUsd - equity) / trader.peakEquityUsd) * 100;
      if (ddPct >= trader.maxLossThresholdPct && trader.tradesCount > 0) {
        trader.paused = true;
        pushNotification(
          state,
          'Trader Risk Stop Triggered',
          `${emp.name} paused trading after reaching max drawdown (${ddPct.toFixed(1)}%).`,
          'warning',
          {
            titleKey: 'notif.traderRiskStopTitle',
            messageKey: 'notif.traderRiskStopMsg',
            messageVars: { name: emp.name, pct: ddPct.toFixed(1) },
          },
        );
        continue;
      }
    }

    if (state.time.totalMinutes < trader.nextTradeAtMinutes) continue;
    const freqMinutes =
      trader.riskProfile === 'aggressive'
        ? 120
        : trader.riskProfile === 'balanced'
          ? 180
          : 240;
    trader.nextTradeAtMinutes = state.time.totalMinutes + freqMinutes;

    const coins = trader.preferredCoins.length > 0 ? trader.preferredCoins : CRYPTO_IDS;

    // Check open positions first for take-profit / stop-loss / signal exit
    let closedOne = false;
    for (const coin of coins) {
      const pos = trader.positions[coin];
      if (!pos || pos.amount <= 1e-8) continue;
      const curVal = pos.amount * state.market[coin].currentPrice;
      const pnlPct = pos.costBasisUsd > 0 ? (curVal - pos.costBasisUsd) / pos.costBasisUsd : 0;
      const m = state.market[coin];
      const tpThreshold = trader.riskProfile === 'aggressive' ? 0.06 : 0.035;
      const slThreshold = trader.riskProfile === 'conservative' ? -0.025 : -0.045;

      const shouldSell =
        pnlPct >= tpThreshold ||
        pnlPct <= slThreshold ||
        (m.momentum < -0.01 && Math.random() < 0.65);

      if (shouldSell) {
        if (trader.mode === 'approval') {
          if (trader.pendingApprovals.length < 3) {
            const prop: TraderPendingApproval = {
              id: generateId('tprop'),
              traderId: emp.instanceId,
              coin,
              side: 'SELL',
              amountUsdOrCoin: pos.amount,
              estimatedCostUsd: curVal,
              reason: pnlPct >= 0 ? 'Take-profit target reached' : 'Stop-loss / bearish signal',
              riskNote: `Est. PnL: ${pnlPct >= 0 ? '+' : ''}${(pnlPct * 100).toFixed(1)}%`,
              createdAtMinutes: state.time.totalMinutes,
            };
            trader.pendingApprovals.push(prop);
          }
        } else {
          executeTraderOrder(state, emp, trader, coin, 'SELL', pos.amount, 'auto');
        }
        closedOne = true;
        break;
      }
    }

    if (closedOne) continue;

    // Otherwise evaluate a BUY entry on preferred coins
    const exposureRatio = trader.maxExposurePct / 100;
    const totalEquity = Math.max(1, equity);
    const currentInvested = Math.max(0, totalEquity - trader.allocatedCash);
    if (currentInvested / totalEquity >= exposureRatio || trader.allocatedCash < 50) {
      continue;
    }

    // Score coins using real market momentum/sentiment + realistic trader forecast noise
    let bestCoin: CryptoId = coins[0];
    let bestScore = -Infinity;
    const skillEdge = (trader.winRate - 50) / 100; // e.g. -0.08 to +0.20

    for (const coin of coins) {
      const m = state.market[coin];
      const cDef = CRYPTO_MAP[coin];
      const underVal = Math.log(cDef.initialPrice / Math.max(0.01, m.currentPrice));
      const trueSignal = m.momentum * 4 + m.sentiment * 0.4 + underVal * 0.25;
      const noise = (Math.random() - 0.5) * (0.9 - skillEdge);
      const score = trueSignal + noise;
      if (score > bestScore) {
        bestScore = score;
        bestCoin = coin;
      }
    }

    if (bestScore > 0.05) {
      const sizeFraction =
        trader.riskProfile === 'aggressive'
          ? 0.45
          : trader.riskProfile === 'balanced'
            ? 0.35
            : 0.22;
      const orderUsd = Math.min(trader.allocatedCash, Math.max(25, trader.allocatedCash * sizeFraction));

      if (trader.mode === 'approval') {
        if (trader.pendingApprovals.length < 3) {
          const prop: TraderPendingApproval = {
            id: generateId('tprop'),
            traderId: emp.instanceId,
            coin: bestCoin,
            side: 'BUY',
            amountUsdOrCoin: orderUsd,
            estimatedCostUsd: orderUsd,
            reason: `${trader.strategy} entry signal on ${bestCoin}`,
            riskNote: `Risk: ${trader.riskProfile} • Size: $${orderUsd.toFixed(0)}`,
            createdAtMinutes: state.time.totalMinutes,
          };
          trader.pendingApprovals.push(prop);
        }
      } else {
        executeTraderOrder(state, emp, trader, bestCoin, 'BUY', orderUsd, 'auto');
      }
    }
  }
}
