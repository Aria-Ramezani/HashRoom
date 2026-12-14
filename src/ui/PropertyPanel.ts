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
import { escapeHtml, formatNumber, formatUsd, formatWatts, showConfirmDialog } from './utils';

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

    if (action === 'preview-property') {
      const propDefId = btn.dataset.propDefId as PropertyTierId;
      eventBus.emit('property:preview-start', { propertyDefId: propDefId });
      eventBus.emit('sound:play', { key: 'click' });
    } else if (action === 'switch-property') {
      const propId = btn.dataset.propId!;
      if (switchActiveProperty(state, propId)) {
        eventBus.emit('sound:play', { key: 'click' });
        eventBus.emit('state:changed', state);
      }
    } else if (action === 'buy-property') {
      const propDefId = btn.dataset.propDefId as PropertyTierId;
      const def = PROPERTY_MAP[propDefId];
      if (!def) return;
      const pName = tItem('properties', def.id, 'name', def.name);
      showConfirmDialog({
        title: t('property.buyProperty'),
        message: t('property.confirmBuyProp', {
          name: pName,
          yard: `${def.yardWidth}x${def.yardHeight}`,
          floors: def.maxFloors,
          price: formatUsd(def.price, 0),
        }),
        confirmLabel: `${t('common.buy')} (${formatUsd(def.price, 0)})`,
        onConfirm: () => {
          const res = buyProperty(state, propDefId);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(
              state,
              t('notif.purchaseFailedTitle'),
              res.error ?? t('inventory.actionFailed'),
              'danger',
              { titleKey: 'notif.purchaseFailedTitle' },
            );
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
      const fName = tItem('floors', def.id, 'name', def.name);
      showConfirmDialog({
        title: t('property.addFloor'),
        message: t('property.confirmBuyFloor', {
          name: fName,
          size: `${def.width}x${def.height}`,
          price: formatUsd(def.price, 0),
        }),
        confirmLabel: `${t('common.buy')} (${formatUsd(def.price, 0)})`,
        onConfirm: () => {
          const res = buyFloor(state, floorDefId);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(
              state,
              t('notif.purchaseFailedTitle'),
              res.error ?? t('inventory.actionFailed'),
              'danger',
              { titleKey: 'notif.purchaseFailedTitle' },
            );
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'buy-upgrade') {
      const upgradeId = btn.dataset.upgradeId!;
      const res = buyRoomUpgrade(state, state.activeFloorId, upgradeId);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(
          state,
          t('notif.upgradeFailedTitle'),
          res.error ?? t('inventory.actionFailed'),
          'danger',
          { titleKey: 'notif.upgradeFailedTitle' },
        );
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
        const propName = tItem('properties', prop.definitionId, 'name', prop.name);
        return `
          <div class="pixel-card item-card" style="border-color:${isActive ? 'var(--accent-cyan)' : 'var(--border-pixel)'};">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span class="item-title">${escapeHtml(propName)}</span>
              ${isActive ? `<span class="badge badge-cyan">${escapeHtml(t('common.active'))}</span>` : `<span class="badge badge-amber">${escapeHtml(t('property.tierLabel', { tier: def.tier }))}</span>`}
            </div>
            <div class="stat-pills">
              <span class="stat-pill">🏢 ${escapeHtml(t('property.floorsCountPill', { count: prop.floors.length, max: def.maxFloors }))}</span>
              <span class="stat-pill">🌿 ${escapeHtml(t('property.yardSizePill', { size: `${prop.yard.width}x${prop.yard.height}` }))}</span>
              <span class="stat-pill">⚡ <span class="ltr-num">${formatWatts(prop.utilityCapacityWatts)}</span> ${escapeHtml(t('property.gridLabel'))}</span>
              <span class="stat-pill">🚗 ${escapeHtml(t('property.parkingPill', { count: def.carSlots }))}${def.hasHelipad ? ` • 🚁 ${escapeHtml(t('property.helipadLabel'))}` : ''}</span>
            </div>
            <div class="item-card-footer">
              <span class="item-desc">${escapeHtml(t('property.yardUnitsCount', { count: prop.yard.objects.length }))}</span>
              <div class="card-btn-row">
                ${isActive ? `<button class="btn btn-sm btn-success" data-action="open-yard">${escapeHtml(t('property.yardAccess'))}</button>` : ''}
                <button class="btn btn-sm ${isActive ? '' : 'btn-primary'}"
                  data-action="switch-property" data-prop-id="${prop.instanceId}"
                  ${isActive ? 'disabled' : ''}>
                  ${escapeHtml(isActive ? t('common.active') : t('property.switchProperty'))}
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
            <span class="badge ${owned ? 'badge-green' : 'badge-purple'}">${escapeHtml(t('property.tierLabel', { tier: p.tier }))}</span>
          </div>
          <p class="item-desc">${escapeHtml(pDesc)}</p>
          <div class="stat-pills">
            <span class="stat-pill">🏅 ${escapeHtml(t('common.levelReq', { level: p.requiredLevel }))}</span>
            <span class="stat-pill">🏢 ${escapeHtml(t('property.maxFloorsPill', { max: p.maxFloors }))}</span>
            <span class="stat-pill">🌿 ${escapeHtml(t('property.yardSizePill', { size: `${p.yardWidth}x${p.yardHeight}` }))}</span>
            <span class="stat-pill">⚡ <span class="ltr-num">${formatWatts(p.baseUtilityWatts)}</span> ${escapeHtml(t('property.baseGridLabel'))}</span>
            <span class="stat-pill">🚗 ${escapeHtml(t('property.carsPill', { count: p.carSlots }))}${p.hasHelipad ? ` • 🚁 ${escapeHtml(t('property.helipadLabel'))}` : ''}</span>
          </div>
          <div class="item-card-footer">
            <span class="price-tag ltr-num">${p.price === 0 ? escapeHtml(t('property.starterTag')) : formatUsd(p.price, 0)}</span>
            <div class="card-btn-row">
              <button class="btn btn-sm"
                data-action="preview-property" data-prop-def-id="${p.id}">
                👁 ${escapeHtml(t('property.previewBtn'))}
              </button>
              <button class="btn btn-sm ${owned ? '' : 'btn-primary'}"
                data-action="buy-property" data-prop-def-id="${p.id}"
                ${owned || !levelOk || !canAfford ? 'disabled' : ''}>
                ${escapeHtml(
                  owned
                    ? t('common.owned')
                    : !levelOk
                      ? t('common.levelReq', { level: p.requiredLevel })
                      : canAfford
                        ? t('property.buyProperty')
                        : t('common.needCash'),
                )}
              </button>
            </div>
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
        const fTitle = tItem('floors', floor.definitionId, 'name', floor.name);
        return `
          <div class="pixel-card item-card" style="border-color:${isActive ? 'var(--accent-cyan)' : 'var(--border-pixel)'};">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="item-title">${escapeHtml(fTitle)}</span>
              ${isActive ? `<span class="badge badge-cyan">${escapeHtml(t('common.active'))}</span>` : ''}
            </div>
            <div class="stat-pills">
              <span class="stat-pill ltr-num">📐 ${floor.width}x${floor.height}</span>
              <span class="stat-pill ltr-num">🌡 ${floor.temperature.toFixed(1)}°C</span>
              <span class="stat-pill">⚙ <span class="ltr-num">${formatNumber(machineCount, 0)}</span> ${escapeHtml(t('property.machinesWord'))}</span>
              <span class="stat-pill">✨ <span class="ltr-num">${formatNumber(floor.upgrades.length, 0)}</span> ${escapeHtml(t('property.upgradesWord'))}</span>
            </div>
            <div class="item-card-footer">
              <span class="item-desc">${escapeHtml(t('property.placedCount', { count: floor.objects.length }))}</span>
              <button class="btn btn-sm ${isActive ? '' : 'btn-primary'}"
                data-action="switch-floor" data-floor-id="${floor.instanceId}"
                ${isActive ? 'disabled' : ''}>
                ${escapeHtml(isActive ? t('common.active') : t('property.switchFloor'))}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const availableFloorsHtml = FLOORS.filter((f) => f.price > 0)
      .map((f) => {
        const canAfford = state.cash >= f.price;
        const fName = tItem('floors', f.id, 'name', f.name);
        const fDesc = tItem('floors', f.id, 'desc', f.description);
        return `
          <div class="pixel-card item-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="item-title">${escapeHtml(fName)}</span>
              <span class="badge badge-amber ltr-num">${f.width}x${f.height}</span>
            </div>
            <p class="item-desc">${escapeHtml(fDesc)}</p>
            <div class="stat-pills">
              <span class="stat-pill">🌡 ${escapeHtml(t('property.ambientLabel'))}: <span class="ltr-num">${f.ambientTemp}°C</span></span>
              <span class="stat-pill">📦 ${escapeHtml(t('property.cellsLabel', { count: f.width * f.height }))}</span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag ltr-num">${formatUsd(f.price, 0)}</span>
              <button class="btn btn-sm btn-primary"
                data-action="buy-floor" data-floor-def-id="${f.id}"
                ${atMaxFloors || !canAfford ? 'disabled' : ''}>
                ${escapeHtml(atMaxFloors ? t('property.floorCap') : canAfford ? t('property.addFloor') : t('common.needCash'))}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const upgradesHtml = ROOM_UPGRADES.map((u) => {
      const installed = activeFloor ? activeFloor.upgrades.includes(u.id) : false;
      const canAfford = state.cash >= u.price;
      const uName = tItem('roomUpgrades', u.id, 'name', u.name);
      const uDesc = tItem('roomUpgrades', u.id, 'desc', u.description);
      const effLabel = t(`property.upgradeEffects.${u.effectType}`);
      return `
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">${escapeHtml(uName)}</span>
            ${installed ? `<span class="badge badge-green">${escapeHtml(t('common.installed'))}</span>` : `<span class="badge badge-purple">${escapeHtml(effLabel)}</span>`}
          </div>
          <p class="item-desc">${escapeHtml(uDesc)}</p>
          <div class="item-card-footer">
            <span class="price-tag ltr-num">${formatUsd(u.price, 0)}</span>
            <button class="btn btn-sm ${installed ? '' : 'btn-primary'}"
              data-action="buy-upgrade" data-upgrade-id="${u.id}"
              ${installed || !canAfford ? 'disabled' : ''}>
              ${escapeHtml(installed ? t('common.installed') : canAfford ? t('common.install') : t('common.needCash'))}
            </button>
          </div>
        </div>
      `;
    }).join('');

    const activePropDisplayName = tItem('properties', activePropDef.id, 'name', activePropDef.name);
    const activeFloorDisplayName = activeFloor
      ? tItem('floors', activeFloor.definitionId, 'name', activeFloor.name)
      : t('property.activeFloorFallback');

    this.container.innerHTML = `
      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('property.ownedProperties'))} (<span class="ltr-num">${formatNumber(state.properties.length, 0)}</span>)</strong>
        <div class="grid-cards">${ownedPropsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('property.floorsOnProperty'))} — ${escapeHtml(activePropDisplayName)} (<span class="ltr-num">${formatNumber(state.floors.length, 0)}/${formatNumber(activePropDef.maxFloors, 0)}</span>)</strong>
        ${atMaxFloors ? `<p class="item-desc" style="color:var(--accent-amber); margin-bottom:6px;">${escapeHtml(t('property.maxFloorsReached', { max: activePropDef.maxFloors }))}</p>` : ''}
        <div class="grid-cards">${ownedFloorsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('shop.room_upgrades'))} — ${escapeHtml(activeFloorDisplayName)}</strong>
        <div class="grid-cards">${upgradesHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('property.addFloor'))}</strong>
        <div class="grid-cards">${availableFloorsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('property.propertyCatalog'))}</strong>
        <div class="grid-cards">${catalogPropsHtml}</div>
      </div>
    `;
  }
}
