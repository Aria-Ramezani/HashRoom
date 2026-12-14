import { EMPLOYEE_CONFIG } from '../data/balance';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { getCharacterPortraitUrl } from '../graphics/CharacterSprites';
import { getLanguage, t, tItem } from '../i18n';
import {
  assignEmployeeToWorkstation,
  dismissEmployee,
  getAccountantCandidates,
  getFreeCompatibleWorkstations,
  getManagerCandidates,
  getTechnicianCandidates,
  hireAccountant,
  hireManager,
  hireTechnician,
} from '../systems/EmployeeSystem';
import { pushNotification } from '../systems/NotificationSystem';
import { settleUnpaidWages } from '../systems/PayrollSystem';
import type { EmployeeRole, GameState } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { buildPayrollHtml } from './PayrollPanel';
import { escapeHtml, formatUsd, showConfirmDialog } from './utils';

type StaffTab = 'workforce' | 'payroll';

function roleTitle(role: EmployeeRole): string {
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

export class StaffPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;
  private activeTab: StaffTab = 'workforce';

  public setTab(tab: StaffTab): void {
    this.activeTab = tab;
  }

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
    parent.addEventListener('change', this.handleChange);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container?.removeEventListener('change', this.handleChange);
    this.container = null;
    this.stateRef = null;
  }

  private handleChange = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-assign-emp]');
    if (!sel) return;
    const empId = sel.dataset.assignEmp!;
    const wsId = sel.value;
    if (!wsId) return;

    const res = assignEmployeeToWorkstation(state, empId, wsId);
    if (!res.ok) {
      eventBus.emit('sound:play', { key: 'error' });
      pushNotification(state, 'Assignment Failed', res.error ?? 'Cannot assign desk.', 'danger', {
        titleKey: 'notif.assignFailedTitle',
      });
    } else {
      pushNotification(state, 'Workstation Assigned', 'Employee assigned to workstation.', 'success', {
        titleKey: 'notif.wsAssignedTitle',
        messageKey: 'employees.wsAssignedMsg',
      });
    }
    eventBus.emit('state:changed', state);
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;

    const tabBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-staff-tab]');
    if (tabBtn) {
      this.activeTab = tabBtn.dataset.staffTab as StaffTab;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const payBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-payroll-action]');
    if (payBtn && !payBtn.disabled) {
      if (payBtn.dataset.payrollAction === 'settle-unpaid') {
        settleUnpaidWages(state);
        eventBus.emit('state:changed', state);
      }
      return;
    }

    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-staff-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.staffAction;

    if (action === 'hire-tech') {
      const candId = btn.dataset.candId!;
      const cand = getTechnicianCandidates(state).find((c) => c.id === candId);
      if (!cand) return;
      showConfirmDialog({
        title: t('employees.hire'),
        message: t('employees.confirmHireRole', {
          name: cand.name,
          role: t('employees.roleTechnician'),
          fee: formatUsd(cand.hireFee, 0),
          salary: formatUsd(cand.salaryMonthly, 0),
        }),
        confirmLabel: t('employees.hire'),
        onConfirm: () => {
          const res = hireTechnician(state, cand);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Hire Failed', res.error ?? 'Cannot hire technician.', 'danger', {
              titleKey: 'notif.hireFailedTitle',
            });
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'hire-mgr') {
      const candId = btn.dataset.candId!;
      const cand = getManagerCandidates(state).find((c) => c.id === candId);
      if (!cand) return;
      showConfirmDialog({
        title: t('employees.hire'),
        message: t('employees.confirmHireRole', {
          name: cand.name,
          role: t('employees.roleManager'),
          fee: formatUsd(cand.hireFee, 0),
          salary: formatUsd(cand.salaryMonthly, 0),
        }),
        confirmLabel: t('employees.hire'),
        onConfirm: () => {
          const res = hireManager(state, cand);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Hire Failed', res.error ?? 'Cannot hire manager.', 'danger', {
              titleKey: 'notif.hireFailedTitle',
            });
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'hire-acct') {
      const candId = btn.dataset.candId!;
      const cand = getAccountantCandidates(state).find((c) => c.id === candId);
      if (!cand) return;
      showConfirmDialog({
        title: t('employees.hire'),
        message: t('employees.confirmHireRole', {
          name: cand.name,
          role: t('employees.roleAccountant'),
          fee: formatUsd(cand.hireFee, 0),
          salary: formatUsd(cand.salaryMonthly, 0),
        }),
        confirmLabel: t('employees.hire'),
        onConfirm: () => {
          const res = hireAccountant(state, cand);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Hire Failed', res.error ?? 'Cannot hire accountant.', 'danger', {
              titleKey: 'notif.hireFailedTitle',
            });
          }
          eventBus.emit('state:changed', state);
        },
      });
    } else if (action === 'dismiss') {
      const empId = btn.dataset.empId!;
      const emp = state.employees.find((x) => x.instanceId === empId);
      if (!emp) return;
      const sev = Math.round(emp.salaryMonthly * EMPLOYEE_CONFIG.severanceRatio);
      showConfirmDialog({
        title: t('employees.fire'),
        message: t('employees.confirmFire', { name: emp.name, cost: formatUsd(sev, 0) }),
        confirmLabel: t('employees.fire'),
        danger: true,
        onConfirm: () => {
          dismissEmployee(state, empId);
          eventBus.emit('state:changed', state);
        },
      });
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const lang = getLanguage();
    const hasUnpaid = state.employees.some((e) => e.unpaidWages > 0);
    const tabsHtml = `
      <div class="tab-row">
        <button class="tab-btn ${this.activeTab === 'workforce' ? 'active' : ''}" data-staff-tab="workforce">
          ${t('staff.tabWorkforce')} (${localizeDigits(String(state.employees.length), lang)})
        </button>
        <button class="tab-btn ${this.activeTab === 'payroll' ? 'active' : ''}" data-staff-tab="payroll">
          ${t('staff.tabPayroll')} ${hasUnpaid ? '⚠️' : ''}
        </button>
      </div>
    `;

    if (this.activeTab === 'payroll') {
      this.container.innerHTML = `${tabsHtml}${buildPayrollHtml(state)}`;
      return;
    }

    const freeTechDesks = getFreeCompatibleWorkstations(state, 'technician');
    const freeOfficeDesks = getFreeCompatibleWorkstations(state, 'manager');
    const candidates = getTechnicianCandidates(state);
    const mgrCandidates = getManagerCandidates(state);
    const acctCandidates = getAccountantCandidates(state);

    const rosterHtml =
      state.employees.length === 0
        ? `<p class="item-desc">${t('employees.noEmployees')}</p>`
        : `<div class="grid-cards">
            ${state.employees
              .map((emp) => {
                const freeForRole = getFreeCompatibleWorkstations(state, emp.role, emp.propertyId);
                const roleLabel = roleTitle(emp.role);
                const roleBadgeClass =
                  emp.role === 'technician'
                    ? 'badge-cyan'
                    : emp.role === 'manager'
                      ? 'badge-purple'
                      : emp.role === 'accountant'
                        ? 'badge-green'
                        : 'badge-amber';
                const taskLabel =
                  emp.taskType === 'repairing'
                    ? t('employees.taskRepairing')
                    : emp.taskType === 'repairing_power'
                      ? t('employees.taskRepairingPower')
                      : emp.taskType === 'resetting_breaker'
                        ? t('employees.taskResettingBreaker')
                        : emp.taskType === 'walking_to_machine' ||
                            emp.taskType === 'approaching_machine' ||
                            emp.taskType === 'walking_to_power_equipment' ||
                            emp.taskType === 'walking_to_panel' ||
                            emp.taskType === 'returning_to_workstation' ||
                            emp.taskType === 'walking_to_desk'
                          ? t('employees.taskWalking')
                          : emp.taskType === 'trading'
                            ? t('employees.taskTrading')
                            : emp.taskType === 'working_at_desk'
                              ? t('employees.taskWorking')
                              : t('employees.taskIdle');

                const wsOptions = freeForRole
                  .map((fw) => {
                    const def = WORKSTATION_MAP[fw.workstation.definitionId];
                    const wsName = def ? tItem('workstations', def.id, 'name', def.name) : t('employees.deskFallback');
                    return `<option value="${fw.workstation.instanceId}">${escapeHtml(wsName)} (${escapeHtml(fw.floor.name)})</option>`;
                  })
                  .join('');

                const recentLog = emp.history[0]?.summary ?? '—';

                return `
                  <div class="pixel-card item-card">
                    <div class="item-card-top">
                      <img src="${getCharacterPortraitUrl(emp.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--border-bright);" alt="${escapeHtml(emp.name)}" />
                      <div style="flex:1; min-width:0;">
                        <div class="item-title">${escapeHtml(emp.name)}</div>
                        <span class="badge ${roleBadgeClass}">${roleLabel}</span>
                      </div>
                    </div>
                    <div class="stat-pills">
                      <span class="stat-pill">📌 ${taskLabel}</span>
                      <span class="stat-pill">⭐ ${t('employees.skill')} <span class="ltr-num">${localizeDigits(String(emp.skill), lang)}</span></span>
                      <span class="stat-pill">💰 <span class="ltr-num">${formatUsd(emp.salaryMonthly, 0)}</span>${t('common.perMonth')}</span>
                      <span class="stat-pill">😊 <span class="ltr-num">${localizeDigits(String(Math.round(emp.morale)), lang)}%</span></span>
                      <span class="stat-pill">🖥 ${emp.workstationId ? t('employees.deskAssigned') : t('employees.noDesk')}</span>
                    </div>
                    <div class="item-desc">${t('employees.latestLog')}: ${escapeHtml(recentLog)}</div>
                    <div class="card-btn-row">
                      <select class="pixel-select" style="flex:1; min-width:120px; padding:4px 8px; font-size:12px;" data-assign-emp="${emp.instanceId}">
                        <option value="">${emp.workstationId ? t('employees.reassignDesk') : t('employees.assignDesk')}</option>
                        ${wsOptions}
                      </select>
                      <button class="btn btn-danger btn-sm" data-staff-action="dismiss" data-emp-id="${emp.instanceId}">${t('employees.fire')}</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`;

    const candHtml = candidates
      .map((c) => {
        const canHire = freeTechDesks.length > 0 && state.cash >= c.hireFee;
        return `
          <div class="pixel-card item-card">
            <div class="item-card-top">
              <img src="${getCharacterPortraitUrl(c.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--border-bright);" alt="${escapeHtml(c.name)}" />
              <div style="min-width:0;">
                <div class="item-title">${escapeHtml(c.name)}</div>
                <span class="badge badge-cyan">${t('employees.roleTechnician')}</span>
              </div>
            </div>
            <p class="item-desc">${t('employees.techDuty')}</p>
            <div class="stat-pills">
              <span class="stat-pill">🛠 ${t('employees.skill')}: <span class="ltr-num">${localizeDigits(`${c.skill}/10`, lang)}</span></span>
              <span class="stat-pill">⚡ ${t('employees.repairSpeed')}: <span class="ltr-num">${localizeDigits(c.repairSpeed.toFixed(0), lang)}/h</span></span>
              <span class="stat-pill">💵 ${t('employees.salary')}: <span class="ltr-num">${formatUsd(c.salaryMonthly, 0)}</span></span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(c.hireFee, 0)}</span>
              <button class="btn btn-primary btn-sm"
                data-staff-action="hire-tech" data-cand-id="${c.id}"
                ${canHire ? '' : 'disabled'}>
                ${freeTechDesks.length === 0 ? t('employees.needDesk') : canHire ? t('employees.hire') : t('common.needCash')}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const acctHtml = acctCandidates
      .map((c) => {
        const canHire = freeOfficeDesks.length > 0 && state.cash >= c.hireFee;
        return `
          <div class="pixel-card item-card" style="border-color:rgba(74,222,128,0.45);">
            <div class="item-card-top">
              <img src="${getCharacterPortraitUrl(c.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--accent-green);" alt="${escapeHtml(c.name)}" />
              <div style="min-width:0;">
                <div class="item-title">${escapeHtml(c.name)}</div>
                <span class="badge badge-green">${t('employees.roleAccountant')}</span>
              </div>
            </div>
            <p class="item-desc">${t('employees.accountantDuty')}</p>
            <div class="stat-pills">
              <span class="stat-pill">⭐ ${t('employees.skill')}: <span class="ltr-num">${localizeDigits(`${c.skill}/10`, lang)}</span></span>
              <span class="stat-pill">🧾 ${t('employees.autoCollect')}</span>
              <span class="stat-pill">💵 ${t('employees.salary')}: <span class="ltr-num">${formatUsd(c.salaryMonthly, 0)}</span></span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(c.hireFee, 0)}</span>
              <button class="btn btn-success btn-sm"
                data-staff-action="hire-acct" data-cand-id="${c.id}"
                ${canHire ? '' : 'disabled'}>
                ${freeOfficeDesks.length === 0 ? t('employees.needDesk') : canHire ? t('employees.hire') : t('common.needCash')}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    const mgrHtml = mgrCandidates
      .map((c) => {
        const canHire = freeOfficeDesks.length > 0 && state.cash >= c.hireFee;
        return `
          <div class="pixel-card item-card">
            <div class="item-card-top">
              <img src="${getCharacterPortraitUrl(c.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--border-bright);" alt="${escapeHtml(c.name)}" />
              <div style="min-width:0;">
                <div class="item-title">${escapeHtml(c.name)}</div>
                <span class="badge badge-purple">${t('employees.roleManager')}</span>
              </div>
            </div>
            <p class="item-desc">${t('employees.managerDuty')}</p>
            <div class="stat-pills">
              <span class="stat-pill">⭐ ${t('employees.skill')}: <span class="ltr-num">${localizeDigits(`${c.skill}/10`, lang)}</span></span>
              <span class="stat-pill">💼 <span class="ltr-num">${localizeDigits((c.efficiency * 100).toFixed(0), lang)}%</span></span>
              <span class="stat-pill">💵 ${t('employees.salary')}: <span class="ltr-num">${formatUsd(c.salaryMonthly, 0)}</span></span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(c.hireFee, 0)}</span>
              <button class="btn btn-primary btn-sm"
                data-staff-action="hire-mgr" data-cand-id="${c.id}"
                ${canHire ? '' : 'disabled'}>
                ${freeOfficeDesks.length === 0 ? t('employees.needDesk') : canHire ? t('employees.hire') : t('common.needCash')}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    this.container.innerHTML = `
      ${tabsHtml}
      ${
        freeTechDesks.length === 0
          ? `<div class="pixel-card" style="padding:10px; border-color:var(--accent-amber);">
              <span style="color:var(--accent-amber);">⚠ ${t('employees.noFreeDesk')}</span>
            </div>`
          : ''
      }
      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.roster')} (${localizeDigits(String(state.employees.length), lang)})</strong>
        ${rosterHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.hireAccountants')} (${localizeDigits(String(freeOfficeDesks.length), lang)} ${t('employees.freeDesks')})</strong>
        <div class="grid-cards">${acctHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.hireTechnicians')} (${localizeDigits(String(freeTechDesks.length), lang)} ${t('employees.freeDesks')})</strong>
        <div class="grid-cards">${candHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.hireManagers')} (${localizeDigits(String(freeOfficeDesks.length), lang)} ${t('employees.freeDesks')})</strong>
        <div class="grid-cards">${mgrHtml}</div>
      </div>
    `;
  }
}
