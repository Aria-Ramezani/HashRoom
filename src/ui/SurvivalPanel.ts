import { ACHIEVEMENTS } from '../data/achievements';
import { CRYPTOCURRENCIES } from '../data/cryptocurrencies';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { eventBus } from '../game/EventBus';
import { VALID_AVATAR_IDS } from '../game/GameState';
import { getLanguage, t, tItem } from '../i18n';
import { consumeFood } from '../systems/HungerSystem';
import { pushNotification } from '../systems/NotificationSystem';
import { getAllOwnedFloors } from '../systems/PropertySystem';
import { ensureStatsBreakdowns } from '../systems/StatsHelper';
import type { GameState, PlayerAvatarId } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatNumber,
  formatUsd,
} from './utils';

function formatPlayTime(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const lang = getLanguage();
  if (lang === 'fa') {
    const raw =
      h > 0
        ? `${h} ساعت ${m} د ${rem} ث`
        : m > 0
          ? `${m} د ${rem} ث`
          : `${rem} ث`;
    return localizeDigits(raw, 'fa');
  }
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function getDifficultyBadgeClass(difficulty?: string): string {
  switch (difficulty) {
    case 'legendary':
      return 'badge-purple';
    case 'hard':
      return 'badge-red';
    case 'medium':
      return 'badge-amber';
    default:
      return 'badge-green';
  }
}

export class SurvivalPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
    parent.addEventListener('keydown', this.handleKeyDown);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container?.removeEventListener('keydown', this.handleKeyDown);
    this.container = null;
    this.stateRef = null;
  }

  private savePlayerName(state: GameState): void {
    if (!this.container) return;
    const input = this.container.querySelector<HTMLInputElement>('#career-profile-name');
    if (!input) return;
    const trimmed = input.value.trim().slice(0, 24);
    const nextName = trimmed || t('career.defaultName');
    if (!state.profile) {
      state.profile = { name: nextName, avatarId: 'avatar_male_1' };
    } else {
      state.profile.name = nextName;
    }
    input.blur();
    eventBus.emit('sound:play', { key: 'click' });
    eventBus.emit('state:changed', state);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement | null;
    if (target instanceof HTMLInputElement && target.id === 'career-profile-name' && this.stateRef) {
      e.preventDefault();
      this.savePlayerName(this.stateRef);
    }
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;

    const saveNameBtn = target.closest<HTMLButtonElement>('#career-save-name-btn');
    if (saveNameBtn) {
      this.savePlayerName(state);
      return;
    }

    const avatarBtn = target.closest<HTMLButtonElement>('[data-avatar-id]');
    if (avatarBtn) {
      const avatarId = avatarBtn.dataset.avatarId as PlayerAvatarId;
      if ((VALID_AVATAR_IDS as string[]).includes(avatarId)) {
        if (!state.profile) {
          state.profile = { name: t('career.defaultName'), avatarId };
        } else {
          state.profile.avatarId = avatarId;
        }
        eventBus.emit('sound:play', { key: 'click' });
        eventBus.emit('state:changed', state);
      }
      return;
    }

    const btn = target.closest<HTMLButtonElement>('[data-eat-id]');
    if (!btn) return;
    const foodId = btn.dataset.eatId!;
    const res = consumeFood(state, foodId);
    if (res.ok) {
      const def = FOOD_MAP[foodId];
      const foodName = def ? tItem('foods', def.id, 'name', def.name) : t('common.food');
      pushNotification(
        state,
        t('survival.ateTitle'),
        t('survival.ateMsg', { name: foodName, restore: def?.hungerRestore ?? 0 }),
        'success',
        {
          titleKey: 'survival.ateTitle',
          messageKey: 'survival.ateMsg',
          messageVars: { name: def ? `@item:foods:${def.id}` : '@t:common.food', restore: def?.hungerRestore ?? 0 },
        },
      );
      eventBus.emit('state:changed', state);
    } else {
      eventBus.emit('sound:play', { key: 'error' });
      pushNotification(state, t('notif.cannotEatTitle'), res.error ?? t('notif.cannotEatTitle'), 'danger', {
        titleKey: 'notif.cannotEatTitle',
      });
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    // Avoid interrupting typing while the player edits their Career name
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (
      activeEl instanceof HTMLInputElement &&
      activeEl.id === 'career-profile-name' &&
      this.container.contains(activeEl)
    ) {
      return;
    }

    if (!state.profile) {
      state.profile = { name: 'Commander', avatarId: 'avatar_male_1' };
    }
    const { revenueBySource, expensesByCategory } = ensureStatsBreakdowns(state);
    const { stats } = state;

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
                const foodName = tItem('foods', def.id, 'name', def.name);
                return `
                  <button class="btn btn-success btn-sm" data-eat-id="${def.id}" style="gap:8px;">
                    <span style="width:18px; height:18px; display:inline-flex;">${createSpriteImg(def.spriteKey, foodName)}</span>
                    <span>${escapeHtml(t('survival.eatBtn', { name: foodName, qty }))}</span>
                    <span class="badge badge-cyan ltr-num">+${formatNumber(def.hungerRestore, 0)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>`;

    const avatarChoicesHtml = VALID_AVATAR_IDS.map((avatarId) => {
      const selected = state.profile.avatarId === avatarId;
      const label = t(`career.avatars.${avatarId}`);
      return `
        <button
          type="button"
          class="avatar-option ${selected ? 'selected' : ''}"
          data-avatar-id="${avatarId}"
          title="${escapeHtml(label)}"
          aria-label="${escapeHtml(label)}"
        >
          ${createSpriteImg(avatarId, label)}
        </button>
      `;
    }).join('');

    const totalEarned = stats.totalMoneyEarned;
    const totalSpent = stats.totalMoneySpent ?? 0;

    const revenueRows: { label: string; amount: number; color?: string }[] = [
      { label: t('career.revMining'), amount: revenueBySource.mining, color: 'var(--accent-cyan)' },
      {
        label: t('career.revManualTrading'),
        amount: revenueBySource.manualTrading,
        color: revenueBySource.manualTrading >= 0 ? 'var(--accent-green)' : 'var(--accent-red)',
      },
      { label: t('career.revTraders'), amount: revenueBySource.traders, color: 'var(--accent-green)' },
      { label: t('career.revAssetSales'), amount: revenueBySource.assetSales },
      { label: t('career.revAchievements'), amount: revenueBySource.achievements, color: 'var(--accent-amber)' },
      {
        label: t('career.revCasino'),
        amount: revenueBySource.casino,
        color: revenueBySource.casino >= 0 ? 'var(--accent-green)' : 'var(--accent-red)',
      },
    ];

    const expenseRows: { label: string; amount: number; color?: string }[] = [
      { label: t('career.expPayroll'), amount: expensesByCategory.payroll, color: 'var(--accent-amber)' },
      { label: t('career.expCommissions'), amount: expensesByCategory.commissions },
      { label: t('career.expHardware'), amount: expensesByCategory.hardware },
      { label: t('career.expElectricity'), amount: expensesByCategory.electricity, color: 'var(--accent-amber)' },
      { label: t('career.expRepairs'), amount: expensesByCategory.repairs },
      { label: t('career.expProperties'), amount: expensesByCategory.properties },
      { label: t('career.expVehicles'), amount: expensesByCategory.vehicles },
      { label: t('career.expFood'), amount: expensesByCategory.foodAndMedical },
      ...(expensesByCategory.other > 0
        ? [{ label: t('career.expOther'), amount: expensesByCategory.other }]
        : []),
    ];

    const renderBreakdownRows = (rows: { label: string; amount: number; color?: string }[]) =>
      rows
        .map(
          (r) => `
          <div class="breakdown-row">
            <span>${escapeHtml(r.label)}</span>
            <span class="breakdown-val" style="color:${r.color ?? 'var(--text-main)'};">${formatUsd(r.amount)}</span>
          </div>
        `,
        )
        .join('');

    const totalRoomsOwned = getAllOwnedFloors(state).length;

    const achievementsHtml = ACHIEVEMENTS.map((ach) => {
      const unlocked = state.achievementsUnlocked.includes(ach.id);
      const achName = tItem('achievements', ach.id, 'name', ach.name);
      const achDesc = tItem('achievements', ach.id, 'desc', ach.description);
      const diffKey = ach.difficulty ?? 'easy';
      const diffLabel = t(`career.difficulty.${diffKey}`);
      const rewardMachine = ach.rewardMachineDefId ? MACHINE_MAP[ach.rewardMachineDefId] : null;
      const rewardMachineName = rewardMachine
        ? tItem('machines', rewardMachine.id, 'name', rewardMachine.name)
        : '';

      return `
        <div class="pixel-card item-card" style="opacity:${unlocked ? '1' : '0.68'}; border-color:${unlocked ? 'var(--accent-amber)' : 'var(--border-pixel)'};">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
            <span class="item-title">${unlocked ? '🏆' : '🔒'} ${escapeHtml(achName)}</span>
            <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">
              <span class="badge ${getDifficultyBadgeClass(diffKey)}">${escapeHtml(diffLabel)}</span>
              <span class="badge ${unlocked ? 'badge-green' : 'badge-amber'} ltr-num">
                ${unlocked ? t('survival.unlocked') : `+${formatUsd(ach.rewardCash, 0)}`}
              </span>
            </div>
          </div>
          <p class="item-desc">${escapeHtml(achDesc)}</p>
          ${
            rewardMachine
              ? `<div style="margin-top:4px;">
                  <span class="badge badge-cyan">⚡ ${escapeHtml(t('career.rewardMachineBadge', {
                    name: rewardMachineName,
                    hashrate: formatHashrate(rewardMachine.hashrate),
                  }))}</span>
                </div>`
              : ''
          }
        </div>
      `;
    }).join('');

    this.container.innerHTML = `
      <div class="pixel-card career-profile-card">
        <div class="career-profile-top">
          <div class="career-avatar-preview">
            ${createSpriteImg(state.profile.avatarId, state.profile.name)}
          </div>
          <div style="flex:1; min-width:210px; display:flex; flex-direction:column; gap:6px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:16px; color:var(--accent-cyan);">${escapeHtml(state.profile.name)}</strong>
              <span class="badge badge-amber ltr-num">${escapeHtml(t('hud.lvl'))} ${formatNumber(state.playerLevel, 0)}</span>
              <span class="badge badge-green ltr-num">🏆 ${formatNumber(state.achievementsUnlocked.length, 0)} / ${formatNumber(ACHIEVEMENTS.length, 0)}</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <label for="career-profile-name" class="item-desc" style="margin:0;">${escapeHtml(t('career.nameLabel'))}</label>
              <input
                id="career-profile-name"
                type="text"
                maxlength="24"
                class="pixel-input"
                value="${escapeHtml(state.profile.name)}"
                placeholder="${escapeHtml(t('career.namePlaceholder'))}"
                style="flex:1; min-width:140px; max-width:240px;"
              />
              <button id="career-save-name-btn" type="button" class="btn btn-primary btn-sm">${escapeHtml(t('career.saveName'))}</button>
            </div>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px;">
          <span class="summary-label">${escapeHtml(t('career.pickAvatar'))}</span>
          <div class="avatar-picker-grid">${avatarChoicesHtml}</div>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('career.financialOverviewTitle'))}</strong>
        <div class="breakdown-grid">
          <div class="pixel-card item-card" style="border-color:var(--accent-green);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${escapeHtml(t('career.totalEarnedTitle'))}</span>
              <span class="font-retro ltr-num" style="font-size:22px; color:var(--accent-green);">${formatUsd(totalEarned)}</span>
            </div>
            <div class="breakdown-list">${renderBreakdownRows(revenueRows)}</div>
          </div>

          <div class="pixel-card item-card" style="border-color:var(--accent-amber);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="item-title">${escapeHtml(t('career.totalSpentTitle'))}</span>
              <span class="font-retro ltr-num" style="font-size:22px; color:var(--accent-amber);">${formatUsd(totalSpent)}</span>
            </div>
            <div class="breakdown-list">${renderBreakdownRows(expenseRows)}</div>
          </div>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('survival.careerStats'))}</strong>
        <div class="grid-summary">
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.totalMined'))}</div>
            <div class="summary-value-coins ltr-num">
              ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(stats.totalCoinsMined[c.id] ?? 0, 2)}`).join(' • ')}
            </div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.totalSold'))}</div>
            <div class="summary-value-coins ltr-num">
              ${CRYPTOCURRENCIES.map((c) => `${c.symbol} ${formatNumber(stats.totalCoinsSold[c.id] ?? 0, 2)}`).join(' • ')}
            </div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.totalTrades'))}</div>
            <div class="summary-value ltr-num">${formatNumber(stats.totalTrades, 0)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.moneyEarned'))}</div>
            <div class="summary-value ltr-num" style="color:var(--accent-green);">${formatUsd(stats.totalMoneyEarned)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.electricityPaid'))}</div>
            <div class="summary-value ltr-num" style="color:var(--accent-amber);">${formatUsd(stats.totalElectricityPaid)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.highestDailyRev'))}</div>
            <div class="summary-value ltr-num">${formatUsd(stats.highestDailyRevenue)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.machinesBought'))}</div>
            <div class="summary-value ltr-num">${formatNumber(stats.totalMachinesPurchased, 0)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.roomsOwned'))}</div>
            <div class="summary-value ltr-num">${formatNumber(totalRoomsOwned, 0)}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">${escapeHtml(t('survival.timePlayed'))}</div>
            <div class="summary-value ltr-num">${formatPlayTime(stats.totalRealSecondsPlayed)}</div>
          </div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:12px;">
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">🍖 ${escapeHtml(t('survival.hunger'))}</span>
            <span class="font-retro ltr-num" style="font-size:22px;">${formatNumber(hunger, 0)}%</span>
          </div>
          <div class="progress-track" style="height:14px;">
            <div class="progress-fill" style="width:${hunger}%; background:${hunger <= 25 ? 'var(--accent-red)' : hunger <= 50 ? 'var(--accent-amber)' : 'var(--accent-green)'};"></div>
          </div>
          <div class="item-desc">${escapeHtml(hungerStatus)}</div>
        </div>

        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">❤ ${escapeHtml(t('survival.health'))}</span>
            <span class="font-retro ltr-num" style="font-size:22px;">${formatNumber(health, 0)}%</span>
          </div>
          <div class="progress-track" style="height:14px;">
            <div class="progress-fill" style="width:${health}%; background:${health <= 30 ? 'var(--accent-red)' : health <= 60 ? 'var(--accent-amber)' : 'var(--accent-cyan)'};"></div>
          </div>
          <div class="item-desc">${escapeHtml(healthStatus)}</div>
        </div>
      </div>

      <div class="pixel-card item-card">
        <span class="item-title">${escapeHtml(t('survival.quickEat'))}</span>
        ${foodHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('survival.achievementsTitle', { unlocked: state.achievementsUnlocked.length, total: ACHIEVEMENTS.length }))}</strong>
        <div class="grid-cards">${achievementsHtml}</div>
      </div>
    `;
  }
}
