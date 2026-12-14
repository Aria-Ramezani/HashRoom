import { EMPLOYEE_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { formatDateLabel } from '../game/GameClock';
import { generateId } from '../game/GameState';
import type { GameState, PayrollEmployeeDetail, PayrollRecord } from '../types/game';
import { pushNotification } from './NotificationSystem';
import { recordExpense } from './StatsHelper';

/**
 * Returns total monthly salary commitment and total unpaid wages across all employees.
 */
export function getPayrollSummary(state: GameState): {
  monthlySalariesTotal: number;
  totalUnpaidWages: number;
  totalSalariesPaid: number;
  totalCommissionsPaid: number;
} {
  let monthlySalariesTotal = 0;
  let totalUnpaidWages = 0;

  for (const emp of state.employees ?? []) {
    monthlySalariesTotal += emp.salaryMonthly;
    totalUnpaidWages += emp.unpaidWages;
  }

  return {
    monthlySalariesTotal,
    totalUnpaidWages,
    totalSalariesPaid: state.stats.totalSalariesPaid ?? 0,
    totalCommissionsPaid: state.stats.totalCommissionsPaid ?? 0,
  };
}

/**
 * Processes monthly payroll on month rollover.
 * Does NOT randomly fire employees on missed payroll; records unpaid wages and reduces morale.
 */
export function processMonthlyPayroll(
  state: GameState,
  month: number,
  year: number,
): PayrollRecord | null {
  if (!state.employees || state.employees.length === 0) {
    state.lastPayrollMonth = month;
    state.lastPayrollYear = year;
    return null;
  }

  const alreadyProcessed = state.payrollHistory.some(
    (p) => p.month === month && p.year === year,
  );
  if (alreadyProcessed) return null;

  let totalSalaries = 0;
  let totalPaid = 0;
  let totalUnpaid = 0;
  const details: PayrollEmployeeDetail[] = [];

  for (const emp of state.employees) {
    const due = emp.salaryMonthly;
    totalSalaries += due;

    if (state.cash >= due) {
      state.cash = Math.max(0, Number((state.cash - due).toFixed(8)));
      emp.totalPaid += due;
      emp.morale = Math.min(100, emp.morale + 5);
      totalPaid += due;
      details.push({
        employeeId: emp.instanceId,
        name: emp.name,
        role: emp.role,
        salary: due,
        paid: due,
        unpaid: 0,
      });
    } else {
      const partial = Math.floor(state.cash);
      if (partial > 0) {
        state.cash = Math.max(0, Number((state.cash - partial).toFixed(8)));
        emp.totalPaid += partial;
        totalPaid += partial;
      }
      const shortfall = due - partial;
      emp.unpaidWages += shortfall;
      emp.morale = Math.max(15, emp.morale - EMPLOYEE_CONFIG.unpaidMoralePenalty);
      totalUnpaid += shortfall;
      details.push({
        employeeId: emp.instanceId,
        name: emp.name,
        role: emp.role,
        salary: due,
        paid: partial,
        unpaid: shortfall,
      });
    }
  }

  state.stats.totalSalariesPaid = (state.stats.totalSalariesPaid ?? 0) + totalPaid;
  recordExpense(state, 'payroll', totalPaid);
  state.lastPayrollMonth = month;
  state.lastPayrollYear = year;

  const record: PayrollRecord = {
    id: generateId('pay'),
    month,
    year,
    timestampMinutes: state.time.totalMinutes,
    dateLabel: formatDateLabel(state.time),
    totalSalaries,
    totalPaid,
    unpaidAmount: totalUnpaid,
    details,
  };

  state.payrollHistory.unshift(record);
  if (state.payrollHistory.length > 60) {
    state.payrollHistory.length = 60;
  }

  if (totalUnpaid > 0) {
    pushNotification(
      state,
      'Unpaid Payroll Warning',
      `Insufficient funds for Month ${month} payroll! $${totalUnpaid.toFixed(0)} recorded as unpaid wages; employee morale dropped.`,
      'danger',
      {
        titleKey: 'notif.payrollUnpaidTitle',
        messageKey: 'notif.payrollUnpaidMsg',
        messageVars: { month, amount: totalUnpaid.toFixed(0) },
      },
    );
  } else {
    pushNotification(
      state,
      'Payroll Processed',
      `Paid $${totalPaid.toFixed(0)} in monthly employee salaries for Month ${month}.`,
      'info',
      {
        titleKey: 'notif.payrollPaidTitle',
        messageKey: 'notif.payrollPaidMsg',
        messageVars: { month, amount: totalPaid.toFixed(0) },
      },
    );
  }

  return record;
}

/**
 * Pays all or part of outstanding unpaid wages once cash is available.
 */
export function settleUnpaidWages(
  state: GameState,
): { ok: boolean; paidAmount: number; error?: string } {
  const totalOwed = state.employees.reduce((s, e) => s + e.unpaidWages, 0);
  if (totalOwed <= 0) {
    return { ok: false, paidAmount: 0, error: 'No unpaid wages due.' };
  }
  if (state.cash < 1) {
    return { ok: false, paidAmount: 0, error: 'Insufficient cash.' };
  }

  let paidAmount = 0;
  for (const emp of state.employees) {
    if (emp.unpaidWages <= 0) continue;
    const pay = Math.min(state.cash, emp.unpaidWages);
    if (pay <= 0) break;
    state.cash = Math.max(0, Number((state.cash - pay).toFixed(8)));
    emp.unpaidWages = Math.max(0, emp.unpaidWages - pay);
    emp.totalPaid += pay;
    if (emp.unpaidWages <= 0.01) {
      emp.unpaidWages = 0;
      emp.morale = Math.min(100, emp.morale + 20);
    }
    paidAmount += pay;
  }

  state.stats.totalSalariesPaid = (state.stats.totalSalariesPaid ?? 0) + paidAmount;
  recordExpense(state, 'payroll', paidAmount);
  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Back Wages Paid',
    `Settled $${paidAmount.toFixed(2)} in outstanding employee wages.`,
    'success',
    {
      titleKey: 'notif.backWagesTitle',
      messageKey: 'notif.backWagesMsg',
      messageVars: { amount: paidAmount.toFixed(2) },
    },
  );
  return { ok: true, paidAmount };
}
