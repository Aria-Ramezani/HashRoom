import type { DbEngine } from '../types';
import {
  EXPANSION_MIGRATION_NAME,
  EXPANSION_MIGRATION_VERSION,
  MIGRATION_002_SQL,
} from './002_expansion';

export const INITIAL_MIGRATION_VERSION = 1;
export const INITIAL_MIGRATION_NAME = '001_initial';

export const MIGRATION_001_SQL: string[] = [
  `PRAGMA foreign_keys = ON;`,

  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS game_saves (
    slot_id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    is_backup INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL,
    active_floor_id TEXT NOT NULL,
    has_started INTEGER NOT NULL DEFAULT 0,
    electricity_json TEXT NOT NULL,
    inventory_json TEXT NOT NULL,
    market_json TEXT NOT NULL,
    active_market_events_json TEXT NOT NULL,
    stats_json TEXT NOT NULL,
    audio_json TEXT NOT NULL,
    tutorial_json TEXT NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS players (
    save_slot_id TEXT PRIMARY KEY,
    cash REAL NOT NULL CHECK (cash >= 0),
    hunger REAL NOT NULL CHECK (hunger >= 0 AND hunger <= 100),
    health REAL NOT NULL CHECK (health >= 0 AND health <= 100),
    updated_at TEXT NOT NULL,
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS game_clock (
    save_slot_id TEXT PRIMARY KEY,
    minute INTEGER NOT NULL,
    hour INTEGER NOT NULL,
    day INTEGER NOT NULL,
    month INTEGER NOT NULL,
    year INTEGER NOT NULL,
    total_minutes INTEGER NOT NULL,
    speed INTEGER NOT NULL,
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS floors (
    save_slot_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    definition_id TEXT NOT NULL,
    name TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    door_x INTEGER NOT NULL,
    door_y INTEGER NOT NULL,
    panel_x INTEGER NOT NULL,
    panel_y INTEGER NOT NULL,
    temperature REAL NOT NULL,
    upgrades_json TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (save_slot_id, instance_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS placed_objects (
    save_slot_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    floor_instance_id TEXT NOT NULL,
    definition_id TEXT NOT NULL,
    category TEXT NOT NULL,
    grid_x INTEGER NOT NULL,
    grid_y INTEGER NOT NULL,
    rotation INTEGER NOT NULL,
    slots_json TEXT,
    enabled INTEGER,
    PRIMARY KEY (save_slot_id, instance_id),
    FOREIGN KEY (save_slot_id, floor_instance_id) REFERENCES floors(save_slot_id, instance_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS machine_instances (
    save_slot_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    definition_id TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    durability REAL NOT NULL,
    target_coin TEXT NOT NULL,
    total_mined REAL NOT NULL DEFAULT 0,
    in_inventory INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (save_slot_id, instance_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS wallets (
    save_slot_id TEXT NOT NULL,
    coin_id TEXT NOT NULL,
    balance REAL NOT NULL DEFAULT 0 CHECK (balance >= 0),
    PRIMARY KEY (save_slot_id, coin_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS trading_transactions (
    save_slot_id TEXT NOT NULL,
    id TEXT NOT NULL,
    timestamp_minutes INTEGER NOT NULL,
    date_label TEXT NOT NULL,
    type TEXT NOT NULL,
    coin TEXT NOT NULL,
    amount REAL NOT NULL,
    price_per_coin REAL NOT NULL,
    fee REAL NOT NULL,
    total_cash REAL NOT NULL,
    PRIMARY KEY (save_slot_id, id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS electricity_bills (
    save_slot_id TEXT NOT NULL,
    id TEXT NOT NULL,
    month INTEGER NOT NULL,
    year INTEGER NOT NULL,
    kwh_consumed REAL NOT NULL,
    rate_per_kwh REAL NOT NULL,
    fixed_fee REAL NOT NULL,
    additional_charges REAL NOT NULL,
    total_amount REAL NOT NULL,
    due_day INTEGER NOT NULL,
    due_month INTEGER NOT NULL,
    due_year INTEGER NOT NULL,
    paid INTEGER NOT NULL DEFAULT 0,
    overdue INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (save_slot_id, id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS casino_wallets (
    save_slot_id TEXT PRIMARY KEY,
    chips REAL NOT NULL DEFAULT 0 CHECK (chips >= 0),
    total_purchased_cash REAL NOT NULL DEFAULT 0,
    total_cashed_out_cash REAL NOT NULL DEFAULT 0,
    total_wagered REAL NOT NULL DEFAULT 0,
    total_won REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS casino_rounds (
    round_id TEXT PRIMARY KEY,
    save_slot_id TEXT NOT NULL,
    game_type TEXT NOT NULL,
    wager_chips REAL NOT NULL,
    payout_chips REAL NOT NULL DEFAULT 0,
    net_chips REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    rng_seed_hash TEXT NOT NULL,
    state_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    settled_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS casino_transactions (
    id TEXT PRIMARY KEY,
    save_slot_id TEXT NOT NULL,
    round_id TEXT,
    type TEXT NOT NULL,
    chips_delta REAL NOT NULL,
    cash_delta REAL NOT NULL,
    balance_after_chips REAL NOT NULL,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS achievements (
    save_slot_id TEXT NOT NULL,
    achievement_id TEXT NOT NULL,
    unlocked_at TEXT NOT NULL,
    PRIMARY KEY (save_slot_id, achievement_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS notifications (
    save_slot_id TEXT NOT NULL,
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    severity TEXT NOT NULL,
    timestamp_minutes INTEGER NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (save_slot_id, id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE INDEX IF NOT EXISTS idx_trading_tx_slot_time ON trading_transactions(save_slot_id, timestamp_minutes DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_casino_rounds_slot ON casino_rounds(save_slot_id, created_at DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_casino_tx_slot ON casino_transactions(save_slot_id, created_at DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_bills_slot_period ON electricity_bills(save_slot_id, year, month);`,
];

export async function runMigrations(engine: DbEngine): Promise<number> {
  await engine.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );`);

  const rows = await engine.query<{ version: number }>(
    `SELECT version FROM schema_migrations WHERE version = ?`,
    [INITIAL_MIGRATION_VERSION],
  );

  if (rows.length === 0) {
    const statements = [
      ...MIGRATION_001_SQL.map((sql) => ({ sql })),
      {
        sql: `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        bind: [
          INITIAL_MIGRATION_VERSION,
          INITIAL_MIGRATION_NAME,
          new Date().toISOString(),
        ],
      },
    ];
    await engine.transaction(statements);
  } else {
    await engine.exec(`PRAGMA foreign_keys = ON;`);
  }

  const rows2 = await engine.query<{ version: number }>(
    `SELECT version FROM schema_migrations WHERE version = ?`,
    [EXPANSION_MIGRATION_VERSION],
  );
  if (rows2.length === 0) {
    const statements2 = [
      ...MIGRATION_002_SQL.map((sql) => ({ sql })),
      {
        sql: `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        bind: [
          EXPANSION_MIGRATION_VERSION,
          EXPANSION_MIGRATION_NAME,
          new Date().toISOString(),
        ],
      },
    ];
    await engine.transaction(statements2);
  }

  const latest = await engine.query<{ max_ver: number | null }>(
    `SELECT MAX(version) AS max_ver FROM schema_migrations`,
  );
  return Number(latest[0]?.max_ver ?? INITIAL_MIGRATION_VERSION);
}
