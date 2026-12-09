import { eventBus } from '../game/EventBus';
import { getTotalBusinessValue } from '../systems/MarketSystem';
import { getMiningSummary } from '../systems/MiningSystem';
import type { GameSpeed, GameState } from '../types/game';
import { formatUsd, formatWatts } from './utils';

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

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
    const activeFloor =
      state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
    const mining = getMiningSummary(state);
    const netWorth = getTotalBusinessValue(state);
    const { time, electricity } = state;

    const dateText = `Day ${pad2(time.day)}, Mon ${pad2(time.month)}, Yr ${time.year} • ${pad2(time.hour)}:${pad2(time.minute)}`;
    const statusClass =
      electricity.status === 'ONLINE'
        ? 'badge-green'
        : electricity.status === 'OVERLOADED'
          ? 'badge-amber'
          : 'badge-red';
    const statusLed =
      electricity.status === 'ONLINE'
        ? 'led-green'
        : electricity.status === 'OVERLOADED'
          ? 'led-amber'
          : 'led-red';

    const temp = activeFloor ? activeFloor.temperature : 22;
    const tempColor =
      temp >= 70
        ? 'var(--accent-red)'
        : temp >= 55
          ? 'var(--accent-amber)'
          : 'var(--accent-cyan)';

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
      { val: 1, label: '1x' },
      { val: 2, label: '2x' },
      { val: 4, label: '4x' },
    ];

    this.el.innerHTML = `
      <div class="hud-group hud-group-time">
        <div class="hud-stat hud-stat-calendar">
          <span class="hud-stat-label">Calendar</span>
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
        <div class="hud-stat">
          <span class="hud-stat-label">Cash</span>
          <span class="hud-stat-value" style="color:var(--accent-green);">${formatUsd(state.cash)}</span>
        </div>
        <div class="hud-stat">
          <span class="hud-stat-label">Net Worth</span>
          <span class="hud-stat-value">${formatUsd(netWorth, 0)}</span>
        </div>
        <div class="hud-stat">
          <span class="hud-stat-label">Est. Rev/Day</span>
          <span class="hud-stat-value" style="color:var(--accent-amber);">+${formatUsd(mining.estimatedDailyRevenueUsd)}/d</span>
        </div>
      </div>

      <div class="hud-group hud-group-vitals">
        <div class="hud-stat hud-stat-power">
          <span class="hud-stat-label">Power Load</span>
          <div class="hud-power-row">
            <span class="hud-stat-value hud-val-compact">${formatWatts(electricity.currentDemandWatts)}/${formatWatts(electricity.capacityWatts)}</span>
            <span class="badge ${statusClass}"><span class="led-dot ${statusLed}"></span>${electricity.status}</span>
          </div>
        </div>
        <div class="hud-stat hud-stat-temp">
          <span class="hud-stat-label">Room Temp</span>
          <span class="hud-stat-value" style="color:${tempColor};">${temp.toFixed(1)}°C</span>
        </div>
        <div class="hud-stat hud-stat-meter">
          <span class="hud-stat-label">Hunger ${hungerPct}%</span>
          <div class="hud-bar-mini">
            <div class="hud-bar-fill" style="width:${hungerPct}%; background:${hungerColor};"></div>
          </div>
        </div>
        <div class="hud-stat hud-stat-meter">
          <span class="hud-stat-label">Health ${healthPct}%</span>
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
