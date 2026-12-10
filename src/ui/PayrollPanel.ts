import { TIME_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { t } from '../i18n';
import { getPayrollSummary, settleUnpaidWages } from '../systems/PayrollSystem';
import type { GameState } from '../types/game';
import { escapeHtml, formatUsd } from './utils';

export class PayrollPanel {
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
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-payroll-action]');
    if (!btn || btn.disabled) return;
    if (btn.dataset.payrollAction === 'settle-unpaid') {
      settleUnpaidWages(state);
      eventBus.emit('state:changed', state);
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const summary = getPayrollSummary(state);
    const nextMonth = state.time.month === TIME_CONFIG.monthsPerYear ? 1 : state.time.month + 1;
    const nextYear = state.time.month === TIME_CONFIG.monthsPerYear ? state.time.year + 1 : state.time.year;

    const empRows =
      state.employees.length === 0
        ? `<p class="item-desc">${t('employees.noEmployees')}</p>`
        : `<div class="table-scroll"><table class="pixel-table">
            <thead>
              <tr><th>Employee</th><th>Role</th><th>Monthly Salary</th><th>Total Paid</th><th>Unpaid Arrears</th><th>Morale</th></tr>
            </thead>
            <tbody>
              ${state.employees
                .map(
                  (e) => `
                <tr>
                  <td>${escapeHtml(e.name)}</td>
                  <td>${e.role === 'technician' ? t('employees.roleTechnician') : t('employees.roleTrader')}</td>
                  <td>${formatUsd(e.salaryMonthly, 0)}</td>
                  <td>${formatUsd(e.totalPaid, 0)}</td>
                  <td style="color:${e.unpaidWages > 0 ? 'var(--accent-red)' : 'var(--accent-green)'};">${formatUsd(e.unpaidWages)}</td>
                  <td>${Math.round(e.morale)}%</td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table></div>`;

    const historyRows =
      state.payrollHistory.length === 0
        ? `<p class="item-desc">No monthly payroll cycles processed yet. Payroll runs on the 1st of every in-game month.</p>`
        : `<div class="table-scroll"><table class="pixel-table">
            <thead>
              <tr><th>Period</th><th>Total Due</th><th>Paid</th><th>Unpaid</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${state.payrollHistory
                .map(
                  (p) => `
                <tr>
                  <td>M${String(p.month).padStart(2, '0')} / Yr ${p.year}</td>
                  <td>${formatUsd(p.totalSalaries)}</td>
                  <td>${formatUsd(p.totalPaid)}</td>
                  <td style="color:${p.unpaidAmount > 0 ? 'var(--accent-red)' : 'var(--text-muted)'};">${formatUsd(p.unpaidAmount)}</td>
                  <td><span class="badge ${p.unpaidAmount > 0 ? 'badge-red' : 'badge-green'}">${p.unpaidAmount > 0 ? t('payroll.statusUnpaid') : t('payroll.statusPaid')}</span></td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table></div>`;

    this.container.innerHTML = `
      <div class="grid-summary">
        <div class="summary-card">
          <div class="summary-label">${t('payroll.monthlyTotal')}</div>
          <div class="summary-value">${formatUsd(summary.monthlySalariesTotal, 0)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('payroll.nextPayrollDate')}</div>
          <div class="summary-value" style="font-size:18px;">Day 01, M${String(nextMonth).padStart(2, '0')}, Yr ${nextYear}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('payroll.outstandingWages')}</div>
          <div class="summary-value" style="color:${summary.totalUnpaidWages > 0 ? 'var(--accent-red)' : 'var(--accent-green)'};">${formatUsd(summary.totalUnpaidWages)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('payroll.totalPaid')}</div>
          <div class="summary-value">${formatUsd(summary.totalSalariesPaid, 0)}</div>
        </div>
        <div class="summary-card">
          <div class="summary-label">${t('payroll.totalCommissions')}</div>
          <div class="summary-value" style="color:var(--accent-amber);">${formatUsd(summary.totalCommissionsPaid)}</div>
        </div>
      </div>

      ${
        summary.totalUnpaidWages > 0
          ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-red); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div>
                <strong style="color:var(--accent-red);">Unpaid Employee Wages: ${formatUsd(summary.totalUnpaidWages)}</strong>
                <div class="item-desc">Outstanding wages reduce employee morale & efficiency until settled.</div>
              </div>
              <button class="btn btn-danger" data-payroll-action="settle-unpaid" ${state.cash >= 1 ? '' : 'disabled'}>${t('payroll.payOutstanding')}</button>
            </div>`
          : ''
      }

      <div class="pixel-card" style="padding:12px;">
        <strong style="display:block; margin-bottom:8px;">Employee Compensation Roster</strong>
        ${empRows}
      </div>

      <div class="pixel-card" style="padding:12px;">
        <strong style="display:block; margin-bottom:8px;">${t('payroll.history')}</strong>
        ${historyRows}
      </div>
    `;
  }
}
