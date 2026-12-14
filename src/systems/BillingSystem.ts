import { ELECTRICITY_CONFIG } from '../data/balance';
import { eventBus } from '../game/EventBus';
import { addDaysToDate, compareGameDates } from '../game/GameClock';
import { generateId } from '../game/GameState';
import type { ElectricityBill, GameState } from '../types/game';
import { evaluatePowerStatus, recalculatePowerDemand } from './ElectricitySystem';
import { pushNotification } from './NotificationSystem';
import { recordExpense } from './StatsHelper';

/**
 * Generates a monthly electricity bill for the previous month based on actual
 * grid-imported kWh, resets monthly accumulators, adds the bill, and notifies the player.
 */
export function generateMonthlyBill(
  state: GameState,
  prevMonth: number,
  prevYear: number,
): ElectricityBill {
  const existing = state.bills.find(
    (b) => b.month === prevMonth && b.year === prevYear,
  );
  if (existing) {
    return existing;
  }

  const fixedFee = ELECTRICITY_CONFIG.baseMonthlyUtilityFee;
  const importedKwh =
    state.electricity.currentMonthGridImportKwh > 0
      ? state.electricity.currentMonthGridImportKwh
      : state.electricity.currentMonthKwh;
  const kwhConsumed = Number(importedKwh.toFixed(2));
  const ratePerKwh = ELECTRICITY_CONFIG.ratePerKwh;
  const totalAmount = Number((kwhConsumed * ratePerKwh + fixedFee).toFixed(2));

  const dueDate = addDaysToDate(
    { day: state.time.day, month: state.time.month, year: state.time.year },
    ELECTRICITY_CONFIG.billDueDays,
  );

  const bill: ElectricityBill = {
    id: generateId('bill'),
    month: prevMonth,
    year: prevYear,
    kwhConsumed,
    ratePerKwh,
    fixedFee,
    additionalCharges: 0,
    totalAmount,
    dueDay: dueDate.day,
    dueMonth: dueDate.month,
    dueYear: dueDate.year,
    paid: false,
    overdue: false,
  };

  state.electricity.currentMonthKwh = 0;
  state.electricity.currentMonthGridImportKwh = 0;
  state.electricity.currentMonthFuelCost = 0;
  state.electricity.currentMonthMaintenanceCost = 0;
  state.bills.unshift(bill);

  pushNotification(
    state,
    'Monthly Electricity Bill',
    `Bill for Month ${prevMonth}, Year ${prevYear}: $${totalAmount.toFixed(2)} (${kwhConsumed.toFixed(1)} kWh imported). Due Day ${dueDate.day}, Month ${dueDate.month}.`,
    'info',
    {
      titleKey: 'notif.monthlyBillTitle',
      messageKey: 'notif.monthlyBillMsg',
      messageVars: {
        month: prevMonth,
        year: prevYear,
        amount: totalAmount.toFixed(2),
        kwh: kwhConsumed.toFixed(1),
        dueDay: dueDate.day,
        dueMonth: dueDate.month,
      },
    },
  );

  return bill;
}

/**
 * Checks all unpaid bills against the current date; marks overdue bills and
 * disconnects power if any bill has passed its due date.
 */
export function checkOverdueBills(state: GameState): void {
  const currentDate = {
    day: state.time.day,
    month: state.time.month,
    year: state.time.year,
  };

  let newlyOverdue = false;

  for (const bill of state.bills) {
    if (bill.paid || bill.overdue) continue;

    const dueDate = {
      day: bill.dueDay,
      month: bill.dueMonth,
      year: bill.dueYear,
    };

    if (compareGameDates(currentDate, dueDate) > 0) {
      bill.overdue = true;
      newlyOverdue = true;
    }
  }

  if (newlyOverdue) {
    state.electricity.disconnectedForUnpaidBill = true;
    state.electricity.reconnectionFeeDue = ELECTRICITY_CONFIG.reconnectionFee;
    state.electricity.status = 'DISCONNECTED';

    pushNotification(
      state,
      'Power Disconnected!',
      `Unpaid electricity bill is overdue. Pay overdue bills and the $${ELECTRICITY_CONFIG.reconnectionFee} reconnection fee to restore power.`,
      'danger',
      {
        titleKey: 'notif.powerDisconnectedTitle',
        messageKey: 'notif.powerDisconnectedMsg',
        messageVars: { fee: ELECTRICITY_CONFIG.reconnectionFee },
      },
    );
  }
}

/**
 * Pays a specific electricity bill if the player has enough cash.
 */
export function payBill(
  state: GameState,
  billId: string,
): { ok: boolean; error?: string } {
  const bill = state.bills.find((b) => b.id === billId);
  if (!bill) {
    return { ok: false, error: 'Bill not found.' };
  }
  if (bill.paid) {
    return { ok: false, error: 'Bill is already paid.' };
  }
  if (state.cash < bill.totalAmount) {
    return { ok: false, error: 'Insufficient cash to pay this bill.' };
  }

  state.cash = Math.max(0, state.cash - bill.totalAmount);
  bill.paid = true;
  bill.overdue = false;
  state.stats.totalElectricityPaid += bill.totalAmount;
  recordExpense(state, 'electricity', bill.totalAmount);

  eventBus.emit('sound:play', { key: 'buy' });
  return { ok: true };
}

/**
 * Restores utility power after all overdue bills are paid and the reconnection fee is settled.
 */
export function reconnectPower(
  state: GameState,
): { ok: boolean; error?: string } {
  if (!state.electricity.disconnectedForUnpaidBill) {
    return { ok: false, error: 'Power is not disconnected.' };
  }

  const hasUnpaidOverdue = state.bills.some((b) => !b.paid && b.overdue);
  if (hasUnpaidOverdue) {
    return { ok: false, error: 'Pay all overdue electricity bills first.' };
  }

  const fee = state.electricity.reconnectionFeeDue;
  if (state.cash < fee) {
    return {
      ok: false,
      error: `Insufficient cash for $${fee.toFixed(0)} reconnection fee.`,
    };
  }

  state.cash = Math.max(0, state.cash - fee);
  state.stats.totalElectricityPaid += fee;
  recordExpense(state, 'electricity', fee);
  state.electricity.reconnectionFeeDue = 0;
  state.electricity.disconnectedForUnpaidBill = false;

  recalculatePowerDemand(state);
  evaluatePowerStatus(state);

  eventBus.emit('sound:play', { key: 'buy' });
  pushNotification(
    state,
    'Power Reconnected',
    'Your electricity service has been restored.',
    'success',
    {
      titleKey: 'notif.powerReconnectedTitle',
      messageKey: 'notif.powerReconnectedMsg',
    },
  );

  return { ok: true };
}
