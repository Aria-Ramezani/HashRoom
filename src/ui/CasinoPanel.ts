import { eventBus } from '../game/EventBus';
import { gameController } from '../game/GameController';
import { t } from '../i18n';
import {
  persistBlackjackRoundToDb,
  persistCasinoExchangeToDb,
  persistRouletteSpinToDb,
} from '../systems/casino/CasinoDbBridge';
import {
  BlackjackEngine,
  EUROPEAN_WHEEL_ORDER,
  RouletteEngine,
  buyChips,
  cashOutChips,
  configureBlackjackRules,
  ensureCasinoState,
  evaluateBlackjackHand,
  getRouletteColor,
  type BlackjackRoundState,
  type Card,
  type RouletteBet,
  type RouletteBetType,
  type RouletteSpinResult,
  type Suit,
} from '../systems/casino/CasinoEngine';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState } from '../types/game';
import { escapeHtml, formatNumber, formatUsd } from './utils';

type CasinoTab = 'lobby' | 'blackjack' | 'roulette' | 'history';

const CHIP_DENOMINATIONS = [1, 5, 25, 100, 500] as const;

const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

const CASINO_STYLE_ID = 'hashroom-casino-styles';

function ensureCasinoStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CASINO_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = CASINO_STYLE_ID;
  style.textContent = `
    .casino-shell {
      display: flex;
      flex-direction: column;
      gap: 12px;
      color: var(--text-main, #e2e8f0);
      font-family: inherit;
    }
    .casino-top-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      background: rgba(10, 18, 32, 0.85);
      border: 1px solid rgba(56, 189, 248, 0.25);
      border-radius: 8px;
    }
    .casino-balances {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
    }
    .casino-bal-pill {
      display: flex;
      flex-direction: column;
      padding: 4px 10px;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 6px;
      min-width: 105px;
    }
    .casino-bal-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #94a3b8;
    }
    .casino-bal-val {
      font-size: 15px;
      font-weight: 700;
      color: #38bdf8;
    }
    .casino-bal-val.chips {
      color: #fbbf24;
    }
    .casino-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .casino-tab-btn {
      padding: 7px 12px;
      border-radius: 6px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: rgba(15, 23, 42, 0.85);
      color: #cbd5e1;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .casino-tab-btn:hover {
      border-color: #38bdf8;
      color: #ffffff;
    }
    .casino-tab-btn.active {
      background: linear-gradient(135deg, #0284c7, #0ea5e9);
      border-color: #38bdf8;
      color: #ffffff;
    }
    .casino-card-box {
      background: rgba(12, 20, 36, 0.88);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 8px;
      padding: 12px;
    }
    .casino-grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 12px;
    }
    .casino-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .casino-chip {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 3px dashed rgba(255, 255, 255, 0.85);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 800;
      color: #fff;
      cursor: pointer;
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.45);
      transition: transform 0.12s ease, box-shadow 0.12s ease;
      user-select: none;
    }
    .casino-chip:hover {
      transform: translateY(-2px);
    }
    .casino-chip.selected {
      outline: 2px solid #fbbf24;
      outline-offset: 2px;
      transform: scale(1.08);
    }
    .casino-chip-1 { background: #475569; }
    .casino-chip-5 { background: #dc2626; }
    .casino-chip-25 { background: #16a34a; }
    .casino-chip-100 { background: #0f172a; border-color: #fbbf24; }
    .casino-chip-500 { background: #7e22ce; }

    /* Blackjack Table */
    .bj-table {
      background: radial-gradient(circle at 50% 30%, #14532d 0%, #064e3b 60%, #022c22 100%);
      border: 3px solid #78350f;
      border-radius: 14px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      box-shadow: inset 0 0 30px rgba(0, 0, 0, 0.55);
    }
    .bj-zone-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #a7f3d0;
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .bj-cards-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      min-height: 86px;
      align-items: center;
    }
    @keyframes bjCardDeal {
      from {
        opacity: 0;
        transform: translateY(-18px) scale(0.88) rotate(-4deg);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1) rotate(0deg);
      }
    }
    .playing-card {
      width: 58px;
      height: 84px;
      border-radius: 6px;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      box-shadow: 0 4px 10px rgba(0, 0, 0, 0.45);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 4px 5px;
      font-weight: 800;
      position: relative;
      animation: bjCardDeal 0.24s ease-out;
      user-select: none;
    }
    .playing-card.red {
      color: #dc2626;
    }
    .playing-card.back {
      background: repeating-linear-gradient(
        45deg,
        #1e3a8a,
        #1e3a8a 6px,
        #1d4ed8 6px,
        #1d4ed8 12px
      );
      border: 2px solid #e2e8f0;
    }
    .playing-card-corner {
      font-size: 12px;
      line-height: 1;
    }
    .playing-card-corner.bottom {
      align-self: flex-end;
      transform: rotate(180deg);
    }
    .playing-card-center {
      font-size: 22px;
      line-height: 1;
      align-self: center;
    }
    .bj-hands-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
    }
    .bj-hand-box {
      flex: 1 1 210px;
      padding: 10px;
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.25);
      border: 2px solid rgba(255, 255, 255, 0.12);
    }
    .bj-hand-box.active {
      border-color: #fbbf24;
      box-shadow: 0 0 14px rgba(251, 191, 36, 0.35);
    }
    .bj-outcome-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .bj-outcome-BLACKJACK, .bj-outcome-WIN { background: #16a34a; color: #fff; }
    .bj-outcome-PUSH { background: #eab308; color: #0f172a; }
    .bj-outcome-LOSS, .bj-outcome-BUST { background: #dc2626; color: #fff; }
    .bj-outcome-PENDING { background: rgba(148, 163, 184, 0.25); color: #e2e8f0; }

    /* Roulette Table */
    .rl-layout {
      display: grid;
      grid-template-columns: minmax(250px, 310px) 1fr;
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 820px) {
      .rl-layout {
        grid-template-columns: 1fr;
      }
    }
    .rl-wheel-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      background: radial-gradient(circle, #064e3b 0%, #022c22 100%);
      border: 2px solid #78350f;
      border-radius: 12px;
      padding: 12px;
    }
    .rl-svg {
      width: 100%;
      max-width: 268px;
      height: auto;
      display: block;
    }
    .rl-recent-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      justify-content: center;
    }
    .rl-num-pill {
      width: 24px;
      height: 24px;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 700;
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.25);
    }
    .rl-num-pill.green { background: #16a34a; }
    .rl-num-pill.red { background: #dc2626; }
    .rl-num-pill.black { background: #111827; }

    .rl-felt {
      background: #064e3b;
      border: 2px solid #78350f;
      border-radius: 10px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow-x: auto;
    }
    .rl-board-grid {
      display: grid;
      grid-template-columns: 38px repeat(12, minmax(28px, 1fr)) 40px;
      gap: 3px;
      min-width: 440px;
    }
    .rl-cell {
      position: relative;
      min-height: 36px;
      border: 1px solid rgba(255, 255, 255, 0.28);
      border-radius: 4px;
      color: #ffffff;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: filter 0.12s ease;
    }
    .rl-cell:hover {
      filter: brightness(1.22);
      border-color: #fbbf24;
    }
    .rl-cell.green { background: #15803d; grid-row: 1 / span 3; }
    .rl-cell.red { background: #b91c1c; }
    .rl-cell.black { background: #111827; }
    .rl-cell.outside { background: rgba(15, 23, 42, 0.55); font-size: 11px; }
    .rl-outside-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      min-width: 440px;
    }
    .rl-outside-row-6 {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 4px;
      min-width: 440px;
    }
    .rl-bet-badge {
      position: absolute;
      top: -5px;
      right: -4px;
      background: #fbbf24;
      color: #0f172a;
      font-size: 9px;
      font-weight: 800;
      padding: 1px 4px;
      border-radius: 999px;
      border: 1px solid #0f172a;
      pointer-events: none;
    }
    .casino-history-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .casino-history-table th,
    .casino-history-table td {
      padding: 6px 8px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.18);
      text-align: start;
    }
    .casino-history-table th {
      color: #94a3b8;
      font-size: 11px;
      text-transform: uppercase;
    }
    @media (max-width: 480px) {
      .playing-card {
        width: 48px;
        height: 70px;
      }
      .playing-card-center {
        font-size: 18px;
      }
    }
  `;
  document.head.appendChild(style);
}

