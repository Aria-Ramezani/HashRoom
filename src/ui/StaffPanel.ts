import { EMPLOYEE_CONFIG } from '../data/balance';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { getCharacterPortraitUrl } from '../graphics/CharacterSprites';
import { t } from '../i18n';
import {
  assignEmployeeToWorkstation,
  dismissEmployee,
  getFreeCompatibleWorkstations,
  getManagerCandidates,
  getTechnicianCandidates,
  hireManager,
  hireTechnician,
} from '../systems/EmployeeSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState } from '../types/game';
import { escapeHtml, formatUsd, showConfirmDialog } from './utils';

export class StaffPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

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
      pushNotification(state, 'Assignment Failed', res.error ?? 'Cannot assign desk.', 'danger');
    } else {
      pushNotification(state, 'Workstation Assigned', 'Employee assigned to workstation.', 'success');
    }
    eventBus.emit('state:changed', state);
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-staff-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.staffAction;

    if (action === 'hire-tech') {
      const candId = btn.dataset.candId!;
      const cand = getTechnicianCandidates(state).find((c) => c.id === candId);
      if (!cand) return;
      showConfirmDialog({
        title: t('employees.hire'),
        message: `Hire ${cand.name} (${t('employees.roleTechnician')}) for ${formatUsd(cand.hireFee, 0)} onboarding + ${formatUsd(cand.salaryMonthly, 0)}/mo?`,
        confirmLabel: t('employees.hire'),
        onConfirm: () => {
          const res = hireTechnician(state, cand);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Hire Failed', res.error ?? 'Cannot hire technician.', 'danger');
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
        message: `Hire ${cand.name} (${t('employees.roleManager')}) for ${formatUsd(cand.hireFee, 0)} onboarding + ${formatUsd(cand.salaryMonthly, 0)}/mo?`,
        confirmLabel: t('employees.hire'),
        onConfirm: () => {
          const res = hireManager(state, cand);
          if (!res.ok) {
            eventBus.emit('sound:play', { key: 'error' });
            pushNotification(state, 'Hire Failed', res.error ?? 'Cannot hire manager.', 'danger');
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

    const freeTechDesks = getFreeCompatibleWorkstations(state, 'technician');
    const freeOfficeDesks = getFreeCompatibleWorkstations(state, 'manager');
    const candidates = getTechnicianCandidates(state);
    const mgrCandidates = getManagerCandidates(state);

    const rosterHtml =
      state.employees.length === 0
        ? `<p class="item-desc">${t('employees.noEmployees')}</p>`
        : `<div class="grid-cards">
            ${state.employees
              .map((emp) => {
                const freeForRole = getFreeCompatibleWorkstations(state, emp.role, emp.propertyId);
                const roleLabel =
                  emp.role === 'technician'
                    ? t('employees.roleTechnician')
                    : emp.role === 'manager'
                      ? t('employees.roleManager')
                      : t('employees.roleTrader');
                const roleBadgeClass =
                  emp.role === 'technician'
                    ? 'badge-cyan'
                    : emp.role === 'manager'
                      ? 'badge-purple'
                      : 'badge-amber';
                const taskLabel =
                  emp.taskType === 'repairing'
                    ? t('employees.taskRepairing')
                    : emp.taskType === 'walking_to_machine' ||
                        emp.taskType === 'approaching_machine' ||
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
                    return `<option value="${fw.workstation.instanceId}">${escapeHtml(def?.name ?? 'Desk')} (${escapeHtml(fw.floor.name)})</option>`;
                  })
                  .join('');

                const recentLog = emp.history[0]?.summary ?? '—';

                return `
                  <div class="pixel-card item-card">
                    <div class="item-card-top">
                      <img src="${getCharacterPortraitUrl(emp.spriteVariant)}" class="pixel-img" style="width:48px; height:48px; border:2px solid var(--border-bright);" alt="${escapeHtml(emp.name)}" />
                      <div style="flex:1;">
                        <div class="item-title">${escapeHtml(emp.name)}</div>
                        <span class="badge ${roleBadgeClass}">${roleLabel}</span>
                      </div>
                    </div>
                    <div class="stat-pills">
                      <span class="stat-pill">📌 ${taskLabel}</span>
                      <span class="stat-pill">⭐ ${t('employees.skill')} ${emp.skill}</span>
                      <span class="stat-pill">💰 ${formatUsd(emp.salaryMonthly, 0)}/mo</span>
                      <span class="stat-pill">😊 ${Math.round(emp.morale)}%</span>
                      <span class="stat-pill">🖥 ${emp.workstationId ? 'Desk Assigned' : 'No Desk'}</span>
                    </div>
                    <div class="item-desc">Latest: ${escapeHtml(recentLog)}</div>
                    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                      <select class="pixel-input" style="flex:1; min-width:130px;" data-assign-emp="${emp.instanceId}">
                        <option value="">${emp.workstationId ? 'Reassign Desk...' : t('employees.assignDesk')}</option>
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
              <div>
                <div class="item-title">${escapeHtml(c.name)}</div>
                <span class="badge badge-cyan">${t('employees.roleTechnician')}</span>
              </div>
            </div>
            <div class="stat-pills">
              <span class="stat-pill">🛠 ${t('employees.skill')}: ${c.skill}/10</span>
              <span class="stat-pill">⚡ ${t('employees.repairSpeed')}: ${c.repairSpeed.toFixed(0)}/hr</span>
              <span class="stat-pill">💵 ${t('employees.salary')}: ${formatUsd(c.salaryMonthly, 0)}</span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(c.hireFee, 0)}</span>
              <button class="btn btn-primary btn-sm"
                data-staff-action="hire-tech" data-cand-id="${c.id}"
                ${canHire ? '' : 'disabled'}>
                ${freeTechDesks.length === 0 ? 'Need Free Desk' : canHire ? t('employees.hire') : t('common.needCash')}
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
              <div>
                <div class="item-title">${escapeHtml(c.name)}</div>
                <span class="badge badge-purple">${t('employees.roleManager')}</span>
              </div>
            </div>
            <div class="stat-pills">
              <span class="stat-pill">⭐ ${t('employees.skill')}: ${c.skill}/10</span>
              <span class="stat-pill">💼 ${(c.efficiency * 100).toFixed(0)}%</span>
              <span class="stat-pill">💵 ${t('employees.salary')}: ${formatUsd(c.salaryMonthly, 0)}</span>
            </div>
            <div class="item-card-footer">
              <span class="price-tag">${formatUsd(c.hireFee, 0)}</span>
              <button class="btn btn-primary btn-sm"
                data-staff-action="hire-mgr" data-cand-id="${c.id}"
                ${canHire ? '' : 'disabled'}>
                ${freeOfficeDesks.length === 0 ? 'Need Free Desk' : canHire ? t('employees.hire') : t('common.needCash')}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    this.container.innerHTML = `
      ${
        freeTechDesks.length === 0
          ? `<div class="pixel-card" style="padding:10px; border-color:var(--accent-amber);">
              <span style="color:var(--accent-amber);">⚠ ${t('employees.noFreeDesk')}</span>
            </div>`
          : ''
      }
      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.roster')} (${state.employees.length})</strong>
        ${rosterHtml}
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.hireTechnicians')} (${freeTechDesks.length} free desks)</strong>
        <div class="grid-cards">${candHtml}</div>
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px;">${t('employees.hireManagers')} (${freeOfficeDesks.length} free desks)</strong>
        <div class="grid-cards">${mgrHtml}</div>
      </div>
    `;
  }
}
