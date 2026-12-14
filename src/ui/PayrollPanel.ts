import { TIME_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { getLanguage, t } from '../i18n';
import { getPayrollSummary, settleUnpaidWages } from '../systems/PayrollSystem';
import type { EmployeeRole, GameState } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { escapeHtml, formatUsd } from './utils';

function getRoleLabel(role: EmployeeRole): string {
  switch (role) {
    case 'technician':
      return t('employees.roleTechnician');
    case 'manager':
      return t('employees.roleManager');
    case 'accountant':
      return t('employees.roleAccountant');
    case 'trader':
      return t('employees.roleTrader');
  }
}

/**
 * Generates HTML markup for the Payroll view so it can be embedded cleanly inside StaffPanel.
 */
export function buildPayrollHtml(state: GameState): string {
  const lang = getLanguage();
  const summary = getPayrollSummary(state);
  const nextMonth = state.time.month === TIME_CONFIG.monthsPerYear ? 1 : state.time.month + 1;
  const nextYear = state.time.month === TIME_CONFIG.monthsPerYear ? state.time.year + 1 : state.time.year;

  const empRows =
    state.employees.length === 0
      ? `<p class="item-desc">${t('employees.noEmployees')}</p>`
      : `<div class="table-scroll"><table class="pixel-table">
          <thead>
            <tr>
              <th>${t('payroll.colEmployee')}</th>
              <th>${t('payroll.colRole')}</th>
              <th>${t('payroll.colSalary')}</th>
              <th>${t('payroll.colPaid')}</th>
              <th>${t('payroll.colUnpaid')}</th>
              <th>${t('payroll.colMorale')}</th>
            </tr>
          </thead>
          <tbody>
            ${state.employees
              .map(
                (e) => `
              <tr>
                <td>${escapeHtml(e.name)}</td>
                <td>${escapeHtml(getRoleLabel(e.role))}</td>
                <td class="ltr-num">${formatUsd(e.salaryMonthly, 0)}</td>
                <td class="ltr-num">${formatUsd(e.totalPaid, 0)}</td>
                <td class="ltr-num" style="color:${e.unpaidWages > 0 ? 'var(--accent-red)' : 'var(--accent-green)'};">${formatUsd(e.unpaidWages)}</td>
                <td class="ltr-num">${localizeDigits(String(Math.round(e.morale)), lang)}%</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table></div>`;

  const historyRows =
    state.payrollHistory.length === 0
      ? `<p class="item-desc">${t('payroll.noHistory')}</p>`
      : `<div class="table-scroll"><table class="pixel-table">
          <thead>
            <tr>
              <th>${t('payroll.colPeriod')}</th>
              <th>${t('payroll.colDue')}</th>
              <th>${t('payroll.colPaid')}</th>
              <th>${t('payroll.colUnpaidShort')}</th>
              <th>${t('common.status')}</th>
            </tr>
          </thead>
          <tbody>
            ${state.payrollHistory
              .map(
                (p) => `
              <tr>
                <td>${t('payroll.periodLabel', {
                  month: localizeDigits(String(p.month).padStart(2, '0'), lang),
                  year: localizeDigits(String(p.year), lang),
                })}</td>
                <td class="ltr-num">${formatUsd(p.totalSalaries)}</td>
                <td class="ltr-num">${formatUsd(p.totalPaid)}</td>
                <td class="ltr-num" style="color:${p.unpaidAmount > 0 ? 'var(--accent-red)' : 'var(--text-muted)'};">${formatUsd(p.unpaidAmount)}</td>
                <td><span class="badge ${p.unpaidAmount > 0 ? 'badge-red' : 'badge-green'}">${p.unpaidAmount > 0 ? t('payroll.statusUnpaid') : t('payroll.statusPaid')}</span></td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table></div>`;

  return `
    <div class="grid-summary">
      <div class="summary-card">
        <div class="summary-label">${t('payroll.monthlyTotal')}</div>
        <div class="summary-value ltr-num">${formatUsd(summary.monthlySalariesTotal, 0)}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">${t('payroll.nextPayrollDate')}</div>
        <div class="summary-value-text">${t('payroll.nextDateValue', {
          month: localizeDigits(String(nextMonth).padStart(2, '0'), lang),
          year: localizeDigits(String(nextYear), lang),
        })}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">${t('payroll.outstandingWages')}</div>
        <div class="summary-value ltr-num" style="color:${summary.totalUnpaidWages > 0 ? 'var(--accent-red)' : 'var(--accent-green)'};">${formatUsd(summary.totalUnpaidWages)}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">${t('payroll.totalPaid')}</div>
        <div class="summary-value ltr-num">${formatUsd(summary.totalSalariesPaid, 0)}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">${t('payroll.totalCommissions')}</div>
        <div class="summary-value ltr-num" style="color:var(--accent-amber);">${formatUsd(summary.totalCommissionsPaid)}</div>
      </div>
    </div>

    ${
      summary.totalUnpaidWages > 0
        ? `<div class="pixel-card" style="padding:12px; border-color:var(--accent-red); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong style="color:var(--accent-red);">${t('payroll.unpaidBannerTitle', { amount: formatUsd(summary.totalUnpaidWages) })}</strong>
              <div class="item-desc">${t('payroll.unpaidBannerDesc')}</div>
            </div>
            <button class="btn btn-danger" data-payroll-action="settle-unpaid" ${state.cash >= 1 ? '' : 'disabled'}>${t('payroll.payOutstanding')}</button>
          </div>`
        : ''
    }

    <div class="pixel-card" style="padding:12px;">
      <strong style="display:block; margin-bottom:8px;">${t('payroll.rosterTitle')}</strong>
      ${empRows}
    </div>

    <div class="pixel-card" style="padding:12px;">
      <strong style="display:block; margin-bottom:8px;">${t('payroll.history')}</strong>
      ${historyRows}
    </div>
  `;
}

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
    this.container.innerHTML = buildPayrollHtml(state);
  }
}
