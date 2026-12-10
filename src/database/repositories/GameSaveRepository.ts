import { validateAndMigrateState } from '../../game/GameState';
import type {
  CryptoId,
  ElectricityBill,
  FloorInstance,
  GameNotification,
  GameSpeed,
  GameState,
  MachineInstance,
  MarketTransaction,
  PlacedObject,
  Rotation,
} from '../../types/game';
import type {
  DbEngine,
  SaveSlotSummary,
  SqlRow,
  SqlStatement,
} from '../types';

const CORE_STATE_KEYS = new Set([
  'version',
  'cash',
  'hunger',
  'health',
  'time',
  'activeFloorId',
  'floors',
  'inventory',
  'machinesById',
  'wallets',
  'electricity',
  'bills',
  'market',
  'activeMarketEvents',
  'transactions',
  'achievementsUnlocked',
  'stats',
  'audio',
  'tutorial',
  'notifications',
  'hasStarted',
]);

function extractExtraState(state: GameState): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(state)) {
    if (!CORE_STATE_KEYS.has(key) && value !== undefined) {
      extra[key] = value;
    }
  }
  // Preserve extended per-floor, per-object, and per-machine metadata cleanly across SQLite roundtrips
  extra.__floorMeta = Object.fromEntries(
    state.floors.map((f) => [
      f.instanceId,
      {
        floorStyleId: f.floorStyleId,
        wallpaperStyleId: f.wallpaperStyleId,
      },
    ]),
  );
  extra.__objectMeta = Object.fromEntries(
    state.floors.flatMap((f) =>
      f.objects.map((o) => [
        o.instanceId,
        {
          assignedEmployeeId: o.assignedEmployeeId,
          wallSide: o.wallSide,
          wallU: o.wallU,
          wallZ: o.wallZ,
          purchasedPrice: o.purchasedPrice,
          purchasedAtMinutes: o.purchasedAtMinutes,
          operatingHours: o.operatingHours,
          repairsCount: o.repairsCount,
        },
      ]),
    ),
  );
  extra.__machineMeta = Object.fromEntries(
    Object.values(state.machinesById).map((m) => [
      m.instanceId,
      {
        poolFeeRate: m.poolFeeRate,
        overheated: m.overheated,
        purchasedPrice: m.purchasedPrice,
        purchasedAtMinutes: m.purchasedAtMinutes,
        operatingHours: m.operatingHours,
        repairsCount: m.repairsCount,
      },
    ]),
  );
  return extra;
}

export class GameSaveRepository {
  constructor(private readonly engine: DbEngine) {}

