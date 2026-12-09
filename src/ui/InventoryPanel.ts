import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { RACK_MAP } from '../data/racks';
import { eventBus } from '../game/EventBus';
import { consumeFood } from '../systems/HungerSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState, PlaceableCategory } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatWatts,
} from './utils';

type InvTab = 'racks' | 'cooling' | 'decorations' | 'machines' | 'food';

export class InventoryPanel {
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;
  private tab: InvTab = 'racks';

  public onRequestRoomView: (() => void) | null = null;

  public mount(parent: HTMLElement, state: GameState): void {
    this.container = parent;
    this.stateRef = state;
    this.render(state);
    parent.addEventListener('click', this.handleClick);
  }

  public unmount(): void {
    this.container?.removeEventListener('click', this.handleClick);
    this.container = null;
    this.stateRef = null;
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;

    const tabBtn = target.closest<HTMLButtonElement>('[data-inv-tab]');
    if (tabBtn) {
      this.tab = tabBtn.dataset.invTab as InvTab;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const placeBtn = target.closest<HTMLButtonElement>('[data-place-id]');
    if (placeBtn) {
      const instanceId = placeBtn.dataset.placeId!;
      const definitionId = placeBtn.dataset.defId!;
      const category = placeBtn.dataset.category as PlaceableCategory;
      eventBus.emit('sound:play', { key: 'click' });
      this.onRequestRoomView?.();
      eventBus.emit('placement:start', { instanceId, definitionId, category });
      return;
    }

    const eatBtn = target.closest<HTMLButtonElement>('[data-eat-id]');
    if (eatBtn) {
      const foodId = eatBtn.dataset.eatId!;
      const res = consumeFood(state, foodId);
      if (res.ok) {
        const def = FOOD_MAP[foodId];
        pushNotification(
          state,
          'Ate Food',
          `Consumed ${def?.name ?? 'food'} (+${def?.hungerRestore ?? 0} Hunger).`,
          'success',
        );
        eventBus.emit('state:changed', state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Cannot Eat', res.error ?? 'Failed.', 'danger');
      }
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const foodTotal = Object.values(state.inventory.foods).reduce((a, b) => a + b, 0);

    const tabs: { id: InvTab; label: string; count: number }[] = [
      { id: 'racks', label: 'Unplaced Racks', count: state.inventory.racks.length },
      { id: 'machines', label: 'Uninstalled Machines', count: state.inventory.machines.length },
      { id: 'cooling', label: 'Cooling Units', count: state.inventory.cooling.length },
      { id: 'decorations', label: 'Decorations', count: state.inventory.decorations.length },
      { id: 'food', label: 'Food Supplies', count: foodTotal },
    ];

    const tabsHtml = tabs
      .map(
        (t) =>
          `<button class="tab-btn ${this.tab === t.id ? 'active' : ''}" data-inv-tab="${t.id}">${t.label} (${t.count})</button>`,
      )
      .join('');

    this.container.innerHTML = `
      <div class="tab-row">${tabsHtml}</div>
      <div class="grid-cards">${this.renderTabContent(state)}</div>
    `;
  }

  private renderTabContent(state: GameState): string {
    switch (this.tab) {
      case 'racks':
        if (state.inventory.racks.length === 0) {
          return this.emptyCard('No Unplaced Racks', 'Buy racks in the Shop to place them in your room.');
        }
        return state.inventory.racks
          .map((item) => {
            const def = RACK_MAP[item.definitionId];
            if (!def) return '';
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-amber">${def.capacity} Slots • ${def.width}x${def.height}</span>
                  </div>
                </div>
                <p class="item-desc">${escapeHtml(def.description)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">Ready to place</span>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="rack">
                    Place in Room
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'cooling':
        if (state.inventory.cooling.length === 0) {
          return this.emptyCard('No Unplaced Cooling', 'Buy fans or AC units in the Shop to cool your rigs.');
        }
        return state.inventory.cooling
          .map((item) => {
            const def = COOLING_MAP[item.definitionId];
            if (!def) return '';
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-cyan">-${def.coolingPower}°C • ${formatWatts(def.powerWatts)}</span>
                  </div>
                </div>
                <p class="item-desc">${escapeHtml(def.description)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">Size: ${def.width}x${def.height}</span>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="cooling">
                    Place in Room
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'decorations':
        if (state.inventory.decorations.length === 0) {
          return this.emptyCard('No Unplaced Decorations', 'Buy desks, plants, or posters in the Shop.');
        }
        return state.inventory.decorations
          .map((item) => {
            const def = DECORATION_MAP[item.definitionId];
            if (!def) return '';
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-purple">Comfort +${def.comfortBonus}</span>
                  </div>
                </div>
                <p class="item-desc">${escapeHtml(def.description)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">Size: ${def.width}x${def.height}</span>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="decoration">
                    Place in Room
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'machines':
        if (state.inventory.machines.length === 0) {
          return this.emptyCard('No Uninstalled Machines', 'Click any placed rack in the Mining Room to install machines.');
        }
        return state.inventory.machines
          .map((m) => {
            const def = MACHINE_MAP[m.definitionId];
            if (!def) return '';
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-cyan">${formatHashrate(def.hashrate)} • ${formatWatts(def.powerWatts)}</span>
                  </div>
                </div>
                <p class="item-desc">Durability: ${Math.round(m.durability)}% • Target: ${m.targetCoin}</p>
                <div class="item-card-footer">
                  <span class="item-desc" style="color:var(--accent-amber);">Click a placed Rack in the Room to install</span>
                </div>
              </div>
            `;
          })
          .join('');

      case 'food': {
        const entries = Object.entries(state.inventory.foods).filter(([, qty]) => qty > 0);
        if (entries.length === 0) {
          return this.emptyCard('No Food Supplies', 'Buy snacks and meals in the Shop to keep your hunger up.');
        }
        return entries
          .map(([foodId, qty]) => {
            const def = FOOD_MAP[foodId];
            if (!def) return '';
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-green">Qty: ${qty}</span>
                  </div>
                </div>
                <div class="stat-pills">
                  <span class="stat-pill">🍖 +${def.hungerRestore} Hunger</span>
                  <span class="stat-pill">❤ +${def.healthRestore} Health</span>
                </div>
                <div class="item-card-footer">
                  <span class="item-desc">Instant consume</span>
                  <button class="btn btn-success btn-sm" data-eat-id="${def.id}">Eat 1</button>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  private emptyCard(title: string, desc: string): string {
    return `
      <div class="pixel-card item-card" style="grid-column:1 / -1; text-align:center; padding:24px;">
        <div class="item-title">${escapeHtml(title)}</div>
        <p class="item-desc">${escapeHtml(desc)}</p>
      </div>
    `;
  }
}
