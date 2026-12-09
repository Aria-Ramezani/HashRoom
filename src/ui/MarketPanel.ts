import { MARKET_CONFIG } from '../data/balance';
import { CRYPTOCURRENCIES, CRYPTO_MAP } from '../data/cryptocurrencies';
import { eventBus } from '../game/EventBus';
import { buyCrypto, getPortfolioValue, sellCrypto } from '../systems/MarketSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { CryptoId, GameState } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatNumber,
  formatUsd,
  showConfirmDialog,
} from './utils';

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
      this.updateTradePreviews();
    } else if (target.id === 'market-sell-input') {
      this.sellInputValue = target.value;
      this.updateTradePreviews();
    }
  };

  private estimateSlippagePct(usdSize: number, volume24h: number): number {
    const depth = Math.max(10_000, volume24h * 0.08);
    return Math.min(8, (usdSize / depth) * 100);
  }

  private getBuyUsdAmount(price: number): number {
    const raw = Number(this.buyInputValue) || 0;
    if (this.buyMode === 'usd') return raw;
    return raw * price * (1 + MARKET_CONFIG.transactionFeeRate);
  }

  private getSellCoinAmount(price: number): number {
    const raw = Number(this.sellInputValue) || 0;
    if (this.sellMode === 'qty') return raw;
    return price > 0 ? raw / price : 0;
  }

  private updateTradePreviews(): void {
    const state = this.stateRef;
    if (!state || !this.container) return;
    const market = state.market[this.selectedCoin];
    const price = market.currentPrice;
    const coinDef = CRYPTO_MAP[this.selectedCoin];

    const buyUsd = this.getBuyUsdAmount(price);
    const buyFee = buyUsd * MARKET_CONFIG.transactionFeeRate;
    const buySlip = this.estimateSlippagePct(buyUsd, market.volume24h ?? coinDef.initialVolume24h);
    const estCoins = price > 0 ? Math.max(0, (buyUsd - buyFee) / (price * (1 + buySlip / 100))) : 0;
    const buyPreview = this.container.querySelector('#market-buy-preview');
    if (buyPreview) {
      buyPreview.textContent = `Fee (1.5%): ${formatUsd(buyFee)} • Est. Slippage: ~${buySlip.toFixed(2)}% • Receive: ~${formatNumber(estCoins, 4)} ${coinDef.symbol}`;
    }

    const sellCoins = this.getSellCoinAmount(price);
    const gross = sellCoins * price;
    const sellFee = gross * MARKET_CONFIG.transactionFeeRate;
    const sellSlip = this.estimateSlippagePct(gross, market.volume24h ?? coinDef.initialVolume24h);
    const netUsd = Math.max(0, gross * (1 - sellSlip / 100) - sellFee);
    const sellPreview = this.container.querySelector('#market-sell-preview');
    if (sellPreview) {
      sellPreview.textContent = `Fee (1.5%): ${formatUsd(sellFee)} • Est. Slippage: ~${sellSlip.toFixed(2)}% • Net: ~${formatUsd(netUsd)}`;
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
      this.buyInputValue = this.buyMode === 'usd' ? '100' : '10';
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const sellModeBtn = target.closest<HTMLButtonElement>('[data-sell-mode]');
    if (sellModeBtn) {
      this.sellMode = sellModeBtn.dataset.sellMode as SellMode;
      this.sellInputValue = '0';
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const quickBuy = target.closest<HTMLButtonElement>('[data-buy-pct]');
    if (quickBuy) {
      const pct = Number(quickBuy.dataset.buyPct);
      const price = state.market[this.selectedCoin].currentPrice;
      const usd = state.cash * pct;
      this.buyInputValue =
        this.buyMode === 'usd'
          ? usd.toFixed(2)
          : (price > 0 ? (usd * (1 - MARKET_CONFIG.transactionFeeRate)) / price : 0).toFixed(4);
      const input = this.container?.querySelector<HTMLInputElement>('#market-buy-input');
      if (input) input.value = this.buyInputValue;
      this.updateTradePreviews();
      return;
    }

    const quickSell = target.closest<HTMLButtonElement>('[data-sell-pct]');
    if (quickSell) {
      const pct = Number(quickSell.dataset.sellPct);
      const balance = state.wallets[this.selectedCoin];
      const price = state.market[this.selectedCoin].currentPrice;
      this.sellInputValue =
        this.sellMode === 'qty' ? (balance * pct).toFixed(4) : (balance * pct * price).toFixed(2);
      const input = this.container?.querySelector<HTMLInputElement>('#market-sell-input');
      if (input) input.value = this.sellInputValue;
      this.updateTradePreviews();
      return;
    }

    const actionBtn = target.closest<HTMLButtonElement>('[data-trade-action]');
    if (!actionBtn) return;

    const tradeAction = actionBtn.dataset.tradeAction;
    const coin = this.selectedCoin;
    const coinDef = CRYPTO_MAP[coin];
    const price = state.market[coin].currentPrice;

    if (tradeAction === 'buy') {
      const usd = this.getBuyUsdAmount(price);
      if (!Number.isFinite(usd) || usd <= 0) {
        pushNotification(state, 'Invalid Amount', 'Enter a valid buy amount.', 'warning');
        return;
      }
      const fee = usd * MARKET_CONFIG.transactionFeeRate;
      const estCoins = (usd - fee) / price;
      showConfirmDialog({
        title: `Buy ${coinDef.symbol}`,
        message: `Spend ${formatUsd(usd)} (incl. ${formatUsd(fee)} fee) to buy ~${formatNumber(estCoins, 4)} ${coinDef.symbol} at ${formatUsd(price)}?`,
        confirmLabel: 'Confirm Buy',
        onConfirm: () => {
          const res = buyCrypto(state, coin, usd);
          if (res.ok) {
            pushNotification(state, 'Order Filled', `Bought ${coinDef.symbol} for ${formatUsd(usd)}.`, 'success');
            eventBus.emit('state:changed', state);
          } else {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Buy Failed', res.error ?? 'Order failed.', 'danger');
          }
        },
      });
    } else if (tradeAction === 'sell') {
      const amount = this.getSellCoinAmount(price);
      if (!Number.isFinite(amount) || amount <= 0) {
        pushNotification(state, 'Invalid Amount', 'Enter a valid sell amount.', 'warning');
        return;
      }
      const gross = amount * price;
      const fee = gross * MARKET_CONFIG.transactionFeeRate;
      const net = gross - fee;
      showConfirmDialog({
        title: `Sell ${coinDef.symbol}`,
        message: `Sell ${formatNumber(amount, 4)} ${coinDef.symbol} at ${formatUsd(price)} for ~${formatUsd(net)} net (after ${formatUsd(fee)} fee)?`,
        confirmLabel: 'Confirm Sell',
        onConfirm: () => {
          const res = sellCrypto(state, coin, amount);
          if (res.ok) {
            pushNotification(state, 'Coins Sold', `Sold ${formatNumber(amount, 4)} ${coinDef.symbol} for ${formatUsd(net)}.`, 'success');
            this.sellInputValue = '0';
            eventBus.emit('state:changed', state);
          } else {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Sell Failed', res.error ?? 'Order failed.', 'danger');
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
            .map(
              (ev) => `
          <div class="pixel-card" style="padding:8px 12px; border-color:var(--accent-amber); background:rgba(245,158,11,0.09); display:flex; justify-content:space-between; align-items:center; gap:10px;">
            <div>
              <strong style="color:var(--accent-amber); font-size:12px;">📢 ${escapeHtml(ev.title)} (${ev.coin})</strong>
              <div class="item-desc">${escapeHtml(ev.description)}</div>
            </div>
            <span class="badge badge-amber">${Math.ceil(ev.remainingMinutes / 60)}h left</span>
          </div>
        `,
            )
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
            <span class="badge badge-purple" style="margin-left:auto;">${c.algorithm}</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:baseline;">
            <span class="font-retro" style="font-size:21px; color:var(--text-main);">${formatUsd(m.currentPrice)}</span>
            <span style="font-size:12px; font-weight:700; color:${pct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">
              ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%
            </span>
          </div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
            Bal: ${formatNumber(state.wallets[c.id], 4)} ${c.symbol}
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
      sentimentVal > 0.2 ? 'Bullish' : sentimentVal < -0.2 ? 'Bearish' : 'Neutral';

    const txRows = state.transactions.slice(0, 12).map(
      (tx) => `
      <tr>
        <td>${escapeHtml(tx.dateLabel)}</td>
        <td><span class="badge ${tx.type === 'BUY' ? 'badge-cyan' : 'badge-green'}">${tx.type}</span></td>
        <td>${CRYPTO_MAP[tx.coin]?.symbol ?? tx.coin}</td>
        <td>${formatNumber(tx.amount, 4)}</td>
        <td>${formatUsd(tx.pricePerCoin)}</td>
        <td>${formatUsd(tx.fee)}</td>
        <td>${tx.slippagePct !== undefined ? `${tx.slippagePct.toFixed(2)}%` : '—'}</td>
        <td>${formatUsd(tx.totalCash)}</td>
      </tr>
    `,
    );

    this.container.innerHTML = `
      ${eventsHtml}
      <div class="market-coin-strip">${coinSelectorHtml}</div>

      <div class="pixel-card" style="padding:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
          <div>
            <strong style="font-size:14px;">${coinDef.name} (${coinDef.symbol}) • ${coinDef.algorithm}</strong>
            <span style="margin-left:10px; font-family:var(--font-retro); font-size:20px; color:${changeClass};">
              ${formatUsd(market.currentPrice)} (${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%)
            </span>
          </div>
          <div style="display:flex; gap:6px;">
            ${(['24H', '7D', '30D'] as ChartRange[])
              .map(
                (r) =>
                  `<button class="tab-btn ${this.chartRange === r ? 'active' : ''}" data-range="${r}">${r}</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="market-chart-wrap">
          <canvas id="market-price-chart" class="market-chart-canvas"></canvas>
        </div>
        <div class="stat-pills" style="margin-top:8px;">
          <span class="stat-pill">MCap: ${formatUsd(mktCap, 0)}</span>
          <span class="stat-pill">24h Vol: ${formatUsd(vol24h, 0)}</span>
          <span class="stat-pill">Supply: ${formatNumber(circSupply / 1e6, 2)}M / ${formatNumber(coinDef.maxSupply / 1e6, 1)}M</span>
          <span class="stat-pill">Diff: ${(coinDef.difficulty * market.difficultyMultiplier).toFixed(2)}x</span>
          <span class="stat-pill">Sentiment: ${sentimentLabel}</span>
          <span class="stat-pill">Unrlzd PnL: <span style="color:${unrealizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">${unrealizedPnl >= 0 ? '+' : ''}${formatUsd(unrealizedPnl)}</span></span>
          <span class="stat-pill">Rlzd PnL: <span style="color:${realizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'};">${realizedPnl >= 0 ? '+' : ''}${formatUsd(realizedPnl)}</span></span>
        </div>
      </div>

      <div class="market-trade-grid">
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div class="item-title" style="color:var(--accent-cyan);">Buy ${coinDef.symbol}</div>
            <div style="display:flex; gap:4px;">
              <button class="tab-btn ${this.buyMode === 'usd' ? 'active' : ''}" data-buy-mode="usd">USD</button>
              <button class="tab-btn ${this.buyMode === 'qty' ? 'active' : ''}" data-buy-mode="qty">Qty</button>
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <input id="market-buy-input" type="number" min="0" step="any" class="pixel-input" style="flex:1; min-width:0;" value="${escapeHtml(this.buyInputValue)}" placeholder="${this.buyMode === 'usd' ? 'USD Amount' : `${coinDef.symbol} Qty`}" />
            <button class="btn btn-primary btn-sm" data-trade-action="buy">Buy</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-sm" data-buy-pct="0.25">25% Cash</button>
            <button class="btn btn-sm" data-buy-pct="0.5">50% Cash</button>
            <button class="btn btn-sm" data-buy-pct="1">MAX</button>
          </div>
          <div id="market-buy-preview" class="item-desc"></div>
        </div>

        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div class="item-title" style="color:var(--accent-green);">Sell ${coinDef.symbol}</div>
            <div style="display:flex; gap:4px;">
              <button class="tab-btn ${this.sellMode === 'qty' ? 'active' : ''}" data-sell-mode="qty">Qty</button>
              <button class="tab-btn ${this.sellMode === 'usd' ? 'active' : ''}" data-sell-mode="usd">USD</button>
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <input id="market-sell-input" type="number" min="0" step="any" class="pixel-input" style="flex:1; min-width:0;" value="${escapeHtml(this.sellInputValue)}" placeholder="${this.sellMode === 'qty' ? `${coinDef.symbol} Qty` : 'USD Value'}" />
            <button class="btn btn-success btn-sm" data-trade-action="sell">Sell</button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-sm" data-sell-pct="0.25">25%</button>
            <button class="btn btn-sm" data-sell-pct="0.5">50%</button>
            <button class="btn btn-sm" data-sell-pct="1">MAX</button>
          </div>
          <div id="market-sell-preview" class="item-desc"></div>
        </div>
      </div>

      <div class="pixel-card" style="padding:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
          <strong>Portfolio Summary</strong>
          <span class="font-retro" style="font-size:20px; color:var(--accent-amber);">Total Value: ${formatUsd(portfolioUsd)}</span>
        </div>
        <div class="grid-summary">
          ${CRYPTOCURRENCIES.map((c) => {
            const bal = state.wallets[c.id];
            const val = bal * state.market[c.id].currentPrice;
            const cPos = state.portfolio?.[c.id];
            const cAvg = cPos?.avgEntryPrice ? `Avg ${formatUsd(cPos.avgEntryPrice)}` : '';
            return `
              <div class="summary-card">
                <div class="summary-label">${c.name} (${c.symbol})</div>
                <div class="summary-value" style="font-size:18px;">${formatNumber(bal, 4)}</div>
                <div class="item-desc">${formatUsd(val)} ${cAvg ? `• ${cAvg}` : ''}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="pixel-card" style="padding:12px;">
        <strong style="display:block; margin-bottom:8px;">Recent Transactions</strong>
        ${
          txRows.length === 0
            ? '<p class="item-desc">No trades executed yet.</p>'
            : `<div class="table-scroll">
                <table class="pixel-table">
                  <thead>
                    <tr><th>Date</th><th>Type</th><th>Coin</th><th>Amount</th><th>Price</th><th>Fee</th><th>Slip</th><th>Total USD</th></tr>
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
      ctx.font = '12px Inter, sans-serif';
      ctx.fillText('Collecting market history...', 16, height / 2);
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
