import { ELECTRICITY_CONFIG } from '../data/balance';
import { CONTRACT_MAP, ELECTRICITY_CONTRACTS } from '../data/floors';
import { eventBus } from '../game/EventBus';
import { payBill, reconnectPower } from '../systems/BillingSystem';
import {
  getEstimatedDailyCost,
  getEstimatedMonthlyBill,
  resetBreaker,
  upgradeContract,
} from '../systems/ElectricitySystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState } from '../types/game';
import {
  escapeHtml,
  formatNumber,
  formatUsd,
  formatWatts,
  showConfirmDialog,
} from './utils';

export class ElectricityPanel {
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

    if (action === 'reset-breaker') {
      const res = resetBreaker(state);
      if (res.ok) {
        pushNotification(state, 'Breaker Reset', 'Power is back online.', 'success');
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Breaker Tripped', res.error ?? 'Cannot reset breaker.', 'danger');
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'reconnect') {
      const res = reconnectPower(state);
      if (!res.ok) {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Reconnect Failed', res.error ?? 'Cannot reconnect power.', 'danger');
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'pay-bill') {
      const billId = btn.dataset.billId!;
      const res = payBill(state, billId);
      if (res.ok) {
        pushNotification(state, 'Bill Paid', 'Electricity bill paid successfully.', 'success');
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Payment Failed', res.error ?? 'Cannot pay bill.', 'danger');
      }
      eventBus.emit('state:changed', state);
    } else if (action === 'upgrade-contract') {
      const contractId = btn.dataset.contractId!;
      const contract = CONTRACT_MAP[contractId];
      if (!contract) return;
      showConfirmDialog({
        title: 'Upgrade Power Contract',
        message: `Upgrade to ${contract.name} (${formatWatts(contract.capacityWatts)}) for ${formatUsd(contract.price, 0)}?`,
        confirmLabel: `Upgrade (${formatUsd(contract.price, 0)})`,
        onConfirm: () => {
          const res = upgradeContract(state, contractId);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Upgrade Failed', res.error ?? 'Cannot upgrade.', 'danger');
          }
          eventBus.emit('state:changed', state);
        },
      });
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const { electricity, bills } = state;
    const contract = CONTRACT_MAP[electricity.contractId];
    const remaining = Math.max(0, electricity.capacityWatts - electricity.currentDemandWatts);
    const estDaily = getEstimatedDailyCost(state);
    const estMonthly = getEstimatedMonthlyBill(state);

    const statusBadge =
      electricity.status === 'ONLINE'
        ? 'badge-green'
        : electricity.status === 'OVERLOADED'
          ? 'badge-amber'
          : 'badge-red';

    const alertsHtml = `
      ${
        electricity.breakerTripped
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-amber); display:flex; justify-content:space-between; align-items:center;">
              <div>
                <strong style="color:var(--accent-amber);">⚡ Circuit Breaker Tripped!</strong>
                <div class="item-desc">Power demand exceeded ${formatWatts(electricity.capacityWatts)}. Turn off machines or upgrade your contract, then reset.</div>
              </div>
              <button class="btn btn-amber" data-action="reset-breaker">Reset Breaker</button>
            </div>`
          : ''
      }
      ${
        electricity.disconnectedForUnpaidBill
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-red); display:flex; justify-content:space-between; align-items:center;">
              <div>
                <strong style="color:var(--accent-red);">🔌 Power Disconnected (Unpaid Bill)</strong>
                <div class="item-desc">Pay all overdue bills below, then pay the ${formatUsd(electricity.reconnectionFeeDue)} reconnection fee.</div>
              </div>
              <button class="btn btn-danger" data-action="reconnect">Reconnect (${formatUsd(electricity.reconnectionFeeDue, 0)})</button>
            </div>`
          : ''
      }
    `;

    const contractsHtml = ELECTRICITY_CONTRACTS.map((c) => {
      const isCurrent = c.id === electricity.contractId;
      const canAfford = state.cash >= c.price;
      return `
        <div class="pixel-card item-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="item-title">${escapeHtml(c.name)}</span>
            ${isCurrent ? '<span class="badge badge-green">Active</span>' : `<span class="badge badge-cyan">${(c.capacityWatts / 1000).toFixed(0)} kW</span>`}
          </div>
          <p class="item-desc">${escapeHtml(c.description)}</p>
          <div class="stat-pills">
            <span class="stat-pill">⚡ ${formatWatts(c.capacityWatts)}</span>
            <span class="stat-pill">🧾 ${formatUsd(c.monthlyFixedFee, 0)}/mo fixed</span>
          </div>
          <div class="item-card-footer">
            <span class="price-tag">${c.price === 0 ? 'Starter' : formatUsd(c.price, 0)}</span>
            <button class="btn btn-sm ${isCurrent ? '' : 'btn-amber'}"
              data-action="upgrade-contract" data-contract-id="${c.id}"
              ${isCurrent || !canAfford ? 'disabled' : ''}>
              ${isCurrent ? 'Current' : canAfford ? 'Upgrade' : 'Need Cash'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    const billsHtml =
      bills.length === 0
        ? '<p class="item-desc">No monthly bills generated yet. Bills are issued at the end of each 30-day month.</p>'
        : `<div class="table-scroll"><table class="pixel-table">
            <thead>
              <tr><th>Period</th><th>Usage (kWh)</th><th>Fixed Fee</th><th>Total</th><th>Due</th><th>Status</th><th>Action</th></tr>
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
                        : `<button class="btn btn-sm btn-success" data-action="pay-bill" data-bill-id="${b.id}" ${state.cash >= b.totalAmount ? '' : 'disabled'}>Pay Bill</button>`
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
          <div class="summary-label">Power Status</div>
          <div class="summary-value"><span class="badge ${statusBadge}" style="font-size:11px;">${electricity.status}</span></div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Current Load</div>
          <div class="summary-value">${formatWatts(electricity.currentDemandWatts)} (${(electricity.currentDemandWatts / 1000).toFixed(2)} kW)</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Remaining Capacity</div>
          <div class="summary-value" style="color:var(--accent-cyan);">${formatWatts(remaining)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Month Usage</div>
          <div class="summary-value">${formatNumber(electricity.currentMonthKwh, 1)} kWh</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Est. Daily / Monthly</div>
          <div class="summary-value" style="font-size:18px;">${formatUsd(estDaily)}/d • ${formatUsd(estMonthly)}/mo</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">Rate & Fixed Fee</div>
          <div class="summary-value" style="font-size:18px;">$${ELECTRICITY_CONFIG.ratePerKwh.toFixed(2)}/kWh + ${formatUsd(contract?.monthlyFixedFee ?? 0, 0)}</div>
        </div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Monthly Electricity Bills</strong>
        <div class="pixel-card" style="padding:12px;">${billsHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">Electricity Contract Upgrades</strong>
        <div class="grid-cards">${contractsHtml}</div>
      </div>
    `;
  }
}
