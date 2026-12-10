import { ACHIEVEMENTS } from '../data/achievements';
import { CRYPTOCURRENCIES } from '../data/cryptocurrencies';
import { FOOD_MAP } from '../data/foods';
import { eventBus } from '../game/EventBus';
import { t } from '../i18n';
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
        t('survival.ateTitle'),
        t('survival.ateMsg', { name: def?.name ?? 'food', restore: def?.hungerRestore ?? 0 }),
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
        ? t('survival.starving')
        : hunger <= 25
          ? t('survival.veryHungry')
          : hunger >= 70
            ? t('survival.wellFed')
            : t('survival.satisfied');

    const healthStatus =
      health <= 25
        ? t('survival.critical')
        : health <= 60
          ? t('survival.fatigued')
          : t('survival.healthy');

    const foodEntries = Object.entries(state.inventory.foods).filter(([, qty]) => qty > 0);
    const foodHtml =
      foodEntries.length === 0
        ? `<p class="item-desc">${t('survival.noFood')}</p>`
        : `<div style="display:flex; flex-wrap:wrap; gap:8px;">
            ${foodEntries
              .map(([foodId, qty]) => {
                const def = FOOD_MAP[foodId];
                if (!def) return '';
                return `
                  <button class="btn btn-success btn-sm" data-eat-id="${def.id}" style="gap:8px;">
                    <span style="width:18px; height:18px; display:inline-flex;">${createSpriteImg(def.spriteKey, def.name)}</span>
                    <span>${escapeHtml(t('survival.eatBtn', { name: def.name, qty }))}</span>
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
            <span class="badge ${unlocked ? 'badge-green' : 'badge-amber'}">${unlocked ? t('survival.unlocked') : `+${formatUsd(ach.rewardCash, 0)}`}</span>
          </div>
          <p class="item-desc">${escapeHtml(ach.description)}</p>
        </div>
      `;
    }).join('');

    this.container.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px;">
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">🍖 ${t('survival.hunger')}</span>
            <span class="font-retro" style="font-size:22px;">${hunger}%</span>
          </div>
          <div class="progress-track" style="height:14px;">
            <div class="progress-fill" style="width:${hunger}%; background:${hunger <= 25 ? 'var(--accent-red)' : hunger <= 50 ? 'var(--accent-amber)' : 'var(--accent-green)'};"></div>
          </div>
          <div class="item-desc">${hungerStatus}</div>
        </div>

        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">❤ ${t('survival.health')}</span>
            <span class="font-retro" style="font-size:22px;">${health}%</span>
          </div>
          <div class="progress-track" style="height:14px;">
            <div class="progress-fill" style="width:${health}%; background:${health <= 30 ? 'var(--accent-red)' : health <= 60 ? 'var(--accent-amber)' : 'var(--accent-cyan)'};"></div>
          </div>
          <div class="item-desc">${healthStatus}</div>
        </div>
      </div>

      <div class="pixel-card item-card">
        <span class="item-title">${t('survival.quickEat')}</span>
        ${foodHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('survival.careerStats')}</strong>
        <div class="grid-summary">
          <div class="summary-card">
            <div class="summary-label">${t('survival.totalMined')}</div>
            <div class="summary-value" style="font-size:13px; line-height:1.35;">
              ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(stats.totalCoinsMined[c.id] ?? 0, 2)}`).join(' • ')}
            </div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.totalSold')}</div>
            <div class="summary-value" style="font-size:13px; line-height:1.35;">
              ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(stats.totalCoinsSold[c.id] ?? 0, 2)}`).join(' • ')}
            </div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.totalTrades')}</div>
            <div class="summary-value">${stats.totalTrades}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.moneyEarned')}</div>
            <div class="summary-value" style="color:var(--accent-green);">${formatUsd(stats.totalMoneyEarned)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.electricityPaid')}</div>
            <div class="summary-value" style="color:var(--accent-amber);">${formatUsd(stats.totalElectricityPaid)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.highestDailyRev')}</div>
            <div class="summary-value">${formatUsd(stats.highestDailyRevenue)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.machinesBought')}</div>
            <div class="summary-value">${stats.totalMachinesPurchased}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.roomsOwned')}</div>
            <div class="summary-value">${state.floors.length}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${t('survival.timePlayed')}</div>
            <div class="summary-value">${formatPlayTime(stats.totalRealSecondsPlayed)}</div>
          </div>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('survival.achievementsTitle', { unlocked: state.achievementsUnlocked.length, total: ACHIEVEMENTS.length })}</strong>
        <div class="grid-cards">${achievementsHtml}</div>
      </div>
    `;
  }
}
