import {
  DEFAULT_SAVE_SLOT,
  databaseService,
  type DatabaseStatus,
  type SaveSlotSummary,
} from '../database';
import { validateAndMigrateState } from '../game/GameState';
import type { GameState } from '../types/game';

export const SAVE_STORAGE_KEY = 'hashroom_save_v1';
export const ACTIVE_SLOT_STORAGE_KEY = 'hashroom_active_slot';
export const SAVE_SLOT_IDS = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5'] as const;
export type SaveSlotId = (typeof SAVE_SLOT_IDS)[number] | typeof DEFAULT_SAVE_SLOT;

let activeSlotId: string = DEFAULT_SAVE_SLOT;
let activeSlotLabels = new Map<string, string>();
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

function getSlotStorageKey(slotId: string): string {
  return slotId === DEFAULT_SAVE_SLOT ? SAVE_STORAGE_KEY : `hashroom_save_${slotId}`;
}

export function getActiveSaveSlotId(): string {
  const storage = getStorage();
  if (storage) {
    const stored = storage.getItem(ACTIVE_SLOT_STORAGE_KEY);
    if (stored && (SAVE_SLOT_IDS.includes(stored as (typeof SAVE_SLOT_IDS)[number]) || stored === DEFAULT_SAVE_SLOT)) {
      activeSlotId = stored;
    }
  }
  return activeSlotId;
}

export function setActiveSaveSlotId(slotId: string): void {
  activeSlotId = slotId;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(ACTIVE_SLOT_STORAGE_KEY, slotId);
    } catch {
      // ignore
    }
  }
}

function writeSlotMirror(state: GameState, slotId: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(getSlotStorageKey(slotId), JSON.stringify(state));
  } catch {
    // Ignore quota errors; SQLite is primary
  }
}

function readSlotMirror(slotId: string): GameState | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(getSlotStorageKey(slotId));
    if (!raw) return null;
    return parseAndMigrateSavePayload(raw);
  } catch {
    return null;
  }
}

