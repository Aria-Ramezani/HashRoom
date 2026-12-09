import type {
  CasinoGameType,
  CasinoRoundRecord,
  CasinoRoundStatus,
  CasinoTransactionRecord,
  CasinoTransactionType,
  CasinoWalletRecord,
  DbEngine,
  SqlRow,
  SqlStatement,
} from '../types';

function mapWallet(row: SqlRow): CasinoWalletRecord {
  return {
    saveSlotId: String(row.save_slot_id),
    chips: Number(row.chips),
    totalPurchasedCash: Number(row.total_purchased_cash),
    totalCashedOutCash: Number(row.total_cashed_out_cash),
    totalWagered: Number(row.total_wagered),
    totalWon: Number(row.total_won),
    updatedAt: String(row.updated_at),
  };
}

function mapRound(row: SqlRow): CasinoRoundRecord {
  return {
    roundId: String(row.round_id),
    saveSlotId: String(row.save_slot_id),
    gameType: String(row.game_type) as CasinoGameType,
    wagerChips: Number(row.wager_chips),
    payoutChips: Number(row.payout_chips),
    netChips: Number(row.net_chips),
    status: String(row.status) as CasinoRoundStatus,
    rngSeedHash: String(row.rng_seed_hash),
    stateJson: String(row.state_json),
    createdAt: String(row.created_at),
    settledAt: row.settled_at ? String(row.settled_at) : null,
  };
}

function mapTransaction(row: SqlRow): CasinoTransactionRecord {
  return {
    id: String(row.id),
    saveSlotId: String(row.save_slot_id),
    roundId: row.round_id ? String(row.round_id) : null,
    type: String(row.type) as CasinoTransactionType,
    chipsDelta: Number(row.chips_delta),
    cashDelta: Number(row.cash_delta),
    balanceAfterChips: Number(row.balance_after_chips),
    description: String(row.description),
    createdAt: String(row.created_at),
  };
}

export class CasinoRepository {
  constructor(private readonly engine: DbEngine) {}

