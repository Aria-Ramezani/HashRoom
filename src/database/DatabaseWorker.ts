/// <reference lib="webworker" />

import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type {
  DatabaseStorageMode,
  SqlRow,
  SqlStatement,
  WorkerRequest,
  WorkerResponse,
} from './types';

interface SqliteDbHandle {
  pointer: number;
  exec(options: {
    sql: string;
    bind?: unknown[];
    rowMode?: 'object' | 'array';
    returnValue?: 'resultRows';
  }): SqlRow[] | unknown;
  changes(): number;
  close(): void;
}

interface SqliteModule {
  oo1: {
    DB: new (filename: string, flags?: string) => SqliteDbHandle;
  };
  capi: {
    sqlite3_js_db_export(db: SqliteDbHandle): Uint8Array;
    sqlite3_deserialize(
      pDb: number,
      zSchema: string,
      pData: number,
      szDb: number,
      szBuf: number,
      mFlags: number,
    ): number;
    SQLITE_DESERIALIZE_FREEONCLOSE: number;
    SQLITE_DESERIALIZE_RESIZEABLE: number;
  };
  wasm: {
    allocFromTypedArray(arr: Uint8Array): number;
  };
  installOpfsSAHPoolVfs?: (options?: {
    name?: string;
    initialCapacity?: number;
  }) => Promise<{
    OpfsSAHPoolDb: new (path: string) => SqliteDbHandle;
  }>;
}

const IDB_NAME = 'hashroom_sqlite_idb';
const IDB_STORE = 'db_files';
const IDB_KEY = 'hashroom_main_sqlite3';

let sqlite3: SqliteModule | null = null;
let db: SqliteDbHandle | null = null;
let storageMode: DatabaseStorageMode = 'memory';
let persistQueued = false;
let persistInFlight: Promise<void> | null = null;

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(IDB_STORE)) {
        database.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function readIdbBytes(): Promise<Uint8Array | null> {
  try {
    const idb = await openIdb();
    return await new Promise<Uint8Array | null>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array) {
          resolve(val);
        } else if (val instanceof ArrayBuffer) {
          resolve(new Uint8Array(val));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read error'));
      tx.oncomplete = () => idb.close();
    });
  } catch {
    return null;
  }
}

async function writeIdbBytes(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const req = store.put(copy, IDB_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('IndexedDB write error'));
    tx.oncomplete = () => idb.close();
  });
}

async function persistIdbIfNeeded(): Promise<void> {
  if (storageMode !== 'indexeddb' || !sqlite3 || !db) return;
  if (persistInFlight) {
    persistQueued = true;
    await persistInFlight;
    return;
  }
  const runPersist = async (): Promise<void> => {
    do {
      persistQueued = false;
      if (!sqlite3 || !db) break;
      const bytes = sqlite3.capi.sqlite3_js_db_export(db);
      await writeIdbBytes(bytes);
    } while (persistQueued);
  };
  persistInFlight = runPersist().finally(() => {
    persistInFlight = null;
  });
  await persistInFlight;
}

