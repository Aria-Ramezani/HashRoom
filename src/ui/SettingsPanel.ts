import { audioManager } from '../audio/AudioManager';
import { eventBus } from '../game/EventBus';
import { gameController } from '../game/GameController';
import { pushNotification } from '../systems/NotificationSystem';
import {
  exportSaveJson,
  hasSavedGame,
  importSaveJson,
} from '../systems/SaveSystem';
import type { GameState } from '../types/game';
import { showConfirmDialog } from './utils';

export class SettingsPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
    parent.addEventListener('input', this.handleInput);
    parent.addEventListener('change', this.handleChange);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container?.removeEventListener('input', this.handleInput);
    this.container?.removeEventListener('change', this.handleChange);
    this.container = null;
    this.stateRef = null;
  }

  private handleInput = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const input = e.target as HTMLInputElement;
    if (input.id === 'settings-music-vol') {
      state.audio.musicVolume = Number(input.value);
      audioManager.applySettings(state.audio);
      const label = this.container?.querySelector('#settings-music-label');
      if (label) label.textContent = `${Math.round(state.audio.musicVolume * 100)}%`;
    } else if (input.id === 'settings-sfx-vol') {
      state.audio.sfxVolume = Number(input.value);
      audioManager.applySettings(state.audio);
      const label = this.container?.querySelector('#settings-sfx-label');
      if (label) label.textContent = `${Math.round(state.audio.sfxVolume * 100)}%`;
    }
  };

  private handleChange = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const input = e.target as HTMLInputElement;
    if (input.id === 'settings-mute') {
      state.audio.muted = input.checked;
      audioManager.applySettings(state.audio);
      eventBus.emit('state:changed', state);
    } else if (input.id === 'settings-import-file') {
      const file = input.files?.[0];
      if (!file) return;
      void file.text().then((text) => {
        const imported = importSaveJson(text);
        if (imported) {
          gameController.loadState(imported);
          pushNotification(
            gameController.state,
            'Save Imported',
            'Your save file was loaded successfully.',
            'success',
          );
        } else {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, 'Import Failed', 'Invalid or corrupted save JSON.', 'danger');
        }
      });
    }
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-setting-action]');
    if (!btn) return;
    const action = btn.dataset.settingAction;

    if (action === 'save') {
      const ok = gameController.saveNow();
      pushNotification(
        state,
        ok ? 'Game Saved' : 'Save Failed',
        ok ? 'Progress saved to local storage.' : 'Could not access local storage.',
        ok ? 'success' : 'danger',
      );
      eventBus.emit('sound:play', { key: 'click' });
    } else if (action === 'load') {
      showConfirmDialog({
        title: 'Load Saved Game',
        message: 'Load your last saved game? Unsaved progress will be lost.',
        confirmLabel: 'Load Save',
        onConfirm: () => {
          const ok = gameController.continueGame();
          if (ok) {
            pushNotification(
              gameController.state,
              'Save Loaded',
              'Restored saved game state.',
              'success',
            );
          } else {
            pushNotification(state, 'Load Failed', 'No valid save found.', 'danger');
          }
        },
      });
    } else if (action === 'export') {
      const json = exportSaveJson(state);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hashroom-save-y${state.time.year}-m${state.time.month}-d${state.time.day}.json`;
      a.click();
      URL.revokeObjectURL(url);
      eventBus.emit('sound:play', { key: 'click' });
    } else if (action === 'import') {
      const fileInput = this.container?.querySelector<HTMLInputElement>('#settings-import-file');
      fileInput?.click();
    } else if (action === 'new-game') {
      showConfirmDialog({
        title: 'Start New Game',
        message: 'Start a brand new game? Your current progress will be overwritten.',
        confirmLabel: 'Start New Game',
        danger: true,
        onConfirm: () => {
          gameController.startNewGame();
          pushNotification(
            gameController.state,
            'New Game Started',
            'Welcome back to your starter mining studio!',
            'info',
          );
        },
      });
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const musicPct = Math.round(state.audio.musicVolume * 100);
    const sfxPct = Math.round(state.audio.sfxVolume * 100);
    const canLoad = hasSavedGame();

    this.container.innerHTML = `
      <div class="pixel-card item-card">
        <div class="item-title">Audio Settings</div>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <label style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <span>Music Volume (<span id="settings-music-label">${musicPct}%</span>)</span>
            <input id="settings-music-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.musicVolume}" style="width:220px;" />
          </label>
          <label style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <span>SFX Volume (<span id="settings-sfx-label">${sfxPct}%</span>)</span>
            <input id="settings-sfx-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.sfxVolume}" style="width:220px;" />
          </label>
          <label style="display:flex; align-items:center; gap:10px; cursor:pointer;">
            <input id="settings-mute" type="checkbox" ${state.audio.muted ? 'checked' : ''} />
            <span>Mute All Audio</span>
          </label>
        </div>
      </div>

      <div class="pixel-card item-card">
        <div class="item-title">Save & Data Management</div>
        <p class="item-desc">The game auto-saves every 25 seconds. You can also manually save, export a backup JSON file, or import a save.</p>
        <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:4px;">
          <button class="btn btn-primary" data-setting-action="save">Manual Save</button>
          <button class="btn" data-setting-action="load" ${canLoad ? '' : 'disabled'}>Load Game</button>
          <button class="btn" data-setting-action="export">Export Save (JSON)</button>
          <button class="btn" data-setting-action="import">Import Save (JSON)</button>
          <input id="settings-import-file" type="file" accept=".json,application/json" style="display:none;" />
        </div>
      </div>

      <div class="pixel-card item-card" style="border-color:var(--accent-red);">
        <div class="item-title" style="color:var(--accent-red);">Danger Zone</div>
        <p class="item-desc">Reset everything and start a fresh mining career from Day 1.</p>
        <div>
          <button class="btn btn-danger" data-setting-action="new-game">New Game</button>
        </div>
      </div>
    `;
  }
}
