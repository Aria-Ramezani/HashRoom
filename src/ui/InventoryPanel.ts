import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { RACK_MAP } from '../data/racks';
import { FLOOR_STYLES, WALLPAPER_STYLES } from '../data/styles';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { t } from '../i18n';
import { consumeFood } from '../systems/HungerSystem';
import { buyAndApplyFloorStyle, buyAndApplyWallpaper } from '../systems/InventorySystem';
import { pushNotification } from '../systems/NotificationSystem';
import {
  quoteMachineResale,
  quotePlacedObjectResale,
  sellInventoryItem,
  sellMachine,
  sellPlacedObject,
  sellYardObject,
} from '../systems/SellingSystem';
import { getActiveProperty } from '../systems/YardSystem';
import type { GameState, PlaceableCategory } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatNumber,
  formatUsd,
  formatWatts,
  showConfirmDialog,
} from './utils';

type InvTab =
  | 'racks'
  | 'machines'
  | 'workstations'
  | 'cooling'
  | 'decorations'
  | 'wallDecor'
  | 'yardPower'
  | 'styles'
  | 'sellPlaced'
  | 'food';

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
      const isYard =
        category === 'yard_power' ||
        category === 'yard_decor' ||
        (category === 'decoration' && Boolean(DECORATION_MAP[definitionId]?.outdoorOnly));
      state.viewMode = isYard ? 'yard' : 'interior';
      eventBus.emit('viewMode:changed', state.viewMode);
      eventBus.emit('sound:play', { key: 'click' });
      this.onRequestRoomView?.();
      eventBus.emit('placement:start', {
        instanceId,
        definitionId,
        category: isYard && category === 'decoration' ? 'yard_decor' : category,
      });
      return;
    }

    const styleBtn = target.closest<HTMLButtonElement>('[data-apply-style]');
    if (styleBtn) {
      const kind = styleBtn.dataset.styleKind!;
      const styleId = styleBtn.dataset.applyStyle!;
      const res =
        kind === 'wallpaper'
          ? buyAndApplyWallpaper(state, state.activeFloorId, styleId)
          : buyAndApplyFloorStyle(state, state.activeFloorId, styleId);
      if (!res.ok) {
        pushNotification(state, 'Style Error', res.error ?? 'Failed.', 'danger');
      }
      eventBus.emit('state:changed', state);
      return;
    }

    const sellInvBtn = target.closest<HTMLButtonElement>('[data-sell-inv]');
    if (sellInvBtn) {
      const bucket = sellInvBtn.dataset.sellBucket as
        | 'racks'
        | 'cooling'
        | 'decorations'
        | 'workstations'
        | 'wallDecor'
        | 'yardPower'
        | 'machine';
      const id = sellInvBtn.dataset.sellInv!;
      const name = sellInvBtn.dataset.sellName ?? 'Asset';
      const price = Number(sellInvBtn.dataset.sellPrice ?? '0');
      const discount = Number(sellInvBtn.dataset.sellDisc ?? '20');
      showConfirmDialog({
        title: t('selling.confirmSellTitle'),
        message: t('selling.confirmSellMsg', {
          name,
          price: formatUsd(price),
          discount,
        }),
        confirmLabel: `${t('common.sell')} (${formatUsd(price)})`,
        danger: true,
        onConfirm: () => {
          const res =
            bucket === 'machine' ? sellMachine(state, id) : sellInventoryItem(state, bucket, id);
          if (!res.ok) {
            pushNotification(state, 'Sale Failed', res.error ?? 'Could not sell.', 'danger');
          }
          eventBus.emit('state:changed', state);
        },
      });
      return;
    }

    const sellPlacedBtn = target.closest<HTMLButtonElement>('[data-sell-placed]');
    if (sellPlacedBtn) {
      const id = sellPlacedBtn.dataset.sellPlaced!;
      const scope = sellPlacedBtn.dataset.sellScope!;
      const floorId = sellPlacedBtn.dataset.floorId ?? state.activeFloorId;
      const name = sellPlacedBtn.dataset.sellName ?? 'Object';
      const price = Number(sellPlacedBtn.dataset.sellPrice ?? '0');
      const discount = Number(sellPlacedBtn.dataset.sellDisc ?? '20');
      showConfirmDialog({
        title: t('selling.confirmSellTitle'),
        message: t('selling.confirmSellMsg', {
          name,
          price: formatUsd(price),
          discount,
        }),
        confirmLabel: `${t('common.sell')} (${formatUsd(price)})`,
        danger: true,
        onConfirm: () => {
          const res =
            scope === 'yard'
              ? sellYardObject(state, id)
              : sellPlacedObject(state, floorId, id);
          if (!res.ok) {
            pushNotification(state, 'Sale Failed', res.error ?? 'Could not sell.', 'danger');
          }
          eventBus.emit('state:changed', state);
        },
      });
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
    const activeProp = getActiveProperty(state);
    const activeFloor = state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
    const placedCount = (activeFloor?.objects.length ?? 0) + (activeProp?.yard.objects.length ?? 0);

    const tabs: { id: InvTab; label: string; count?: number }[] = [
      { id: 'racks', label: 'Racks', count: state.inventory.racks.length },
      { id: 'machines', label: 'Machines', count: state.inventory.machines.length },
      { id: 'workstations', label: 'Workstations', count: state.inventory.workstations.length },
      { id: 'cooling', label: 'Cooling', count: state.inventory.cooling.length },
      { id: 'decorations', label: 'Decor', count: state.inventory.decorations.length },
      { id: 'wallDecor', label: 'Wall Items', count: state.inventory.wallDecor.length },
      { id: 'yardPower', label: 'Yard Power', count: state.inventory.yardPower.length },
      { id: 'styles', label: 'Floors & Walls' },
      { id: 'sellPlaced', label: 'Sell Placed', count: placedCount },
      { id: 'food', label: 'Food', count: foodTotal },
    ];

    const tabsHtml = tabs
      .map(
        (tb) =>
          `<button class="tab-btn ${this.tab === tb.id ? 'active' : ''}" data-inv-tab="${tb.id}">${tb.label}${tb.count !== undefined ? ` (${tb.count})` : ''}</button>`,
      )
      .join('');

    this.container.innerHTML = `
      <div class="tab-row">${tabsHtml}</div>
      <div class="grid-cards">${this.renderTabContent(state)}</div>
    `;
  }

  private renderSellMeta(quote: {
    originalPrice: number;
    conditionPct: number;
    operatingHours: number;
    repairsCount: number;
    depreciationRate: number;
    salePrice: number;
  }): string {
    return `
      <div class="stat-pills">
        <span class="stat-pill">🏷 Orig: ${formatUsd(quote.originalPrice, 0)}</span>
        <span class="stat-pill">🛠 ${Math.round(quote.conditionPct)}% Cond</span>
        <span class="stat-pill">⏱ ${formatNumber(quote.operatingHours, 1)}h</span>
        <span class="stat-pill">📉 -${Math.round(quote.depreciationRate * 100)}%</span>
        <span class="stat-pill" style="color:var(--accent-green);">💵 ${formatUsd(quote.salePrice)}</span>
      </div>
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
            const quote = quotePlacedObjectResale(state, { ...item, category: 'rack' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-amber">${def.capacity} Slots • ${def.width}x${def.height}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${item.instanceId}" data-sell-bucket="racks"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="rack">
                    Place
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'workstations':
        if (state.inventory.workstations.length === 0) {
          return this.emptyCard('No Unplaced Workstations', 'Buy Office Desks, Technician Workbenches, or Trader Desks in the Shop.');
        }
        return state.inventory.workstations
          .map((item) => {
            const def = WORKSTATION_MAP[item.definitionId];
            if (!def) return '';
            const quote = quotePlacedObjectResale(state, { ...item, category: 'workstation' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-cyan">${def.compatibleRole} • ${def.width}x${def.height}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${item.instanceId}" data-sell-bucket="workstations"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="workstation">
                    Place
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
            const quote = quotePlacedObjectResale(state, { ...item, category: 'cooling' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-cyan">-${def.coolingPower}°C • ${formatWatts(def.powerWatts)}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${item.instanceId}" data-sell-bucket="cooling"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="cooling">
                    ${def.mountType === 'wall' ? 'Mount on Wall' : 'Place'}
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'decorations':
        if (state.inventory.decorations.length === 0) {
          return this.emptyCard('No Unplaced Decorations', 'Buy desks, plants, or yard decor in the Shop.');
        }
        return state.inventory.decorations
          .map((item) => {
            const def = DECORATION_MAP[item.definitionId];
            if (!def) return '';
            const quote = quotePlacedObjectResale(state, { ...item, category: 'decoration' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-purple">${def.outdoorOnly ? 'Yard' : `Comfort +${def.comfortBonus}`}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${item.instanceId}" data-sell-bucket="decorations"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="decoration">
                    ${def.outdoorOnly ? 'Place in Yard' : 'Place'}
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'wallDecor':
        if (state.inventory.wallDecor.length === 0) {
          return this.emptyCard('No Wall Decorations', 'Buy posters, clocks, shelves, or wall lamps in the Shop.');
        }
        return state.inventory.wallDecor
          .map((item) => {
            const def = DECORATION_MAP[item.definitionId];
            if (!def) return '';
            const quote = quotePlacedObjectResale(state, { ...item, category: 'wall_decor' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-purple">Wall Mount • +${def.comfortBonus}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${item.instanceId}" data-sell-bucket="wallDecor"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="wall_decor">
                    Mount on Wall
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'yardPower':
        if (state.inventory.yardPower.length === 0) {
          return this.emptyCard('No Yard Power Equipment', 'Buy Solar Panels, Wind Turbines, Generators, or Batteries in the Shop.');
        }
        return state.inventory.yardPower
          .map((item) => {
            const def = POWER_EQUIPMENT_MAP[item.definitionId];
            if (!def) return '';
            const quote = quotePlacedObjectResale(state, { ...item, category: 'yard_power' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-green">${def.type.toUpperCase()} • ${def.width}x${def.height}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${item.instanceId}" data-sell-bucket="yardPower"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="yard_power">
                    Place in Yard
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
            const quote = quoteMachineResale(state, m.instanceId)!;
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, def.name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(def.name)}</div>
                    <span class="badge badge-cyan">${formatHashrate(def.hashrate)} • ${formatWatts(def.powerWatts)}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <span class="item-desc" style="color:var(--accent-amber);">Click a Rack in Room to install</span>
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${m.instanceId}" data-sell-bucket="machine"
                    data-sell-name="${escapeHtml(def.name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                </div>
              </div>
            `;
          })
          .join('');

      case 'styles': {
        const activeFloor = state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
        const ownedFloors = FLOOR_STYLES.filter((s) => state.ownedFloorStyles.includes(s.id));
        const ownedWalls = WALLPAPER_STYLES.filter((w) => state.ownedWallpapers.includes(w.id));

        return [
          ...ownedFloors.map((fs) => {
            const active = activeFloor?.floorStyleId === fs.id;
            return `
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span class="item-title">${escapeHtml(fs.name)}</span>
                  <span class="badge ${active ? 'badge-green' : 'badge-cyan'}">${active ? t('common.active') : 'Owned Floor'}</span>
                </div>
                <p class="item-desc">${escapeHtml(fs.description)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">Unlocked (Free)</span>
                  <button class="btn btn-sm btn-primary" data-apply-style="${fs.id}" data-style-kind="floor" ${active ? 'disabled' : ''}>
                    ${active ? t('common.active') : 'Apply'}
                  </button>
                </div>
              </div>
            `;
          }),
          ...ownedWalls.map((wp) => {
            const active = activeFloor?.wallpaperStyleId === wp.id;
            return `
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span class="item-title">${escapeHtml(wp.name)}</span>
                  <span class="badge ${active ? 'badge-green' : 'badge-purple'}">${active ? t('common.active') : 'Owned Wall'}</span>
                </div>
                <p class="item-desc">${escapeHtml(wp.description)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">Unlocked (Free)</span>
                  <button class="btn btn-sm btn-primary" data-apply-style="${wp.id}" data-style-kind="wallpaper" ${active ? 'disabled' : ''}>
                    ${active ? t('common.active') : 'Apply'}
                  </button>
                </div>
              </div>
            `;
          }),
        ].join('');
      }

      case 'sellPlaced': {
        const activeFloor = state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
        const activeProp = getActiveProperty(state);
        const cards: string[] = [];

        if (activeFloor) {
          for (const obj of activeFloor.objects) {
            const name =
              RACK_MAP[obj.definitionId]?.name ??
              COOLING_MAP[obj.definitionId]?.name ??
              DECORATION_MAP[obj.definitionId]?.name ??
              WORKSTATION_MAP[obj.definitionId]?.name ??
              obj.definitionId;
            const quote = quotePlacedObjectResale(state, obj);
            cards.push(`
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span class="item-title">${escapeHtml(name)}</span>
                  <span class="badge badge-cyan">${escapeHtml(activeFloor.name)}</span>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <span class="item-desc">Grid (${obj.gridX}, ${obj.gridY})</span>
                  <button class="btn btn-danger btn-sm"
                    data-sell-placed="${obj.instanceId}" data-sell-scope="floor" data-floor-id="${activeFloor.instanceId}"
                    data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                </div>
              </div>
            `);
          }
        }

        if (activeProp) {
          for (const yObj of activeProp.yard.objects) {
            const name =
              POWER_EQUIPMENT_MAP[yObj.definitionId]?.name ??
              DECORATION_MAP[yObj.definitionId]?.name ??
              yObj.definitionId;
            const quote = quotePlacedObjectResale(state, yObj);
            cards.push(`
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span class="item-title">${escapeHtml(name)}</span>
                  <span class="badge badge-green">Outdoor Yard</span>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <span class="item-desc">Yard (${yObj.gridX}, ${yObj.gridY})</span>
                  <button class="btn btn-danger btn-sm"
                    data-sell-placed="${yObj.instanceId}" data-sell-scope="yard"
                    data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${t('common.sell')} (${formatUsd(quote.salePrice)})
                  </button>
                </div>
              </div>
            `);
          }
        }

        if (cards.length === 0) {
          return this.emptyCard('No Placed Assets', 'Place equipment in your room or yard to sell them here.');
        }
        return cards.join('');
      }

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
                  <span class="stat-pill">🍖 +${def.hungerRestore}</span>
                  <span class="stat-pill">❤ +${def.healthRestore}</span>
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
