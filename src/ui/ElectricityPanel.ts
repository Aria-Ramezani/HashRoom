import { ELECTRICITY_CONFIG } from '../data/balance';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { eventBus } from '../game/EventBus';
import { t } from '../i18n';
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
        pushNotification(state, t('electricity.resetBreaker'), t('common.online'), 'success');
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('common.overloaded'), res.error ?? 'Cannot reset breaker.', 'danger');
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'reconnect') {
      const res = reconnectPower(state);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('common.disconnected'), res.error ?? 'Cannot reconnect power.', 'danger');
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'pay-bill') {
      const billId = btn.dataset.billId!;
      const res = payBill(state, billId);
      if (res.ok) {
        pushNotification(state, t('electricity.payBill'), 'Electricity bill paid successfully.', 'success');
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Payment Failed', res.error ?? 'Cannot pay bill.', 'danger');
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
        pushNotification(state, 'Repair Failed', res.error ?? 'Cannot repair equipment.', 'danger');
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

    const alertsHtml = `
      ${
        electricity.breakerTripped
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-amber); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
              <div>
                <strong style="color:var(--accent-amber);">⚡ ${t('electricity.shortageWarning')}</strong>
                <div class="item-desc">${t('electricity.sheddingActive')} (${formatWatts(electricity.currentDemandWatts)} / ${formatWatts(dist.totalAvailableWatts)})</div>
              </div>
              <button class="btn btn-amber" data-action="reset-breaker">${t('electricity.resetBreaker')}</button>
            </div>`
          : ''
      }
      ${
        electricity.disconnectedForUnpaidBill
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-red); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
              <div>
                <strong style="color:var(--accent-red);">🔌 ${t('common.disconnected')}</strong>
                <div class="item-desc">Pay all overdue bills below, then pay the ${formatUsd(electricity.reconnectionFeeDue)} reconnection fee.</div>
              </div>
              <button class="btn btn-danger" data-action="reconnect">${t('electricity.reconnectPower')} (${formatUsd(electricity.reconnectionFeeDue, 0)})</button>
            </div>`
          : ''
      }
    `;

    const yardEquipmentHtml =
      yardPowerObjs.length === 0
        ? `<div class="pixel-card" style="padding:14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <span class="item-desc">No power generation or battery equipment installed in ${escapeHtml(activeProp?.name ?? 'Yard')} yet. Buy solar panels, wind turbines, generators, or batteries in the Shop and place them in your Outdoor Yard!</span>
            <button class="btn btn-primary btn-sm" data-action="open-yard">${t('property.yardAccess')}</button>
          </div>`
        : `<div class="grid-cards">
            ${yardPowerObjs
              .map((obj) => {
                const def = POWER_EQUIPMENT_MAP[obj.definitionId];
                if (!def) return '';
                const isBat = def.type === 'battery';
                const statusStr = obj.enabled ? t('common.enabled') : t('common.disabled');
                return `
                  <div class="pixel-card item-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                      <span class="item-title">${escapeHtml(def.name)}</span>
                      <span class="badge ${obj.enabled ? 'badge-green' : 'badge-amber'}">${statusStr}</span>
                    </div>
                    <div class="stat-pills">
                      ${
                        isBat
                          ? `<span class="stat-pill">🔋 ${formatNumber(obj.storedKwh ?? 0, 2)} / ${formatNumber(def.storageKwh ?? 0, 1)} kWh</span>`
                          : `<span class="stat-pill">⚡ ${formatWatts(def.outputWatts)} rated</span>`
                      }
                      <span class="stat-pill">🛠 ${Math.round(obj.condition)}% Cond</span>
                      <span class="stat-pill">📍 (${obj.gridX}, ${obj.gridY})</span>
                    </div>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                      <button class="btn btn-sm ${obj.enabled ? '' : 'btn-primary'}" data-action="toggle-gen" data-gen-id="${obj.instanceId}">
                        ${obj.enabled ? 'Turn Off' : 'Turn On'}
                      </button>
                      <button class="btn btn-sm btn-amber" data-action="repair-gen" data-gen-id="${obj.instanceId}" ${obj.condition >= 99 ? 'disabled' : ''}>
                        Service
                      </button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`;

    const billsHtml =
      bills.length === 0
        ? `<p class="item-desc">${t('electricity.noBills')}</p>`
        : `<div class="table-scroll"><table class="pixel-table">
            <thead>
              <tr><th>Period</th><th>Grid Imported</th><th>Fixed Fee</th><th>Total</th><th>Due</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              ${bills
                .map(
                  (b) => `
                <tr>
                  <td>M${String(b.month).padStart(2, '0')} / Yr ${b.year}</td>
                  <td>${formatNumber(b.kwhConsumed, 1)} kWh</td>
                  <td>${formatUsd(b.fixedFee)}</td>
                  <td style="font-weight:700; color:var(--accent-amber);">${formatUsd(b.totalAmount)}</td>
                  <td>D${String(b.dueDay).padStart(2, '0')}/M${String(b.dueMonth).padStart(2, '0')}</td>
                  <td>
                    ${
                      b.paid
                        ? '<span class="badge badge-green">PAID</span>'
                        : b.overdue
                          ? '<span class="badge badge-red">OVERDUE</span>'
                          : '<span class="badge badge-amber">UNPAID</span>'
                    }
                  </td>
                  <td>
                    ${
                      b.paid
                        ? '—'
                        : `<button class="btn btn-sm btn-success" data-action="pay-bill" data-bill-id="${b.id}" ${state.cash >= b.totalAmount ? '' : 'disabled'}>${t('electricity.payBill')}</button>`
                    }
                  </td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table></div>`;

    this.container.innerHTML = `
      ${alertsHtml}
      <div class="grid-summary">
        <div class="summary-card">
          <div class="summary-label">${t('common.status')}</div>
          <div class="summary-value"><span class="badge ${statusBadge}" style="font-size:11px;">${electricity.status}</span></div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('electricity.instantDemand')} / ${t('electricity.totalCapacity')}</div>
          <div class="summary-value" style="font-size:17px;">${formatWatts(electricity.currentDemandWatts)} / ${formatWatts(dist.totalAvailableWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('electricity.utilitySupply')}</div>
          <div class="summary-value" style="color:var(--accent-cyan);">${formatWatts(dist.utilityCapacityWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('electricity.yardGeneration')}</div>
          <div class="summary-value" style="color:var(--accent-green);">${formatWatts(dist.yardGenerationWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('electricity.gridImport')}</div>
          <div class="summary-value" style="color:var(--accent-amber);">${formatWatts(electricity.gridImportWatts)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('electricity.batteryStorage')}</div>
          <div class="summary-value" style="font-size:17px;">${formatNumber(dist.batteryStoredKwh, 2)} / ${formatNumber(dist.batteryCapacityKwh, 1)} kWh</div>
        </div>
      </div>

      <div class="pixel-card" style="padding:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <strong>Live Infrastructure Telemetry</strong>
          <button class="btn btn-primary btn-sm" data-action="open-yard">${t('property.yardAccess')}</button>
        </div>
        <div class="stat-pills">
          <span class="stat-pill">☀ ${t('electricity.solarOutput')}: ${formatWatts(dist.solarWatts)} (${solarPct}% sun)</span>
          <span class="stat-pill">🌬 ${t('electricity.windOutput')}: ${formatWatts(dist.windWatts)} (${windPct}% wind)</span>
          <span class="stat-pill">⛽ ${t('electricity.dieselOutput')}: ${formatWatts(dist.dieselWatts)}</span>
          <span class="stat-pill">📥 Grid Import Month: ${formatNumber(electricity.currentMonthGridImportKwh, 1)} kWh</span>
          <span class="stat-pill">⛽ ${t('electricity.fuelCost')}: ${formatUsd(electricity.currentMonthFuelCost + electricity.currentMonthMaintenanceCost)}</span>
          <span class="stat-pill">🧾 ${t('electricity.monthlyEstimate')}: ${formatUsd(estDaily)}/d • ${formatUsd(estMonthly)}/mo ($${ELECTRICITY_CONFIG.ratePerKwh.toFixed(2)}/kWh)</span>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Yard Power Equipment (${escapeHtml(activeProp?.name ?? 'Yard')})</strong>
        ${yardEquipmentHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('electricity.billsTitle')}</strong>
        <div class="pixel-card" style="padding:12px;">${billsHtml}</div>
      </div>
    `;
  }
}
