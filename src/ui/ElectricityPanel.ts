import { ELECTRICITY_CONFIG } from '../data/balance';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import { payBill, reconnectPower } from '../systems/BillingSystem';
import {
  computePowerDistribution,
  getEstimatedDailyCost,
  getEstimatedMonthlyBill,
  getSimulatedWindFactor,
  getSolarIrradianceFactor,
  resetBreaker,
} from '../systems/ElectricitySystem';
import { pushNotification } from '../systems/NotificationSystem';
import {
  getActiveProperty,
  repairYardPowerEquipment,
  toggleYardPowerEquipment,
} from '../systems/YardSystem';
import type { GameState } from '../types/game';
import {
  escapeHtml,
  formatNumber,
  formatUsd,
  formatWatts,
} from './utils';

export class ElectricityPanel {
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

    if (action === 'reset-breaker') {
      const res = resetBreaker(state);
      if (res.ok) {
        pushNotification(state, t('electricity.resetBreaker'), t('common.online'), 'success', {
          titleKey: 'electricity.resetBreaker',
          messageKey: 'common.online',
        });
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('common.overloaded'), res.error ?? t('electricity.cannotReset'), 'danger', {
          titleKey: 'common.overloaded',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'reconnect') {
      const res = reconnectPower(state);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('common.disconnected'), res.error ?? t('electricity.cannotReconnect'), 'danger', {
          titleKey: 'common.disconnected',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'pay-bill') {
      const billId = btn.dataset.billId!;
      const res = payBill(state, billId);
      if (res.ok) {
        pushNotification(state, t('electricity.payBill'), t('electricity.billPaidMsg'), 'success', {
          titleKey: 'electricity.payBill',
          messageKey: 'electricity.billPaidMsg',
        });
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('electricity.paymentFailed'), res.error ?? t('inventory.actionFailed'), 'danger', {
          titleKey: 'electricity.paymentFailed',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'toggle-gen') {
      const id = btn.dataset.genId!;
      toggleYardPowerEquipment(state, id);
      eventBus.emit('state:changed', state);
    } else if (action === 'repair-gen') {
      const id = btn.dataset.genId!;
      const res = repairYardPowerEquipment(state, id);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('notif.repairFailedTitle'), res.error ?? t('inventory.actionFailed'), 'danger', {
          titleKey: 'notif.repairFailedTitle',
        });
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'open-yard') {
      state.viewMode = 'yard';
      eventBus.emit('viewMode:changed', 'yard');
      this.onNavigateToYard?.();
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const { electricity, bills } = state;
    const dist = computePowerDistribution(state);
    const estDaily = getEstimatedDailyCost(state);
    const estMonthly = getEstimatedMonthlyBill(state);
    const solarPct = Math.round(getSolarIrradianceFactor(state.time.hour, state.time.minute) * 100);
    const windPct = Math.round(getSimulatedWindFactor(state.time.totalMinutes) * 100);
    const activeProp = getActiveProperty(state);
    const yardPowerObjs = (activeProp?.yard.objects ?? []).filter((o) => o.category === 'yard_power');

    const statusBadge =
      electricity.status === 'ONLINE'
        ? 'badge-green'
        : electricity.status === 'OVERLOADED' || electricity.status === 'SHORTAGE'
          ? 'badge-amber'
          : 'badge-red';

    const activePropName = activeProp
      ? tItem('properties', activeProp.definitionId, 'name', activeProp.name)
      : t('property.yardLabelFallback');

    const alertsHtml = `
      ${
        electricity.breakerTripped
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-amber); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
              <div>
                <strong style="color:var(--accent-amber);">⚡ ${escapeHtml(t('electricity.shortageWarning'))}</strong>
                <div class="item-desc">${escapeHtml(t('electricity.sheddingActive'))} (<span class="ltr-num">${formatWatts(electricity.currentDemandWatts)} / ${formatWatts(dist.totalAvailableWatts)}</span>)</div>
              </div>
              <button class="btn btn-amber" data-action="reset-breaker">${escapeHtml(t('electricity.resetBreaker'))}</button>
            </div>`
          : ''
      }
      ${
        electricity.disconnectedForUnpaidBill
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-red); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
              <div>
                <strong style="color:var(--accent-red);">🔌 ${escapeHtml(t('common.disconnected'))}</strong>
                <div class="item-desc">${escapeHtml(t('electricity.disconnectedDesc', { fee: formatUsd(electricity.reconnectionFeeDue) }))}</div>
              </div>
              <button class="btn btn-danger" data-action="reconnect">${escapeHtml(t('electricity.reconnectPower'))} (<span class="ltr-num">${formatUsd(electricity.reconnectionFeeDue, 0)}</span>)</button>
            </div>`
          : ''
      }
    `;

    const yardEquipmentHtml =
      yardPowerObjs.length === 0
        ? `<div class="pixel-card" style="padding:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <span class="item-desc">${escapeHtml(t('electricity.noYardPower', { prop: activePropName }))}</span>
            <button class="btn btn-primary btn-sm" data-action="open-yard">${escapeHtml(t('property.yardAccess'))}</button>
          </div>`
        : `<div class="grid-cards">
            ${yardPowerObjs
              .map((obj) => {
                const def = POWER_EQUIPMENT_MAP[obj.definitionId];
                if (!def) return '';
                const isBat = def.type === 'battery';
                const statusStr = obj.enabled ? t('common.enabled') : t('common.disabled');
                const eqName = tItem('power', def.id, 'name', def.name);
                return `
                  <div class="pixel-card item-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                      <span class="item-title">${escapeHtml(eqName)}</span>
                      <span class="badge ${obj.enabled ? 'badge-green' : 'badge-amber'}">${escapeHtml(statusStr)}</span>
                    </div>
                    <div class="stat-pills">
                      ${
                        isBat
                          ? `<span class="stat-pill ltr-num">🔋 ${formatNumber(obj.storedKwh ?? 0, 2)} / ${formatNumber(def.storageKwh ?? 0, 1)} kWh</span>`
                          : `<span class="stat-pill">⚡ <span class="ltr-num">${formatWatts(def.outputWatts)}</span> ${escapeHtml(t('electricity.ratedLabel'))}</span>`
                      }
                      <span class="stat-pill">🛠 <span class="ltr-num">${formatNumber(Math.round(obj.condition), 0)}%</span> ${escapeHtml(t('inventory.meta.cond'))}</span>
                      <span class="stat-pill ltr-num">📍 (${obj.gridX}, ${obj.gridY})</span>
                    </div>
                    <div class="card-btn-row">
                      <button class="btn btn-sm ${obj.enabled ? '' : 'btn-primary'}" data-action="toggle-gen" data-gen-id="${obj.instanceId}">
                        ${escapeHtml(obj.enabled ? t('mining.turnOff') : t('mining.turnOn'))}
                      </button>
                      <button class="btn btn-sm btn-amber" data-action="repair-gen" data-gen-id="${obj.instanceId}" ${obj.condition >= 99 ? 'disabled' : ''}>
                        ${escapeHtml(t('electricity.serviceBtn'))}
                      </button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`;

    const billsHtml =
      bills.length === 0
        ? `<p class="item-desc">${escapeHtml(t('electricity.noBills'))}</p>`
        : `<div class="table-scroll"><table class="pixel-table">
            <thead>
              <tr>
                <th>${escapeHtml(t('electricity.billsCol.period'))}</th>
                <th>${escapeHtml(t('electricity.billsCol.imported'))}</th>
                <th>${escapeHtml(t('electricity.billsCol.fixedFee'))}</th>
                <th>${escapeHtml(t('electricity.billsCol.total'))}</th>
                <th>${escapeHtml(t('electricity.billsCol.due'))}</th>
                <th>${escapeHtml(t('electricity.billsCol.status'))}</th>
                <th>${escapeHtml(t('electricity.billsCol.action'))}</th>
              </tr>
            </thead>
            <tbody>
              ${bills
                .map(
                  (b) => `
                <tr>
                  <td>${escapeHtml(t('payroll.periodLabel', { month: String(b.month).padStart(2, '0'), year: b.year }))}</td>
                  <td class="ltr-num">${formatNumber(b.kwhConsumed, 1)} kWh</td>
                  <td class="ltr-num">${formatUsd(b.fixedFee)}</td>
                  <td class="ltr-num" style="font-weight:700; color:var(--accent-amber);">${formatUsd(b.totalAmount)}</td>
                  <td>${escapeHtml(t('electricity.billDueDate', { day: String(b.dueDay).padStart(2, '0'), month: String(b.dueMonth).padStart(2, '0') }))}</td>
                  <td>
                    ${
                      b.paid
                        ? `<span class="badge badge-green">${escapeHtml(t('electricity.statusPaid'))}</span>`
                        : b.overdue
                          ? `<span class="badge badge-red">${escapeHtml(t('electricity.statusOverdue'))}</span>`
                          : `<span class="badge badge-amber">${escapeHtml(t('electricity.statusUnpaid'))}</span>`
                    }
                  </td>
                  <td>
                    ${
                      b.paid
                        ? '—'
                        : `<button class="btn btn-sm btn-success" data-action="pay-bill" data-bill-id="${b.id}" ${state.cash >= b.totalAmount ? '' : 'disabled'}>${escapeHtml(t('electricity.payBill'))}</button>`
                    }
                  </td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table></div>`;

    const hasGenerators = yardPowerObjs.some((o) => {
      const d = POWER_EQUIPMENT_MAP[o.definitionId];
      return d && (d.type === 'diesel' || d.type === 'advanced_gen');
    });
    const gridStatusText = t(`electricity.gridStatus.${electricity.status}`);

    this.container.innerHTML = `
      ${alertsHtml}
      <div class="grid-summary">
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('common.status'))}</div>
          <div class="summary-value"><span class="badge ${statusBadge}" style="font-size:11px;">${escapeHtml(gridStatusText)}</span></div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('electricity.instantDemand'))} / ${escapeHtml(t('electricity.totalCapacity'))}</div>
          <div class="summary-value ltr-num" style="font-size:17px;">${formatWatts(electricity.currentDemandWatts)} / ${formatWatts(dist.totalAvailableWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('electricity.utilitySupply'))}</div>
          <div class="summary-value ltr-num" style="color:var(--accent-cyan);">${formatWatts(dist.utilityCapacityWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('electricity.yardGeneration'))}</div>
          <div class="summary-value ltr-num" style="color:var(--accent-green);">${formatWatts(dist.yardGenerationWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('electricity.gridImport'))}</div>
          <div class="summary-value ltr-num" style="color:var(--accent-amber);">${formatWatts(electricity.gridImportWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${escapeHtml(t('electricity.batteryStorage'))}</div>
          <div class="summary-value ltr-num" style="font-size:17px;">${formatNumber(dist.batteryStoredKwh, 2)} / ${formatNumber(dist.batteryCapacityKwh, 1)} kWh</div>
        </div>
      </div>

      <div class="pixel-card" style="padding:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong>${escapeHtml(t('electricity.telemetryTitle'))}</strong>
            ${hasGenerators ? `<span class="badge badge-cyan">${escapeHtml(t('electricity.autoBackupBadge'))}</span>` : ''}
          </div>
          <button class="btn btn-primary btn-sm" data-action="open-yard">${escapeHtml(t('property.yardAccess'))}</button>
        </div>
        <div class="stat-pills">
          <span class="stat-pill">☀ ${escapeHtml(t('electricity.solarOutput'))}: <span class="ltr-num">${formatWatts(dist.solarWatts)}</span> (${formatNumber(solarPct, 0)}% ${escapeHtml(t('electricity.sunPctLabel'))})</span>
          <span class="stat-pill">🌬 ${escapeHtml(t('electricity.windOutput'))}: <span class="ltr-num">${formatWatts(dist.windWatts)}</span> (${formatNumber(windPct, 0)}% ${escapeHtml(t('electricity.windPctLabel'))})</span>
          <span class="stat-pill">⛽ ${escapeHtml(t('electricity.dieselOutput'))}: <span class="ltr-num">${formatWatts(dist.dieselWatts)}</span></span>
          <span class="stat-pill">📥 ${escapeHtml(t('electricity.gridImportMonth'))}: <span class="ltr-num">${formatNumber(electricity.currentMonthGridImportKwh, 1)} kWh</span></span>
          <span class="stat-pill">⛽ ${escapeHtml(t('electricity.fuelCost'))}: <span class="ltr-num">${formatUsd(electricity.currentMonthFuelCost + electricity.currentMonthMaintenanceCost)}</span></span>
          <span class="stat-pill">🧾 ${escapeHtml(t('electricity.monthlyEstimate'))}: <span class="ltr-num">${formatUsd(estDaily)}</span>${escapeHtml(t('common.perDay'))} • <span class="ltr-num">${formatUsd(estMonthly)}</span>${escapeHtml(t('common.perMonth'))} (<span class="ltr-num">${formatUsd(ELECTRICITY_CONFIG.ratePerKwh)}/kWh</span>)</span>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('electricity.yardEquipmentTitle', { prop: activePropName }))}</strong>
        ${yardEquipmentHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${escapeHtml(t('electricity.billsTitle'))}</strong>
        <div class="pixel-card" style="padding:12px;">${billsHtml}</div>
      </div>
    `;
  }
}
