import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { RACK_MAP } from '../data/racks';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import { consumeFood } from '../systems/HungerSystem';
import { pushNotification } from '../systems/NotificationSystem';
import type { GameState, PlaceableCategory } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { createSpriteImg, escapeHtml } from './utils';

const ITEMS_PER_PAGE = 4;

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
      let category = placeBtn.dataset.category as PlaceableCategory;
      const isYard =
        category === 'yard_power' ||
        category === 'yard_decor' ||
        (category === 'decoration' && Boolean(DECORATION_MAP[definitionId]?.outdoorOnly));
      if (isYard && category === 'decoration') category = 'yard_decor';
      state.viewMode = isYard ? 'yard' : 'interior';
      eventBus.emit('viewMode:changed', state.viewMode);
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
        const fName = def ? tItem('foods', def.id, 'name', def.name) : t('common.food');
        pushNotification(
          state,
          'Ate Food',
          `Consumed ${fName} (+${def?.hungerRestore ?? 0} Hunger).`,
          'success',
          {
            titleKey: 'survival.ateTitle',
            messageKey: 'survival.ateMsg',
            messageVars: { name: fName, restore: def?.hungerRestore ?? 0 },
          },
        );
        eventBus.emit('state:changed', state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Cannot Eat', res.error ?? 'Failed.', 'danger', {
          titleKey: 'notif.cannotEatTitle',
        });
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
      state.inventory.decorations.length +
      (state.inventory.workstations?.length ?? 0) +
      (state.inventory.wallDecor?.length ?? 0) +
      (state.inventory.yardPower?.length ?? 0);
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

    const lang = state.language ?? 'en';
    const hasPlaceables = placeableCount > 0;
    const pageIndicator =
      this.expanded && totalPages > 1
        ? `<span class="quick-inv-page-label">[${localizeDigits(`${this.currentPage + 1}/${totalPages}`, lang)}]</span>`
        : '';

    const trayHtml = this.expanded
      ? this.buildTrayHtml(stripItems, totalPages)
      : '';

    this.el.innerHTML = `
      <button class="quick-inv-tab ${hasPlaceables ? 'has-items' : ''} ${this.expanded ? 'expanded' : ''}" data-qinv-toggle="true" title="${escapeHtml(t('quickInv.toggleTitle'))}">
        <span class="led-dot ${hasPlaceables ? 'led-amber' : 'led-dim'}"></span>
        <span>${t('quickInv.strip', { count: totalCount })}</span>
        ${pageIndicator}
        <span class="quick-inv-arrow">${this.expanded ? '&#9656;' : '&#9666;'}</span>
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
      itemCat: string,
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
        const locName = tItem(itemCat, def.id, 'name', def.name);
        const locDesc = tItem(itemCat, def.id, 'desc', def.description);
        items.push({
          key: `${category}:${defId}`,
          kind: 'placeable',
          name: locName,
          meta: getMeta(defId),
          tooltip: `${locName} (x${group.count}) — ${locDesc}`,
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
      'racks',
      (id) => RACK_MAP[id],
      (id) => {
        const d = RACK_MAP[id]!;
        return `${d.capacity} ${t('common.slots')} • ${d.width}x${d.height}`;
      },
    );

    groupPlaceables(
      state.inventory.cooling,
      'cooling',
      'cooling',
      (id) => COOLING_MAP[id],
      (id) => {
        const d = COOLING_MAP[id]!;
        return `-${d.coolingPower}°C • ${d.width}x${d.height}`;
      },
    );

    groupPlaceables(
      state.inventory.workstations ?? [],
      'workstation',
      'workstations',
      (id) => WORKSTATION_MAP[id],
      (id) => {
        const d = WORKSTATION_MAP[id]!;
        return `${t(`employees.role_${d.compatibleRole}`)} • ${d.width}x${d.height}`;
      },
    );

    groupPlaceables(
      state.inventory.wallDecor ?? [],
      'wall_decor',
      'decorations',
      (id) => DECORATION_MAP[id],
      (id) => {
        const d = DECORATION_MAP[id]!;
        return `${t('common.wallMount')} • +${d.comfortBonus}`;
      },
    );

    groupPlaceables(
      state.inventory.yardPower ?? [],
      'yard_power',
      'power',
      (id) => POWER_EQUIPMENT_MAP[id],
      (id) => {
        const d = POWER_EQUIPMENT_MAP[id]!;
        return `${t('common.yard')} • ${t(`powerTypes.${d.type}`)}`;
      },
    );

    groupPlaceables(
      state.inventory.decorations,
      'decoration',
      'decorations',
      (id) => DECORATION_MAP[id],
      (id) => {
        const d = DECORATION_MAP[id]!;
        return `${t('common.comfort')} +${d.comfortBonus}`;
      },
    );

    for (const [foodId, qty] of foodEntries) {
      const def = FOOD_MAP[foodId];
      if (!def) continue;
      const fName = tItem('foods', def.id, 'name', def.name);
      const fDesc = tItem('foods', def.id, 'desc', def.description);
      items.push({
        key: `food:${foodId}`,
        kind: 'food',
        name: fName,
        meta: `+${def.hungerRestore} ${t('survival.hunger')}`,
        tooltip: `${fName} (x${qty}) — ${fDesc}`,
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
        name: machinesCount > 1 ? t('quickInv.uninstalledRigs') : t('quickInv.uninstalledRig'),
        meta: t('quickInv.clickRack'),
        tooltip: t('quickInv.clickRack'),
        count: machinesCount,
        spriteKey: machineDef?.spriteKey,
      });
    }

    return items;
  }

  private buildTrayHtml(items: StripItem[], totalPages: number): string {
    if (items.length === 0) {
      return `<div class="quick-inv-empty">${t('quickInv.empty')}</div>`;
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
      <button class="quick-inv-page-btn" data-qinv-page="prev" ${prevDisabled} title="${escapeHtml(t('quickInv.prevItems'))}" aria-label="${escapeHtml(t('quickInv.prevItems'))}">&#9650;</button>
      <div class="quick-inv-cards">${cardsHtml}</div>
      <button class="quick-inv-page-btn" data-qinv-page="next" ${nextDisabled} title="${escapeHtml(t('quickInv.nextItems'))}" aria-label="${escapeHtml(t('quickInv.nextItems'))}">&#9660;</button>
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
          title="${escapeHtml(item.name)}">
          ${t('quickInv.place')}
        </button>
      `;
    } else if (item.kind === 'food' && item.foodId) {
      actionBtn = `
        <button class="btn btn-success btn-xs"
          data-qinv-eat="${item.foodId}"
          data-item-key="${escapeHtml(item.key)}"
          title="${escapeHtml(item.name)}">
          ${t('quickInv.eat')}
        </button>
      `;
    } else if (item.kind === 'machine') {
      actionBtn = `
        <button class="btn btn-amber btn-xs"
          data-qinv-mining="true"
          data-item-key="${escapeHtml(item.key)}"
          title="${escapeHtml(t('quickInv.mining'))}">
          ${t('quickInv.mining')}
        </button>
      `;
    }

    const lang = this.stateRef?.language ?? 'en';
    const localizedCount = localizeDigits(`x${item.count}`, lang);

    return `
      <div class="quick-inv-card ${hintClass} ${selectedClass}" data-qinv-card="${escapeHtml(item.key)}" title="${escapeHtml(item.tooltip)}">
        <span class="quick-inv-count ltr-num">${localizedCount}</span>
        ${spriteHtml}
        <div class="quick-inv-info">
          <div class="quick-inv-name">${escapeHtml(item.name)}</div>
          <div class="quick-inv-meta">${escapeHtml(localizeDigits(item.meta, lang))}</div>
        </div>
        ${actionBtn}
      </div>
    `;
  }
}
