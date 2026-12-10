import { validateAndMigrateState } from '../game/GameState';
import type { GameState } from '../types/game';
import { FallbackSqliteEngine } from './FallbackSqliteEngine';
import { runMigrations } from './migrations/001_initial';
import { CasinoRepository } from './repositories/CasinoRepository';
import { GameSaveRepository } from './repositories/GameSaveRepository';
import { TransactionRepository } from './repositories/TransactionRepository';
import type {
  DatabaseStatus,
  DatabaseStorageMode,
  DbEngine,
  SaveExportEnvelope,
  SaveSlotSummary,
  SqlRow,
  SqlStatement,
  WorkerRequest,
  WorkerResponse,
} from './types';

export const DEFAULT_SAVE_SLOT = 'default';

class WorkerDbEngine implements DbEngine {
  public mode: DatabaseStorageMode = 'memory';
  public readonly isWorker = true;
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (res: WorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  public async init(): Promise<DatabaseStorageMode> {
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not supported in this environment');
    }

    this.worker = new Worker(
      new URL('./DatabaseWorker.ts', import.meta.url),
      { type: 'module' },
    );

    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const res = event.data;
      const entry = this.pending.get(res.id);
      if (!entry) return;
      this.pending.delete(res.id);
      if (res.mode) this.mode = res.mode;
      if (res.ok) {
        entry.resolve(res);
      } else {
        entry.reject(new Error(res.error ?? 'Unknown SQLite worker error'));
      }
    };

    this.worker.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || 'SQLite Worker crashed');
      for (const entry of this.pending.values()) {
        entry.reject(err);
      }
      this.pending.clear();
    };

    const res = await this.send({ action: 'init' });
    this.mode = res.mode ?? 'memory';
    return this.mode;
  }

  public async exec(sql: string, bind?: unknown[]): Promise<number> {
    const res = await this.send({ action: 'exec', sql, bind });
    return res.changes ?? 0;
  }

  public async query<T extends SqlRow = SqlRow>(
    sql: string,
    bind?: unknown[],
  ): Promise<T[]> {
    const res = await this.send({ action: 'query', sql, bind });
    return (res.rows ?? []) as T[];
  }

  public async transaction(statements: SqlStatement[]): Promise<void> {
    await this.send({ action: 'transaction', statements });
  }

  public async exportBytes(): Promise<Uint8Array | null> {
    const res = await this.send({ action: 'exportDb' });
    return res.bytes ?? null;
  }

  public async close(): Promise<void> {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending.clear();
  }

  private send(
    payload: Omit<WorkerRequest, 'id'>,
  ): Promise<WorkerResponse> {
    if (!this.worker) {
      return Promise.reject(new Error('SQLite Worker is not running'));
    }
    const id = this.nextId++;
    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ ...payload, id } satisfies WorkerRequest);
    });
  }
}

export class DatabaseService {
  private engine: DbEngine;
  private initPromise: Promise<DatabaseStatus> | null = null;
  private initialized = false;
  private schemaVersion = 0;
  private lastSavedAt: string | null = null;
  private cachedBySlot = new Map<string, GameState | null>();
  private cachedHasSaveBySlot = new Map<string, boolean>();
  private activeCacheSlotId = DEFAULT_SAVE_SLOT;

  public saves: GameSaveRepository;
  public transactions: TransactionRepository;
  public casino: CasinoRepository;

  constructor(private readonly options: { forceFallback?: boolean } = {}) {
    this.engine = new FallbackSqliteEngine();
    this.saves = new GameSaveRepository(this.engine);
    this.transactions = new TransactionRepository(this.engine);
    this.casino = new CasinoRepository(this.engine);
  }

