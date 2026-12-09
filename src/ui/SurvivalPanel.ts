import { ACHIEVEMENTS } from '../data/achievements';
import { CRYPTOCURRENCIES } from '../data/cryptocurrencies';
import { FOOD_MAP } from '../data/foods';
import { eventBus } from '../game/EventBus';
import { consumeFood } from '../systems/HungerSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatNumber,
  formatUsd,
} from './utils';

function formatPlayTime(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export class SurvivalPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container = null;
    this.stateRef = null;
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-eat-id]');
    if (!btn) return;
    const foodId = btn.dataset.eatId!;
    const res = consumeFood(state, foodId);
    if (res.ok) {
      const def = FOOD_MAP[foodId];
      pushNotification(
        state,
        'Refreshed!',
        `Ate ${def?.name ?? 'food'} (+${def?.hungerRestore ?? 0} Hunger).`,
        'success',
      );
      eventBus.emit('state:changed', state);
    } else {
      eventBus.emit('sound:play', { key: 'error' });
      pushNotification(state, 'Cannot Eat', res.error ?? 'Failed.', 'danger');
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const hunger = Math.max(0, Math.min(100, Math.round(state.hunger)));
    const health = Math.max(0, Math.min(100, Math.round(state.health)));
    const hungerStatus =
      hunger <= 0
        ? 'STARVING! Health is dropping!'
        : hunger <= 25
          ? 'Very Hungry — Eat soon!'
          : hunger >= 70
            ? 'Well Fed (Health regenerating)'
            : 'Satisfied';

    const healthStatus =
      health <= 25
        ? 'Critical Condition!'
        : health <= 60
          ? 'Fatigued'
          : 'Healthy';

    const foodEntries = Object.entries(state.inventory.foods).filter(([, qty]) => qty > 0);
    const foodHtml =
      foodEntries.length === 0
        ? '<p class="item-desc">No food in inventory. Buy food in the Shop -> Food & Supplies.</p>'
        : `<div style="display:flex; flex-wrap:wrap; gap:8px;">
            ${foodEntries
              .map(([foodId, qty]) => {
                const def = FOOD_MAP[foodId];
                if (!def) return '';
                return `
                  <button class="btn btn-success btn-sm" data-eat-id="${def.id}" style="gap:8px;">
                    <span style="width:18px; height:18px; display:inline-flex;">${createSpriteImg(def.spriteKey, def.name)}</span>
                    <span>Eat ${escapeHtml(def.name)} (${qty})</span>
                    <span class="badge badge-cyan">+${def.hungerRestore}</span>
                  </button>
                `;
              })
              .join('')}
          </div>`;

    const { stats } = state;

    const achievementsHtml = ACHIEVEMENTS.map((ach) => {
      const unlocked = state.achievementsUnlocked.includes(ach.id);
      return `
        <div class="pixel-card item-card" style="opacity:${unlocked ? '1' : '0.6'}; border-color:${unlocked ? 'var(--accent-amber)' : 'var(--border-pixel)'};">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <span class="item-title">${unlocked ? '🏆' : '🔒'} ${escapeHtml(ach.name)}</span>
            <span class="badge ${unlocked ? 'badge-green' : 'badge-amber'}">${unlocked ? 'Unlocked' : `+${formatUsd(ach.rewardCash, 0)}`}</span>
          </div>
          <p class="item-desc">${escapeHtml(ach.description)}</p>
        </div>
      `;
    }).join('');

    this.container.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px;">
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">🍖 Hunger</span>
            <span class="font-retro" style="font-size:22px;">${hunger}%</span>
          </div>
          <div class="progress-track" style="height:14px;">
            <div class="progress-fill" style="width:${hunger}%; background:${hunger <= 25 ? 'var(--accent-red)' : hunger <= 50 ? 'var(--accent-amber)' : 'var(--accent-green)'};"></div>
          </div>
          <div class="item-desc">${hungerStatus}</div>
        </div>

        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">❤ Health</span>
            <span class="font-retro" style="font-size:22px;">${health}%</span>
          </div>
          <div class="progress-track" style="height:14px;">
            <div class="progress-fill" style="width:${health}%; background:${health <= 30 ? 'var(--accent-red)' : health <= 60 ? 'var(--accent-amber)' : 'var(--accent-cyan)'};"></div>
          </div>
          <div class="item-desc">${healthStatus}</div>
        </div>
      </div>

      <div class="pixel-card item-card">
        <span class="item-title">Quick Eat Supplies</span>
        ${foodHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Career Statistics</strong>
        <div class="grid-summary">
          <div class="summary-card">
            <div class="summary-label">Total Mined</div>
            <div class="summary-value" style="font-size:13px; line-height:1.35;">
              ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(stats.totalCoinsMined[c.id] ?? 0, 2)}`).join(' • ')}
            </div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Total Sold</div>
            <div class="summary-value" style="font-size:13px; line-height:1.35;">
              ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(stats.totalCoinsSold[c.id] ?? 0, 2)}`).join(' • ')}
            </div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Total Trades</div>
            <div class="summary-value">${stats.totalTrades}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Money Earned</div>
            <div class="summary-value" style="color:var(--accent-green);">${formatUsd(stats.totalMoneyEarned)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Electricity Paid</div>
            <div class="summary-value" style="color:var(--accent-amber);">${formatUsd(stats.totalElectricityPaid)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Highest Daily Rev</div>
            <div class="summary-value">${formatUsd(stats.highestDailyRevenue)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Machines Bought</div>
            <div class="summary-value">${stats.totalMachinesPurchased}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Rooms Owned</div>
            <div class="summary-value">${state.floors.length}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Time Played</div>
            <div class="summary-value">${formatPlayTime(stats.totalRealSecondsPlayed)}</div>
          </div>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Achievements (${state.achievementsUnlocked.length} / ${ACHIEVEMENTS.length})</strong>
        <div class="grid-cards">${achievementsHtml}</div>
      </div>
    `;
  }
}
