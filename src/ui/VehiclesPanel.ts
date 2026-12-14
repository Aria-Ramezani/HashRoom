import { PROPERTY_MAP } from '../data/properties';
import { VEHICLES, VEHICLE_MAP } from '../data/vehicles';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import { pushNotification } from '../systems/NotificationSystem';
import {
  getActiveProperty,
  getHighestOwnedPropertyTier,
  recomputePlayerLevel,
} from '../systems/PropertySystem';
import { buyVehicle, parkVehicleAtProperty, sellVehicle } from '../systems/VehicleSystem';
import type { GameState } from '../types/game';
import { createSpriteImg, escapeHtml, formatNumber, formatUsd, showConfirmDialog } from './utils';

export class VehiclesPanel {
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
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-veh-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.vehAction;

    if (action === 'buy') {
      const defId = btn.dataset.defId!;
      const def = VEHICLE_MAP[defId];
      if (!def) return;
      const vName = tItem('vehicles', def.id, 'name', def.name);
      showConfirmDialog({
        title: t('vehicles.showroom'),
        message: t('vehicles.confirmBuyMsg', { name: vName, price: formatUsd(def.price, 0) }),
        confirmLabel: `${t('common.buy')} (${formatUsd(def.price, 0)})`,
        onConfirm: () => {
          const res = buyVehicle(state, defId);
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
    } else if (action === 'park-active') {
      const vehId = btn.dataset.vehId!;
      const res = parkVehicleAtProperty(state, vehId, state.activePropertyId);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(
          state,
          t('vehicles.parkingFailedTitle'),
          res.error ?? t('inventory.actionFailed'),
          'danger',
          { titleKey: 'vehicles.parkingFailedTitle' },
        );
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'sell') {
      const vehId = btn.dataset.vehId!;
      const veh = state.vehicles.find((v) => v.instanceId === vehId);
      const def = veh ? VEHICLE_MAP[veh.definitionId] : undefined;
      const vName = def ? tItem('vehicles', def.id, 'name', def.name) : t('vehicles.vehicleFallback');
      showConfirmDialog({
        title: t('selling.confirmSellTitle'),
        message: t('vehicles.confirmSellMsg', { name: vName }),
        confirmLabel: t('common.sell'),
        danger: true,
        onConfirm: () => {
          sellVehicle(state, vehId);
          eventBus.emit('state:changed', state);
        },
      });
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    recomputePlayerLevel(state);
    const activeProp = getActiveProperty(state);
    const activeDef = activeProp ? PROPERTY_MAP[activeProp.definitionId] : PROPERTY_MAP.starter_house;
    const highestTier = getHighestOwnedPropertyTier(state);

    const usedCarSlots = activeProp
      ? activeProp.yard.parkingSlots.filter((s) => s.vehicleInstanceId !== null).length
      : 0;
    const totalCarSlots = activeProp ? activeProp.yard.parkingSlots.length : 0;

    const fleetHtml =
      state.vehicles.length === 0
        ? `<p class="item-desc">${escapeHtml(t('vehicles.emptyFleet'))}</p>`
        : `<div class="grid-cards">
            ${state.vehicles
              .map((v) => {
                const def = VEHICLE_MAP[v.definitionId];
                const vName = tItem('vehicles', v.definitionId, 'name', def?.name ?? v.definitionId);
                const parkedProp = state.properties.find((p) => p.instanceId === v.parkedPropertyId);
                const parkedName = parkedProp
                  ? tItem('properties', parkedProp.definitionId, 'name', parkedProp.name)
                  : t('vehicles.unparked');
                const isHere = v.parkedPropertyId === state.activePropertyId;
                return `
                  <div class="pixel-card item-card" style="border-color:${isHere ? 'var(--accent-cyan)' : 'var(--border-pixel)'};">
                    <div class="item-card-top">
                      <div class="sprite-frame">${createSpriteImg(def?.spriteKey ?? 'veh_metro_compact', vName)}</div>
                      <div>
                        <div class="item-title">${escapeHtml(vName)}</div>
                        <span class="badge ${v.category === 'helicopter' ? 'badge-amber' : 'badge-cyan'}">${escapeHtml(v.category === 'helicopter' ? t('vehicles.helicopters') : t('vehicles.cars'))}</span>
                      </div>
                    </div>
                    <div class="stat-pills">
                      <span class="stat-pill">📍 ${escapeHtml(parkedName)}</span>
                      <span class="stat-pill">✨ <span class="ltr-num">+${formatNumber(def?.prestigeBonus ?? 0, 0)}</span> ${escapeHtml(t('vehicles.prestigeLabel'))}</span>
                    </div>
                    <div class="card-btn-row">
                      <button class="btn btn-primary btn-sm" data-veh-action="park-active" data-veh-id="${v.instanceId}" ${isHere ? 'disabled' : ''}>
                        ${escapeHtml(isHere ? t('vehicles.parkedHere') : t('vehicles.parkHere'))}
                      </button>
                      <button class="btn btn-danger btn-sm" data-veh-action="sell" data-veh-id="${v.instanceId}">${escapeHtml(t('common.sell'))}</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`;

    const showroomHtml = VEHICLES.map((v) => {
      const levelOk = (state.playerLevel ?? 1) >= v.requiredLevel;
      const tierOk = highestTier >= v.requiredPropertyTier;
      const canAfford = state.cash >= v.price;
      const canBuy = levelOk && tierOk && canAfford;
      const vName = tItem('vehicles', v.id, 'name', v.name);
      const vDesc = tItem('vehicles', v.id, 'desc', v.description);

      return `
        <div class="pixel-card item-card">
          <div class="item-card-top">
            <div class="sprite-frame">${createSpriteImg(v.spriteKey, vName)}</div>
            <div>
              <div class="item-title">${escapeHtml(vName)}</div>
              <span class="badge ${v.category === 'helicopter' ? 'badge-amber' : 'badge-purple'}">${escapeHtml(v.category === 'helicopter' ? t('vehicles.helicopters') : t('vehicles.cars'))}</span>
            </div>
          </div>
          <p class="item-desc">${escapeHtml(vDesc)}</p>
          <div class="stat-pills">
            <span class="stat-pill">🏅 ${escapeHtml(t('common.levelReq', { level: v.requiredLevel }))}</span>
            <span class="stat-pill">🏢 ${escapeHtml(t('common.propertyReq', { tier: v.requiredPropertyTier }))}</span>
            <span class="stat-pill">✨ <span class="ltr-num">+${formatNumber(v.prestigeBonus, 0)}</span> ${escapeHtml(t('vehicles.prestigeLabel'))}</span>
          </div>
          <div class="item-card-footer">
            <span class="price-tag ltr-num">${formatUsd(v.price, 0)}</span>
            <button class="btn btn-primary btn-sm"
              data-veh-action="buy" data-def-id="${v.id}"
              ${canBuy ? '' : 'disabled'}>
              ${escapeHtml(
                !levelOk
                  ? t('common.levelReq', { level: v.requiredLevel })
                  : !tierOk
                    ? t('common.propertyReq', { tier: v.requiredPropertyTier })
                    : canAfford
                      ? t('common.buy')
                      : t('common.needCash'),
              )}
            </button>
          </div>
        </div>
      `;
    }).join('');

    this.container.innerHTML = `
      <div class="grid-summary">
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('property.activeProperty'))}</div>
          <div class="summary-value summary-value-text">${escapeHtml(tItem('properties', activeDef.id, 'name', activeDef.name))}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('vehicles.parkingSlots'))}</div>
          <div class="summary-value ltr-num">${formatNumber(usedCarSlots, 0)} / ${formatNumber(totalCarSlots, 0)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('vehicles.helipad'))}</div>
          <div class="summary-value summary-value-text" style="color:${activeDef.hasHelipad ? 'var(--accent-green)' : 'var(--text-muted)'};">
            ${escapeHtml(
              activeDef.hasHelipad
                ? activeProp?.yard.helipad?.helicopterInstanceId
                  ? t('vehicles.occupied')
                  : t('common.available')
                : t('vehicles.helipadReq'),
            )}
          </div>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('vehicles.garage'))} (<span class="ltr-num">${formatNumber(state.vehicles.length, 0)}</span>)</strong>
        ${fleetHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('vehicles.showroom'))}</strong>
        <div class="grid-cards">${showroomHtml}</div>
      </div>
    `;
  }
}