  public async init(slotId = DEFAULT_SAVE_SLOT): Promise<DatabaseStatus> {
    if (this.initialized) {
      return this.getStatus();
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.performInit(slotId).finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async performInit(slotId: string): Promise<DatabaseStatus> {
    if (!this.options.forceFallback && typeof Worker !== 'undefined') {
      const workerEngine = new WorkerDbEngine();
      try {
        await workerEngine.init();
        this.engine = workerEngine;
      } catch {
        await workerEngine.close();
        this.engine = new FallbackSqliteEngine();
        await this.engine.init();
      }
    } else {
      this.engine = new FallbackSqliteEngine();
      await this.engine.init();
    }

    this.saves = new GameSaveRepository(this.engine);
    this.transactions = new TransactionRepository(this.engine);
    this.casino = new CasinoRepository(this.engine);

    this.schemaVersion = await runMigrations(this.engine);
    this.initialized = true;

    try {
      const existing = await this.saves.loadFullState(slotId);
      if (existing) {
        this.activeCacheSlotId = slotId;
        this.cachedBySlot.set(slotId, existing);
        this.cachedHasSaveBySlot.set(slotId, true);
      }
    } catch {
      // Ignore cache hydration errors on init
    }

    return this.getStatus();
  }

  public getStatus(): DatabaseStatus {
    return {
      initialized: this.initialized,
      mode: this.engine.mode,
      workerActive: this.engine.isWorker,
      schemaVersion: this.schemaVersion,
      lastSavedAt: this.lastSavedAt,
    };
  }

  public getCachedState(slotId = this.activeCacheSlotId): GameState | null {
    return this.cachedBySlot.get(slotId) ?? null;
  }

  public setCachedState(state: GameState | null, slotId = this.activeCacheSlotId): void {
    this.activeCacheSlotId = slotId;
    this.cachedBySlot.set(slotId, state);
    this.cachedHasSaveBySlot.set(slotId, state !== null);
  }

  public hasCachedSave(slotId = this.activeCacheSlotId): boolean {
    if (this.cachedHasSaveBySlot.get(slotId)) return true;
    for (const has of this.cachedHasSaveBySlot.values()) {
      if (has) return true;
    }
    return false;
  }

  public async saveGameState(
    state: GameState,
    slotId = DEFAULT_SAVE_SLOT,
    options?: { label?: string; isBackup?: boolean },
  ): Promise<void> {
    await this.init(slotId);
    await this.saves.saveFullState(slotId, state, options);
    this.lastSavedAt = new Date().toISOString();
    if (!options?.isBackup) {
      this.activeCacheSlotId = slotId;
      this.cachedBySlot.set(slotId, state);
      this.cachedHasSaveBySlot.set(slotId, true);
    }
  }

  public async loadGameState(
    slotId = DEFAULT_SAVE_SLOT,
  ): Promise<GameState | null> {
    await this.init(slotId);
    const loaded = await this.saves.loadFullState(slotId);
    this.activeCacheSlotId = slotId;
    this.cachedBySlot.set(slotId, loaded);
    this.cachedHasSaveBySlot.set(slotId, loaded !== null);
    return loaded;
  }

  public async hasSavedGame(slotId = DEFAULT_SAVE_SLOT): Promise<boolean> {
    await this.init(slotId);
    const exists = await this.saves.hasSave(slotId);
    this.cachedHasSaveBySlot.set(slotId, exists);
    return exists;
  }

  public async deleteSave(slotId = DEFAULT_SAVE_SLOT): Promise<void> {
    await this.init(slotId);
    await this.saves.deleteSave(slotId);
    this.cachedBySlot.delete(slotId);
    this.cachedHasSaveBySlot.set(slotId, false);
  }

  public async renameSaveSlot(slotId: string, newLabel: string): Promise<boolean> {
    await this.init(slotId);
    return this.saves.renameSlot(slotId, newLabel);
  }

  public async listSaveSlots(
    includeBackups = true,
  ): Promise<SaveSlotSummary[]> {
    await this.init();
    return this.saves.listSlots(includeBackups);
  }

  public async createBackup(
    sourceSlotId = DEFAULT_SAVE_SLOT,
    backupSlotId = `backup_${Date.now()}`,
    label?: string,
  ): Promise<boolean> {
    await this.init(sourceSlotId);
    return this.saves.createBackup(sourceSlotId, backupSlotId, label);
  }

  public async restoreBackup(
    backupSlotId: string,
    targetSlotId = DEFAULT_SAVE_SLOT,
  ): Promise<GameState | null> {
    await this.init(targetSlotId);
    const restored = await this.saves.restoreBackup(backupSlotId, targetSlotId);
    if (restored) {
      this.setCachedState(restored, targetSlotId);
    }
    return restored;
  }

  public async exportSaveJson(
    state?: GameState,
    slotId = DEFAULT_SAVE_SLOT,
  ): Promise<string> {
    await this.init(slotId);
    const gameState = state ?? (await this.saves.loadFullState(slotId));
    if (!gameState) {
      throw new Error(`No save data available for slot "${slotId}"`);
    }
    const [wallet, rounds, transactions] = await Promise.all([
      this.casino.getOrCreateWallet(slotId),
      this.casino.getRounds(slotId, 100),
      this.casino.getTransactions(slotId, 200),
    ]);

    const envelope: SaveExportEnvelope = {
      format: 'hashroom-sqlite-export',
      exportedAt: new Date().toISOString(),
      slotId,
      gameState,
      casino: {
        wallet,
        rounds,
        transactions,
      },
    };
    return JSON.stringify(envelope, null, 2);
  }

  public async importSaveJson(
    json: string,
    slotId = DEFAULT_SAVE_SLOT,
  ): Promise<GameState | null> {
    try {
      const parsed: unknown = JSON.parse(json);
      let rawGameState: unknown = parsed;
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'format' in parsed &&
        (parsed as { format?: unknown }).format === 'hashroom-sqlite-export' &&
        'gameState' in parsed
      ) {
        rawGameState = (parsed as { gameState: unknown }).gameState;
      }

      const migrated = validateAndMigrateState(rawGameState);
      if (!migrated) return null;

      await this.saveGameState(migrated, slotId);
      return migrated;
    } catch {
      return null;
    }
  }

  public async exportDatabaseBytes(): Promise<Uint8Array | null> {
    await this.init();
    return this.engine.exportBytes();
  }

  public async runInTransaction(statements: SqlStatement[]): Promise<void> {
    await this.init();
    await this.engine.transaction(statements);
  }

  public async close(): Promise<void> {
    await this.engine.close();
    this.initialized = false;
    this.cachedBySlot.clear();
    this.cachedHasSaveBySlot.clear();
  }
}

export function createDatabaseService(options?: {
  forceFallback?: boolean;
}): DatabaseService {
  return new DatabaseService(options);
}

export const databaseService = new DatabaseService();
