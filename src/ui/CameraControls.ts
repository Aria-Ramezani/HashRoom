import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import { switchFloor } from '../systems/PropertySystem';
import type { GameState } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { escapeHtml } from './utils';

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;
const PAN_STEP = 64;

const SETTINGS_ICON_SVG =
  '<svg class="cam-settings-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.5 1h-3l-.5 2-1.8.8-1.8-1-2.1 2.1 1 1.8L.5 8.5v3l2 .5.8 1.8-1 1.8 2.1 2.1 1.8-1 1.8.8.5 2h3l.5-2 1.8-.8 1.8 1 2.1-2.1-1-1.8.8-1.8 2-.5v-3l-2-.5-.8-1.8 1-1.8-2.1-2.1-1.8 1-1.8-.8-.5-2zM8 10.5a2.5 2.5 0 110-5 2.5 2.5 0 010 5z"/></svg>';

export class CameraControls {
  private el: HTMLElement;
  private stateRef: GameState | null = null;
  private currentZoom = 1;
  private domBuilt = false;

  public onOpenProperty: (() => void) | null = null;
  public onOpenSettings: (() => void) | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'camera-controls pixel-hardware';
    this.el.addEventListener('click', this.handleClick);
    this.el.addEventListener('input', this.handleInput);
  }

  public getElement(): HTMLElement {
    return this.el;
  }

  private clampZoom(value: number): number {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
  }

  private syncSlider(): void {
    const slider = this.el.querySelector<HTMLInputElement>('[data-cam-zoom-slider]');
    if (slider) {
      slider.value = String(this.currentZoom);
      slider.title = `${Math.round(this.currentZoom * 100)}%`;
    }
  }

  private handleInput = (e: Event): void => {
    const target = e.target as HTMLElement;
    if (!target.matches('[data-cam-zoom-slider]')) return;

    const slider = target as HTMLInputElement;
    const zoom = this.clampZoom(parseFloat(slider.value));
    this.currentZoom = zoom;
    slider.title = `${Math.round(zoom * 100)}%`;
    eventBus.emit('camera:zoom-set', zoom);
  };

  private handleClick = (e: Event): void => {
    const target = e.target as HTMLElement;
    const btn = target.closest<HTMLButtonElement>('[data-cam-action]');
    if (!btn) return;

    const action = btn.dataset.camAction;
    eventBus.emit('sound:play', { key: 'click' });

    switch (action) {
      case 'zoom-in':
        this.currentZoom = this.clampZoom(this.currentZoom + ZOOM_STEP);
        this.syncSlider();
        eventBus.emit('camera:zoom', ZOOM_STEP);
        break;
      case 'zoom-out':
        this.currentZoom = this.clampZoom(this.currentZoom - ZOOM_STEP);
        this.syncSlider();
        eventBus.emit('camera:zoom', -ZOOM_STEP);
        break;
      case 'pan-left':
        eventBus.emit('camera:pan', { dx: -PAN_STEP, dy: 0 });
        break;
      case 'pan-right':
        eventBus.emit('camera:pan', { dx: PAN_STEP, dy: 0 });
        break;
      case 'pan-up':
        eventBus.emit('camera:pan', { dx: 0, dy: -PAN_STEP });
        break;
      case 'pan-down':
        eventBus.emit('camera:pan', { dx: 0, dy: PAN_STEP });
        break;
      case 'reset':
        this.currentZoom = 1;
        this.syncSlider();
        eventBus.emit('camera:reset');
        break;
      case 'settings':
        this.onOpenSettings?.();
        break;
      case 'toggle-view': {
        const state = this.stateRef;
        if (!state) return;
        state.viewMode = state.viewMode === 'yard' ? 'interior' : 'yard';
        eventBus.emit('viewMode:changed', state.viewMode);
        eventBus.emit('state:changed', state);
        break;
      }
      case 'floor': {
        const state = this.stateRef;
        if (!state) return;
        if (state.viewMode === 'yard') {
          state.viewMode = 'interior';
          eventBus.emit('viewMode:changed', 'interior');
          eventBus.emit('state:changed', state);
          return;
        }
        if (state.floors.length > 1) {
          const currentIdx = state.floors.findIndex(
            (f) => f.instanceId === state.activeFloorId,
          );
          const nextIdx = (currentIdx + 1) % state.floors.length;
          const nextFloor = state.floors[nextIdx];
          if (nextFloor && switchFloor(state, nextFloor.instanceId)) {
            eventBus.emit('state:changed', state);
          }
        } else {
          this.onOpenProperty?.();
        }
        break;
      }
    }
  };

  private buildDom(): void {
    this.el.innerHTML = `
      <div class="cam-top-row">
        <button class="cam-floor-pill" data-cam-action="floor">
          <span class="led-dot led-cyan"></span>
          <span class="cam-floor-text"></span>
          <span class="cam-floor-count" style="display:none"></span>
        </button>
        <button class="cam-btn" data-cam-action="toggle-view" id="cam-view-toggle" style="width:auto; padding:0 8px;"></button>
        <button class="cam-btn cam-btn-settings" data-cam-action="settings" aria-label="Settings">
          ${SETTINGS_ICON_SVG}
        </button>
      </div>
      <div class="cam-controls-row">
        <div class="cam-zoom-group" aria-label="Zoom Controls">
          <button class="cam-btn" data-cam-action="zoom-out" title="${escapeHtml(t('camera.zoomOut'))}">-</button>
          <input
            class="cam-zoom-slider"
            type="range"
            min="${MIN_ZOOM}"
            max="${MAX_ZOOM}"
            step="0.05"
            value="${this.currentZoom}"
            data-cam-zoom-slider="true"
            title="${Math.round(this.currentZoom * 100)}%"
            aria-label="Camera Zoom"
          />
          <button class="cam-btn" data-cam-action="zoom-in" title="${escapeHtml(t('camera.zoomIn'))}">+</button>
        </div>
        <div class="cam-dpad" aria-label="Pan Controls">
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-left">&larr;</button>
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-up">&uarr;</button>
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-down">&darr;</button>
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-right">&rarr;</button>
        </div>
        <button class="cam-btn cam-btn-reset" data-cam-action="reset">${escapeHtml(t('camera.reset'))}</button>
      </div>
    `;
    this.domBuilt = true;
  }

  public render(state: GameState, visible: boolean): void {
    this.stateRef = state;
    this.el.style.display = visible ? 'flex' : 'none';
    if (!visible) return;

    if (!this.domBuilt) {
      this.buildDom();
    }

    const lang = state.language ?? 'en';
    const floorIdx = Math.max(
      0,
      state.floors.findIndex((f) => f.instanceId === state.activeFloorId),
    );
    const activeFloor = state.floors[floorIdx] ?? state.floors[0];
    const activeFloorName = activeFloor
      ? tItem('floors', activeFloor.definitionId, 'name', activeFloor.name)
      : 'F1';
    const floorLabel =
      state.viewMode === 'yard'
        ? t('camera.viewYard')
        : activeFloor
          ? `${localizeDigits(`${lang === 'fa' ? 'ط' : 'F'}${floorIdx + 1}`, lang)}: ${activeFloorName}`
          : 'F1';

    const floorTextEl = this.el.querySelector<HTMLElement>('.cam-floor-text');
    const floorCountEl = this.el.querySelector<HTMLElement>('.cam-floor-count');
    const viewBtn = this.el.querySelector<HTMLButtonElement>('#cam-view-toggle');
    const resetBtn = this.el.querySelector<HTMLButtonElement>('.cam-btn-reset');
    const zoomOutBtn = this.el.querySelector<HTMLButtonElement>('[data-cam-action="zoom-out"]');
    const zoomInBtn = this.el.querySelector<HTMLButtonElement>('[data-cam-action="zoom-in"]');

    if (floorTextEl) {
      floorTextEl.textContent = floorLabel;
    }
    if (floorCountEl) {
      if (state.viewMode === 'interior' && state.floors.length > 1) {
        floorCountEl.style.display = 'inline';
        floorCountEl.textContent = localizeDigits(`${floorIdx + 1}/${state.floors.length}`, lang);
      } else {
        floorCountEl.style.display = 'none';
      }
    }
    if (viewBtn) {
      viewBtn.textContent =
        state.viewMode === 'yard' ? t('camera.viewInterior') : t('camera.viewYard');
      viewBtn.style.borderColor =
        state.viewMode === 'yard' ? 'var(--accent-green)' : 'var(--border-bright)';
    }
    if (resetBtn) {
      resetBtn.textContent = t('camera.reset');
    }
    if (zoomOutBtn) zoomOutBtn.title = t('camera.zoomOut');
    if (zoomInBtn) zoomInBtn.title = t('camera.zoomIn');
  }
}
