import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabaseService,
  DEFAULT_SAVE_SLOT,
  type DatabaseService,
} from '../src/database';
import { CRYPTO_IDS } from '../src/data/cryptocurrencies';
import { createInitialGameState } from '../src/game/GameState';
import { buyCrypto } from '../src/systems/MarketSystem';
import { generateMonthlyBill } from '../src/systems/BillingSystem';

describe('SQLite DatabaseService, Migrations, Repositories & Persistence', () => {
  let db: DatabaseService;

  beforeEach(async () => {
    db = createDatabaseService({ forceFallback: true });
    await db.init(DEFAULT_SAVE_SLOT);
  });

  afterEach(async () => {
    await db.close();
  });

  it('initializes schema migrations and reports status accurately', async () => {
    const status = db.getStatus();
    expect(status.initialized).toBe(true);
    expect(status.schemaVersion).toBe(1);
    expect(status.workerActive).toBe(false);
    expect(status.mode).toBe('fallback');

    // Re-initializing is idempotent
    const secondStatus = await db.init(DEFAULT_SAVE_SLOT);
    expect(secondStatus.schemaVersion).toBe(1);
  });

  it('persists and reloads a full GameState across all normalized tables', async () => {
    const state = createInitialGameState();
    state.cash = 12345.67;
    state.hunger = 82.5;
    state.health = 91;
    state.hasStarted = true;
    state.wallets.PIXEL = 4.25;
    state.wallets.BYTE = 0.05;
    state.wallets.NOVA = 1.75;
    state.wallets.FLUX = 3.5;
    state.wallets.LUMA = 12.0;

    // Execute a trade and generate a bill so relational tables are populated
    const trade = buyCrypto(state, 'BYTE', 0.02);
    expect(trade.ok).toBe(true);
    state.electricity.currentMonthKwh = 120;
    generateMonthlyBill(state, 1, 1);

    await db.saveGameState(state, DEFAULT_SAVE_SLOT);
    expect(await db.hasSavedGame(DEFAULT_SAVE_SLOT)).toBe(true);

    const loaded = await db.loadGameState(DEFAULT_SAVE_SLOT);
    expect(loaded).not.toBeNull();
    expect(loaded!.cash).toBeCloseTo(state.cash, 2);
    expect(loaded!.hunger).toBeCloseTo(82.5, 2);
    expect(loaded!.health).toBe(91);
    expect(loaded!.hasStarted).toBe(true);

    for (const coin of CRYPTO_IDS) {
      expect(loaded!.wallets[coin]).toBeCloseTo(state.wallets[coin], 6);
    }

    expect(loaded!.floors.length).toBe(state.floors.length);
    expect(Object.keys(loaded!.machinesById).length).toBe(
      Object.keys(state.machinesById).length,
    );
    expect(loaded!.transactions.length).toBe(state.transactions.length);
    expect(loaded!.bills.length).toBe(state.bills.length);
  });

  it('supports multi-slot saves, backups, restores, and deletion', async () => {
    const stateA = createInitialGameState();
    stateA.cash = 5000;
    await db.saveGameState(stateA, 'slot_a', { label: 'Slot A' });

    const stateB = createInitialGameState();
    stateB.cash = 9000;
    await db.saveGameState(stateB, 'slot_b', { label: 'Slot B' });

    const backedUp = await db.createBackup('slot_a', 'backup_a', 'Backup A');
    expect(backedUp).toBe(true);

    const slots = await db.listSaveSlots(true);
    expect(slots.some((s) => s.slotId === 'slot_a')).toBe(true);
    expect(slots.some((s) => s.slotId === 'slot_b')).toBe(true);
    expect(slots.some((s) => s.slotId === 'backup_a' && s.isBackup)).toBe(true);

    // Mutate slot_a then restore from backup_a
    stateA.cash = 100;
    await db.saveGameState(stateA, 'slot_a');
    const restored = await db.restoreBackup('backup_a', 'slot_a');
    expect(restored).not.toBeNull();
    expect(restored!.cash).toBe(5000);

    await db.deleteSave('slot_b');
    expect(await db.hasSavedGame('slot_b')).toBe(false);
  });

  it('atomically records trading transactions and rejects negative balances', async () => {
    const state = createInitialGameState();
    await db.saveGameState(state, DEFAULT_SAVE_SLOT);

    const tx = {
      id: 'tx_test_1',
      timestampMinutes: 100,
      dateLabel: 'Day 1',
      type: 'BUY' as const,
      coin: 'FLUX' as const,
      amount: 2.5,
      pricePerCoin: 40,
      fee: 1,
      totalCash: 101,
    };

    await db.transactions.recordTradingTransaction(
      DEFAULT_SAVE_SLOT,
      tx,
      state.cash - 101,
      2.5,
    );

    const history = await db.transactions.getTradingTransactions(DEFAULT_SAVE_SLOT);
    expect(history.length).toBe(1);
    expect(history[0].id).toBe('tx_test_1');
    expect(history[0].coin).toBe('FLUX');

    await expect(
      db.transactions.recordTradingTransaction(DEFAULT_SAVE_SLOT, tx, -10, 2.5),
    ).rejects.toThrow(/negative/i);
  });

  it('enforces atomic casino round commits and prevents double-payout settlement', async () => {
    const state = createInitialGameState();
    await db.saveGameState(state, DEFAULT_SAVE_SLOT);

    // Buy 500 chips
    const walletAfterBuy = await db.casino.recordChipExchange({
      saveSlotId: DEFAULT_SAVE_SLOT,
      txId: 'ctx_buy_1',
      type: 'BUY_CHIPS',
      chipsDelta: 500,
      cashDelta: -500,
      description: 'Buy 500 chips',
    });
    expect(walletAfterBuy.chips).toBe(500);

    // Commit a 100-chip round
    const committed = await db.casino.commitRound({
      roundId: 'round_unique_1',
      saveSlotId: DEFAULT_SAVE_SLOT,
      gameType: 'BLACKJACK',
      wagerChips: 100,
      rngSeedHash: 'abc123',
      stateJson: '{}',
      txId: 'ctx_wager_1',
      description: 'BJ Wager',
    });
    expect(committed.wallet.chips).toBe(400);
    expect(committed.round.status).toBe('ACTIVE' in committed.round ? 'ACTIVE' : 'COMMITTED');

    // Duplicate roundId cannot be committed
    await expect(
      db.casino.commitRound({
        roundId: 'round_unique_1',
        saveSlotId: DEFAULT_SAVE_SLOT,
        gameType: 'BLACKJACK',
        wagerChips: 100,
        rngSeedHash: 'abc123',
        stateJson: '{}',
        txId: 'ctx_wager_dup',
        description: 'Duplicate Wager',
      }),
    ).rejects.toThrow(/already exists/i);

    // First settlement pays 250 chips (400 + 250 = 650)
    const firstSettle = await db.casino.settleRound({
      roundId: 'round_unique_1',
      payoutChips: 250,
      stateJson: '{"result":"blackjack"}',
      txId: 'ctx_payout_1',
      description: 'Blackjack 3:2',
    });
    expect(firstSettle.alreadySettled).toBe(false);
    expect(firstSettle.wallet.chips).toBe(650);

    // Second settlement attempt on same roundId is idempotent and pays 0 extra
    const secondSettle = await db.casino.settleRound({
      roundId: 'round_unique_1',
      payoutChips: 250,
      stateJson: '{"result":"blackjack"}',
      txId: 'ctx_payout_2',
      description: 'Double payout attempt',
    });
    expect(secondSettle.alreadySettled).toBe(true);
    expect(secondSettle.wallet.chips).toBe(650);
  });

  it('exports and imports JSON save envelopes and migrates legacy HASH saves', async () => {
    const state = createInitialGameState();
    state.cash = 4321;
    state.wallets.LUMA = 77;
    await db.saveGameState(state, DEFAULT_SAVE_SLOT);

    const exported = await db.exportSaveJson(undefined, DEFAULT_SAVE_SLOT);
    const parsed = JSON.parse(exported) as { format: string; gameState: unknown };
    expect(parsed.format).toBe('hashroom-sqlite-export');

    await db.deleteSave(DEFAULT_SAVE_SLOT);
    expect(await db.hasSavedGame(DEFAULT_SAVE_SLOT)).toBe(false);

    const imported = await db.importSaveJson(exported, DEFAULT_SAVE_SLOT);
    expect(imported).not.toBeNull();
    expect(imported!.cash).toBe(4321);
    expect(imported!.wallets.LUMA).toBe(77);

    // Legacy HASH -> BYTE migration via importSaveJson
    const legacyState = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    legacyState.wallets = { PIXEL: 2, HASH: 5, NOVA: 1 };
    const origMarket = legacyState.market as Record<string, unknown>;
    legacyState.market = {
      PIXEL: origMarket.PIXEL,
      HASH: origMarket.BYTE,
      NOVA: origMarket.NOVA,
    };
    const migrated = await db.importSaveJson(JSON.stringify(legacyState), 'legacy_slot');
    expect(migrated).not.toBeNull();
    expect(migrated!.wallets.BYTE).toBe(5);
    expect(migrated!.wallets.FLUX).toBe(0);
    expect(migrated!.wallets.LUMA).toBe(0);
  });
});