export class CasinoPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;
  private activeTab: CasinoTab = 'lobby';

  private selectedChip = 25;
  private bjBetAmount = 25;
  private lastBjBet = 25;

  private rouletteBets: RouletteBet[] = [];
  private lastRouletteBets: RouletteBet[] = [];
  private isSpinning = false;
  private spinAnimId: number | null = null;
  private wheelAngleDeg = 0;
  private ballAngleDeg = 0;
  private ballRadius = 114;
  private lastSpinResult: RouletteSpinResult | null = null;
  private showBjRules = false;

  public mount(parent: HTMLElement, state: GameState): void {
    ensureCasinoStyles();
    this.container = parent;
    this.stateRef = state;
    ensureCasinoState(state);
    this.renderShell(state);
    parent.addEventListener('click', this.handleClick);
  }

  public unmount(): void {
    this.cancelSpinAnimation();
    this.container?.removeEventListener('click', this.handleClick);
    this.container = null;
    this.stateRef = null;
  }

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;
    ensureCasinoState(state);

    // Update balance pills without tearing down active animations or inputs
    const cashEl = this.container.querySelector<HTMLElement>('[data-casino-cash]');
    const chipsEl = this.container.querySelector<HTMLElement>('[data-casino-chips]');
    if (cashEl && chipsEl) {
      const casino = ensureCasinoState(state);
      cashEl.textContent = formatUsd(state.cash);
      chipsEl.textContent = `${formatNumber(casino.chips, 2)} ${t('casino.chipsUnit')}`;
      return;
    }

    this.renderShell(state);
  }

  private cancelSpinAnimation(): void {
    if (this.spinAnimId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.spinAnimId);
    }
    this.spinAnimId = null;
    this.isSpinning = false;
  }

  private emitStateSaved(state: GameState): void {
    gameController.saveNow();
    eventBus.emit('state:changed', state);
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;

    const target = e.target as HTMLElement;
    const actionEl = target.closest<HTMLElement>('[data-casino-action]');
    if (!actionEl) return;

    const action = actionEl.dataset.casinoAction;
    if (!action) return;

    switch (action) {
      case 'switch-tab': {
        if (this.isSpinning) return;
        const tab = actionEl.dataset.tab as CasinoTab;
        if (tab) {
          this.activeTab = tab;
          eventBus.emit('sound:play', { key: 'click' });
          this.renderShell(state);
        }
        break;
      }

      case 'buy-chips': {
        const raw = actionEl.dataset.amount;
        const inputEl = this.container?.querySelector<HTMLInputElement>(
          '[data-casino-input="exchange"]',
        );
        const amount =
          raw === 'max'
            ? Math.floor(state.cash)
            : raw
              ? Number(raw)
              : Number(inputEl?.value ?? 0);
        const res = buyChips(state, amount);
        if (res.ok) {
          eventBus.emit('sound:play', { key: 'chip_bet' });
          void persistCasinoExchangeToDb(
            'BUY_CHIPS',
            res.amount!,
            `Purchased ${res.amount!.toFixed(2)} Chips`,
          );
          pushNotification(
            state,
            t('casino.chipsPurchasedTitle'),
            t('casino.chipsPurchasedMsg', {
              usd: formatUsd(res.amount!),
              chips: formatNumber(res.amount!, 2),
            }),
            'success',
          );
          this.emitStateSaved(state);
          this.renderShell(state);
        } else {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('casino.exchangeFailedTitle'), res.error ?? t('inventory.actionFailed'), 'danger');
        }
        break;
      }

      case 'cashout-chips': {
        const casino = ensureCasinoState(state);
        const raw = actionEl.dataset.amount;
        const inputEl = this.container?.querySelector<HTMLInputElement>(
          '[data-casino-input="exchange"]',
        );
        const amount =
          raw === 'max'
            ? casino.chips
            : raw
              ? Number(raw)
              : Number(inputEl?.value ?? 0);
        const res = cashOutChips(state, amount);
        if (res.ok) {
          eventBus.emit('sound:play', { key: 'coin' });
          void persistCasinoExchangeToDb(
            'CASH_OUT',
            res.amount!,
            `Cashed out ${res.amount!.toFixed(2)} Chips`,
          );
          pushNotification(
            state,
            t('casino.chipsCashedOutTitle'),
            t('casino.chipsCashedOutMsg', {
              chips: formatNumber(res.amount!, 2),
              usd: formatUsd(res.amount!),
            }),
            'success',
          );
          this.emitStateSaved(state);
          this.renderShell(state);
        } else {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('casino.cashoutFailedTitle'), res.error ?? t('inventory.actionFailed'), 'danger');
        }
        break;
      }

      case 'select-chip': {
        const val = Number(actionEl.dataset.chip);
        if (Number.isFinite(val) && val > 0) {
          this.selectedChip = val;
          eventBus.emit('sound:play', { key: 'click' });
          this.renderShell(state);
        }
        break;
      }

      case 'bj-add-bet': {
        const val = Number(actionEl.dataset.chip ?? this.selectedChip);
        this.bjBetAmount = Math.max(1, Math.round((this.bjBetAmount + val) * 100) / 100);
        eventBus.emit('sound:play', { key: 'chip_bet' });
        this.renderShell(state);
        break;
      }

      case 'bj-clear-bet': {
        this.bjBetAmount = 0;
        eventBus.emit('sound:play', { key: 'click' });
        this.renderShell(state);
        break;
      }

      case 'bj-rebet': {
        this.bjBetAmount = this.lastBjBet;
        eventBus.emit('sound:play', { key: 'chip_bet' });
        this.renderShell(state);
        break;
      }

      case 'bj-toggle-rules': {
        this.showBjRules = !this.showBjRules;
        this.renderShell(state);
        break;
      }

      case 'bj-toggle-s17': {
        const casino = ensureCasinoState(state);
        configureBlackjackRules(state, {
          dealerStandsOnSoft17: !casino.blackjackRules.dealerStandsOnSoft17,
        });
        this.emitStateSaved(state);
        this.renderShell(state);
        break;
      }

      case 'bj-deal': {
        const bet = this.bjBetAmount > 0 ? this.bjBetAmount : this.selectedChip;
        this.lastBjBet = bet;
        const res = BlackjackEngine.startRound(state, bet);
        if (!res.ok) {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('casino.tabBlackjack'), res.error ?? t('casino.cannotDeal'), 'danger');
          return;
        }
        eventBus.emit('sound:play', { key: 'card_deal' });
        if (res.round?.phase === 'SETTLED') {
          this.notifyBlackjackOutcome(state, res.round);
        }
        this.emitStateSaved(state);
        this.renderShell(state);
        break;
      }

      case 'bj-hit': {
        const res = BlackjackEngine.hit(state);
        if (!res.ok) {
          eventBus.emit('sound:play', { key: 'error' });
          return;
        }
        eventBus.emit('sound:play', { key: 'card_deal' });
        if (res.round?.phase === 'SETTLED') {
          this.notifyBlackjackOutcome(state, res.round);
        }
        this.emitStateSaved(state);
        this.renderShell(state);
        break;
      }

      case 'bj-stand': {
        const res = BlackjackEngine.stand(state);
        if (!res.ok) return;
        eventBus.emit('sound:play', { key: 'click' });
        if (res.round?.phase === 'SETTLED') {
          this.notifyBlackjackOutcome(state, res.round);
        }
        this.emitStateSaved(state);
        this.renderShell(state);
        break;
      }

      case 'bj-double': {
        const res = BlackjackEngine.doubleDown(state);
        if (!res.ok) {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('casino.tabBlackjack'), res.error ?? t('casino.cannotDouble'), 'warning');
          return;
        }
        eventBus.emit('sound:play', { key: 'chip_bet' });
        eventBus.emit('sound:play', { key: 'card_deal' });
        if (res.round?.phase === 'SETTLED') {
          this.notifyBlackjackOutcome(state, res.round);
        }
        this.emitStateSaved(state);
        this.renderShell(state);
        break;
      }

      case 'bj-split': {
        const res = BlackjackEngine.split(state);
        if (!res.ok) {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('casino.tabBlackjack'), res.error ?? t('casino.cannotSplit'), 'warning');
          return;
        }
        eventBus.emit('sound:play', { key: 'chip_bet' });
        eventBus.emit('sound:play', { key: 'card_deal' });
        if (res.round?.phase === 'SETTLED') {
          this.notifyBlackjackOutcome(state, res.round);
        }
        this.emitStateSaved(state);
        this.renderShell(state);
        break;
      }

      case 'rl-place-bet': {
        if (this.isSpinning) return;
        const type = actionEl.dataset.betType as RouletteBetType;
        const valStr = actionEl.dataset.betValue;
        const value = valStr !== undefined ? Number(valStr) : undefined;
        const existing = this.rouletteBets.find(
          (b) => b.type === type && b.value === value,
        );
        if (existing) {
          existing.amount += this.selectedChip;
        } else {
          this.rouletteBets.push({ type, value, amount: this.selectedChip });
        }
        eventBus.emit('sound:play', { key: 'chip_bet' });
        this.renderShell(state);
        break;
      }

      case 'rl-undo': {
        if (this.isSpinning || this.rouletteBets.length === 0) return;
        this.rouletteBets.pop();
        eventBus.emit('sound:play', { key: 'click' });
        this.renderShell(state);
        break;
      }

      case 'rl-clear': {
        if (this.isSpinning) return;
        this.rouletteBets = [];
        eventBus.emit('sound:play', { key: 'click' });
        this.renderShell(state);
        break;
      }

      case 'rl-rebet': {
        if (this.isSpinning || this.lastRouletteBets.length === 0) return;
        this.rouletteBets = this.lastRouletteBets.map((b) => ({ ...b }));
        eventBus.emit('sound:play', { key: 'chip_bet' });
        this.renderShell(state);
        break;
      }

      case 'rl-spin': {
        if (this.isSpinning) return;
        const result = RouletteEngine.spin(state, this.rouletteBets);
        if (!result.ok) {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('casino.tabRoulette'), result.error ?? t('casino.cannotSpin'), 'danger');
          return;
        }
        this.lastRouletteBets = this.rouletteBets.map((b) => ({ ...b }));
        this.lastSpinResult = result;
        eventBus.emit('sound:play', { key: 'roulette_spin' });
        void persistRouletteSpinToDb(result);
        this.emitStateSaved(state);
        this.startRouletteAnimation(state, result);
        break;
      }
    }
  };

  private notifyBlackjackOutcome(
    state: GameState,
    round: BlackjackRoundState,
  ): void {
    void persistBlackjackRoundToDb(round);
    const net = round.totalPayout - round.totalWager;
    if (round.totalPayout > round.totalWager) {
      eventBus.emit('sound:play', { key: 'win' });
      pushNotification(
        state,
        t('casino.bjWinTitle'),
        t('casino.bjWinMsg', {
          payout: formatNumber(round.totalPayout, 2),
          net: `+${formatNumber(net, 2)}`,
        }),
        'success',
      );
    } else if (round.totalPayout === round.totalWager) {
      eventBus.emit('sound:play', { key: 'coin' });
      pushNotification(
        state,
        t('casino.bjPushTitle'),
        t('casino.bjPushMsg', { payout: formatNumber(round.totalPayout, 2) }),
        'info',
      );
    } else {
      eventBus.emit('sound:play', { key: 'lose' });
    }
  }

  private startRouletteAnimation(
    state: GameState,
    result: RouletteSpinResult,
  ): void {
    const winningNumber = result.winningNumber!;
    const pocketIndex = EUROPEAN_WHEEL_ORDER.indexOf(winningNumber);
    const sliceDeg = 360 / EUROPEAN_WHEEL_ORDER.length;
    const pocketCenterDeg = pocketIndex * sliceDeg;

    const startWheel = this.wheelAngleDeg % 360;
    const extraSpins = 3 * 360;
    const randomLandingOffset = (pocketIndex * 19) % 360; // deterministic visual offset
    const endWheel = startWheel + extraSpins + randomLandingOffset;

    // Ball must end at exact pocketCenterDeg relative to the rotated wheel
    const startBall = this.ballAngleDeg % 360;
    const targetWorldPocketDeg = (endWheel + pocketCenterDeg) % 360;
    const endBall = targetWorldPocketDeg - 5 * 360;

    this.isSpinning = true;
    this.renderShell(state);

    const durationMs = 2400;
    const startTime = performance.now();

    const tick = (now: number): void => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out
      const ease = 1 - Math.pow(1 - progress, 3);

      this.wheelAngleDeg = startWheel + (endWheel - startWheel) * ease;
      this.ballAngleDeg = startBall + (endBall - startBall) * ease;
      // Ball drops from outer rim (114) into pocket track (91)
      this.ballRadius = progress < 0.65 ? 114 : 114 - ((progress - 0.65) / 0.35) * 23;

      this.updateWheelSvgTransform();

      if (progress < 1) {
        this.spinAnimId = requestAnimationFrame(tick);
      } else {
        this.isSpinning = false;
        this.spinAnimId = null;
        this.wheelAngleDeg = endWheel % 360;
        this.ballAngleDeg = targetWorldPocketDeg;
        this.ballRadius = 91;

        if ((result.totalPayout ?? 0) > 0) {
          eventBus.emit('sound:play', { key: 'win' });
          const colLabel = t(`casino.color_${result.color ?? 'green'}`);
          pushNotification(
            state,
            t('casino.rlResultTitle', { num: winningNumber, color: colLabel }),
            t('casino.rlResultMsg', {
              payout: formatNumber(result.totalPayout!, 2),
              net: `${result.netProfit! >= 0 ? '+' : ''}${formatNumber(result.netProfit!, 2)}`,
            }),
            result.netProfit! >= 0 ? 'success' : 'info',
          );
        } else {
          eventBus.emit('sound:play', { key: 'lose' });
        }

        this.renderShell(state);
      }
    };

    this.spinAnimId = requestAnimationFrame(tick);
  }

  private updateWheelSvgTransform(): void {
    if (!this.container) return;
    const wheelGroup = this.container.querySelector<SVGGElement>('[data-rl-wheel-group]');
    const ballCircle = this.container.querySelector<SVGCircleElement>('[data-rl-ball]');
    if (wheelGroup) {
      wheelGroup.setAttribute(
        'transform',
        `rotate(${this.wheelAngleDeg.toFixed(2)} 140 140)`,
      );
    }
    if (ballCircle) {
      const rad = ((this.ballAngleDeg - 90) * Math.PI) / 180;
      const cx = 140 + this.ballRadius * Math.cos(rad);
      const cy = 140 + this.ballRadius * Math.sin(rad);
      ballCircle.setAttribute('cx', cx.toFixed(2));
      ballCircle.setAttribute('cy', cy.toFixed(2));
    }
  }

  private renderShell(state: GameState): void {
    if (!this.container) return;
    const casino = ensureCasinoState(state);

    let tabHtml = '';
    switch (this.activeTab) {
      case 'lobby':
        tabHtml = this.renderLobby(state);
        break;
      case 'blackjack':
        tabHtml = this.renderBlackjack(state);
        break;
      case 'roulette':
        tabHtml = this.renderRoulette(state);
        break;
      case 'history':
        tabHtml = this.renderHistory(state);
        break;
    }

    this.container.innerHTML = `
      <div class="casino-shell">
        <div class="casino-top-bar">
          <div class="casino-balances">
            <div class="casino-bal-pill">
              <span class="casino-bal-label">${t('casino.cash')}</span>
              <span class="casino-bal-val ltr-num" data-casino-cash>${formatUsd(state.cash)}</span>
            </div>
            <div class="casino-bal-pill">
              <span class="casino-bal-label">${t('casino.chips')}</span>
              <span class="casino-bal-val chips ltr-num" data-casino-chips>${formatNumber(casino.chips, 2)} ${escapeHtml(t('casino.chipsUnit'))}</span>
            </div>
          </div>
          <div class="casino-tabs">
            ${this.tabButton('lobby', t('casino.tabLobby'))}
            ${this.tabButton('blackjack', t('casino.tabBlackjack'))}
            ${this.tabButton('roulette', t('casino.tabRoulette'))}
            ${this.tabButton('history', t('casino.tabHistory'))}
          </div>
        </div>
        <div class="casino-body">${tabHtml}</div>
      </div>
    `;

    if (this.activeTab === 'roulette') {
      this.updateWheelSvgTransform();
    }
  }

  private tabButton(tab: CasinoTab, label: string): string {
    const active = this.activeTab === tab ? 'active' : '';
    return `<button class="casino-tab-btn ${active}" data-casino-action="switch-tab" data-tab="${tab}">${escapeHtml(label)}</button>`;
  }

  private renderLobby(state: GameState): string {
    const casino = ensureCasinoState(state);
    const netProfit = casino.stats.totalWon - casino.stats.totalWagered;

    return `
      <div class="casino-grid-2">
        <div class="casino-card-box">
          <h3 style="margin:0 0 8px 0; color:#fbbf24;">${t('casino.cashierTitle')}</h3>
          <p class="item-desc" style="margin:0 0 10px 0;">
            ${t('casino.cashierDesc')}
          </p>
          <div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
            <input type="number" min="1" step="1" value="100" data-casino-input="exchange"
              style="flex:1; min-width:110px; padding:6px 8px; border-radius:6px; border:1px solid rgba(148,163,184,0.35); background:#0f172a; color:#fff;" />
            <button class="btn btn-primary" data-casino-action="buy-chips">${t('casino.buyChips')}</button>
            <button class="btn" data-casino-action="cashout-chips">${t('casino.cashOut')}</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button class="btn" data-casino-action="buy-chips" data-amount="50">+${formatUsd(50, 0)}</button>
            <button class="btn" data-casino-action="buy-chips" data-amount="250">+${formatUsd(250, 0)}</button>
            <button class="btn" data-casino-action="buy-chips" data-amount="1000">+${formatUsd(1000, 0)}</button>
            <button class="btn" data-casino-action="cashout-chips" data-amount="max">${t('casino.cashOutAll')}</button>
          </div>
        </div>

        <div class="casino-card-box">
          <h3 style="margin:0 0 8px 0; color:#38bdf8;">${t('casino.statsTitle')}</h3>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:13px;">
            <div>${t('casino.roundsPlayed')}: <strong>${casino.stats.roundsPlayed}</strong></div>
            <div>${t('casino.splitCount')}: <strong>${casino.stats.blackjackRounds} / ${casino.stats.rouletteRounds}</strong></div>
            <div>${t('casino.totalWagered')}: <strong>${casino.stats.totalWagered.toFixed(2)}</strong></div>
            <div>${t('casino.totalWon')}: <strong>${casino.stats.totalWon.toFixed(2)}</strong></div>
            <div>${t('casino.netProfit')}: <strong style="color:${netProfit >= 0 ? '#4ade80' : '#f87171'};">${netProfit >= 0 ? '+' : ''}${netProfit.toFixed(2)}</strong></div>
            <div>${t('casino.biggestWin')}: <strong style="color:#fbbf24;">+${casino.stats.biggestWin.toFixed(2)}</strong></div>
          </div>
        </div>
      </div>

      <div class="casino-grid-2" style="margin-top:12px;">
        <div class="casino-card-box">
          <h3 style="margin:0 0 6px 0;">${t('casino.bjTitle')}</h3>
          <p class="item-desc" style="margin:0 0 10px 0;">
            ${t('casino.bjDesc')}
          </p>
          <button class="btn btn-primary" data-casino-action="switch-tab" data-tab="blackjack">
            ${t('casino.playBj')}
          </button>
        </div>

        <div class="casino-card-box">
          <h3 style="margin:0 0 6px 0;">${t('casino.rlTitle')}</h3>
          <p class="item-desc" style="margin:0 0 10px 0;">
            ${t('casino.rlDesc')}
          </p>
          <button class="btn btn-primary" data-casino-action="switch-tab" data-tab="roulette">
            ${t('casino.playRl')}
          </button>
        </div>
      </div>
    `;
  }

  private renderCard(card: Card, hidden = false): string {
    if (hidden) {
      return '<div class="playing-card back" aria-label="Face-down card"></div>';
    }
    const isRed = card.suit === 'hearts' || card.suit === 'diamonds';
    const sym = SUIT_SYMBOLS[card.suit];
    return `
      <div class="playing-card ${isRed ? 'red' : ''}">
        <div class="playing-card-corner">${escapeHtml(card.rank)}<br/>${sym}</div>
        <div class="playing-card-center">${sym}</div>
        <div class="playing-card-corner bottom">${escapeHtml(card.rank)}<br/>${sym}</div>
      </div>
    `;
  }

  private renderChipSelector(): string {
    return `
      <div class="casino-chip-row">
        <span style="font-size:12px; color:#94a3b8;">${escapeHtml(t('casino.chipLabel'))}:</span>
        ${CHIP_DENOMINATIONS.map(
          (val) => `
          <button class="casino-chip casino-chip-${val} ltr-num ${this.selectedChip === val ? 'selected' : ''}"
            data-casino-action="select-chip" data-chip="${val}">$${val}</button>
        `,
        ).join('')}
      </div>
    `;
  }

  private renderBlackjack(state: GameState): string {
    const casino = ensureCasinoState(state);
    const round = casino.activeBlackjack;
    const rules = casino.blackjackRules;
    const inTurn = round && round.phase === 'PLAYER_TURN';

    const dealerCardsHtml = round
      ? round.dealerCards
          .map((c, idx) =>
            this.renderCard(c, round.dealerHoleHidden && idx === 1),
          )
          .join('')
      : `<span style="color:#a7f3d0; font-size:12px;">${escapeHtml(t('casino.bjDealPrompt'))}</span>`;

    const dealerTotalLabel = round
      ? round.dealerHoleHidden
        ? `${evaluateBlackjackHand([round.dealerCards[0]], false).total} + ?`
        : `${evaluateBlackjackHand(round.dealerCards, false).total}`
      : '0';

    const handsHtml = round
      ? round.hands
          .map((h, idx) => {
            const ev = evaluateBlackjackHand(h.cards, h.isFromSplit);
            const isActive = inTurn && idx === round.activeHandIndex;
            const outLabel = t(`casino.outcome.${h.outcome}`);
            return `
              <div class="bj-hand-box ${isActive ? 'active' : ''}">
                <div class="bj-zone-label">
                  <span>${escapeHtml(t('casino.handLabel', { num: round.hands.length > 1 ? idx + 1 : '' }))} • <span class="ltr-num">${formatNumber(ev.total, 0)}</span>${ev.isSoft ? ` (${escapeHtml(t('casino.softLabel'))})` : ''}</span>
                  <span>${escapeHtml(t('casino.bet'))}: <span class="ltr-num">${formatNumber(h.bet, 2)}</span></span>
                  <span class="bj-outcome-badge bj-outcome-${h.outcome}">${escapeHtml(outLabel)}</span>
                </div>
                <div class="bj-cards-row">
                  ${h.cards.map((c) => this.renderCard(c, false)).join('')}
                </div>
              </div>
            `;
          })
          .join('')
      : '';

    const canDouble = inTurn && BlackjackEngine.canDoubleDown(state);
    const canSplit = inTurn && BlackjackEngine.canSplit(state);

    return `
      <div class="bj-table">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div style="font-size:12px; color:#a7f3d0;">
            ${escapeHtml(t('casino.shoeLabel'))}: <strong class="ltr-num">${formatNumber(casino.blackjackShoe.length, 0)} / ${formatNumber(rules.deckCount * 52, 0)}</strong>
            • ${escapeHtml(rules.dealerStandsOnSoft17 ? t('casino.s17Stand') : t('casino.s17Hit'))}
            • ${escapeHtml(t('casino.bjPays'))}
          </div>
          <button class="btn" data-casino-action="bj-toggle-rules">
            ${escapeHtml(this.showBjRules ? t('casino.hideRules') : t('casino.rulesBtn'))}
          </button>
        </div>

        ${
          this.showBjRules
            ? `<div class="casino-card-box" style="background:rgba(15,23,42,0.85);">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                  <span style="font-size:12px;">${escapeHtml(t('casino.dealerSoft17Label'))}: <strong>${escapeHtml(rules.dealerStandsOnSoft17 ? t('casino.standS17') : t('casino.hitH17'))}</strong></span>
                  <button class="btn" data-casino-action="bj-toggle-s17" ${inTurn ? 'disabled' : ''}>${escapeHtml(t('casino.toggleS17'))}</button>
                </div>
              </div>`
            : ''
        }

        <div>
          <div class="bj-zone-label">${escapeHtml(t('casino.dealerHand'))} • ${escapeHtml(t('casino.totalLabel'))}: <strong class="ltr-num">${escapeHtml(dealerTotalLabel)}</strong></div>
          <div class="bj-cards-row">${dealerCardsHtml}</div>
        </div>

        ${handsHtml ? `<div class="bj-hands-grid">${handsHtml}</div>` : ''}

        <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; border-top:1px solid rgba(255,255,255,0.15); padding-top:12px;">
          ${
            inTurn
              ? `<div style="display:flex; flex-wrap:wrap; gap:8px;">
                  <button class="btn btn-primary" data-casino-action="bj-hit">${t('casino.hit')}</button>
                  <button class="btn" data-casino-action="bj-stand">${t('casino.stand')}</button>
                  <button class="btn" data-casino-action="bj-double" ${canDouble ? '' : 'disabled'}>${t('casino.doubleDown')}</button>
                  <button class="btn" data-casino-action="bj-split" ${canSplit ? '' : 'disabled'}>${t('casino.split')}</button>
                </div>`
              : `<div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
                  ${this.renderChipSelector()}
                  <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    <span style="font-size:13px; color:#fbbf24;">${t('casino.bet')}: <strong>${this.bjBetAmount.toFixed(2)}</strong></span>
                    <button class="btn" data-casino-action="bj-add-bet">+${t('casino.chip')}</button>
                    <button class="btn" data-casino-action="bj-rebet">${t('casino.rebet')}</button>
                    <button class="btn" data-casino-action="bj-clear-bet">${t('casino.clear')}</button>
                    <button class="btn btn-primary" data-casino-action="bj-deal">${t('casino.dealHand')}</button>
                  </div>
                </div>`
          }
        </div>
      </div>
    `;
  }

  private renderRouletteWheelSvg(): string {
    const n = EUROPEAN_WHEEL_ORDER.length;
    const sliceAngle = 360 / n;
    const cx = 140;
    const cy = 140;
    const rOuter = 128;
    const rInner = 66;

    const wedges = EUROPEAN_WHEEL_ORDER.map((num, i) => {
      const a0 = ((i - 0.5) * sliceAngle - 90) * (Math.PI / 180);
      const a1 = ((i + 0.5) * sliceAngle - 90) * (Math.PI / 180);
      const x1 = cx + rOuter * Math.cos(a0);
      const y1 = cy + rOuter * Math.sin(a0);
      const x2 = cx + rOuter * Math.cos(a1);
      const y2 = cy + rOuter * Math.sin(a1);
      const x3 = cx + rInner * Math.cos(a1);
      const y3 = cy + rInner * Math.sin(a1);
      const x4 = cx + rInner * Math.cos(a0);
      const y4 = cy + rInner * Math.sin(a0);

      const color = getRouletteColor(num);
      const fill =
        color === 'green' ? '#16a34a' : color === 'red' ? '#dc2626' : '#111827';

      const midA = (i * sliceAngle - 90) * (Math.PI / 180);
      const tx = cx + 111 * Math.cos(midA);
      const ty = cy + 111 * Math.sin(midA);
      const rot = i * sliceAngle;

      return `
        <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z"
          fill="${fill}" stroke="#d4af37" stroke-width="0.8" />
        <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#ffffff" font-size="8" font-weight="700"
          text-anchor="middle" dominant-baseline="central"
          transform="rotate(${rot.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})">${num}</text>
      `;
    }).join('');

    return `
      <svg class="rl-svg" viewBox="0 0 280 280" aria-label="European Roulette Wheel">
        <circle cx="140" cy="140" r="136" fill="#451a03" stroke="#d4af37" stroke-width="3" />
        <g data-rl-wheel-group transform="rotate(${this.wheelAngleDeg.toFixed(2)} 140 140)">
          ${wedges}
          <circle cx="140" cy="140" r="66" fill="#064e3b" stroke="#d4af37" stroke-width="2" />
          <circle cx="140" cy="140" r="24" fill="#d4af37" />
          <line x1="140" y1="90" x2="140" y2="190" stroke="#d4af37" stroke-width="2" />
          <line x1="90" y1="140" x2="190" y2="140" stroke="#d4af37" stroke-width="2" />
        </g>
        <circle data-rl-ball cx="140" cy="26" r="6" fill="#f8fafc" stroke="#0f172a" stroke-width="1.5" />
      </svg>
    `;
  }

  private getBetAmount(type: RouletteBetType, value?: number): number {
    const found = this.rouletteBets.find(
      (b) => b.type === type && b.value === value,
    );
    return found ? found.amount : 0;
  }

  private renderBetBadge(type: RouletteBetType, value?: number): string {
    const amt = this.getBetAmount(type, value);
    if (amt <= 0) return '';
    return `<span class="rl-bet-badge">$${amt}</span>`;
  }

  private renderRoulette(state: GameState): string {
    const casino = ensureCasinoState(state);
    const totalBet = this.rouletteBets.reduce((s, b) => s + b.amount, 0);

    // Build 3 rows x 12 columns (Row 1 = 3,6..36; Row 2 = 2,5..35; Row 3 = 1,4..34)
    const gridCells: string[] = [];
    gridCells.push(
      `<button class="rl-cell green" data-casino-action="rl-place-bet" data-bet-type="straight" data-bet-value="0">
        0 ${this.renderBetBadge('straight', 0)}
      </button>`,
    );

    const rows = [3, 2, 1];
    for (const r of rows) {
      for (let col = 0; col < 12; col += 1) {
        const num = col * 3 + r;
        const color = getRouletteColor(num);
        gridCells.push(
          `<button class="rl-cell ${color}" data-casino-action="rl-place-bet" data-bet-type="straight" data-bet-value="${num}">
            ${num} ${this.renderBetBadge('straight', num)}
          </button>`,
        );
      }
      gridCells.push(
        `<button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="column" data-bet-value="${r}">
          2:1 ${this.renderBetBadge('column', r)}
        </button>`,
      );
    }

    const recentHtml = casino.recentRouletteNumbers
      .slice(0, 14)
      .map((n) => {
        const c = getRouletteColor(n);
        return `<span class="rl-num-pill ${c}">${n}</span>`;
      })
      .join('');

    const resultBanner =
      !this.isSpinning && this.lastSpinResult?.ok
        ? `<div style="font-size:12px; padding:6px 10px; border-radius:6px; background:rgba(15,23,42,0.85); border:1px solid rgba(251,191,36,0.4);">
            ${escapeHtml(t('casino.lastSpinLabel'))}: <strong class="ltr-num">#${this.lastSpinResult.winningNumber} (${t(`casino.color_${this.lastSpinResult.color ?? 'green'}`)})</strong>
            • ${escapeHtml(t('casino.payout'))}: <strong class="ltr-num" style="color:#fbbf24;">${formatNumber(this.lastSpinResult.totalPayout ?? 0, 2)} ${escapeHtml(t('casino.chipsUnit'))}</strong>
          </div>`
        : this.isSpinning
          ? `<div style="font-size:12px; color:#fbbf24;">${escapeHtml(t('casino.spinning'))}</div>`
          : '';

    return `
      <div class="rl-layout">
        <div class="rl-wheel-wrap">
          ${this.renderRouletteWheelSvg()}
          ${resultBanner}
          <div class="rl-recent-strip ltr-num">${recentHtml || `<span style="font-size:11px; color:#a7f3d0;">${escapeHtml(t('casino.noSpins'))}</span>`}</div>
        </div>

        <div style="display:flex; flex-direction:column; gap:10px;">
          <div class="rl-felt">
            <div class="rl-board-grid">${gridCells.join('')}</div>
            <div class="rl-outside-row">
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="dozen" data-bet-value="1">${escapeHtml(t('casino.rlDozen1'))} ${this.renderBetBadge('dozen', 1)}</button>
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="dozen" data-bet-value="2">${escapeHtml(t('casino.rlDozen2'))} ${this.renderBetBadge('dozen', 2)}</button>
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="dozen" data-bet-value="3">${escapeHtml(t('casino.rlDozen3'))} ${this.renderBetBadge('dozen', 3)}</button>
            </div>
            <div class="rl-outside-row-6">
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="low">1-18 ${this.renderBetBadge('low')}</button>
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="even">${escapeHtml(t('casino.rlEven'))} ${this.renderBetBadge('even')}</button>
              <button class="rl-cell red" data-casino-action="rl-place-bet" data-bet-type="red">${escapeHtml(t('casino.color_red'))} ${this.renderBetBadge('red')}</button>
              <button class="rl-cell black" data-casino-action="rl-place-bet" data-bet-type="black">${escapeHtml(t('casino.color_black'))} ${this.renderBetBadge('black')}</button>
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="odd">${escapeHtml(t('casino.rlOdd'))} ${this.renderBetBadge('odd')}</button>
              <button class="rl-cell outside" data-casino-action="rl-place-bet" data-bet-type="high">19-36 ${this.renderBetBadge('high')}</button>
            </div>
          </div>

          <div class="casino-card-box" style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between;">
            ${this.renderChipSelector()}
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
              <span style="font-size:13px; color:#fbbf24;">${t('casino.totalBet')}: <strong>${totalBet.toFixed(2)}</strong></span>
              <button class="btn" data-casino-action="rl-undo" ${this.isSpinning ? 'disabled' : ''}>${t('casino.undo')}</button>
              <button class="btn" data-casino-action="rl-rebet" ${this.isSpinning ? 'disabled' : ''}>${t('casino.rebet')}</button>
              <button class="btn" data-casino-action="rl-clear" ${this.isSpinning ? 'disabled' : ''}>${t('casino.clear')}</button>
              <button class="btn btn-primary" data-casino-action="rl-spin" ${this.isSpinning ? 'disabled' : ''}>
                ${this.isSpinning ? t('casino.spinning') : t('casino.spinWheel')}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderHistory(state: GameState): string {
    const casino = ensureCasinoState(state);

    const roundsRows = casino.rounds
      .slice(0, 20)
      .map(
        (r) => `
        <tr>
          <td><code>${escapeHtml(r.roundId.slice(0, 14))}</code></td>
          <td>${escapeHtml(r.game)}</td>
          <td>${r.wager.toFixed(2)}</td>
          <td>${r.payout.toFixed(2)}</td>
          <td style="color:${r.netProfit >= 0 ? '#4ade80' : '#f87171'};">
            ${r.netProfit >= 0 ? '+' : ''}${r.netProfit.toFixed(2)}
          </td>
          <td>${escapeHtml(r.summary)}</td>
        </tr>
      `,
      )
      .join('');

    const txRows = casino.transactions
      .slice(0, 25)
      .map(
        (tx) => `
        <tr>
          <td>${escapeHtml(tx.type)}</td>
          <td>${escapeHtml(tx.game)}</td>
          <td>${tx.amount.toFixed(2)}</td>
          <td>${tx.balanceAfter.toFixed(2)}</td>
          <td>${escapeHtml(tx.description)}</td>
        </tr>
      `,
      )
      .join('');

    return `
      <div class="casino-card-box" style="margin-bottom:12px;">
        <h3 style="margin:0 0 8px 0; color:#fbbf24;">${t('casino.recentRounds')}</h3>
        <div style="overflow-x:auto;">
          <table class="casino-history-table">
            <thead>
              <tr>
                <th>${t('casino.roundId')}</th>
                <th>${t('casino.game')}</th>
                <th>${t('casino.wager')}</th>
                <th>${t('casino.payout')}</th>
                <th>${t('casino.net')}</th>
                <th>${t('casino.summary')}</th>
              </tr>
            </thead>
            <tbody>
              ${roundsRows || `<tr><td colspan="6" style="color:#94a3b8;">${t('casino.noRounds')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="casino-card-box">
        <h3 style="margin:0 0 8px 0; color:#38bdf8;">${t('casino.ledger')}</h3>
        <div style="overflow-x:auto;">
          <table class="casino-history-table">
            <thead>
              <tr>
                <th>${t('casino.type')}</th>
                <th>${t('casino.source')}</th>
                <th>${t('casino.amount')}</th>
                <th>${t('casino.chipsAfter')}</th>
                <th>${t('casino.details')}</th>
              </tr>
            </thead>
            <tbody>
              ${txRows || `<tr><td colspan="5" style="color:#94a3b8;">${t('casino.noTx')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
}
