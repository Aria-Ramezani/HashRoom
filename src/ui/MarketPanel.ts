import { MARKET_CONFIG } from '../data/balance';
import { CRYPTOCURRENCIES, CRYPTO_MAP } from '../data/cryptocurrencies';
import { eventBus } from '../game/EventBus';
import { getLanguage, t } from '../i18n';
import {
  buyCrypto,
  calculateBuyUsdForQty,
  calculateMaxBuyQuote,
  calculateMaxSellQuote,
  estimateTradeImpact,
  getPortfolioValue,
  sellCrypto,
} from '../systems/MarketSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { CryptoId, GameState } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatExactUsd,
  formatNumber,
  formatUsd,
  showConfirmDialog,
} from './utils';
import { floorToDecimals, localizeDigits } from '../utils/numberFormat';

type ChartRange = '24H' | '7D' | '30D';
type BuyMode = 'usd' | 'qty';
type SellMode = 'qty' | 'usd';

export class MarketPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;
  private selectedCoin: CryptoId = 'PIXEL';
  private chartRange: ChartRange = '24H';
  private buyMode: BuyMode = 'usd';
  private sellMode: SellMode = 'qty';
  private buyInputValue = '100';
  private sellInputValue = '0';
  private buyUseMax = false;
  private sellUseMax = false;
  private tradeInFlight = false;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
    parent.addEventListener('input', this.handleInput);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container?.removeEventListener('input', this.handleInput);
    this.container = null;
    this.stateRef = null;
  }

  private handleInput = (e: Event): void => {
    const target = e.target as HTMLInputElement;
    if (target.id === 'market-buy-input') {
      this.buyInputValue = target.value;
      this.buyUseMax = false;
      this.updateTradePreviews();
    } else if (target.id === 'market-sell-input') {
      this.sellInputValue = target.value;
      this.sellUseMax = false;
      this.updateTradePreviews();
    }
  };

  private getBuyQuote(state: GameState): { usdToSpend: number; fee: number; slippagePct: number; estCoins: number } {
    if (this.buyUseMax) {
      const q = calculateMaxBuyQuote(state, this.selectedCoin, 1);
      return { usdToSpend: q.usdToSpend, fee: q.fee, slippagePct: q.slippagePct, estCoins: q.coinAmount };
    }
    const raw = Number(this.buyInputValue) || 0;
    if (raw <= 0) {
      return { usdToSpend: 0, fee: 0, slippagePct: 0, estCoins: 0 };
    }
    if (this.buyMode === 'usd') {
      const usdToSpend = Math.max(0, raw);
      const { slippagePct, executionPrice } = estimateTradeImpact(state, this.selectedCoin, 'BUY', usdToSpend);
      const fee = usdToSpend * MARKET_CONFIG.transactionFeeRate;
      const estCoins = executionPrice > 0 ? Math.max(0, (usdToSpend - fee) / executionPrice) : 0;
      return { usdToSpend, fee, slippagePct, estCoins };
    }
    const q = calculateBuyUsdForQty(state, this.selectedCoin, raw);
    return { usdToSpend: q.usdToSpend, fee: q.fee, slippagePct: q.slippagePct, estCoins: raw };
  }

  private getSellQuote(state: GameState): { coinAmount: number; fee: number; slippagePct: number; netUsd: number } {
    if (this.sellUseMax) {
      const q = calculateMaxSellQuote(state, this.selectedCoin, 1);
      return { coinAmount: q.coinAmount, fee: q.fee, slippagePct: q.slippagePct, netUsd: q.netUsd };
    }
    const raw = Number(this.sellInputValue) || 0;
    if (raw <= 0) {
      return { coinAmount: 0, fee: 0, slippagePct: 0, netUsd: 0 };
    }
    const spot = state.market[this.selectedCoin].currentPrice;
    const coinAmount = this.sellMode === 'qty' ? raw : spot > 0 ? floorToDecimals(raw / spot, 8) : 0;
    const { slippagePct, executionPrice } = estimateTradeImpact(state, this.selectedCoin, 'SELL', coinAmount * spot);
    const gross = coinAmount * executionPrice;
    const fee = gross * MARKET_CONFIG.transactionFeeRate;
    const netUsd = Math.max(0, gross - fee);
    return { coinAmount, fee, slippagePct, netUsd };
  }

  private updateTradePreviews(): void {
    const state = this.stateRef;
    if (!state || !this.container) return;
    const coinDef = CRYPTO_MAP[this.selectedCoin];

    const lang = getLanguage();
    const buyQ = this.getBuyQuote(state);
    const buyPreview = this.container.querySelector('#market-buy-preview');
    if (buyPreview) {
      buyPreview.textContent = `${t('market.feeLabel', { pct: '1.5' })}: ${formatUsd(buyQ.fee)} • ${t('market.slippageLabel')}: ~${localizeDigits(buyQ.slippagePct.toFixed(2), lang)}% • ${t('market.receiveLabel')}: ~${formatNumber(buyQ.estCoins, 4)} ${coinDef.symbol}`;
    }

    const sellQ = this.getSellQuote(state);
    const sellPreview = this.container.querySelector('#market-sell-preview');
    if (sellPreview) {
      sellPreview.textContent = `${t('market.feeLabel', { pct: '1.5' })}: ${formatUsd(sellQ.fee)} • ${t('market.slippageLabel')}: ~${localizeDigits(sellQ.slippagePct.toFixed(2), lang)}% • ${t('market.netLabel')}: ~${formatUsd(sellQ.netUsd)}`;
    }
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;

    const coinBtn = target.closest<HTMLButtonElement>('[data-coin]');
    if (coinBtn) {
      this.selectedCoin = coinBtn.dataset.coin as CryptoId;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const rangeBtn = target.closest<HTMLButtonElement>('[data-range]');
    if (rangeBtn) {
      this.chartRange = rangeBtn.dataset.range as ChartRange;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const buyModeBtn = target.closest<HTMLButtonElement>('[data-buy-mode]');
    if (buyModeBtn) {
      this.buyMode = buyModeBtn.dataset.buyMode as BuyMode;
      this.buyUseMax = false;
      this.buyInputValue = this.buyMode === 'usd' ? '100' : '10';
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const sellModeBtn = target.closest<HTMLButtonElement>('[data-sell-mode]');
    if (sellModeBtn) {
      this.sellMode = sellModeBtn.dataset.sellMode as SellMode;
      this.sellUseMax = false;
      this.sellInputValue = '0';
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const quickBuy = target.closest<HTMLButtonElement>('[data-buy-pct]');
    if (quickBuy) {
      const pct = Number(quickBuy.dataset.buyPct);
      const quote = calculateMaxBuyQuote(state, this.selectedCoin, pct);
      this.buyUseMax = pct >= 1;
      this.buyInputValue =
        this.buyMode === 'usd'
          ? quote.usdToSpend.toFixed(2)
          : String(floorToDecimals(quote.coinAmount, 6));
      const input = this.container?.querySelector<HTMLInputElement>('#market-buy-input');
      if (input) input.value = this.buyInputValue;
      this.updateTradePreviews();
      return;
    }

    const quickSell = target.closest<HTMLButtonElement>('[data-sell-pct]');
    if (quickSell) {
      const pct = Number(quickSell.dataset.sellPct);
      const quote = calculateMaxSellQuote(state, this.selectedCoin, pct);
      this.sellUseMax = pct >= 1;
      this.sellInputValue =
        this.sellMode === 'qty'
          ? String(floorToDecimals(quote.coinAmount, 8))
          : floorToDecimals(quote.grossUsd, 2).toFixed(2);
      const input = this.container?.querySelector<HTMLInputElement>('#market-sell-input');
      if (input) input.value = this.sellInputValue;
      this.updateTradePreviews();
      return;
    }

    const actionBtn = target.closest<HTMLButtonElement>('[data-trade-action]');
    if (!actionBtn || this.tradeInFlight) return;

    const tradeAction = actionBtn.dataset.tradeAction;
    const coin = this.selectedCoin;
    const coinDef = CRYPTO_MAP[coin];
    const price = state.market[coin].currentPrice;

    if (tradeAction === 'buy') {
      const quote = this.getBuyQuote(state);
      const usd = quote.usdToSpend;
      if (!Number.isFinite(usd) || usd <= 0) {
        pushNotification(state, t('market.invalidAmountTitle'), t('market.invalidBuyMsg'), 'warning', {
          titleKey: 'market.invalidAmountTitle',
          messageKey: 'market.invalidBuyMsg',
        });
        return;
      }
      const idempotencyKey = `ui_buy_${coin}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      showConfirmDialog({
        title: t('market.buyTitle', { symbol: coinDef.symbol }),
        message: t('market.confirmBuyMsg', {
          usd: formatExactUsd(usd),
          fee: formatUsd(quote.fee),
          coins: formatNumber(quote.estCoins, 4),
          symbol: coinDef.symbol,
          price: formatUsd(price),
        }),
        confirmLabel: t('market.confirmBuyBtn'),
        onConfirm: () => {
          if (this.tradeInFlight) return;
          this.tradeInFlight = true;
          try {
            const finalQuote = this.buyUseMax ? calculateMaxBuyQuote(state, coin, 1) : quote;
            const res = buyCrypto(state, coin, finalQuote.usdToSpend, idempotencyKey);
            if (res.ok) {
              this.buyUseMax = false;
              pushNotification(
                state,
                t('market.orderFilledTitle'),
                t('market.orderBoughtMsg', {
                  symbol: coinDef.symbol,
                  usd: formatUsd(finalQuote.usdToSpend),
                }),
                'success',
                {
                  titleKey: 'market.orderFilledTitle',
                  messageKey: 'market.orderBoughtMsg',
                  messageVars: { symbol: coinDef.symbol, usd: formatUsd(finalQuote.usdToSpend) },
                },
              );
              eventBus.emit('state:changed', state);
            } else {
              eventBus.emit('sound:play', { key: 'error' });
              pushNotification(state, t('market.buyFailedTitle'), res.error ?? t('notif.orderFailedTitle'), 'danger', {
                titleKey: 'market.buyFailedTitle',
              });
            }
          } finally {
            this.tradeInFlight = false;
          }
        },
      });
    } else if (tradeAction === 'sell') {
      const quote = this.getSellQuote(state);
      const amount = quote.coinAmount;
      if (!Number.isFinite(amount) || amount <= 0) {
        pushNotification(state, t('market.invalidAmountTitle'), t('market.invalidSellMsg'), 'warning', {
          titleKey: 'market.invalidAmountTitle',
          messageKey: 'market.invalidSellMsg',
        });
        return;
      }
      const idempotencyKey = `ui_sell_${coin}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      showConfirmDialog({
        title: t('market.sellTitle', { symbol: coinDef.symbol }),
        message: t('market.confirmSellMsg', {
          coins: formatNumber(amount, 4),
          symbol: coinDef.symbol,
          price: formatUsd(price),
          net: formatUsd(quote.netUsd),
          fee: formatUsd(quote.fee),
        }),
        confirmLabel: t('market.confirmSellBtn'),
        onConfirm: () => {
          if (this.tradeInFlight) return;
          this.tradeInFlight = true;
          try {
            const finalAmount = this.sellUseMax ? calculateMaxSellQuote(state, coin, 1).coinAmount : amount;
            const res = sellCrypto(state, coin, finalAmount, idempotencyKey);
            if (res.ok) {
              this.sellUseMax = false;
              pushNotification(
                state,
                t('market.coinsSoldTitle'),
                t('market.coinsSoldMsg', {
                  coins: formatNumber(finalAmount, 4),
                  symbol: coinDef.symbol,
                  net: formatUsd(res.netUsd ?? quote.netUsd),
                }),
                'success',
                {
                  titleKey: 'market.coinsSoldTitle',
                  messageKey: 'market.coinsSoldMsg',
                  messageVars: {
                    coins: formatNumber(finalAmount, 4),
                    symbol: coinDef.symbol,
                    net: formatUsd(res.netUsd ?? quote.netUsd),
                  },
                },
              );
              this.sellInputValue = '0';
              eventBus.emit('state:changed', state);
            } else {
              eventBus.emit('sound:play', { key: 'error' });
              pushNotification(state, t('market.sellFailedTitle'), res.error ?? t('notif.orderFailedTitle'), 'danger', {
                titleKey: 'market.sellFailedTitle',
              });
            }
          } finally {
            this.tradeInFlight = false;
          }
        },
      });
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    // Preserve focus if typing inside trade inputs
    const activeEl = document.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.id === 'market-buy-input' || activeEl.id === 'market-sell-input') &&
      this.container.contains(activeEl)
    ) {
      return;
    }

    const coinDef = CRYPTO_MAP[this.selectedCoin];
    const market = state.market[this.selectedCoin];
    const changePct =
      market.previousDayPrice > 0
        ? ((market.currentPrice - market.previousDayPrice) / market.previousDayPrice) * 100
        : 0;
    const changeClass = changePct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)';
    const portfolioUsd = getPortfolioValue(state);

    const eventsHtml =
      state.activeMarketEvents.length > 0
        ? state.activeMarketEvents
            .map((ev) => {
              const evTitle = ev.titleKey ? t(ev.titleKey) : ev.title;
              const evDesc = ev.descriptionKey ? t(ev.descriptionKey) : ev.description;
              return `
          <div class="pixel-card" style="padding:8px 12px; border-color:var(--accent-amber); background:rgba(245,158,11,0.09); display:flex; justify-content:space-between; align-items:center; gap:10px;">
            <div>
              <strong style="color:var(--accent-amber); font-size:12px;">📢 ${escapeHtml(evTitle)} (${ev.coin})</strong>
              <div class="item-desc">${escapeHtml(evDesc)}</div>
            </div>
            <span class="badge badge-amber ltr-num">${escapeHtml(t('market.hoursLeft', { hours: Math.ceil(ev.remainingMinutes / 60) }))}</span>
          </div>
        `;
            })
            .join('')
        : '';

    const coinSelectorHtml = CRYPTOCURRENCIES.map((c) => {
      const m = state.market[c.id];
      const pct =
        m.previousDayPrice > 0
          ? ((m.currentPrice - m.previousDayPrice) / m.previousDayPrice) * 100
          : 0;
      const active = this.selectedCoin === c.id;
      return `
        <button class="pixel-card market-coin-card ${active ? 'active' : ''}" data-coin="${c.id}"
          style="border-color:${active ? 'var(--accent-cyan)' : 'var(--border-pixel)'};">
          <div style="display:flex; align-items:center; gap:6px; margin-bottom:4px;">
            <img src="${createSpriteImg(`coin_${c.id}`, c.id).match(/src="([^"]+)"/)?.[1] ?? ''}" class="pixel-img" style="width:20px; height:20px;" alt="${c.symbol}" />
            <strong style="font-size:13px; color:var(--text-main);">${c.name} (${c.symbol})</strong>
            <span class="badge badge-purple" style="margin-inline-start:auto;">${c.algorithm}</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:baseline;">
            <span class="font-retro ltr-num" style="font-size:21px; color:var(--text-main);">${formatUsd(m.currentPrice)}</span>
            <span class="ltr-num" style="font-size:12px; font-weight:700; color:${pct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">
              ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%
            </span>
          </div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
            ${escapeHtml(t('market.balLabel'))}: <span class="ltr-num">${formatNumber(state.wallets[c.id], 4)} ${c.symbol}</span>
          </div>
        </button>
      `;
    }).join('');

    const pos = state.portfolio?.[this.selectedCoin];
    const heldQty = state.wallets[this.selectedCoin] ?? 0;
    const unrealizedPnl =
      pos && pos.avgEntryPrice > 0 && heldQty > 0
        ? (market.currentPrice - pos.avgEntryPrice) * heldQty
        : 0;
    const realizedPnl = pos?.realizedPnlUsd ?? 0;
    const mktCap = market.marketCap ?? coinDef.initialMarketCap;
    const vol24h = market.volume24h ?? coinDef.initialVolume24h;
    const circSupply = market.circulatingSupply ?? coinDef.circulatingSupply;
    const sentimentVal = market.sentiment ?? 0;
    const sentimentLabel =
      sentimentVal > 0.2 ? t('market.bullish') : sentimentVal < -0.2 ? t('market.bearish') : t('market.neutral');

    const txRows = state.transactions.slice(0, 12).map(
      (tx) => `
      <tr>
        <td>${escapeHtml(tx.dateLabel)}</td>
        <td><span class="badge ${tx.type === 'BUY' ? 'badge-cyan' : 'badge-green'}">${escapeHtml(t(`market.type_${tx.type}`))}</span></td>
        <td>${CRYPTO_MAP[tx.coin]?.symbol ?? tx.coin}</td>
        <td class="ltr-num">${formatNumber(tx.amount, 4)}</td>
        <td class="ltr-num">${formatUsd(tx.pricePerCoin)}</td>
        <td class="ltr-num">${formatUsd(tx.fee)}</td>
        <td class="ltr-num">${tx.slippagePct !== undefined ? `${formatNumber(tx.slippagePct, 2)}%` : '—'}</td>
        <td class="ltr-num">${formatUsd(tx.totalCash)}</td>
      </tr>
    `,
    );

    this.container.innerHTML = `
      ${eventsHtml}
      <div class="market-coin-strip">${coinSelectorHtml}</div>

      <div class="pixel-card" style="padding:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; flex-wrap:wrap; gap:10px;">
            <strong style="font-size:14px;">${coinDef.name} (${coinDef.symbol}) • ${coinDef.algorithm}</strong>
            <span class="ltr-num" style="font-family:var(--font-retro); font-size:20px; color:${changeClass};">
              ${formatUsd(market.currentPrice)} (${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%)
            </span>
          </div>
          <div style="display:flex; gap:6px;">
            ${(['24H', '7D', '30D'] as ChartRange[])
              .map(
                (r) =>
                  `<button class="tab-btn ${this.chartRange === r ? 'active' : ''}" data-range="${r}">${escapeHtml(t(`market.range.${r}`))}</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="market-chart-wrap">
          <canvas id="market-price-chart" class="market-chart-canvas"></canvas>
        </div>
        <div class="stat-pills" style="margin-top:8px;">
          <span class="stat-pill">${escapeHtml(t('market.stat.mcap'))}: <span class="ltr-num">${formatUsd(mktCap, 0)}</span></span>
          <span class="stat-pill">${escapeHtml(t('market.stat.vol24h'))}: <span class="ltr-num">${formatUsd(vol24h, 0)}</span></span>
          <span class="stat-pill">${escapeHtml(t('market.stat.supply'))}: <span class="ltr-num">${formatNumber(circSupply / 1e6, 2)}M / ${formatNumber(coinDef.maxSupply / 1e6, 1)}M</span></span>
          <span class="stat-pill">${escapeHtml(t('market.stat.diff'))}: <span class="ltr-num">${(coinDef.difficulty * market.difficultyMultiplier).toFixed(2)}x</span></span>
          <span class="stat-pill">${escapeHtml(t('market.stat.sentiment'))}: ${escapeHtml(sentimentLabel)}</span>
          <span class="stat-pill">${escapeHtml(t('market.stat.unrlzdPnl'))}: <span class="ltr-num" style="color:${unrealizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">${unrealizedPnl >= 0 ? '+' : ''}${formatUsd(unrealizedPnl)}</span></span>
          <span class="stat-pill">${escapeHtml(t('market.stat.rlzdPnl'))}: <span class="ltr-num" style="color:${realizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">${realizedPnl >= 0 ? '+' : ''}${formatUsd(realizedPnl)}</span></span>
        </div>
      </div>

      <div class="market-trade-grid">
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div class="item-title" style="color:var(--accent-cyan);">${t('market.buyTitle', { symbol: coinDef.symbol })}</div>
            <div style="display:flex; gap:4px;">
              <button class="tab-btn ${this.buyMode === 'usd' ? 'active' : ''}" data-buy-mode="usd">${t('market.usdMode')}</button>
              <button class="tab-btn ${this.buyMode === 'qty' ? 'active' : ''}" data-buy-mode="qty">${t('market.qtyMode')}</button>
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <input id="market-buy-input" type="number" min="0" step="any" class="pixel-input" style="flex:1; min-width:0;" value="${escapeHtml(this.buyInputValue)}" placeholder="${this.buyMode === 'usd' ? t('market.usdMode') : coinDef.symbol}" />
            <button class="btn btn-primary btn-sm" data-trade-action="buy">${t('common.buy')}</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-sm" data-buy-pct="0.25">${t('market.cash25')}</button>
            <button class="btn btn-sm" data-buy-pct="0.5">${t('market.cash50')}</button>
            <button class="btn btn-sm" data-buy-pct="1">${t('market.max')}</button>
          </div>
          <div id="market-buy-preview" class="item-desc"></div>
        </div>

        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div class="item-title" style="color:var(--accent-green);">${t('market.sellTitle', { symbol: coinDef.symbol })}</div>
            <div style="display:flex; gap:4px;">
              <button class="tab-btn ${this.sellMode === 'qty' ? 'active' : ''}" data-sell-mode="qty">${t('market.qtyMode')}</button>
              <button class="tab-btn ${this.sellMode === 'usd' ? 'active' : ''}" data-sell-mode="usd">${t('market.usdMode')}</button>
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <input id="market-sell-input" type="number" min="0" step="any" class="pixel-input" style="flex:1; min-width:0;" value="${escapeHtml(this.sellInputValue)}" placeholder="${this.sellMode === 'qty' ? coinDef.symbol : t('market.usdMode')}" />
            <button class="btn btn-success btn-sm" data-trade-action="sell">${t('common.sell')}</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-sm" data-sell-pct="0.25">${localizeDigits('25%', getLanguage())}</button>
            <button class="btn btn-sm" data-sell-pct="0.5">${localizeDigits('50%', getLanguage())}</button>
            <button class="btn btn-sm" data-sell-pct="1">${t('market.max')}</button>
          </div>
          <div id="market-sell-preview" class="item-desc"></div>
        </div>
      </div>

      <div class="pixel-card" style="padding:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
          <strong>${t('market.portfolioSummary')}</strong>
          <span class="font-retro ltr-num" style="font-size:20px; color:var(--accent-amber);">${t('market.totalValue')}: ${formatUsd(portfolioUsd)}</span>
        </div>
        <div class="grid-summary">
          ${CRYPTOCURRENCIES.map((c) => {
            const bal = state.wallets[c.id];
            const val = bal * state.market[c.id].currentPrice;
            const cPos = state.portfolio?.[c.id];
            const cAvg = cPos?.avgEntryPrice ? `${t('market.stat.avg')} ${formatUsd(cPos.avgEntryPrice)}` : '';
            return `
              <div class="summary-card">
                <div class="summary-label">${c.name} (${c.symbol})</div>
                <div class="summary-value ltr-num" style="font-size:18px;">${formatNumber(bal, 4)}</div>
                <div class="item-desc ltr-num">${formatUsd(val)} ${cAvg ? `• ${cAvg}` : ''}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="pixel-card" style="padding:12px;">
        <strong style="display:block; margin-bottom:8px;">${t('market.recentTx')}</strong>
        ${
          txRows.length === 0
            ? `<p class="item-desc">${t('market.noTrades')}</p>`
            : `<div class="table-scroll">
                <table class="pixel-table">
                  <thead>
                    <tr>
                      <th>${escapeHtml(t('market.txCol.date'))}</th>
                      <th>${escapeHtml(t('market.txCol.type'))}</th>
                      <th>${escapeHtml(t('market.txCol.coin'))}</th>
                      <th>${escapeHtml(t('market.txCol.amount'))}</th>
                      <th>${escapeHtml(t('market.txCol.price'))}</th>
                      <th>${escapeHtml(t('market.txCol.fee'))}</th>
                      <th>${escapeHtml(t('market.txCol.slip'))}</th>
                      <th>${escapeHtml(t('market.txCol.totalUsd'))}</th>
                    </tr>
                  </thead>
                  <tbody>${txRows.join('')}</tbody>
                </table>
              </div>`
        }
      </div>
    `;

    this.updateTradePreviews();
    this.drawChart(state);
  }

  private drawChart(state: GameState): void {
    const canvas = this.container?.querySelector<HTMLCanvasElement>('#market-price-chart');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(160, Math.floor(rect.height));
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const coinDef = CRYPTO_MAP[this.selectedCoin];
    const history = state.market[this.selectedCoin].history;
    const count = this.chartRange === '24H' ? 24 : this.chartRange === '7D' ? 168 : 720;
    const slice = history.slice(-count);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, width, height);

    if (slice.length < 2) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px Inter, Vazirmatn, sans-serif';
      ctx.fillText(t('market.collectingHistory'), 16, height / 2);
      return;
    }

    const prices = slice.map((p) => p.price);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const span = Math.max(0.01, maxP - minP);
    const padX = 52;
    const padY = 18;
    const plotW = width - padX - 16;
    const plotH = height - padY * 2;

    // Grid lines
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px VT323, monospace';
    for (let i = 0; i <= 4; i++) {
      const y = padY + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - 12, y);
      ctx.stroke();
      const val = maxP - (span * i) / 4;
      ctx.fillText(formatUsd(val), 6, y + 4);
    }

    // Price line
    ctx.strokeStyle = coinDef.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    slice.forEach((pt, idx) => {
      const x = padX + (idx / (slice.length - 1)) * plotW;
      const y = padY + plotH - ((pt.price - minP) / span) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}
