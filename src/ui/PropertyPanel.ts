import { FLOORS, FLOOR_MAP, ROOM_UPGRADES } from '../data/floors';
import { PROPERTIES, PROPERTY_MAP } from '../data/properties';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import { pushNotification } from '../systems/NotificationSystem';
import {
  buyFloor,
  buyProperty,
  buyRoomUpgrade,
  getActiveProperty,
  recomputePlayerLevel,
  switchActiveProperty,
  switchFloor,
} from '../systems/PropertySystem';
import type { GameState, PropertyTierId } from '../types/game';
import { escapeHtml, formatUsd, formatWatts, showConfirmDialog } from './utils';

export class PropertyPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

  public onNavigateToYard: (() => void) | null = null;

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

    if (action === 'switch-property') {
      const propId = btn.dataset.propId!;
      if (switchActiveProperty(state, propId)) {
        eventBus.emit('sound:play', { key: 'click' });
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'buy-property') {
      const propDefId = btn.dataset.propDefId as PropertyTierId;
      const def = PROPERTY_MAP[propDefId];
      if (!def) return;
      showConfirmDialog({
        title: t('property.buyProperty'),
        message: `${def.name} (${def.yardWidth}x${def.yardHeight} yard, max ${def.maxFloors} floors) — ${formatUsd(def.price, 0)}?`,
        confirmLabel: `${t('common.buy')} (${formatUsd(def.price, 0)})`,
        onConfirm: () => {
          const res = buyProperty(state, propDefId);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Purchase Failed', res.error ?? 'Cannot buy property.', 'danger');
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'open-yard') {
      state.viewMode = 'yard';
      eventBus.emit('viewMode:changed', 'yard');
      this.onNavigateToYard?.();
    } else if (action === 'switch-floor') {
      const floorId = btn.dataset.floorId!;
      if (switchFloor(state, floorId)) {
        state.viewMode = 'interior';
        eventBus.emit('viewMode:changed', 'interior');
        eventBus.emit('sound:play', { key: 'click' });
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'buy-floor') {
      const floorDefId = btn.dataset.floorDefId!;
      const def = FLOOR_MAP[floorDefId];
      if (!def) return;
      showConfirmDialog({
        title: t('property.addFloor'),
        message: `${def.name} (${def.width}x${def.height}) — ${formatUsd(def.price, 0)}?`,
        confirmLabel: `${t('common.buy')} (${formatUsd(def.price, 0)})`,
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

    recomputePlayerLevel(state);
    const activeProp = getActiveProperty(state);
    const activePropDef = activeProp ? PROPERTY_MAP[activeProp.definitionId] : PROPERTY_MAP.starter_house;
    const activeFloor =
      state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
    const atMaxFloors = state.floors.length >= activePropDef.maxFloors;

    const ownedPropsHtml = (state.properties ?? [])
      .map((prop) => {
        const def = PROPERTY_MAP[prop.definitionId];
        const isActive = prop.instanceId === state.activePropertyId;
        return `
          <div class="pixel-card item-card" style="border-color:${isActive ? 'var(--accent-cyan)' : 'var(--border-pixel)'};">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span class="item-title">${escapeHtml(prop.name)}</span>
              ${isActive ? `<span class="badge badge-cyan">${t('common.active')}</span>` : `<span class="badge badge-amber">Tier ${def.tier}</span>`}
            </div>
            <div class="stat-pills">
              <span class="stat-pill">🏢 ${prop.floors.length}/${def.maxFloors} Floors</span>
              <span class="stat-pill">🌿 Yard ${prop.yard.width}x${prop.yard.height}</span>
              <span class="stat-pill">⚡ ${formatWatts(prop.utilityCapacityWatts)} Grid</span>
              <span class="stat-pill">🚗 ${def.carSlots} Parking${def.hasHelipad ? ' • 🚁 Helipad' : ''}</span>
            </div>
            <div class="item-card-footer">
              <span class="item-desc">${prop.yard.objects.length} yard units</span>
              <div style="display:flex; gap:6px;">
                ${isActive ? `<button class="btn btn-sm btn-success" data-action="open-yard">${t('property.yardAccess')}</button>` : ''}
                <button class="btn btn-sm ${isActive ? '' : 'btn-primary'}"
                  data-action="switch-property" data-prop-id="${prop.instanceId}"
                  ${isActive ? 'disabled' : ''}>
                  ${isActive ? t('common.active') : t('property.switchProperty')}
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    const catalogPropsHtml = PROPERTIES.map((p) => {
      const owned = state.properties.some((op) => op.definitionId === p.id);
      const levelOk = (state.playerLevel ?? 1) >= p.requiredLevel;
      const canAfford = state.cash >= p.price;
      const pName = tItem('properties', p.id, 'name', p.name);
      const pDesc = tItem('properties', p.id, 'desc', p.description);
      return `
        <div class="pixel-card item-card" style="border-color:${owned ? 'var(--accent-green)' : 'var(--border-pixel)'};">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <span class="item-title">${escapeHtml(pName)}</span>
            <span class="badge ${owned ? 'badge-green' : 'badge-purple'}">Tier ${p.tier}</span>
          </div>
          <p class="item-desc">${escapeHtml(pDesc)}</p>
          <div class="stat-pills">
            <span class="stat-pill">🏅 Lv. ${p.requiredLevel}</span>
            <span class="stat-pill">🏢 Max ${p.maxFloors} Floors</span>
            <span class="stat-pill">🌿 Yard ${p.yardWidth}x${p.yardHeight}</span>
            <span class="stat-pill">⚡ ${formatWatts(p.baseUtilityWatts)} Base</span>
            <span class="stat-pill">👷 ${p.employeeCapacity} Staff</span>
            <span class="stat-pill">🚗 ${p.carSlots} Cars${p.hasHelipad ? ' • 🚁 Helipad' : ''}</span>
          </div>
          <div class="item-card-footer">
            <span class="price-tag">${p.price === 0 ? 'Starter' : formatUsd(p.price, 0)}</span>
            <button class="btn btn-sm ${owned ? '' : 'btn-primary'}"
              data-action="buy-property" data-prop-def-id="${p.id}"
              ${owned || !levelOk || !canAfford ? 'disabled' : ''}>
              ${
                owned
                  ? t('common.owned')
                  : !levelOk
                    ? t('common.levelReq', { level: p.requiredLevel })
                    : canAfford
                      ? t('property.buyProperty')
                      : t('common.needCash')
              }
            </button>
          </div>
        </div>
      `;
    }).join('');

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
              ${isActive ? `<span class="badge badge-cyan">${t('common.active')}</span>` : ''}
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
                ${isActive ? t('common.active') : 'Switch Floor'}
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
                ${atMaxFloors || !canAfford ? 'disabled' : ''}>
                ${atMaxFloors ? 'Floor Cap' : canAfford ? t('property.addFloor') : t('common.needCash')}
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
            ${installed ? `<span class="badge badge-green">${t('common.installed')}</span>` : `<span class="badge badge-purple">${u.effectType}</span>`}
          </div>
          <p class="item-desc">${escapeHtml(u.description)}</p>
          <div class="item-card-footer">
            <span class="price-tag">${formatUsd(u.price, 0)}</span>
            <button class="btn btn-sm ${installed ? '' : 'btn-primary'}"
              data-action="buy-upgrade" data-upgrade-id="${u.id}"
              ${installed || !canAfford ? 'disabled' : ''}>
              ${installed ? t('common.installed') : canAfford ? 'Install' : t('common.needCash')}
            </button>
          </div>
        </div>
      `;
    }).join('');

    this.container.innerHTML = `
      <div>
        <strong style="display:block; margin-bottom:8px;">${t('property.ownedProperties')} (${state.properties.length})</strong>
        <div class="grid-cards">${ownedPropsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('property.floorsOnProperty')} — ${escapeHtml(activePropDef.name)} (${state.floors.length}/${activePropDef.maxFloors})</strong>
        ${atMaxFloors ? `<p class="item-desc" style="color:var(--accent-amber); margin-bottom:6px;">${t('property.maxFloorsReached', { max: activePropDef.maxFloors })}</p>` : ''}
        <div class="grid-cards">${ownedFloorsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('shop.room_upgrades')} — ${escapeHtml(activeFloor?.name ?? 'Active Floor')}</strong>
        <div class="grid-cards">${upgradesHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('property.addFloor')}</strong>
        <div class="grid-cards">${availableFloorsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('property.propertyCatalog')}</strong>
        <div class="grid-cards">${catalogPropsHtml}</div>
      </div>
    `;
  }
}
