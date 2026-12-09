import { eventBus } from '../game/EventBus';
import { switchFloor } from '../systems/PropertySystem';
import type { GameState } from '../types/game';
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
      slider.title = `Zoom: ${Math.round(this.currentZoom * 100)}%`;
    }
  }

  private handleInput = (e: Event): void => {
    const target = e.target as HTMLElement;
    if (!target.matches('[data-cam-zoom-slider]')) return;

    const slider = target as HTMLInputElement;
    const zoom = this.clampZoom(parseFloat(slider.value));
    this.currentZoom = zoom;
    slider.title = `Zoom: ${Math.round(zoom * 100)}%`;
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
      case 'floor': {
        const state = this.stateRef;
        if (!state) return;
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
        <button class="cam-floor-pill" data-cam-action="floor" title="Click to open Floors &amp; Upgrades">
          <span class="led-dot led-cyan"></span>
          <span class="cam-floor-text">F1: Starter Room</span>
          <span class="cam-floor-count" style="display:none"></span>
        </button>
        <button class="cam-btn cam-btn-settings" data-cam-action="settings" title="Game Settings &amp; Saves" aria-label="Settings">
          ${SETTINGS_ICON_SVG}
        </button>
      </div>
      <div class="cam-controls-row">
        <div class="cam-zoom-group" aria-label="Zoom Controls">
          <button class="cam-btn" data-cam-action="zoom-out" title="Zoom Out (-)">-</button>
          <input
            class="cam-zoom-slider"
            type="range"
            min="${MIN_ZOOM}"
            max="${MAX_ZOOM}"
            step="0.05"
            value="${this.currentZoom}"
            data-cam-zoom-slider="true"
            title="Zoom: ${Math.round(this.currentZoom * 100)}%"
            aria-label="Camera Zoom"
          />
          <button class="cam-btn" data-cam-action="zoom-in" title="Zoom In (+)">+</button>
        </div>
        <div class="cam-dpad" aria-label="Pan Controls">
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-left" title="Pan Left">&larr;</button>
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-up" title="Pan Up">&uarr;</button>
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-down" title="Pan Down">&darr;</button>
          <button class="cam-btn cam-dpad-btn" data-cam-action="pan-right" title="Pan Right">&rarr;</button>
        </div>
        <button class="cam-btn cam-btn-reset" data-cam-action="reset" title="Reset Camera View">Reset</button>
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

    const floorIdx = Math.max(
      0,
      state.floors.findIndex((f) => f.instanceId === state.activeFloorId),
    );
    const activeFloor = state.floors[floorIdx] ?? state.floors[0];
    const floorLabel = activeFloor
      ? `F${floorIdx + 1}: ${activeFloor.name}`
      : 'F1: Starter Room';
    const floorTitle =
      state.floors.length > 1
        ? 'Click to cycle floors'
        : 'Click to open Floors & Upgrades';

    const floorBtn = this.el.querySelector<HTMLButtonElement>('.cam-floor-pill');
    const floorTextEl = this.el.querySelector<HTMLElement>('.cam-floor-text');
    const floorCountEl = this.el.querySelector<HTMLElement>('.cam-floor-count');

    if (floorBtn) {
      floorBtn.title = floorTitle;
    }
    if (floorTextEl) {
      floorTextEl.innerHTML = escapeHtml(floorLabel);
    }
    if (floorCountEl) {
      if (state.floors.length > 1) {
        floorCountEl.style.display = 'inline';
        floorCountEl.textContent = `${floorIdx + 1}/${state.floors.length}`;
      } else {
        floorCountEl.style.display = 'none';
      }
    }
  }
}