  public async getOrCreateWallet(saveSlotId: string): Promise<CasinoWalletRecord> {
    const rows = await this.engine.query<SqlRow>(
      `SELECT * FROM casino_wallets WHERE save_slot_id = ? LIMIT 1`,
      [saveSlotId],
    );
    if (rows.length > 0) {
      return mapWallet(rows[0]);
    }
    const now = new Date().toISOString();
    await this.engine.exec(
      `INSERT OR IGNORE INTO casino_wallets (
        save_slot_id, chips, total_purchased_cash, total_cashed_out_cash,
        total_wagered, total_won, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [saveSlotId, 0, 0, 0, 0, 0, now],
    );
    return {
      saveSlotId,
      chips: 0,
      totalPurchasedCash: 0,
      totalCashedOutCash: 0,
      totalWagered: 0,
      totalWon: 0,
      updatedAt: now,
    };
  }

  public async recordChipExchange(params: {
    saveSlotId: string;
    txId: string;
    type: 'BUY_CHIPS' | 'CASH_OUT';
    chipsDelta: number;
    cashDelta: number;
    description: string;
  }): Promise<CasinoWalletRecord> {
    const wallet = await this.getOrCreateWallet(params.saveSlotId);
    const nextChips = wallet.chips + params.chipsDelta;
    if (nextChips < 0) {
      throw new Error('Insufficient casino chips');
    }
    const now = new Date().toISOString();
    const totalPurchasedCash =
      params.type === 'BUY_CHIPS'
        ? wallet.totalPurchasedCash + Math.abs(params.cashDelta)
        : wallet.totalPurchasedCash;
    const totalCashedOutCash =
      params.type === 'CASH_OUT'
        ? wallet.totalCashedOutCash + Math.abs(params.cashDelta)
        : wallet.totalCashedOutCash;

    await this.engine.transaction([
      {
        sql: `INSERT OR REPLACE INTO casino_wallets (
          save_slot_id, chips, total_purchased_cash, total_cashed_out_cash,
          total_wagered, total_won, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          params.saveSlotId,
          nextChips,
          totalPurchasedCash,
          totalCashedOutCash,
          wallet.totalWagered,
          wallet.totalWon,
          now,
        ],
      },
      {
        sql: `INSERT OR IGNORE INTO casino_transactions (
          id, save_slot_id, round_id, type, chips_delta, cash_delta,
          balance_after_chips, description, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          params.txId,
          params.saveSlotId,
          null,
          params.type,
          params.chipsDelta,
          params.cashDelta,
          nextChips,
          params.description,
          now,
        ],
      },
    ]);

    return {
      saveSlotId: params.saveSlotId,
      chips: nextChips,
      totalPurchasedCash,
      totalCashedOutCash,
      totalWagered: wallet.totalWagered,
      totalWon: wallet.totalWon,
      updatedAt: now,
    };
  }

  /**
   * Atomically commits a new casino round and deducts the wager from the wallet.
   * Rejects duplicate roundIds so a round cannot be committed twice.
   */
  public async commitRound(params: {
    roundId: string;
    saveSlotId: string;
    gameType: CasinoGameType;
    wagerChips: number;
    rngSeedHash: string;
    stateJson: string;
    txId: string;
    description: string;
  }): Promise<{ round: CasinoRoundRecord; wallet: CasinoWalletRecord }> {
    if (!Number.isFinite(params.wagerChips) || params.wagerChips <= 0) {
      throw new Error('Wager must be positive');
    }

    const existing = await this.getRound(params.roundId);
    if (existing) {
      throw new Error(`Casino round ${params.roundId} already exists`);
    }

    const wallet = await this.getOrCreateWallet(params.saveSlotId);
    if (wallet.chips < params.wagerChips) {
      throw new Error('Insufficient casino chips for wager');
    }

    const nextChips = wallet.chips - params.wagerChips;
    const nextWagered = wallet.totalWagered + params.wagerChips;
    const now = new Date().toISOString();

    await this.engine.transaction([
      {
        sql: `INSERT INTO casino_rounds (
          round_id, save_slot_id, game_type, wager_chips, payout_chips,
          net_chips, status, rng_seed_hash, state_json, created_at, settled_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          params.roundId,
          params.saveSlotId,
          params.gameType,
          params.wagerChips,
          0,
          -params.wagerChips,
          'COMMITTED',
          params.rngSeedHash,
          params.stateJson,
          now,
          null,
        ],
      },
      {
        sql: `INSERT OR REPLACE INTO casino_wallets (
          save_slot_id, chips, total_purchased_cash, total_cashed_out_cash,
          total_wagered, total_won, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          params.saveSlotId,
          nextChips,
          wallet.totalPurchasedCash,
          wallet.totalCashedOutCash,
          nextWagered,
          wallet.totalWon,
          now,
        ],
      },
      {
        sql: `INSERT INTO casino_transactions (
          id, save_slot_id, round_id, type, chips_delta, cash_delta,
          balance_after_chips, description, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          params.txId,
          params.saveSlotId,
          params.roundId,
          'BET',
          -params.wagerChips,
          0,
          nextChips,
          params.description,
          now,
        ],
      },
    ]);

    return {
      round: {
        roundId: params.roundId,
        saveSlotId: params.saveSlotId,
        gameType: params.gameType,
        wagerChips: params.wagerChips,
        payoutChips: 0,
        netChips: -params.wagerChips,
        status: 'COMMITTED',
        rngSeedHash: params.rngSeedHash,
        stateJson: params.stateJson,
        createdAt: now,
        settledAt: null,
      },
      wallet: {
        ...wallet,
        chips: nextChips,
        totalWagered: nextWagered,
        updatedAt: now,
      },
    };
  }

  /**
   * Atomically settles a COMMITTED round. Idempotent guard: if already SETTLED,
   * returns alreadySettled=true without paying out again.
   */
  public async settleRound(params: {
    roundId: string;
    payoutChips: number;
    additionalWagerChips?: number;
    stateJson: string;
    txId: string;
    description: string;
  }): Promise<{
    round: CasinoRoundRecord;
    wallet: CasinoWalletRecord;
    alreadySettled: boolean;
  }> {
    const existing = await this.getRound(params.roundId);
    if (!existing) {
      throw new Error(`Casino round ${params.roundId} not found`);
    }

    const wallet = await this.getOrCreateWallet(existing.saveSlotId);
    if (existing.status === 'SETTLED') {
      return { round: existing, wallet, alreadySettled: true };
    }

    const extraWager = Math.max(0, params.additionalWagerChips ?? 0);
    const totalWager = existing.wagerChips + extraWager;
    const payout = Math.max(0, params.payoutChips);
    const netChips = payout - totalWager;
    const nextChips = wallet.chips - extraWager + payout;
    if (nextChips < 0) {
      throw new Error('Insufficient casino chips for additional wager');
    }

    const nextWagered = wallet.totalWagered + extraWager;
    const nextWon = wallet.totalWon + payout;
    const now = new Date().toISOString();

    const statements: SqlStatement[] = [
      {
        sql: `UPDATE casino_rounds
              SET wager_chips = ?, payout_chips = ?, net_chips = ?,
                  status = ?, state_json = ?, settled_at = ?
              WHERE round_id = ?`,
        bind: [
          totalWager,
          payout,
          netChips,
          'SETTLED',
          params.stateJson,
          now,
          params.roundId,
        ],
      },
      {
        sql: `INSERT OR REPLACE INTO casino_wallets (
          save_slot_id, chips, total_purchased_cash, total_cashed_out_cash,
          total_wagered, total_won, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          existing.saveSlotId,
          nextChips,
          wallet.totalPurchasedCash,
          wallet.totalCashedOutCash,
          nextWagered,
          nextWon,
          now,
        ],
      },
    ];

    if (payout > 0) {
      statements.push({
        sql: `INSERT OR IGNORE INTO casino_transactions (
          id, save_slot_id, round_id, type, chips_delta, cash_delta,
          balance_after_chips, description, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          params.txId,
          existing.saveSlotId,
          params.roundId,
          'PAYOUT',
          payout,
          0,
          nextChips,
          params.description,
          now,
        ],
      });
    }

    await this.engine.transaction(statements);

    return {
      round: {
        ...existing,
        wagerChips: totalWager,
        payoutChips: payout,
        netChips,
        status: 'SETTLED',
        stateJson: params.stateJson,
        settledAt: now,
      },
      wallet: {
        ...wallet,
        chips: nextChips,
        totalWagered: nextWagered,
        totalWon: nextWon,
        updatedAt: now,
      },
      alreadySettled: false,
    };
  }

  public async getRound(roundId: string): Promise<CasinoRoundRecord | null> {
    const rows = await this.engine.query<SqlRow>(
      `SELECT * FROM casino_rounds WHERE round_id = ? LIMIT 1`,
      [roundId],
    );
    return rows.length > 0 ? mapRound(rows[0]) : null;
  }

  public async getRounds(
    saveSlotId: string,
    limit = 50,
  ): Promise<CasinoRoundRecord[]> {
    const rows = await this.engine.query<SqlRow>(
      `SELECT * FROM casino_rounds WHERE save_slot_id = ? ORDER BY created_at DESC LIMIT ?`,
      [saveSlotId, limit],
    );
    return rows.map(mapRound);
  }

  public async getTransactions(
    saveSlotId: string,
    limit = 100,
  ): Promise<CasinoTransactionRecord[]> {
    const rows = await this.engine.query<SqlRow>(
      `SELECT * FROM casino_transactions WHERE save_slot_id = ? ORDER BY created_at DESC LIMIT ?`,
      [saveSlotId, limit],
    );
    return rows.map(mapTransaction);
  }
}