async function initDatabase(): Promise<DatabaseStorageMode> {
  if (db) return storageMode;

  const module = (await sqlite3InitModule()) as unknown as SqliteModule;
  sqlite3 = module;

  // 1. Prefer OPFS-SAHPool VFS when supported
  if (typeof module.installOpfsSAHPoolVfs === 'function') {
    try {
      const poolUtil = await module.installOpfsSAHPoolVfs({
        name: 'hashroom-opfs-pool',
        initialCapacity: 6,
      });
      db = new poolUtil.OpfsSAHPoolDb('/hashroom.sqlite3');
      storageMode = 'opfs-sahpool';
      return storageMode;
    } catch {
      // Fall through cleanly to IndexedDB + in-memory SQLite
    }
  }

  // 2. Fallback to IndexedDB-persisted SQLite bytes + :memory: instance
  db = new module.oo1.DB(':memory:', 'c');
  if (typeof indexedDB !== 'undefined') {
    try {
      const savedBytes = await readIdbBytes();
      if (savedBytes && savedBytes.byteLength > 0) {
        const pData = module.wasm.allocFromTypedArray(savedBytes);
        const flags =
          module.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
          module.capi.SQLITE_DESERIALIZE_RESIZEABLE;
        const rc = module.capi.sqlite3_deserialize(
          db.pointer,
          'main',
          pData,
          savedBytes.byteLength,
          savedBytes.byteLength,
          flags,
        );
        if (rc !== 0) {
          throw new Error(`sqlite3_deserialize failed with code ${rc}`);
        }
      } else {
        // Verify IndexedDB is writable
        await writeIdbBytes(module.capi.sqlite3_js_db_export(db));
      }
      storageMode = 'indexeddb';
      return storageMode;
    } catch {
      // Fall through to pure :memory:
    }
  }

  storageMode = 'memory';
  return storageMode;
}

function normalizeBind(bind?: unknown[]): unknown[] | undefined {
  if (!bind || bind.length === 0) return undefined;
  return bind.map((v) => (v === undefined ? null : v));
}

function execSql(sql: string, bind?: unknown[]): number {
  if (!db) throw new Error('Database not initialized');
  db.exec({
    sql,
    bind: normalizeBind(bind),
  });
  return db.changes();
}

function querySql(sql: string, bind?: unknown[]): SqlRow[] {
  if (!db) throw new Error('Database not initialized');
  const rows = db.exec({
    sql,
    bind: normalizeBind(bind),
    rowMode: 'object',
    returnValue: 'resultRows',
  });
  return Array.isArray(rows) ? rows : [];
}

function runTransaction(statements: SqlStatement[]): void {
  if (!db) throw new Error('Database not initialized');
  db.exec({ sql: 'BEGIN IMMEDIATE;' });
  try {
    for (const stmt of statements) {
      db.exec({
        sql: stmt.sql,
        bind: normalizeBind(stmt.bind),
      });
    }
    db.exec({ sql: 'COMMIT;' });
  } catch (err) {
    try {
      db.exec({ sql: 'ROLLBACK;' });
    } catch {
      // Ignore rollback errors
    }
    throw err;
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const reply = (res: WorkerResponse, transfer?: Transferable[]) => {
    if (transfer && transfer.length > 0) {
      self.postMessage(res, transfer);
    } else {
      self.postMessage(res);
    }
  };

  try {
    switch (req.action) {
      case 'init': {
        const mode = await initDatabase();
        reply({ id: req.id, ok: true, mode });
        break;
      }
      case 'status': {
        reply({ id: req.id, ok: true, mode: storageMode });
        break;
      }
      case 'exec': {
        if (!req.sql) throw new Error('Missing SQL for exec');
        const changes = execSql(req.sql, req.bind);
        await persistIdbIfNeeded();
        reply({ id: req.id, ok: true, changes, mode: storageMode });
        break;
      }
      case 'query': {
        if (!req.sql) throw new Error('Missing SQL for query');
        const rows = querySql(req.sql, req.bind);
        reply({ id: req.id, ok: true, rows, mode: storageMode });
        break;
      }
      case 'transaction': {
        if (!req.statements) throw new Error('Missing statements for transaction');
        runTransaction(req.statements);
        await persistIdbIfNeeded();
        reply({ id: req.id, ok: true, mode: storageMode });
        break;
      }
      case 'exportDb': {
        if (!sqlite3 || !db) throw new Error('Database not initialized');
        const bytes = sqlite3.capi.sqlite3_js_db_export(db);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        reply({ id: req.id, ok: true, bytes: copy, mode: storageMode }, [
          copy.buffer,
        ]);
        break;
      }
      default: {
        throw new Error(`Unknown worker action: ${String((req as WorkerRequest).action)}`);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    reply({ id: req.id, ok: false, error: message, mode: storageMode });
  }
};
