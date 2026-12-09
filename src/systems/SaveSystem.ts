import {
  DEFAULT_SAVE_SLOT,
  databaseService,
  type DatabaseStatus,
} from '../database';
import { validateAndMigrateState } from '../game/GameState';
import type { GameState } from '../types/game';

export const SAVE_STORAGE_KEY = 'hashroom_save_v1';

let pendingSaveChain: Promise<void> = Promise.resolve();
let initPromise: Promise<DatabaseStatus> | null = null;

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function writeLegacyMirror(state: GameState): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or storage errors; SQLite is primary
  }
}

function readLegacyMirror(): GameState | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return parseAndMigrateSavePayload(raw);
  } catch {
    return null;
  }
}

function deleteLegacyMirror(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function parseAndMigrateSavePayload(json: string): GameState | null {
  try {
    const parsed: unknown = JSON.parse(json);
    let candidate: unknown = parsed;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'format' in parsed &&
      (parsed as { format?: unknown }).format === 'hashroom-sqlite-export' &&
      'gameState' in parsed
    ) {
      candidate = (parsed as { gameState: unknown }).gameState;
    }
    return validateAndMigrateState(candidate);
  } catch {
    return null;
  }
}

/**
 * Initializes the SQLite DatabaseService and migrates any legacy localStorage
 * save into SQLite if the SQLite store is empty.
 */
export async function initSaveSystem(
  slotId = DEFAULT_SAVE_SLOT,
): Promise<DatabaseStatus> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const status = await databaseService.init(slotId);
    const hasSqliteSave = await databaseService.hasSavedGame(slotId);

    if (!hasSqliteSave) {
      const legacy = readLegacyMirror();
      if (legacy) {
        await databaseService.saveGameState(legacy, slotId);
      }
    } else {
      const loaded = await databaseService.loadGameState(slotId);
      if (loaded) {
        writeLegacyMirror(loaded);
      }
    }

    return status;
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

/**
 * Returns the current DatabaseService status.
 */
export function getDatabaseStatus(): DatabaseStatus {
  return databaseService.getStatus();
}

/**
 * Saves the GameState to SQLite (via DatabaseService) asynchronously without
 * blocking the simulation loop, while keeping the synchronous cache up to date.
 */
export function saveGame(state: GameState): boolean {
  databaseService.setCachedState(state);
  writeLegacyMirror(state);

  const snapshot = state;
  pendingSaveChain = pendingSaveChain
    .then(() => databaseService.saveGameState(snapshot, DEFAULT_SAVE_SLOT))
    .catch(() => {
      // Keep simulation non-blocking even if background DB write fails
    });

  return true;
}

/**
 * Awaits full persistence of the GameState in SQLite.
 */
export async function saveGameAsync(
  state: GameState,
  slotId = DEFAULT_SAVE_SLOT,
): Promise<boolean> {
  try {
    await pendingSaveChain;
    await databaseService.saveGameState(state, slotId);
    if (slotId === DEFAULT_SAVE_SLOT) {
      writeLegacyMirror(state);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the saved GameState synchronously from the SQLite-backed cache,
 * falling back to legacy storage if SQLite has not finished hydrating yet.
 */
export function loadGame(): GameState | null {
  const cached = databaseService.getCachedState();
  if (cached) {
    return validateAndMigrateState(cached);
  }
  const legacy = readLegacyMirror();
  if (legacy) {
    databaseService.setCachedState(legacy);
  }
  return legacy;
}

/**
 * Loads and validates a saved GameState directly from SQLite.
 */
export async function loadGameAsync(
  slotId = DEFAULT_SAVE_SLOT,
): Promise<GameState | null> {
  await pendingSaveChain;
  const loaded = await databaseService.loadGameState(slotId);
  if (loaded) return loaded;
  if (slotId === DEFAULT_SAVE_SLOT) {
    const legacy = readLegacyMirror();
    if (legacy) {
      await databaseService.saveGameState(legacy, slotId);
      return legacy;
    }
  }
  return null;
}

/**
 * Checks whether a saved game exists in SQLite (or legacy mirror before init).
 */
export function hasSavedGame(): boolean {
  if (databaseService.hasCachedSave()) return true;
  const storage = getStorage();
  if (!storage) return false;
  try {
    return storage.getItem(SAVE_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Checks asynchronously whether a saved game exists in SQLite.
 */
export async function hasSavedGameAsync(
  slotId = DEFAULT_SAVE_SLOT,
): Promise<boolean> {
  await pendingSaveChain;
  return databaseService.hasSavedGame(slotId);
}

/**
 * Deletes the saved game from SQLite and legacy storage.
 */
export function deleteSave(): void {
  databaseService.setCachedState(null);
  deleteLegacyMirror();
  pendingSaveChain = pendingSaveChain
    .then(() => databaseService.deleteSave(DEFAULT_SAVE_SLOT))
    .catch(() => {
      // Ignore delete errors
    });
}

/**
 * Deletes the saved game asynchronously from SQLite.
 */
export async function deleteSaveAsync(
  slotId = DEFAULT_SAVE_SLOT,
): Promise<void> {
  await pendingSaveChain;
  await databaseService.deleteSave(slotId);
  if (slotId === DEFAULT_SAVE_SLOT) {
    deleteLegacyMirror();
  }
}

/**
 * Exports a GameState as a formatted JSON string.
 */
export function exportSaveJson(state: GameState): string {
  return JSON.stringify(state, null, 2);
}

/**
 * Exports a full SQLite save envelope (including casino history) as JSON.
 */
export async function exportSaveJsonAsync(
  state?: GameState,
  slotId = DEFAULT_SAVE_SLOT,
): Promise<string> {
  await pendingSaveChain;
  return databaseService.exportSaveJson(state, slotId);
}

/**
 * Parses, validates, and persists a JSON save string (raw GameState or SQLite export envelope).
 */
export function importSaveJson(json: string): GameState | null {
  const migrated = parseAndMigrateSavePayload(json);
  if (!migrated) return null;
  saveGame(migrated);
  return migrated;
}

/**
 * Parses, validates, and persists a JSON save string directly into SQLite.
 */
export async function importSaveJsonAsync(
  json: string,
  slotId = DEFAULT_SAVE_SLOT,
): Promise<GameState | null> {
  await pendingSaveChain;
  const migrated = await databaseService.importSaveJson(json, slotId);
  if (migrated && slotId === DEFAULT_SAVE_SLOT) {
    writeLegacyMirror(migrated);
  }
  return migrated;
}

// Eagerly initialize SQLite in browser environments so the cache is warm
// before MainMenu / GameController checks hasSavedGame() or loadGame().
if (typeof window !== 'undefined') {
  void initSaveSystem();
}
