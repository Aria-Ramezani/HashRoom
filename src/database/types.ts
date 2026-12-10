import type {
  CryptoId,
  ElectricityBill,
  GameNotification,
  GameState,
  MarketTransaction,
} from '../types/game';

export type DatabaseStorageMode =
  | 'opfs-sahpool'
  | 'indexeddb'
  | 'memory'
  | 'fallback';

export interface DatabaseStatus {
  initialized: boolean;
  mode: DatabaseStorageMode;
  workerActive: boolean;
  schemaVersion: number;
  lastSavedAt: string | null;
}

export interface SaveSlotSummary {
  slotId: string;
  label: string;
  isBackup: boolean;
  version: number;
  cash: number;
  day: number;
  month: number;
  year: number;
  totalMinutes: number;
  updatedAt: string;
  propertyName?: string;
  playerLevel?: number;
  realSecondsPlayed?: number;
  machinesCount?: number;
  employeesCount?: number;
  language?: 'en' | 'fa';
}

export interface CasinoWalletRecord {
  saveSlotId: string;
  chips: number;
  totalPurchasedCash: number;
  totalCashedOutCash: number;
  totalWagered: number;
  totalWon: number;
  updatedAt: string;
}

export type CasinoGameType = 'blackjack' | 'roulette' | 'BLACKJACK' | 'ROULETTE';

export type CasinoRoundStatus = 'COMMITTED' | 'SETTLED' | 'CANCELLED';

export interface CasinoRoundRecord {
  roundId: string;
  saveSlotId: string;
  gameType: CasinoGameType;
  wagerChips: number;
  payoutChips: number;
  netChips: number;
  status: CasinoRoundStatus;
  rngSeedHash: string;
  stateJson: string;
  createdAt: string;
  settledAt: string | null;
}

export type CasinoTransactionType =
  | 'BUY_CHIPS'
  | 'CASH_OUT'
  | 'BET'
  | 'PAYOUT'
  | 'REFUND';

export interface CasinoTransactionRecord {
  id: string;
  saveSlotId: string;
  roundId: string | null;
  type: CasinoTransactionType;
  chipsDelta: number;
  cashDelta: number;
  balanceAfterChips: number;
  description: string;
  createdAt: string;
}

export interface SqlStatement {
  sql: string;
  bind?: unknown[];
}

export type SqlRow = Record<string, unknown>;

export interface WorkerRequest {
  id: number;
  action: 'init' | 'exec' | 'query' | 'transaction' | 'exportDb' | 'status';
  sql?: string;
  bind?: unknown[];
  statements?: SqlStatement[];
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  mode?: DatabaseStorageMode;
  rows?: SqlRow[];
  changes?: number;
  bytes?: Uint8Array;
  error?: string;
}

export interface DbEngine {
  readonly mode: DatabaseStorageMode;
  readonly isWorker: boolean;
  init(): Promise<DatabaseStorageMode>;
  exec(sql: string, bind?: unknown[]): Promise<number>;
  query<T extends SqlRow = SqlRow>(sql: string, bind?: unknown[]): Promise<T[]>;
  transaction(statements: SqlStatement[]): Promise<void>;
  exportBytes(): Promise<Uint8Array | null>;
  close(): Promise<void>;
}

export interface SaveExportEnvelope {
  format: 'hashroom-sqlite-export';
  exportedAt: string;
  slotId: string;
  gameState: GameState;
  casino?: {
    wallet: CasinoWalletRecord | null;
    rounds: CasinoRoundRecord[];
    transactions: CasinoTransactionRecord[];
  };
}

export interface NormalizedSaveSnapshot {
  slotId: string;
  label: string;
  isBackup: boolean;
  state: GameState;
  bills: ElectricityBill[];
  transactions: MarketTransaction[];
  notifications: GameNotification[];
  wallets: Record<CryptoId, number>;
}
