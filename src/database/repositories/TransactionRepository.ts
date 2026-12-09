import type { CryptoId, ElectricityBill, MarketTransaction } from '../../types/game';
import type { DbEngine, SqlRow } from '../types';

export class TransactionRepository {
  constructor(private readonly engine: DbEngine) {}

  public async recordTradingTransaction(
    slotId: string,
    tx: MarketTransaction,
    newCash: number,
    newCoinBalance: number,
  ): Promise<void> {
    if (!Number.isFinite(newCash) || newCash < 0) {
      throw new Error('Cash balance cannot be negative');
    }
    if (!Number.isFinite(newCoinBalance) || newCoinBalance < 0) {
      throw new Error('Wallet balance cannot be negative');
    }

    const now = new Date().toISOString();
    await this.engine.transaction([
      {
        sql: `INSERT OR IGNORE INTO trading_transactions (
          save_slot_id, id, timestamp_minutes, date_label, type, coin,
          amount, price_per_coin, fee, total_cash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          tx.id,
          tx.timestampMinutes,
          tx.dateLabel,
          tx.type,
          tx.coin,
          tx.amount,
          tx.pricePerCoin,
          tx.fee,
          tx.totalCash,
        ],
      },
      {
        sql: `UPDATE players SET cash = ?, updated_at = ? WHERE save_slot_id = ?`,
        bind: [newCash, now, slotId],
      },
      {
        sql: `INSERT OR REPLACE INTO wallets (save_slot_id, coin_id, balance) VALUES (?, ?, ?)`,
        bind: [slotId, tx.coin, newCoinBalance],
      },
    ]);
  }

  public async getTradingTransactions(
    slotId: string,
    limit = 100,
  ): Promise<MarketTransaction[]> {
    const rows = await this.engine.query<SqlRow>(
      `SELECT * FROM trading_transactions WHERE save_slot_id = ? ORDER BY timestamp_minutes DESC LIMIT ?`,
      [slotId, limit],
    );
    return rows.map((row) => ({
      id: String(row.id),
      timestampMinutes: Number(row.timestamp_minutes),
      dateLabel: String(row.date_label),
      type: String(row.type) as 'BUY' | 'SELL',
      coin: String(row.coin) as CryptoId,
      amount: Number(row.amount),
      pricePerCoin: Number(row.price_per_coin),
      fee: Number(row.fee),
      totalCash: Number(row.total_cash),
    }));
  }

  public async recordElectricityBill(
    slotId: string,
    bill: ElectricityBill,
  ): Promise<void> {
    await this.engine.exec(
      `INSERT OR REPLACE INTO electricity_bills (
        save_slot_id, id, month, year, kwh_consumed, rate_per_kwh,
        fixed_fee, additional_charges, total_amount, due_day, due_month,
        due_year, paid, overdue
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        slotId,
        bill.id,
        bill.month,
        bill.year,
        bill.kwhConsumed,
        bill.ratePerKwh,
        bill.fixedFee,
        bill.additionalCharges,
        bill.totalAmount,
        bill.dueDay,
        bill.dueMonth,
        bill.dueYear,
        bill.paid ? 1 : 0,
        bill.overdue ? 1 : 0,
      ],
    );
  }

  public async markBillPaid(
    slotId: string,
    billId: string,
    newCash: number,
  ): Promise<void> {
    if (!Number.isFinite(newCash) || newCash < 0) {
      throw new Error('Cash balance cannot be negative');
    }
    const now = new Date().toISOString();
    await this.engine.transaction([
      {
        sql: `UPDATE electricity_bills SET paid = 1, overdue = 0 WHERE save_slot_id = ? AND id = ?`,
        bind: [slotId, billId],
      },
      {
        sql: `UPDATE players SET cash = ?, updated_at = ? WHERE save_slot_id = ?`,
        bind: [newCash, now, slotId],
      },
    ]);
  }
}
