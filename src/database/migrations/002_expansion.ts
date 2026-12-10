export const EXPANSION_MIGRATION_VERSION = 2;
export const EXPANSION_MIGRATION_NAME = '002_expansion';

export const MIGRATION_002_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS save_slot_metadata (
    save_slot_id TEXT PRIMARY KEY,
    property_name TEXT NOT NULL DEFAULT 'Starter House',
    player_level INTEGER NOT NULL DEFAULT 1,
    real_seconds_played REAL NOT NULL DEFAULT 0,
    machines_count INTEGER NOT NULL DEFAULT 1,
    employees_count INTEGER NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'en',
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS properties (
    save_slot_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    definition_id TEXT NOT NULL,
    name TEXT NOT NULL,
    utility_capacity_watts INTEGER NOT NULL,
    yard_json TEXT NOT NULL,
    PRIMARY KEY (save_slot_id, instance_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS employees (
    save_slot_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    property_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    workstation_id TEXT,
    salary_monthly REAL NOT NULL,
    total_paid REAL NOT NULL DEFAULT 0,
    unpaid_wages REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (save_slot_id, instance_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS payroll_transactions (
    save_slot_id TEXT NOT NULL,
    id TEXT NOT NULL,
    month INTEGER NOT NULL,
    year INTEGER NOT NULL,
    total_salaries REAL NOT NULL,
    total_paid REAL NOT NULL,
    unpaid_amount REAL NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (save_slot_id, id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS equipment_sales (
    save_slot_id TEXT NOT NULL,
    id TEXT NOT NULL,
    item_name TEXT NOT NULL,
    category TEXT NOT NULL,
    original_price REAL NOT NULL,
    sale_price REAL NOT NULL,
    depreciation_pct REAL NOT NULL,
    timestamp_minutes INTEGER NOT NULL,
    PRIMARY KEY (save_slot_id, id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,

  `CREATE TABLE IF NOT EXISTS vehicles (
    save_slot_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    definition_id TEXT NOT NULL,
    category TEXT NOT NULL,
    purchased_price REAL NOT NULL,
    parked_property_id TEXT,
    parked_slot_index INTEGER,
    PRIMARY KEY (save_slot_id, instance_id),
    FOREIGN KEY (save_slot_id) REFERENCES game_saves(slot_id) ON DELETE CASCADE
  );`,
];