function deleteSlotMirror(slotId: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(getSlotStorageKey(slotId));
  } catch {
    // ignore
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
 * Initializes SQLite DatabaseService and migrates any legacy save into slot_1/default.
 */
export async function initSaveSystem(
  slotId = getActiveSaveSlotId(),
): Promise<DatabaseStatus> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const status = await databaseService.init(slotId);
    const hasSqliteSave = await databaseService.hasSavedGame(slotId);

    if (!hasSqliteSave) {
      const legacy = readSlotMirror(slotId) ?? (slotId === 'slot_1' ? readSlotMirror(DEFAULT_SAVE_SLOT) : null);
      if (legacy) {
        await databaseService.saveGameState(legacy, slotId, {
          label: activeSlotLabels.get(slotId) ?? 'Slot 1',
        });
      }
    } else {
      const loaded = await databaseService.loadGameState(slotId);
      if (loaded) {
        writeSlotMirror(loaded, slotId);
      }
    }

    // Also hydrate cache for any existing numbered slots
    for (const sid of SAVE_SLOT_IDS) {
      const exists = await databaseService.hasSavedGame(sid);
      if (exists) {
        const s = await databaseService.loadGameState(sid);
        if (s) writeSlotMirror(s, sid);
      }
    }

    return status;
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export function getDatabaseStatus(): DatabaseStatus {
  return databaseService.getStatus();
}

/**
 * Saves GameState into the active save slot (never overwriting other slots).
 */
export function saveGame(state: GameState, slotId = getActiveSaveSlotId(), label?: string): boolean {
  if (label) {
    activeSlotLabels.set(slotId, label);
  }
  const slotLabel = activeSlotLabels.get(slotId);
  databaseService.setCachedState(state, slotId);
  writeSlotMirror(state, slotId);

  const snapshot = structuredClone(state);
  pendingSaveChain = pendingSaveChain
    .then(() =>
      databaseService.saveGameState(
        snapshot,
        slotId,
        slotLabel ? { label: slotLabel } : undefined,
      ),
    )
    .catch(() => {
      // Keep simulation non-blocking
    });

  return true;
}

export async function saveGameAsync(
  state: GameState,
  slotId = getActiveSaveSlotId(),
  label?: string,
): Promise<boolean> {
  try {
    await pendingSaveChain;
    if (label) activeSlotLabels.set(slotId, label);
    const resolvedLabel = activeSlotLabels.get(slotId);
    await databaseService.saveGameState(
      state,
      slotId,
      resolvedLabel ? { label: resolvedLabel } : undefined,
    );
    writeSlotMirror(state, slotId);
    return true;
  } catch {
    return false;
  }
}

export function loadGame(slotId = getActiveSaveSlotId()): GameState | null {
  const cached = databaseService.getCachedState(slotId);
  if (cached) {
    return validateAndMigrateState(cached);
  }
  const mirror = readSlotMirror(slotId);
  if (mirror) {
    databaseService.setCachedState(mirror, slotId);
  }
  return mirror;
}

export async function loadGameAsync(
  slotId = getActiveSaveSlotId(),
): Promise<GameState | null> {
  await pendingSaveChain;
  const loaded = await databaseService.loadGameState(slotId);
  if (loaded) {
    writeSlotMirror(loaded, slotId);
    return loaded;
  }
  const mirror = readSlotMirror(slotId);
  if (mirror) {
    await databaseService.saveGameState(mirror, slotId);
    return mirror;
  }
  return null;
}

export function hasSavedGame(slotId = getActiveSaveSlotId()): boolean {
  if (databaseService.getCachedState(slotId)) return true;
  const storage = getStorage();
  if (!storage) return false;
  try {
    if (storage.getItem(getSlotStorageKey(slotId)) !== null) return true;
    for (const sid of SAVE_SLOT_IDS) {
      if (storage.getItem(getSlotStorageKey(sid)) !== null) return true;
    }
    return storage.getItem(SAVE_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export async function hasSavedGameAsync(
  slotId = getActiveSaveSlotId(),
): Promise<boolean> {
  await pendingSaveChain;
  return databaseService.hasSavedGame(slotId);
}

export async function listSaveSlotsAsync(): Promise<SaveSlotSummary[]> {
  await pendingSaveChain;
  const slots = await databaseService.listSaveSlots(false);
  for (const s of slots) {
    activeSlotLabels.set(s.slotId, s.label);
  }
  return slots;
}

export async function renameSaveSlotAsync(slotId: string, newLabel: string): Promise<boolean> {
  await pendingSaveChain;
  const trimmed = newLabel.trim();
  if (!trimmed) return false;
  activeSlotLabels.set(slotId, trimmed);
  return databaseService.renameSaveSlot(slotId, trimmed);
}

export function deleteSave(slotId = getActiveSaveSlotId()): void {
  databaseService.setCachedState(null, slotId);
  deleteSlotMirror(slotId);
  pendingSaveChain = pendingSaveChain
    .then(() => databaseService.deleteSave(slotId))
    .catch(() => {
      // Ignore delete errors
    });
}

export async function deleteSaveAsync(
  slotId = getActiveSaveSlotId(),
): Promise<void> {
  await pendingSaveChain;
  databaseService.setCachedState(null, slotId);
  deleteSlotMirror(slotId);
  await databaseService.deleteSave(slotId);
}

export function exportSaveJson(state: GameState): string {
  return JSON.stringify(state, null, 2);
}

export async function exportSaveJsonAsync(
  state?: GameState,
  slotId = getActiveSaveSlotId(),
): Promise<string> {
  await pendingSaveChain;
  return databaseService.exportSaveJson(state, slotId);
}

export function importSaveJson(json: string, slotId = getActiveSaveSlotId()): GameState | null {
  const migrated = parseAndMigrateSavePayload(json);
  if (!migrated) return null;
  saveGame(migrated, slotId);
  return migrated;
}

export async function importSaveJsonAsync(
  json: string,
  slotId = getActiveSaveSlotId(),
): Promise<GameState | null> {
  await pendingSaveChain;
  const migrated = await databaseService.importSaveJson(json, slotId);
  if (migrated) {
    writeSlotMirror(migrated, slotId);
  }
  return migrated;
}

if (typeof window !== 'undefined') {
  const current = getActiveSaveSlotId();
  if (current === DEFAULT_SAVE_SLOT) {
    setActiveSaveSlotId('slot_1');
  }
  void initSaveSystem(getActiveSaveSlotId());
}
