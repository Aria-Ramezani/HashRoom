import { FLOORS, FLOOR_MAP, ROOM_UPGRADES } from '../data/floors';
import { eventBus } from '../game/EventBus';
import { pushNotification } from '../systems/NotificationSystem';
import { buyFloor, buyRoomUpgrade, switchFloor } from '../systems/PropertySystem';
import type { GameState } from '../types/game';
import { escapeHtml, formatUsd, showConfirmDialog } from './utils';

export class PropertyPanel {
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
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
    if (!btn || btn.disabled) return;

    const action = btn.dataset.action;

    if (action === 'switch-floor') {
      const floorId = btn.dataset.floorId!;
      if (switchFloor(state, floorId)) {
        eventBus.emit('sound:play', { key: 'click' });
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'buy-floor') {
      const floorDefId = btn.dataset.floorDefId!;
      const def = FLOOR_MAP[floorDefId];
      if (!def) return;
      showConfirmDialog({
        title: 'Purchase New Floor',
        message: `Buy ${def.name} (${def.width}x${def.height}) for ${formatUsd(def.price, 0)}?`,
        confirmLabel: `Buy (${formatUsd(def.price, 0)})`,
        onConfirm: () => {
          const res = buyFloor(state, floorDefId);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Purchase Failed', res.error ?? 'Cannot buy floor.', 'danger');
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'buy-upgrade') {
      const upgradeId = btn.dataset.upgradeId!;
      const res = buyRoomUpgrade(state, state.activeFloorId, upgradeId);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Upgrade Failed', res.error ?? 'Cannot install upgrade.', 'danger');
      }
      eventBus.emit('state:changed', state);
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const activeFloor =
      state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];

    const ownedFloorsHtml = state.floors
      .map((floor) => {
        const isActive = floor.instanceId === state.activeFloorId;
        const machineCount = floor.objects.reduce(
          (sum, obj) =>
            sum + (obj.category === 'rack' && obj.slots ? obj.slots.filter(Boolean).length : 0),
          0,
        );
        return `
          <div class="pixel-card item-card" style="border-color:${isActive ? 'var(--accent-cyan)' : 'var(--border-pixel)'};">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="item-title">${escapeHtml(floor.name)}</span>
              ${isActive ? '<span class="badge badge-cyan">Active</span>' : ''}
            </div>
            <div class="stat-pills">
              <span class="stat-pill">📐 ${floor.width}x${floor.height}</span>
              <span class="stat-pill">🌡 ${floor.temperature.toFixed(1)}°C</span>
              <span class="stat-pill">⚙ ${machineCount} Machines</span>
              <span class="stat-pill">✨ ${floor.upgrades.length} Upgrades</span>
            </div>
            <div class="item-card-footer">
              <span class="item-desc">${floor.objects.length} placed objects</span>
              <button class="btn btn-sm ${isActive ? '' : 'btn-primary'}"
                data-action="switch-floor" data-floor-id="${floor.instanceId}"
                ${isActive ? 'disabled' : ''}>
                ${isActive ? 'Viewing' : 'Switch to Floor'}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const availableFloorsHtml = FLOORS.filter((f) => f.price > 0)
      .map((f) => {
        const canAfford = state.cash >= f.price;
        return `
          <div class="pixel-card item-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="item-title">${escapeHtml(f.name)}</span>
              <span class="badge badge-amber">${f.width}x${f.height}</span>
            </div>
            <p class="item-desc">${escapeHtml(f.description)}</p>
            <div class="stat-pills">
              <span class="stat-pill">🌡 Ambient: ${f.ambientTemp}°C</span>
              <span class="stat-pill">📦 ${f.width * f.height} Cells</span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(f.price, 0)}</span>
              <button class="btn btn-sm btn-primary"
                data-action="buy-floor" data-floor-def-id="${f.id}"
                ${canAfford ? '' : 'disabled'}>
                ${canAfford ? 'Purchase Floor' : 'Need Cash'}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const upgradesHtml = ROOM_UPGRADES.map((u) => {
      const installed = activeFloor ? activeFloor.upgrades.includes(u.id) : false;
      const canAfford = state.cash >= u.price;
      return `
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">${escapeHtml(u.name)}</span>
            ${installed ? '<span class="badge badge-green">Installed</span>' : `<span class="badge badge-purple">${u.effectType}</span>`}
          </div>
          <p class="item-desc">${escapeHtml(u.description)}</p>
          <div class="item-card-footer">
            <span class="price-tag">${formatUsd(u.price, 0)}</span>
            <button class="btn btn-sm ${installed ? '' : 'btn-primary'}"
              data-action="buy-upgrade" data-upgrade-id="${u.id}"
              ${installed || !canAfford ? 'disabled' : ''}>
              ${installed ? 'Installed' : canAfford ? 'Install on Floor' : 'Need Cash'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    this.container.innerHTML = `
      <div>
        <strong style="display:block; margin-bottom:8px;">Owned Floors (${state.floors.length})</strong>
        <div class="grid-cards">${ownedFloorsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Room Upgrades — ${escapeHtml(activeFloor?.name ?? 'Active Floor')}</strong>
        <div class="grid-cards">${upgradesHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Available Expansion Floors</strong>
        <div class="grid-cards">${availableFloorsHtml}</div>
      </div>
    `;
  }
}
