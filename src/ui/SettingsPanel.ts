import { audioManager } from '../audio/AudioManager';
import { eventBus } from '../game/EventBus';
import { gameController } from '../game/GameController';
import { getLanguage, setLanguage, t, type GameLanguage } from '../i18n';
import { pushNotification } from '../systems/NotificationSystem';
import {
  exportSaveJson,
  hasSavedGame,
  importSaveJson,
} from '../systems/SaveSystem';
import type { GameState } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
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
      if (label) {
        label.textContent = `${localizeDigits(String(Math.round(state.audio.musicVolume * 100)), getLanguage())}%`;
      }
    } else if (input.id === 'settings-sfx-vol') {
      state.audio.sfxVolume = Number(input.value);
      audioManager.applySettings(state.audio);
      const label = this.container?.querySelector('#settings-sfx-label');
      if (label) {
        label.textContent = `${localizeDigits(String(Math.round(state.audio.sfxVolume * 100)), getLanguage())}%`;
      }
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
            t('settings.saveTitle'),
            t('settings.loadGame'),
            'success',
          );
        } else {
          eventBus.emit('sound:play', { key: 'error' });
          pushNotification(state, t('common.unknown'), t('settings.invalidJson'), 'danger', {
            titleKey: 'common.unknown',
            messageKey: 'settings.invalidJson',
          });
        }
      });
    }
  };

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;

    const langBtn = target.closest<HTMLButtonElement>('[data-set-lang]');
    if (langBtn) {
      const lang = langBtn.dataset.setLang as GameLanguage;
      state.language = lang;
      setLanguage(lang);
      eventBus.emit('sound:play', { key: 'click' });
      eventBus.emit('state:changed', state);
      this.render(state);
      return;
    }

    const btn = target.closest<HTMLButtonElement>('[data-setting-action]');
    if (!btn) return;
    const action = btn.dataset.settingAction;

    if (action === 'save') {
      const ok = gameController.saveNow();
      pushNotification(
        state,
        ok ? t('settings.manualSave') : t('common.unknown'),
        ok ? t('settings.saveDesc') : t('settings.storageError'),
        ok ? 'success' : 'danger',
      );
      eventBus.emit('sound:play', { key: 'click' });
    } else if (action === 'load') {
      showConfirmDialog({
        title: t('settings.loadGame'),
        message: t('menu.confirmOverwriteSlot', { name: t('settings.manageSlots') }),
        confirmLabel: t('common.load'),
        onConfirm: () => {
          const ok = gameController.continueGame();
          if (ok) {
            pushNotification(
              gameController.state,
              t('settings.loadGame'),
              t('settings.saveTitle'),
              'success',
            );
          } else {
            pushNotification(state, t('common.unknown'), t('settings.noSaveFound'), 'danger', {
              titleKey: 'common.unknown',
              messageKey: 'settings.noSaveFound',
            });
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
        title: t('settings.newGame'),
        message: t('settings.dangerDesc'),
        confirmLabel: t('settings.newGame'),
        danger: true,
        onConfirm: () => {
          gameController.startNewGame();
          pushNotification(
            gameController.state,
            t('settings.newGame'),
            t('app.tagline'),
            'info',
          );
        },
      });
    } else if (action === 'exit-menu') {
      gameController.saveNow();
      gameController.stopPlaying();
      eventBus.emit('game:menu');
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const lang = getLanguage();
    const musicPct = localizeDigits(String(Math.round(state.audio.musicVolume * 100)), lang);
    const sfxPct = localizeDigits(String(Math.round(state.audio.sfxVolume * 100)), lang);
    const canLoad = hasSavedGame();

    this.container.innerHTML = `
      <div class="pixel-card item-card">
        <div class="item-title">${t('settings.languageTitle')}</div>
        <p class="item-desc">${t('settings.languageDesc')}</p>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-top:4px;">
          <span>${t('settings.languageLabel')}</span>
          <div class="lang-toggle-group">
            <button class="btn ${lang === 'en' ? 'btn-primary' : ''}" data-set-lang="en">${t('settings.langEn')}</button>
            <button class="btn ${lang === 'fa' ? 'btn-primary' : ''}" data-set-lang="fa">${t('settings.langFa')}</button>
          </div>
        </div>
      </div>

      <div class="pixel-card item-card">
        <div class="item-title">${t('settings.audioTitle')}</div>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <label style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <span>${t('settings.musicVolume')} (<span id="settings-music-label">${musicPct}%</span>)</span>
            <input id="settings-music-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.musicVolume}" style="width:220px;" />
          </label>
          <label style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <span>${t('settings.sfxVolume')} (<span id="settings-sfx-label">${sfxPct}%</span>)</span>
            <input id="settings-sfx-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.sfxVolume}" style="width:220px;" />
          </label>
          <label style="display:flex; align-items:center; gap:10px; cursor:pointer;">
            <input id="settings-mute" type="checkbox" ${state.audio.muted ? 'checked' : ''} />
            <span>${t('settings.muteAll')}</span>
          </label>
        </div>
      </div>

      <div class="pixel-card item-card">
        <div class="item-title">${t('settings.saveTitle')}</div>
        <p class="item-desc">${t('settings.saveDesc')}</p>
        <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:4px;">
          <button class="btn btn-primary" data-setting-action="save">${t('settings.manualSave')}</button>
          <button class="btn" data-setting-action="load" ${canLoad ? '' : 'disabled'}>${t('settings.loadGame')}</button>
          <button class="btn" data-setting-action="export">${t('settings.exportJson')}</button>
          <button class="btn" data-setting-action="import">${t('settings.importJson')}</button>
          <button class="btn" data-setting-action="exit-menu">${t('settings.returnMenu')}</button>
          <input id="settings-import-file" type="file" accept=".json,application/json" style="display:none;" />
        </div>
      </div>

      <div class="pixel-card item-card" style="border-color:var(--accent-red);">
        <div class="item-title" style="color:var(--accent-red);">${t('settings.dangerZone')}</div>
        <p class="item-desc">${t('settings.dangerDesc')}</p>
        <div>
          <button class="btn btn-danger" data-setting-action="new-game">${t('settings.newGame')}</button>
        </div>
      </div>
    `;
  }
}
