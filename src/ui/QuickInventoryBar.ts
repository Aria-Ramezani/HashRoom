import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { RACK_MAP } from '../data/racks';
import { eventBus } from '../game/EventBus';
import { consumeFood } from '../systems/HungerSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState, PlaceableCategory } from '../types/game';
import { createSpriteImg, escapeHtml } from './utils';

const ITEMS_PER_PAGE = 5;

interface StripItem {
  key: string;
  kind: 'placeable' | 'food' | 'machine';
  name: string;
  meta: string;
  tooltip: string;
  count: number;
  spriteKey?: string;
  instanceId?: string;
  definitionId?: string;
  category?: PlaceableCategory;
  foodId?: string;
}

export class QuickInventoryBar {
  private el: HTMLElement;
  private stateRef: GameState | null = null;
  private expanded = false;
  private userToggled = false;
  private lastPlaceableCount = 0;
  private currentPage = 0;
  private selectedKey: string | null = null;

  public onOpenMining: (() => void) | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'quick-inv-wrap';
    this.el.addEventListener('click', this.handleClick);
  }

  public getElement(): HTMLElement {
    return this.el;
  }

  private handleClick = (e: Event): void => {
    const state = this.stateRef;
    if (!state) return;
    const target = e.target as HTMLElement;

    const toggleBtn = target.closest<HTMLButtonElement>('[data-qinv-toggle]');
    if (toggleBtn) {
      this.expanded = !this.expanded;
      this.userToggled = true;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state, true);
      return;
    }

    const pageBtn = target.closest<HTMLButtonElement>('[data-qinv-page]');
    if (pageBtn) {
      const dir = pageBtn.dataset.qinvPage;
      this.currentPage += dir === 'next' ? 1 : -1;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state, true);
      return;
    }

    const placeBtn = target.closest<HTMLButtonElement>('[data-qinv-place]');
    if (placeBtn) {
      const instanceId = placeBtn.dataset.qinvPlace!;
      const definitionId = placeBtn.dataset.defId!;
      const category = placeBtn.dataset.category as PlaceableCategory;
      this.selectedKey = placeBtn.dataset.itemKey ?? null;
      eventBus.emit('sound:play', { key: 'click' });
      eventBus.emit('placement:start', { instanceId, definitionId, category });
      this.render(state, true);
      return;
    }

    const eatBtn = target.closest<HTMLButtonElement>('[data-qinv-eat]');
    if (eatBtn) {
      const foodId = eatBtn.dataset.qinvEat!;
      this.selectedKey = eatBtn.dataset.itemKey ?? null;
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
      return;
    }

    const miningBtn = target.closest<HTMLButtonElement>('[data-qinv-mining]');
    if (miningBtn) {
      this.selectedKey = miningBtn.dataset.itemKey ?? null;
      eventBus.emit('sound:play', { key: 'click' });
      this.onOpenMining?.();
      return;
    }

    const card = target.closest<HTMLElement>('[data-qinv-card]');
    if (card) {
      this.selectedKey = card.dataset.qinvCard ?? null;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state, true);
    }
  };

  public render(state: GameState, visible: boolean): void {
    this.stateRef = state;
    this.el.style.display = visible ? 'flex' : 'none';
    if (!visible) return;

    const placeableCount =
      state.inventory.racks.length +
      state.inventory.cooling.length +
      state.inventory.decorations.length;
    const foodEntries = Object.entries(state.inventory.foods).filter(
      ([, qty]) => qty > 0,
    );
    const foodTotal = foodEntries.reduce((sum, [, qty]) => sum + qty, 0);
    const machinesCount = state.inventory.machines.length;
    const totalCount = placeableCount + foodTotal + machinesCount;

    // Auto-expand when new placeable items arrive unless user explicitly collapsed
    if (placeableCount > this.lastPlaceableCount && placeableCount > 0) {
      this.expanded = true;
      this.userToggled = false;
    } else if (!this.userToggled && placeableCount > 0) {
      this.expanded = true;
    } else if (totalCount === 0) {
      this.expanded = false;
      this.userToggled = false;
      this.selectedKey = null;
      this.currentPage = 0;
    }
    this.lastPlaceableCount = placeableCount;

    const stripItems = this.collectStripItems(state, foodEntries, machinesCount);
    const totalPages = Math.max(1, Math.ceil(stripItems.length / ITEMS_PER_PAGE));
    this.currentPage = Math.max(0, Math.min(this.currentPage, totalPages - 1));

    const hasPlaceables = placeableCount > 0;
    const pageIndicator =
      this.expanded && totalPages > 1
        ? `<span class="quick-inv-page-label">[${this.currentPage + 1}/${totalPages}]</span>`
        : '';

    const trayHtml = this.expanded
      ? this.buildTrayHtml(stripItems, totalPages)
      : '';

    this.el.innerHTML = `
      <button class="quick-inv-tab ${hasPlaceables ? 'has-items' : ''} ${this.expanded ? 'expanded' : ''}" data-qinv-toggle="true" title="Toggle Inventory &amp; Item Selection Strip">
        <span class="led-dot ${hasPlaceables ? 'led-amber' : 'led-dim'}"></span>
        <span>Inventory Strip (${totalCount})</span>
        ${pageIndicator}
        <span class="quick-inv-arrow">${this.expanded ? '&#9662;' : '&#9652;'}</span>
      </button>
      ${
        this.expanded
          ? `<div class="quick-inv-tray pixel-hardware">${trayHtml}</div>`
          : ''
      }
    `;
  }

  private collectStripItems(
    state: GameState,
    foodEntries: [string, number][],
    machinesCount: number,
  ): StripItem[] {
    const items: StripItem[] = [];

    const groupPlaceables = <T extends { instanceId: string; definitionId: string }>(
      list: T[],
      category: PlaceableCategory,
      getDef: (id: string) =>
        | { id: string; name: string; spriteKey: string; description: string }
        | undefined,
      getMeta: (id: string) => string,
    ): void => {
      const grouped = new Map<string, { first: T; count: number }>();
      for (const entry of list) {
        const existing = grouped.get(entry.definitionId);
        if (existing) {
          existing.count += 1;
        } else {
          grouped.set(entry.definitionId, { first: entry, count: 1 });
        }
      }
      for (const [defId, group] of grouped) {
        const def = getDef(defId);
        if (!def) continue;
        items.push({
          key: `${category}:${defId}`,
          kind: 'placeable',
          name: def.name,
          meta: getMeta(defId),
          tooltip: `${def.name} (x${group.count}) — ${def.description}`,
          count: group.count,
          spriteKey: def.spriteKey,
          instanceId: group.first.instanceId,
          definitionId: def.id,
          category,
        });
      }
    };

    groupPlaceables(
      state.inventory.racks,
      'rack',
      (id) => RACK_MAP[id],
      (id) => {
        const d = RACK_MAP[id]!;
        return `${d.capacity} Slots • ${d.width}x${d.height}`;
      },
    );

    groupPlaceables(
      state.inventory.cooling,
      'cooling',
      (id) => COOLING_MAP[id],
      (id) => {
        const d = COOLING_MAP[id]!;
        return `-${d.coolingPower}°C • ${d.width}x${d.height}`;
      },
    );

    groupPlaceables(
      state.inventory.decorations,
      'decoration',
      (id) => DECORATION_MAP[id],
      (id) => {
        const d = DECORATION_MAP[id]!;
        return `Comfort +${d.comfortBonus}`;
      },
    );

    for (const [foodId, qty] of foodEntries) {
      const def = FOOD_MAP[foodId];
      if (!def) continue;
      items.push({
        key: `food:${foodId}`,
        kind: 'food',
        name: def.name,
        meta: `+${def.hungerRestore} Hunger`,
        tooltip: `${def.name} (x${qty}) — ${def.description}`,
        count: qty,
        spriteKey: def.spriteKey,
        foodId,
      });
    }

    if (machinesCount > 0) {
      const firstMachine = state.inventory.machines[0];
      const machineDef = firstMachine ? MACHINE_MAP[firstMachine.definitionId] : undefined;
      items.push({
        key: 'machines:uninstalled',
        kind: 'machine',
        name: `Uninstalled Rig${machinesCount > 1 ? 's' : ''}`,
        meta: 'Click Rack to install',
        tooltip: `${machinesCount} uninstalled ASIC rig(s) — Open Mining Management or click a Rack in the room to install.`,
        count: machinesCount,
        spriteKey: machineDef?.spriteKey,
      });
    }

    return items;
  }

  private buildTrayHtml(items: StripItem[], totalPages: number): string {
    if (items.length === 0) {
      return `<div class="quick-inv-empty">Inventory strip is empty. Buy racks, cooling, or food in the Shop.</div>`;
    }

    const start = this.currentPage * ITEMS_PER_PAGE;
    const pageItems = items.slice(start, start + ITEMS_PER_PAGE);
    const showPagination = items.length > ITEMS_PER_PAGE;

    const cardsHtml = pageItems.map((item) => this.renderCard(item)).join('');

    if (!showPagination) {
      return `<div class="quick-inv-cards">${cardsHtml}</div>`;
    }

    const prevDisabled = this.currentPage <= 0 ? 'disabled' : '';
    const nextDisabled = this.currentPage >= totalPages - 1 ? 'disabled' : '';

    return `
      <button class="quick-inv-page-btn" data-qinv-page="prev" ${prevDisabled} title="Previous Items" aria-label="Previous Items">&lt;</button>
      <div class="quick-inv-cards">${cardsHtml}</div>
      <button class="quick-inv-page-btn" data-qinv-page="next" ${nextDisabled} title="Next Items" aria-label="Next Items">&gt;</button>
    `;
  }

  private renderCard(item: StripItem): string {
    const isSelected = this.selectedKey === item.key;
    const hintClass = item.kind === 'machine' ? 'quick-inv-card-hint' : '';
    const selectedClass = isSelected ? 'selected' : '';
    const spriteHtml = item.spriteKey
      ? `<div class="quick-inv-sprite">${createSpriteImg(item.spriteKey, item.name)}</div>`
      : '';

    let actionBtn = '';
    if (item.kind === 'placeable' && item.instanceId && item.definitionId && item.category) {
      actionBtn = `
        <button class="btn btn-primary btn-xs"
          data-qinv-place="${item.instanceId}"
          data-def-id="${item.definitionId}"
          data-category="${item.category}"
          data-item-key="${escapeHtml(item.key)}"
          title="Place ${escapeHtml(item.name)} in room">
          Place
        </button>
      `;
    } else if (item.kind === 'food' && item.foodId) {
      actionBtn = `
        <button class="btn btn-success btn-xs"
          data-qinv-eat="${item.foodId}"
          data-item-key="${escapeHtml(item.key)}"
          title="Eat ${escapeHtml(item.name)}">
          Eat
        </button>
      `;
    } else if (item.kind === 'machine') {
      actionBtn = `
        <button class="btn btn-amber btn-xs"
          data-qinv-mining="true"
          data-item-key="${escapeHtml(item.key)}"
          title="Open Mining Management">
          Mining
        </button>
      `;
    }

    return `
      <div class="quick-inv-card ${hintClass} ${selectedClass}" data-qinv-card="${escapeHtml(item.key)}" title="${escapeHtml(item.tooltip)}">
        <span class="quick-inv-count">x${item.count}</span>
        ${spriteHtml}
        <div class="quick-inv-info">
          <div class="quick-inv-name">${escapeHtml(item.name)}</div>
          <div class="quick-inv-meta">${escapeHtml(item.meta)}</div>
        </div>
        ${actionBtn}
      </div>
    `;
  }
}
