import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { FOOD_MAP } from '../data/foods';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { RACK_MAP } from '../data/racks';
import { FLOOR_STYLES, WALLPAPER_STYLES } from '../data/styles';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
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
        pushNotification(state, t('inventory.styleErrorTitle'), res.error ?? t('inventory.actionFailed'), 'danger', {
          titleKey: 'inventory.styleErrorTitle',
        });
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
      const name = sellInvBtn.dataset.sellName ?? t('inventory.assetFallback');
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
            pushNotification(state, t('inventory.saleFailedTitle'), res.error ?? t('inventory.actionFailed'), 'danger', {
              titleKey: 'inventory.saleFailedTitle',
            });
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
      const name = sellPlacedBtn.dataset.sellName ?? t('inventory.assetFallback');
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
            pushNotification(state, t('inventory.saleFailedTitle'), res.error ?? t('inventory.actionFailed'), 'danger', {
              titleKey: 'inventory.saleFailedTitle',
            });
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
        const foodName = def ? tItem('foods', def.id, 'name', def.name) : t('common.food');
        pushNotification(
          state,
          t('survival.ateTitle'),
          t('survival.ateMsg', { name: foodName, restore: def?.hungerRestore ?? 0 }),
          'success',
          {
            titleKey: 'survival.ateTitle',
            messageKey: 'survival.ateMsg',
            messageVars: {
              name: def ? `@item:foods:${def.id}` : '@t:common.food',
              restore: def?.hungerRestore ?? 0,
            },
          },
        );
        eventBus.emit('state:changed', state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, t('notif.cannotEatTitle'), res.error ?? t('inventory.actionFailed'), 'danger', {
          titleKey: 'notif.cannotEatTitle',
        });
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
      { id: 'racks', label: t('inventory.tabs.racks'), count: state.inventory.racks.length },
      { id: 'machines', label: t('inventory.tabs.machines'), count: state.inventory.machines.length },
      { id: 'workstations', label: t('inventory.tabs.workstations'), count: state.inventory.workstations.length },
      { id: 'cooling', label: t('inventory.tabs.cooling'), count: state.inventory.cooling.length },
      { id: 'decorations', label: t('inventory.tabs.decorations'), count: state.inventory.decorations.length },
      { id: 'wallDecor', label: t('inventory.tabs.wallDecor'), count: state.inventory.wallDecor.length },
      { id: 'yardPower', label: t('inventory.tabs.yardPower'), count: state.inventory.yardPower.length },
      { id: 'styles', label: t('inventory.tabs.styles') },
      { id: 'sellPlaced', label: t('inventory.tabs.sellPlaced'), count: placedCount },
      { id: 'food', label: t('inventory.tabs.food'), count: foodTotal },
    ];

    const tabsHtml = tabs
      .map(
        (tb) =>
          `<button class="tab-btn ${this.tab === tb.id ? 'active' : ''}" data-inv-tab="${tb.id}">${escapeHtml(tb.label)}${tb.count !== undefined ? ` <span class="ltr-num">(${formatNumber(tb.count, 0)})</span>` : ''}</button>`,
      )
      .join('');

    this.container.innerHTML = `
      <div class="tab-row inv-tab-row">${tabsHtml}</div>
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
        <span class="stat-pill">🏷 ${escapeHtml(t('inventory.meta.orig'))} <span class="ltr-num">${formatUsd(quote.originalPrice, 0)}</span></span>
        <span class="stat-pill">🛠 <span class="ltr-num">${formatNumber(Math.round(quote.conditionPct), 0)}%</span> ${escapeHtml(t('inventory.meta.cond'))}</span>
        <span class="stat-pill">⏱ <span class="ltr-num">${formatNumber(quote.operatingHours, 1)}h</span></span>
        <span class="stat-pill">📉 <span class="ltr-num">-${formatNumber(Math.round(quote.depreciationRate * 100), 0)}%</span></span>
        <span class="stat-pill" style="color:var(--accent-green);">💵 <span class="ltr-num">${formatUsd(quote.salePrice)}</span></span>
      </div>
    `;
  }

  private renderTabContent(state: GameState): string {
    switch (this.tab) {
      case 'racks':
        if (state.inventory.racks.length === 0) {
          return this.emptyCard(t('inventory.empty.racksTitle'), t('inventory.empty.racksDesc'));
        }
        return state.inventory.racks
          .map((item) => {
            const def = RACK_MAP[item.definitionId];
            if (!def) return '';
            const name = tItem('racks', def.id, 'name', def.name);
            const quote = quotePlacedObjectResale(state, { ...item, category: 'rack' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-amber"><span class="ltr-num">${formatNumber(def.capacity, 0)}</span> ${escapeHtml(t('common.slots'))} • <span class="ltr-num">${def.width}x${def.height}</span></span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <div class="card-btn-row">
                    <button class="btn btn-danger btn-sm"
                      data-sell-inv="${item.instanceId}" data-sell-bucket="racks"
                      data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                      ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                    </button>
                    <button class="btn btn-primary btn-sm"
                      data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="rack">
                      ${escapeHtml(t('inventory.place'))}
                    </button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');

      case 'workstations':
        if (state.inventory.workstations.length === 0) {
          return this.emptyCard(t('inventory.empty.workstationsTitle'), t('inventory.empty.workstationsDesc'));
        }
        return state.inventory.workstations
          .map((item) => {
            const def = WORKSTATION_MAP[item.definitionId];
            if (!def) return '';
            const name = tItem('workstations', def.id, 'name', def.name);
            const roleLabel = t(`employees.role_${def.compatibleRole}`);
            const quote = quotePlacedObjectResale(state, { ...item, category: 'workstation' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-cyan">${escapeHtml(roleLabel)} • <span class="ltr-num">${def.width}x${def.height}</span></span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <div class="card-btn-row">
                    <button class="btn btn-danger btn-sm"
                      data-sell-inv="${item.instanceId}" data-sell-bucket="workstations"
                      data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                      ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                    </button>
                    <button class="btn btn-primary btn-sm"
                      data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="workstation">
                      ${escapeHtml(t('inventory.place'))}
                    </button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');

      case 'cooling':
        if (state.inventory.cooling.length === 0) {
          return this.emptyCard(t('inventory.empty.coolingTitle'), t('inventory.empty.coolingDesc'));
        }
        return state.inventory.cooling
          .map((item) => {
            const def = COOLING_MAP[item.definitionId];
            if (!def) return '';
            const name = tItem('cooling', def.id, 'name', def.name);
            const quote = quotePlacedObjectResale(state, { ...item, category: 'cooling' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-cyan ltr-num">-${formatNumber(def.coolingPower, 0)}°C • ${formatWatts(def.powerWatts)}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <div class="card-btn-row">
                    <button class="btn btn-danger btn-sm"
                      data-sell-inv="${item.instanceId}" data-sell-bucket="cooling"
                      data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                      ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                    </button>
                    <button class="btn btn-primary btn-sm"
                      data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="cooling">
                      ${escapeHtml(def.mountType === 'wall' ? t('inventory.mountWall') : t('inventory.place'))}
                    </button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');

      case 'decorations':
        if (state.inventory.decorations.length === 0) {
          return this.emptyCard(t('inventory.empty.decorTitle'), t('inventory.empty.decorDesc'));
        }
        return state.inventory.decorations
          .map((item) => {
            const def = DECORATION_MAP[item.definitionId];
            if (!def) return '';
            const name = tItem('decorations', def.id, 'name', def.name);
            const quote = quotePlacedObjectResale(state, { ...item, category: 'decoration' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-purple">${def.outdoorOnly ? escapeHtml(t('common.yard')) : `${escapeHtml(t('common.comfort'))} +${formatNumber(def.comfortBonus, 0)}`}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <div class="card-btn-row">
                    <button class="btn btn-danger btn-sm"
                      data-sell-inv="${item.instanceId}" data-sell-bucket="decorations"
                      data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                      ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                    </button>
                    <button class="btn btn-primary btn-sm"
                      data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="decoration">
                      ${escapeHtml(def.outdoorOnly ? t('inventory.placeYard') : t('inventory.place'))}
                    </button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');

      case 'wallDecor':
        if (state.inventory.wallDecor.length === 0) {
          return this.emptyCard(t('inventory.empty.wallDecorTitle'), t('inventory.empty.wallDecorDesc'));
        }
        return state.inventory.wallDecor
          .map((item) => {
            const def = DECORATION_MAP[item.definitionId];
            if (!def) return '';
            const name = tItem('decorations', def.id, 'name', def.name);
            const quote = quotePlacedObjectResale(state, { ...item, category: 'wall_decor' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-purple">${escapeHtml(t('common.wallMount'))} • <span class="ltr-num">+${formatNumber(def.comfortBonus, 0)}</span></span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <div class="card-btn-row">
                    <button class="btn btn-danger btn-sm"
                      data-sell-inv="${item.instanceId}" data-sell-bucket="wallDecor"
                      data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                      ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                    </button>
                    <button class="btn btn-primary btn-sm"
                      data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="wall_decor">
                      ${escapeHtml(t('inventory.mountWall'))}
                    </button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');

      case 'yardPower':
        if (state.inventory.yardPower.length === 0) {
          return this.emptyCard(t('inventory.empty.yardPowerTitle'), t('inventory.empty.yardPowerDesc'));
        }
        return state.inventory.yardPower
          .map((item) => {
            const def = POWER_EQUIPMENT_MAP[item.definitionId];
            if (!def) return '';
            const name = tItem('power', def.id, 'name', def.name);
            const typeLabel = t(`powerTypes.${def.type}`);
            const quote = quotePlacedObjectResale(state, { ...item, category: 'yard_power' });
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-green">${escapeHtml(typeLabel)} • <span class="ltr-num">${def.width}x${def.height}</span></span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <div class="card-btn-row">
                    <button class="btn btn-danger btn-sm"
                      data-sell-inv="${item.instanceId}" data-sell-bucket="yardPower"
                      data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                      ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                    </button>
                    <button class="btn btn-primary btn-sm"
                      data-place-id="${item.instanceId}" data-def-id="${def.id}" data-category="yard_power">
                      ${escapeHtml(t('inventory.placeYard'))}
                    </button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('');

      case 'machines':
        if (state.inventory.machines.length === 0) {
          return this.emptyCard(t('inventory.empty.machinesTitle'), t('inventory.empty.machinesDesc'));
        }
        return state.inventory.machines
          .map((m) => {
            const def = MACHINE_MAP[m.definitionId];
            if (!def) return '';
            const name = tItem('machines', def.id, 'name', def.name);
            const quote = quoteMachineResale(state, m.instanceId)!;
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-cyan ltr-num">${formatHashrate(def.hashrate)} • ${formatWatts(def.powerWatts)}</span>
                  </div>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <span class="item-desc" style="color:var(--accent-amber);">${escapeHtml(t('inventory.clickRackHint'))}</span>
                  <button class="btn btn-danger btn-sm"
                    data-sell-inv="${m.instanceId}" data-sell-bucket="machine"
                    data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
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
            const name = tItem('floorStyles', fs.id, 'name', fs.name);
            const desc = tItem('floorStyles', fs.id, 'desc', fs.description);
            return `
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <span class="item-title">${escapeHtml(name)}</span>
                  <span class="badge ${active ? 'badge-green' : 'badge-cyan'}">${escapeHtml(active ? t('common.active') : t('inventory.floorOwned'))}</span>
                </div>
                <p class="item-desc">${escapeHtml(desc)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">${escapeHtml(t('inventory.unlockedFree'))}</span>
                  <button class="btn btn-sm btn-primary" data-apply-style="${fs.id}" data-style-kind="floor" ${active ? 'disabled' : ''}>
                    ${escapeHtml(active ? t('common.active') : t('inventory.apply'))}
                  </button>
                </div>
              </div>
            `;
          }),
          ...ownedWalls.map((wp) => {
            const active = activeFloor?.wallpaperStyleId === wp.id;
            const name = tItem('wallpapers', wp.id, 'name', wp.name);
            const desc = tItem('wallpapers', wp.id, 'desc', wp.description);
            return `
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <span class="item-title">${escapeHtml(name)}</span>
                  <span class="badge ${active ? 'badge-green' : 'badge-purple'}">${escapeHtml(active ? t('common.active') : t('inventory.wallOwned'))}</span>
                </div>
                <p class="item-desc">${escapeHtml(desc)}</p>
                <div class="item-card-footer">
                  <span class="item-desc">${escapeHtml(t('inventory.unlockedFree'))}</span>
                  <button class="btn btn-sm btn-primary" data-apply-style="${wp.id}" data-style-kind="wallpaper" ${active ? 'disabled' : ''}>
                    ${escapeHtml(active ? t('common.active') : t('inventory.apply'))}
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
            const rawFallback =
              RACK_MAP[obj.definitionId]?.name ??
              COOLING_MAP[obj.definitionId]?.name ??
              DECORATION_MAP[obj.definitionId]?.name ??
              WORKSTATION_MAP[obj.definitionId]?.name ??
              obj.definitionId;
            const name = tItem('all', obj.definitionId, 'name', rawFallback);
            const floorName = tItem('floors', activeFloor.definitionId, 'name', activeFloor.name);
            const quote = quotePlacedObjectResale(state, obj);
            cards.push(`
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <span class="item-title">${escapeHtml(name)}</span>
                  <span class="badge badge-cyan">${escapeHtml(floorName)}</span>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <span class="item-desc">${escapeHtml(t('inventory.gridPos', { x: obj.gridX, y: obj.gridY }))}</span>
                  <button class="btn btn-danger btn-sm"
                    data-sell-placed="${obj.instanceId}" data-sell-scope="floor" data-floor-id="${activeFloor.instanceId}"
                    data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                  </button>
                </div>
              </div>
            `);
          }
        }

        if (activeProp) {
          for (const yObj of activeProp.yard.objects) {
            const rawFallback =
              POWER_EQUIPMENT_MAP[yObj.definitionId]?.name ??
              DECORATION_MAP[yObj.definitionId]?.name ??
              yObj.definitionId;
            const name = tItem('all', yObj.definitionId, 'name', rawFallback);
            const quote = quotePlacedObjectResale(state, yObj);
            cards.push(`
              <div class="pixel-card item-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <span class="item-title">${escapeHtml(name)}</span>
                  <span class="badge badge-green">${escapeHtml(t('inventory.outdoorYardBadge'))}</span>
                </div>
                ${this.renderSellMeta(quote)}
                <div class="item-card-footer">
                  <span class="item-desc">${escapeHtml(t('inventory.yardPos', { x: yObj.gridX, y: yObj.gridY }))}</span>
                  <button class="btn btn-danger btn-sm"
                    data-sell-placed="${yObj.instanceId}" data-sell-scope="yard"
                    data-sell-name="${escapeHtml(name)}" data-sell-price="${quote.salePrice}" data-sell-disc="${Math.round(quote.depreciationRate * 100)}">
                    ${escapeHtml(t('common.sell'))} (<span class="ltr-num">${formatUsd(quote.salePrice)}</span>)
                  </button>
                </div>
              </div>
            `);
          }
        }

        if (cards.length === 0) {
          return this.emptyCard(t('inventory.empty.sellPlacedTitle'), t('inventory.empty.sellPlacedDesc'));
        }
        return cards.join('');
      }

      case 'food': {
        const entries = Object.entries(state.inventory.foods).filter(([, qty]) => qty > 0);
        if (entries.length === 0) {
          return this.emptyCard(t('inventory.empty.foodTitle'), t('inventory.empty.foodDesc'));
        }
        return entries
          .map(([foodId, qty]) => {
            const def = FOOD_MAP[foodId];
            if (!def) return '';
            const name = tItem('foods', def.id, 'name', def.name);
            return `
              <div class="pixel-card item-card">
                <div class="item-card-top">
                  <div class="sprite-frame">${createSpriteImg(def.spriteKey, name)}</div>
                  <div>
                    <div class="item-title">${escapeHtml(name)}</div>
                    <span class="badge badge-green">${escapeHtml(t('inventory.qtyLabel', { qty }))}</span>
                  </div>
                </div>
                <div class="stat-pills">
                  <span class="stat-pill ltr-num">🍖 +${formatNumber(def.hungerRestore, 0)}</span>
                  <span class="stat-pill ltr-num">❤ +${formatNumber(def.healthRestore, 0)}</span>
                </div>
                <div class="item-card-footer">
                  <span class="item-desc">${escapeHtml(t('inventory.instantConsume'))}</span>
                  <button class="btn btn-success btn-sm" data-eat-id="${def.id}">${escapeHtml(t('inventory.eatOne'))}</button>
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