  public async saveFullState(
    slotId: string,
    state: GameState,
    options: { label?: string; isBackup?: boolean } = {},
  ): Promise<void> {
    const now = new Date().toISOString();
    const label = options.label ?? (slotId === 'default' ? 'Main Save' : slotId);
    const isBackup = options.isBackup ? 1 : 0;

    const inventoryMachineIds = new Set(
      state.inventory.machines.map((m) => m.instanceId),
    );
    const extraState = extractExtraState(state);

    const statements: SqlStatement[] = [
      {
        sql: `INSERT OR REPLACE INTO game_saves (
          slot_id, label, is_backup, version, active_floor_id, has_started,
          electricity_json, inventory_json, market_json, active_market_events_json,
          stats_json, audio_json, tutorial_json, extra_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          label,
          isBackup,
          state.version,
          state.activeFloorId,
          state.hasStarted ? 1 : 0,
          JSON.stringify(state.electricity),
          JSON.stringify(state.inventory),
          JSON.stringify(state.market),
          JSON.stringify(state.activeMarketEvents),
          JSON.stringify(state.stats),
          JSON.stringify(state.audio),
          JSON.stringify(state.tutorial),
          JSON.stringify(extraState),
          now,
        ],
      },
      {
        sql: `INSERT OR REPLACE INTO players (save_slot_id, cash, hunger, health, updated_at)
              VALUES (?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          Math.max(0, state.cash),
          Math.max(0, Math.min(100, state.hunger)),
          Math.max(0, Math.min(100, state.health)),
          now,
        ],
      },
      {
        sql: `INSERT OR REPLACE INTO game_clock (
          save_slot_id, minute, hour, day, month, year, total_minutes, speed
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          state.time.minute,
          state.time.hour,
          state.time.day,
          state.time.month,
          state.time.year,
          state.time.totalMinutes,
          state.time.speed,
        ],
      },
      // Clear child collections before re-inserting normalized rows
      {
        sql: `DELETE FROM placed_objects WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM floors WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM machine_instances WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM wallets WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM trading_transactions WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM electricity_bills WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM achievements WHERE save_slot_id = ?`,
        bind: [slotId],
      },
      {
        sql: `DELETE FROM notifications WHERE save_slot_id = ?`,
        bind: [slotId],
      },
    ];

    state.floors.forEach((floor, idx) => {
      statements.push({
        sql: `INSERT INTO floors (
          save_slot_id, instance_id, definition_id, name, width, height,
          door_x, door_y, panel_x, panel_y, temperature, upgrades_json, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          floor.instanceId,
          floor.definitionId,
          floor.name,
          floor.width,
          floor.height,
          floor.doorX,
          floor.doorY,
          floor.panelX,
          floor.panelY,
          floor.temperature,
          JSON.stringify(floor.upgrades),
          idx,
        ],
      });

      for (const obj of floor.objects) {
        statements.push({
          sql: `INSERT INTO placed_objects (
            save_slot_id, instance_id, floor_instance_id, definition_id, category,
            grid_x, grid_y, rotation, slots_json, enabled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          bind: [
            slotId,
            obj.instanceId,
            floor.instanceId,
            obj.definitionId,
            obj.category,
            obj.gridX,
            obj.gridY,
            obj.rotation,
            obj.slots ? JSON.stringify(obj.slots) : null,
            obj.enabled === undefined ? null : obj.enabled ? 1 : 0,
          ],
        });
      }
    });

    for (const machine of Object.values(state.machinesById)) {
      statements.push({
        sql: `INSERT INTO machine_instances (
          save_slot_id, instance_id, definition_id, enabled, durability,
          target_coin, total_mined, in_inventory
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          machine.instanceId,
          machine.definitionId,
          machine.enabled ? 1 : 0,
          machine.durability,
          machine.targetCoin,
          machine.totalMined,
          inventoryMachineIds.has(machine.instanceId) ? 1 : 0,
        ],
      });
    }

    for (const [coinId, balance] of Object.entries(state.wallets)) {
      statements.push({
        sql: `INSERT INTO wallets (save_slot_id, coin_id, balance) VALUES (?, ?, ?)`,
        bind: [slotId, coinId, Math.max(0, Number(balance) || 0)],
      });
    }

    for (const tx of state.transactions) {
      statements.push({
        sql: `INSERT INTO trading_transactions (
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
      });
    }

    for (const bill of state.bills) {
      statements.push({
        sql: `INSERT INTO electricity_bills (
          save_slot_id, id, month, year, kwh_consumed, rate_per_kwh,
          fixed_fee, additional_charges, total_amount, due_day, due_month,
          due_year, paid, overdue
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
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
      });
    }

    for (const achievementId of state.achievementsUnlocked) {
      statements.push({
        sql: `INSERT INTO achievements (save_slot_id, achievement_id, unlocked_at)
              VALUES (?, ?, ?)`,
        bind: [slotId, achievementId, now],
      });
    }

    for (const notif of state.notifications) {
      statements.push({
        sql: `INSERT INTO notifications (
          save_slot_id, id, title, message, severity, timestamp_minutes, is_read
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          slotId,
          notif.id,
          notif.title,
          notif.message,
          notif.severity,
          notif.timestampMinutes,
          notif.read ? 1 : 0,
        ],
      });
    }

    const activeProp =
      state.properties?.find((p) => p.instanceId === state.activePropertyId) ??
      state.properties?.[0];

    statements.push({
      sql: `INSERT OR REPLACE INTO save_slot_metadata (
        save_slot_id, property_name, player_level, real_seconds_played,
        machines_count, employees_count, language
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        slotId,
        activeProp?.name ?? 'Starter House',
        state.playerLevel ?? 1,
        state.stats.totalRealSecondsPlayed ?? 0,
        Object.keys(state.machinesById).length,
        state.employees?.length ?? 0,
        state.language ?? 'en',
      ],
    });

    await this.engine.transaction(statements);
  }

  public async loadFullState(slotId: string): Promise<GameState | null> {
    const saveRows = await this.engine.query<SqlRow>(
      `SELECT * FROM game_saves WHERE slot_id = ? LIMIT 1`,
      [slotId],
    );
    if (saveRows.length === 0) return null;
    const saveRow = saveRows[0];

    const [
      playerRows,
      clockRows,
      floorRows,
      objectRows,
      machineRows,
      walletRows,
      txRows,
      billRows,
      achievementRows,
      notifRows,
    ] = await Promise.all([
      this.engine.query<SqlRow>(
        `SELECT * FROM players WHERE save_slot_id = ? LIMIT 1`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM game_clock WHERE save_slot_id = ? LIMIT 1`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM floors WHERE save_slot_id = ? ORDER BY sort_order ASC`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM placed_objects WHERE save_slot_id = ?`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM machine_instances WHERE save_slot_id = ?`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM wallets WHERE save_slot_id = ?`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM trading_transactions WHERE save_slot_id = ? ORDER BY timestamp_minutes DESC`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM electricity_bills WHERE save_slot_id = ? ORDER BY year ASC, month ASC`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM achievements WHERE save_slot_id = ?`,
        [slotId],
      ),
      this.engine.query<SqlRow>(
        `SELECT * FROM notifications WHERE save_slot_id = ? ORDER BY timestamp_minutes DESC`,
        [slotId],
      ),
    ]);

    if (playerRows.length === 0 || clockRows.length === 0 || floorRows.length === 0) {
      return null;
    }

    const player = playerRows[0];
    const clock = clockRows[0];

    const objectsByFloor = new Map<string, PlacedObject[]>();
    for (const row of objectRows) {
      const floorId = String(row.floor_instance_id);
      const list = objectsByFloor.get(floorId) ?? [];
      const placed: PlacedObject = {
        instanceId: String(row.instance_id),
        definitionId: String(row.definition_id),
        category: String(row.category) as PlacedObject['category'],
        gridX: Number(row.grid_x),
        gridY: Number(row.grid_y),
        rotation: Number(row.rotation) as Rotation,
      };
      if (typeof row.slots_json === 'string' && row.slots_json.length > 0) {
        placed.slots = JSON.parse(row.slots_json) as (string | null)[];
      }
      if (row.enabled !== null && row.enabled !== undefined) {
        placed.enabled = Number(row.enabled) === 1;
      }
      list.push(placed);
      objectsByFloor.set(floorId, list);
    }

    const floors: FloorInstance[] = floorRows.map((row) => {
      const instanceId = String(row.instance_id);
      return {
        instanceId,
        definitionId: String(row.definition_id),
        name: String(row.name),
        width: Number(row.width),
        height: Number(row.height),
        doorX: Number(row.door_x),
        doorY: Number(row.door_y),
        panelX: Number(row.panel_x),
        panelY: Number(row.panel_y),
        objects: objectsByFloor.get(instanceId) ?? [],
        temperature: Number(row.temperature),
        upgrades: JSON.parse(String(row.upgrades_json ?? '[]')) as string[],
      };
    });

    const machinesById: Record<string, MachineInstance> = {};
    for (const row of machineRows) {
      const instanceId = String(row.instance_id);
      machinesById[instanceId] = {
        instanceId,
        definitionId: String(row.definition_id),
        enabled: Number(row.enabled) === 1,
        durability: Number(row.durability),
        targetCoin: String(row.target_coin) as CryptoId,
        totalMined: Number(row.total_mined),
      };
    }

    const wallets: Record<string, number> = {};
    for (const row of walletRows) {
      wallets[String(row.coin_id)] = Number(row.balance);
    }

    const transactions: MarketTransaction[] = txRows.map((row) => ({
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

    const bills: ElectricityBill[] = billRows.map((row) => ({
      id: String(row.id),
      month: Number(row.month),
      year: Number(row.year),
      kwhConsumed: Number(row.kwh_consumed),
      ratePerKwh: Number(row.rate_per_kwh),
      fixedFee: Number(row.fixed_fee),
      additionalCharges: Number(row.additional_charges),
      totalAmount: Number(row.total_amount),
      dueDay: Number(row.due_day),
      dueMonth: Number(row.due_month),
      dueYear: Number(row.due_year),
      paid: Number(row.paid) === 1,
      overdue: Number(row.overdue) === 1,
    }));

    const achievementsUnlocked = achievementRows.map((row) =>
      String(row.achievement_id),
    );

    const notifications: GameNotification[] = notifRows.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      message: String(row.message),
      severity: String(row.severity) as GameNotification['severity'],
      timestampMinutes: Number(row.timestamp_minutes),
      read: Number(row.is_read) === 1,
    }));

    const extra = JSON.parse(String(saveRow.extra_json ?? '{}')) as Record<
      string,
      unknown
    >;
    const floorMetaMap = (extra.__floorMeta ?? {}) as Record<string, { floorStyleId?: string; wallpaperStyleId?: string }>;
    const objectMetaMap = (extra.__objectMeta ?? {}) as Record<string, Partial<PlacedObject>>;
    const machineMetaMap = (extra.__machineMeta ?? {}) as Record<string, Partial<MachineInstance>>;

    for (const f of floors) {
      const fMeta = floorMetaMap[f.instanceId];
      if (fMeta) {
        f.floorStyleId = fMeta.floorStyleId;
        f.wallpaperStyleId = fMeta.wallpaperStyleId;
      }
      for (const obj of f.objects) {
        const oMeta = objectMetaMap[obj.instanceId];
        if (oMeta) {
          Object.assign(obj, oMeta);
        }
      }
    }

    for (const m of Object.values(machinesById)) {
      const mMeta = machineMetaMap[m.instanceId];
      if (mMeta) {
        Object.assign(m, mMeta);
      }
    }

    const cleanExtra = { ...extra };
    delete cleanExtra.__floorMeta;
    delete cleanExtra.__objectMeta;
    delete cleanExtra.__machineMeta;

    const rawState: Record<string, unknown> = {
      ...cleanExtra,
      version: Number(saveRow.version),
      cash: Number(player.cash),
      hunger: Number(player.hunger),
      health: Number(player.health),
      time: {
        minute: Number(clock.minute),
        hour: Number(clock.hour),
        day: Number(clock.day),
        month: Number(clock.month),
        year: Number(clock.year),
        totalMinutes: Number(clock.total_minutes),
        speed: Number(clock.speed) as GameSpeed,
      },
      activeFloorId: String(saveRow.active_floor_id),
      floors,
      inventory: JSON.parse(String(saveRow.inventory_json)),
      machinesById,
      wallets,
      electricity: JSON.parse(String(saveRow.electricity_json)),
      bills,
      market: JSON.parse(String(saveRow.market_json)),
      activeMarketEvents: JSON.parse(String(saveRow.active_market_events_json)),
      transactions,
      achievementsUnlocked,
      stats: JSON.parse(String(saveRow.stats_json)),
      audio: JSON.parse(String(saveRow.audio_json)),
      tutorial: JSON.parse(String(saveRow.tutorial_json)),
      notifications,
      hasStarted: Number(saveRow.has_started) === 1,
    };

    return validateAndMigrateState(rawState);
  }

  public async hasSave(slotId: string): Promise<boolean> {
    const rows = await this.engine.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM game_saves WHERE slot_id = ?`,
      [slotId],
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }

  public async deleteSave(slotId: string): Promise<void> {
    await this.engine.transaction([
      { sql: `DELETE FROM save_slot_metadata WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM placed_objects WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM floors WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM machine_instances WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM wallets WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM trading_transactions WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM electricity_bills WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM achievements WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM notifications WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM game_clock WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM players WHERE save_slot_id = ?`, bind: [slotId] },
      { sql: `DELETE FROM game_saves WHERE slot_id = ?`, bind: [slotId] },
    ]);
  }

  public async renameSlot(slotId: string, newLabel: string): Promise<boolean> {
    const trimmed = newLabel.trim();
    if (!trimmed) return false;
    const changes = await this.engine.exec(
      `UPDATE game_saves SET label = ? WHERE slot_id = ?`,
      [trimmed, slotId],
    );
    return changes > 0;
  }

  public async listSlots(includeBackups = true): Promise<SaveSlotSummary[]> {
    const saveRows = await this.engine.query<SqlRow>(
      `SELECT slot_id, label, is_backup, version, updated_at FROM game_saves ORDER BY updated_at DESC`,
    );
    const summaries: SaveSlotSummary[] = [];

    for (const row of saveRows) {
      const isBackup = Number(row.is_backup) === 1;
      if (!includeBackups && isBackup) continue;

      const slotId = String(row.slot_id);
      const [playerRows, clockRows, metaRows] = await Promise.all([
        this.engine.query<SqlRow>(
          `SELECT cash FROM players WHERE save_slot_id = ? LIMIT 1`,
          [slotId],
        ),
        this.engine.query<SqlRow>(
          `SELECT day, month, year, total_minutes FROM game_clock WHERE save_slot_id = ? LIMIT 1`,
          [slotId],
        ),
        this.engine.query<SqlRow>(
          `SELECT property_name, player_level, real_seconds_played, machines_count, employees_count, language FROM save_slot_metadata WHERE save_slot_id = ? LIMIT 1`,
          [slotId],
        ),
      ]);

      const meta = metaRows[0];
      summaries.push({
        slotId,
        label: String(row.label),
        isBackup,
        version: Number(row.version),
        cash: Number(playerRows[0]?.cash ?? 0),
        day: Number(clockRows[0]?.day ?? 1),
        month: Number(clockRows[0]?.month ?? 1),
        year: Number(clockRows[0]?.year ?? 1),
        totalMinutes: Number(clockRows[0]?.total_minutes ?? 0),
        updatedAt: String(row.updated_at),
        propertyName: meta ? String(meta.property_name) : undefined,
        playerLevel: meta ? Number(meta.player_level) : undefined,
        realSecondsPlayed: meta ? Number(meta.real_seconds_played) : undefined,
        machinesCount: meta ? Number(meta.machines_count) : undefined,
        employeesCount: meta ? Number(meta.employees_count) : undefined,
        language: meta ? (String(meta.language) as 'en' | 'fa') : undefined,
      });
    }

    return summaries;
  }

  public async createBackup(
    sourceSlotId: string,
    backupSlotId: string,
    label?: string,
  ): Promise<boolean> {
    const state = await this.loadFullState(sourceSlotId);
    if (!state) return false;
    await this.saveFullState(backupSlotId, state, {
      label: label ?? `Backup (${new Date().toLocaleString()})`,
      isBackup: true,
    });
    return true;
  }

  public async restoreBackup(
    backupSlotId: string,
    targetSlotId: string,
  ): Promise<GameState | null> {
    const state = await this.loadFullState(backupSlotId);
    if (!state) return null;
    await this.saveFullState(targetSlotId, state, {
      label: targetSlotId === 'default' ? 'Main Save' : targetSlotId,
      isBackup: false,
    });
    return state;
  }
}
