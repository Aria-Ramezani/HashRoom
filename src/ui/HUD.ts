import { eventBus } from '../game/EventBus';
import { formatLocalizedDate, getLanguage, t } from '../i18n';
import { getTotalBusinessValue } from '../systems/MarketSystem';
import { getMiningSummary } from '../systems/MiningSystem';
import type { GameSpeed, GameState } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { formatUsd, formatUsdTooltip, formatWatts } from './utils';

export class HUD {
  private el: HTMLElement;

  constructor() {
    this.el = document.createElement('header');
    this.el.className = 'hud-bar';
    this.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-speed]');
      if (!btn) return;
      const speed = Number(btn.dataset.speed) as GameSpeed;
      this.onSetSpeed?.(speed);
    });
  }

  public onSetSpeed: ((speed: GameSpeed) => void) | null = null;

  public getElement(): HTMLElement {
    return this.el;
  }

  public render(state: GameState): void {
    const lang = getLanguage();
    const activeFloor =
      state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
    const mining = getMiningSummary(state);
    const netWorth = getTotalBusinessValue(state);
    const { time, electricity } = state;

    const dateText = formatLocalizedDate(time, lang);
    const statusClass =
      electricity.status === 'ONLINE'
        ? 'badge-green'
        : electricity.status === 'OVERLOADED' || electricity.status === 'SHORTAGE'
          ? 'badge-amber'
          : 'badge-red';
    const statusLed =
      electricity.status === 'ONLINE'
        ? 'led-green'
        : electricity.status === 'OVERLOADED' || electricity.status === 'SHORTAGE'
          ? 'led-amber'
          : 'led-red';

    const statusLabel =
      electricity.status === 'ONLINE'
        ? t('common.online')
        : electricity.status === 'OVERLOADED'
          ? t('common.overloaded')
          : electricity.status === 'SHORTAGE'
            ? t('common.shortage')
            : t('common.disconnected');

    const temp = activeFloor ? activeFloor.temperature : 22;
    const tempColor =
      temp >= 70
        ? 'var(--accent-red)'
        : temp >= 55
          ? 'var(--accent-amber)'
          : 'var(--accent-cyan)';
    const tempText = localizeDigits(`${temp.toFixed(1)}°C`, lang);

    const hungerPct = Math.max(0, Math.min(100, Math.round(state.hunger)));
    const healthPct = Math.max(0, Math.min(100, Math.round(state.health)));
    const hungerColor =
      hungerPct <= 25
        ? 'var(--accent-red)'
        : hungerPct <= 50
          ? 'var(--accent-amber)'
          : 'var(--accent-green)';
    const healthColor =
      healthPct <= 30
        ? 'var(--accent-red)'
        : healthPct <= 60
          ? 'var(--accent-amber)'
          : 'var(--accent-cyan)';

    const speeds: { val: GameSpeed; label: string }[] = [
      { val: 0, label: '||' },
      { val: 1, label: localizeDigits('1x', lang) },
      { val: 2, label: localizeDigits('2x', lang) },
      { val: 4, label: localizeDigits('4x', lang) },
    ];

    this.el.innerHTML = `
      <div class="hud-group hud-group-time">
        <div class="hud-stat hud-stat-calendar">
          <span class="hud-stat-label">${t('hud.calendar')} • ${t('hud.level', { level: state.playerLevel ?? 1 })}</span>
          <span class="hud-stat-value hud-val-cyan">${dateText}</span>
        </div>
        <div class="hud-speed-group">
          ${speeds
            .map(
              (s) =>
                `<button class="hud-speed-btn ${time.speed === s.val ? 'active' : ''}" data-speed="${s.val}">${s.label}</button>`,
            )
            .join('')}
        </div>
      </div>

      <div class="hud-group hud-group-economy">
        <div class="hud-stat hud-stat-economy-cash">
          <span class="hud-stat-label">${t('hud.cash')}</span>
          <span class="hud-stat-value ltr-num" style="color:var(--accent-green);">${formatUsdTooltip(state.cash)}</span>
        </div>
        <div class="hud-stat hud-stat-economy-cash">
          <span class="hud-stat-label">${t('hud.netWorth')}</span>
          <span class="hud-stat-value ltr-num">${formatUsdTooltip(netWorth, 0)}</span>
        </div>
        <div class="hud-stat hud-stat-economy-cash">
          <span class="hud-stat-label">${t('hud.estRevDay')}</span>
          <span class="hud-stat-value ltr-num" style="color:var(--accent-amber);">+${formatUsd(mining.estimatedDailyRevenueUsd)}<span style="font-size:11px;">${t('common.perDay')}</span></span>
        </div>
      </div>

      <div class="hud-group hud-group-vitals">
        <div class="hud-stat hud-stat-power">
          <span class="hud-stat-label">${t('hud.powerLoad')}</span>
          <div class="hud-power-row">
            <span class="hud-stat-value hud-val-compact ltr-num">${formatWatts(electricity.currentDemandWatts)}/${formatWatts(electricity.capacityWatts)}</span>
            <span class="badge ${statusClass}"><span class="led-dot ${statusLed}"></span>${statusLabel}</span>
          </div>
        </div>
        <div class="hud-stat hud-stat-temp">
          <span class="hud-stat-label">${t('hud.roomTemp')}</span>
          <span class="hud-stat-value ltr-num" style="color:${tempColor};">${tempText}</span>
        </div>
        <div class="hud-stat hud-stat-meter">
          <span class="hud-stat-label">${t('hud.hunger', { pct: hungerPct })}</span>
          <div class="hud-bar-mini">
            <div class="hud-bar-fill" style="width:${hungerPct}%; background:${hungerColor};"></div>
          </div>
        </div>
        <div class="hud-stat hud-stat-meter">
          <span class="hud-stat-label">${t('hud.health', { pct: healthPct })}</span>
          <div class="hud-bar-mini">
            <div class="hud-bar-fill" style="width:${healthPct}%; background:${healthColor};"></div>
          </div>
        </div>
      </div>
    `;
  }

  public bindSpeedHandler(state: GameState): void {
    this.onSetSpeed = (speed: GameSpeed) => {
      state.time.speed = speed;
      eventBus.emit('sound:play', { key: 'click' });
      eventBus.emit('state:changed', state);
    };
  }
}
