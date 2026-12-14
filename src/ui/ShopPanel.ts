import { COOLING_ITEMS } from '../data/cooling';
import { DECORATIONS } from '../data/decorations';
import { ROOM_UPGRADES } from '../data/floors';
import { FOODS } from '../data/foods';
import { MACHINES } from '../data/machines';
import { POWER_EQUIPMENT } from '../data/powerEquipment';
import { PROPERTY_MAP } from '../data/properties';
import { RACKS } from '../data/racks';
import { FLOOR_STYLES, WALLPAPER_STYLES } from '../data/styles';
import { WORKSTATIONS } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { t, tItem } from '../i18n';
import {
  buyAndApplyFloorStyle,
  buyAndApplyWallpaper,
  buyCooling,
  buyDecoration,
  buyFood,
  buyMachine,
  buyRack,
  buyWorkstation,
} from '../systems/InventorySystem';
import { pushNotification } from '../systems/NotificationSystem';
import { buyRoomUpgrade, getActiveProperty } from '../systems/PropertySystem';
import { buyPowerEquipment } from '../systems/YardSystem';
import type { GameState, ShopCategory } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatNumber,
  formatUsd,
  formatWatts,
  showConfirmDialog,
} from './utils';

const CATEGORIES: { id: ShopCategory; labelKey: string }[] = [
  { id: 'machines', labelKey: 'shop.machines' },
  { id: 'racks', labelKey: 'shop.racks' },
  { id: 'workstations', labelKey: 'shop.workstations' },
  { id: 'power_gen', labelKey: 'shop.power_gen' },
  { id: 'cooling', labelKey: 'shop.cooling' },
  { id: 'room_upgrades', labelKey: 'shop.room_upgrades' },
  { id: 'decorations', labelKey: 'shop.decorations' },
  { id: 'styles', labelKey: 'shop.styles' },
  { id: 'food', labelKey: 'shop.food' },
];

export class ShopPanel {
  private category: ShopCategory = 'machines';
  private container: HTMLElement | null = null;
  private stateRef: GameState | null = null;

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

    const tabBtn = target.closest<HTMLButtonElement>('[data-shop-cat]');
    if (tabBtn) {
      this.category = tabBtn.dataset.shopCat as ShopCategory;
      eventBus.emit('sound:play', { key: 'click' });
      this.render(state);
      return;
    }

    const buyBtn = target.closest<HTMLButtonElement>('[data-buy-id]');
    if (!buyBtn || buyBtn.disabled) return;

    const cat = buyBtn.dataset.buyCat as ShopCategory;
    const id = buyBtn.dataset.buyId!;
    const price = Number(buyBtn.dataset.buyPrice ?? '0');
    const name = buyBtn.dataset.buyName ?? 'Item';
    const qty = Number(buyBtn.dataset.buyQty ?? '1');
    const styleKind = buyBtn.dataset.styleKind;

    const executePurchase = () => {
      let res: { ok: boolean; error?: string } = { ok: false, error: 'Unknown item' };

      switch (cat) {
        case 'machines':
          res = buyMachine(state, id);
          break;
        case 'racks':
          res = buyRack(state, id);
          break;
        case 'workstations':
          res = buyWorkstation(state, id);
          break;
        case 'power_gen':
          res = buyPowerEquipment(state, id);
          break;
        case 'cooling':
          res = buyCooling(state, id);
          break;
        case 'decorations':
          res = buyDecoration(state, id);
          break;
        case 'styles':
          res =
            styleKind === 'wallpaper'
              ? buyAndApplyWallpaper(state, state.activeFloorId, id)
              : buyAndApplyFloorStyle(state, state.activeFloorId, id);
          break;
        case 'food':
          res = buyFood(state, id, qty);
          break;
        case 'room_upgrades':
          res = buyRoomUpgrade(state, state.activeFloorId, id);
          break;
      }

      if (res.ok) {
        if (cat !== 'room_upgrades') {
          pushNotification(
            state,
            t('shop.confirmBuyTitle'),
            `${qty > 1 ? `${qty}x ` : ''}${name} (${formatUsd(price)})`,
            'success',
          );
        }
        eventBus.emit('state:changed', state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(
          state,
          t('notif.purchaseFailedTitle'),
          res.error ?? t('inventory.actionFailed'),
          'danger',
          { titleKey: 'notif.purchaseFailedTitle' },
        );
      }
    };

    if (price >= 500) {
      showConfirmDialog({
        title: t('shop.confirmBuyTitle'),
        message: t('shop.confirmBuyMsg', { name, price: formatUsd(price) }),
        confirmLabel: `${t('common.buy')} (${formatUsd(price)})`,
        onConfirm: executePurchase,
      });
    } else {
      executePurchase();
    }
  };

  public render(state: GameState): void {
    this.stateRef = state;
    if (!this.container) return;

    const tabsHtml = CATEGORIES.map(
      (c) =>
        `<button class="tab-btn ${this.category === c.id ? 'active' : ''}" data-shop-cat="${c.id}">${t(c.labelKey)}</button>`,
    ).join('');

    const cardsHtml = this.renderCategoryCards(state);

    this.container.innerHTML = `
      <div class="tab-row">${tabsHtml}</div>
      <div class="grid-cards">${cardsHtml}</div>
    `;
  }

  private renderCategoryCards(state: GameState): string {
    const activeFloor =
      state.floors.find((f) => f.instanceId === state.activeFloorId) ?? state.floors[0];
    const activeProp = getActiveProperty(state);
    const activeTier = activeProp ? (PROPERTY_MAP[activeProp.definitionId]?.tier ?? 1) : 1;

    switch (this.category) {
      case 'machines':
        return MACHINES.filter((m) => !m.rewardOnly).map((m) => {
          const canAfford = state.cash >= m.price;
          const mName = tItem('machines', m.id, 'name', m.name);
          const mDesc = tItem('machines', m.id, 'desc', m.description);
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(m.spriteKey, mName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(mName)}</div>
                  <span class="badge badge-cyan">${escapeHtml(t('property.tierLabel', { tier: m.tier }))} • ${escapeHtml(m.category)} • ${m.targetCoin}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(mDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill ltr-num">⚡ ${formatHashrate(m.hashrate)}</span>
                <span class="stat-pill ltr-num">🔌 ${formatWatts(m.powerWatts)}</span>
                <span class="stat-pill ltr-num">🔥 +${formatNumber(m.heatOutput, 0)} (${formatNumber(m.tempLimit, 0)}°C)</span>
                <span class="stat-pill ltr-num">⚙ ${formatNumber(m.efficiency * 100, 0)}%</span>
                <span class="stat-pill ltr-num">🧬 ${m.supportedAlgorithms.join(', ')}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(m.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="machines" data-buy-id="${m.id}"
                  data-buy-price="${m.price}" data-buy-name="${escapeHtml(mName)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${escapeHtml(canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'racks':
        return RACKS.map((r) => {
          const canAfford = state.cash >= r.price;
          const rName = tItem('racks', r.id, 'name', r.name);
          const rDesc = tItem('racks', r.id, 'desc', r.description);
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(r.spriteKey, rName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(rName)}</div>
                  <span class="badge badge-amber"><span class="ltr-num">${formatNumber(r.capacity, 0)}</span> ${escapeHtml(t('common.slots'))}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(rDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill">📦 <span class="ltr-num">${formatNumber(r.capacity, 0)}</span> ${escapeHtml(t('shop.rigsUnit'))}</span>
                <span class="stat-pill ltr-num">📐 ${r.width}x${r.height}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(r.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="racks" data-buy-id="${r.id}"
                  data-buy-price="${r.price}" data-buy-name="${escapeHtml(rName)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${escapeHtml(canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'workstations':
        return WORKSTATIONS.map((ws) => {
          const canAfford = state.cash >= ws.price;
          const wName = tItem('workstations', ws.id, 'name', ws.name);
          const wDesc = tItem('workstations', ws.id, 'desc', ws.description);
          const badgeCol =
            ws.compatibleRole === 'trader'
              ? 'badge-amber'
              : ws.compatibleRole === 'technician'
                ? 'badge-green'
                : 'badge-cyan';
          const roleLabel = t(`employees.role_${ws.compatibleRole}`);
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(ws.spriteKey, wName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(wName)}</div>
                  <span class="badge ${badgeCol}">${escapeHtml(roleLabel)} • ${escapeHtml(t('shop.onePerDesk'))}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(wDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill ltr-num">📐 ${ws.width}x${ws.height}</span>
                <span class="stat-pill ltr-num">⚡ ${formatNumber(ws.efficiencyBonus * 100, 0)}%</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(ws.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="workstations" data-buy-id="${ws.id}"
                  data-buy-price="${ws.price}" data-buy-name="${escapeHtml(wName)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${escapeHtml(canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'power_gen':
        return POWER_EQUIPMENT.map((p) => {
          const tierOk = !p.requiredPropertyTier || activeTier >= p.requiredPropertyTier;
          const canAfford = state.cash >= p.price;
          const isBat = p.type === 'battery';
          const pName = tItem('power', p.id, 'name', p.name);
          const pDesc = tItem('power', p.id, 'desc', p.description);
          const pTypeLabel = t(`powerTypes.${p.type}`);
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(p.spriteKey, pName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(pName)}</div>
                  <span class="badge ${isBat ? 'badge-cyan' : 'badge-green'}">${escapeHtml(pTypeLabel)}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(pDesc)}</p>
              <div class="stat-pills">
                ${
                  isBat
                    ? `<span class="stat-pill ltr-num">🔋 ${formatNumber(p.storageKwh ?? 0, 0)} kWh</span><span class="stat-pill ltr-num">⚡ ${formatWatts(p.maxDischargeWatts ?? 0)}</span>`
                    : `<span class="stat-pill ltr-num">⚡ ${formatWatts(p.outputWatts)}</span>`
                }
                ${p.fuelCostPerHour ? `<span class="stat-pill">⛽ <span class="ltr-num">${formatUsd(p.fuelCostPerHour)}</span>${escapeHtml(t('common.perHour'))}</span>` : ''}
                <span class="stat-pill ltr-num">📐 ${p.width}x${p.height}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(p.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="power_gen" data-buy-id="${p.id}"
                  data-buy-price="${p.price}" data-buy-name="${escapeHtml(pName)}"
                  ${tierOk && canAfford ? '' : 'disabled'}>
                  ${escapeHtml(
                    !tierOk
                      ? t('common.propertyReq', { tier: p.requiredPropertyTier ?? 1 })
                      : canAfford
                        ? t('common.buy')
                        : t('common.needCash'),
                  )}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'cooling':
        return COOLING_ITEMS.map((c) => {
          const canAfford = state.cash >= c.price;
          const cName = tItem('cooling', c.id, 'name', c.name);
          const cDesc = tItem('cooling', c.id, 'desc', c.description);
          const mountLabel = c.mountType === 'wall' ? t('shop.wallBadge') : t('shop.floorBadge');
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(c.spriteKey, cName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(cName)}</div>
                  <span class="badge badge-cyan">${escapeHtml(mountLabel)}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(cDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill ltr-num">❄ -${formatNumber(c.coolingPower, 0)}°C</span>
                <span class="stat-pill ltr-num">🔌 ${formatWatts(c.powerWatts)}</span>
                <span class="stat-pill ltr-num">📐 ${c.width}x${c.height}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(c.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="cooling" data-buy-id="${c.id}"
                  data-buy-price="${c.price}" data-buy-name="${escapeHtml(cName)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${escapeHtml(canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'room_upgrades':
        return ROOM_UPGRADES.map((u) => {
          const installed = activeFloor ? activeFloor.upgrades.includes(u.id) : false;
          const canAfford = state.cash >= u.price;
          const uName = tItem('roomUpgrades', u.id, 'name', u.name);
          const uDesc = tItem('roomUpgrades', u.id, 'desc', u.description);
          const effLabel = t(`property.upgradeEffects.${u.effectType}`);
          const activeFloorName = activeFloor
            ? tItem('floors', activeFloor.definitionId, 'name', activeFloor.name)
            : t('property.activeFloorFallback');
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg('tile_wall_top', uName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(uName)}</div>
                  ${installed ? `<span class="badge badge-green">${escapeHtml(t('common.installed'))}</span>` : `<span class="badge badge-purple">${escapeHtml(effLabel)}</span>`}
                </div>
              </div>
              <p class="item-desc">${escapeHtml(uDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill">🏢 ${escapeHtml(activeFloorName)}</span>
                <span class="stat-pill ltr-num">✨ +${formatNumber(Math.round(u.effectValue * 100), 0)}%</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(u.price, 0)}</span>
                <button class="btn ${installed ? '' : 'btn-primary'} btn-sm"
                  data-buy-cat="room_upgrades" data-buy-id="${u.id}"
                  data-buy-price="${u.price}" data-buy-name="${escapeHtml(uName)}"
                  ${installed || !canAfford ? 'disabled' : ''}>
                  ${escapeHtml(installed ? t('common.installed') : canAfford ? t('common.install') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'decorations':
        return DECORATIONS.map((d) => {
          const canAfford = state.cash >= d.price;
          const dName = tItem('decorations', d.id, 'name', d.name);
          const dDesc = tItem('decorations', d.id, 'desc', d.description);
          const tag = d.wallMounted
            ? t('common.wallMount')
            : d.outdoorOnly
              ? t('common.yard')
              : `${t('common.comfort')} +${formatNumber(d.comfortBonus, 0)}`;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(d.spriteKey, dName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(dName)}</div>
                  <span class="badge badge-purple">${escapeHtml(tag)}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(dDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill ltr-num">📐 ${d.width}x${d.height}</span>
                <span class="stat-pill ltr-num">🛋 +${formatNumber(d.comfortBonus, 0)}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(d.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="decorations" data-buy-id="${d.id}"
                  data-buy-price="${d.price}" data-buy-name="${escapeHtml(dName)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${escapeHtml(canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'styles': {
        const floorCards = FLOOR_STYLES.map((fs) => {
          const owned = state.ownedFloorStyles.includes(fs.id);
          const applied = activeFloor?.floorStyleId === fs.id;
          const canAfford = owned || state.cash >= fs.price;
          const fsName = tItem('floorStyles', fs.id, 'name', fs.name);
          const fsDesc = tItem('floorStyles', fs.id, 'desc', fs.description);
          return `
            <div class="pixel-card item-card">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <span class="item-title">${escapeHtml(fsName)}</span>
                <span class="badge ${applied ? 'badge-green' : owned ? 'badge-cyan' : 'badge-amber'}">
                  ${escapeHtml(applied ? t('common.active') : owned ? t('common.owned') : t('shop.floorBadge'))}
                </span>
              </div>
              <p class="item-desc">${escapeHtml(fsDesc)}</p>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${owned ? escapeHtml(t('common.owned')) : formatUsd(fs.price, 0)}</span>
                <button class="btn btn-sm ${applied ? '' : 'btn-primary'}"
                  data-buy-cat="styles" data-style-kind="floor" data-buy-id="${fs.id}"
                  data-buy-price="${owned ? 0 : fs.price}" data-buy-name="${escapeHtml(fsName)}"
                  ${applied || !canAfford ? 'disabled' : ''}>
                  ${escapeHtml(applied ? t('common.active') : owned ? t('common.applyFree') : canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

        const wallCards = WALLPAPER_STYLES.map((wp) => {
          const owned = state.ownedWallpapers.includes(wp.id);
          const applied = activeFloor?.wallpaperStyleId === wp.id;
          const canAfford = owned || state.cash >= wp.price;
          const wpName = tItem('wallpapers', wp.id, 'name', wp.name);
          const wpDesc = tItem('wallpapers', wp.id, 'desc', wp.description);
          return `
            <div class="pixel-card item-card">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <span class="item-title">${escapeHtml(wpName)}</span>
                <span class="badge ${applied ? 'badge-green' : owned ? 'badge-cyan' : 'badge-purple'}">
                  ${escapeHtml(applied ? t('common.active') : owned ? t('common.owned') : t('shop.wallBadge'))}
                </span>
              </div>
              <p class="item-desc">${escapeHtml(wpDesc)}</p>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${owned ? escapeHtml(t('common.owned')) : formatUsd(wp.price, 0)}</span>
                <button class="btn btn-sm ${applied ? '' : 'btn-primary'}"
                  data-buy-cat="styles" data-style-kind="wallpaper" data-buy-id="${wp.id}"
                  data-buy-price="${owned ? 0 : wp.price}" data-buy-name="${escapeHtml(wpName)}"
                  ${applied || !canAfford ? 'disabled' : ''}>
                  ${escapeHtml(applied ? t('common.active') : owned ? t('common.applyFree') : canAfford ? t('common.buy') : t('common.needCash'))}
                </button>
              </div>
            </div>
          `;
        }).join('');

        return floorCards + wallCards;
      }

      case 'food':
        return FOODS.map((f) => {
          const canBuy1 = state.cash >= f.price;
          const canBuy5 = state.cash >= f.price * 5;
          const owned = state.inventory.foods[f.id] ?? 0;
          const fName = tItem('foods', f.id, 'name', f.name);
          const fDesc = tItem('foods', f.id, 'desc', f.description);
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(f.spriteKey, fName)}</div>
                <div>
                  <div class="item-title">${escapeHtml(fName)}</div>
                  <span class="badge badge-green">${escapeHtml(t('common.owned'))}: <span class="ltr-num">${formatNumber(owned, 0)}</span></span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(fDesc)}</p>
              <div class="stat-pills">
                <span class="stat-pill ltr-num">🍖 +${formatNumber(f.hungerRestore, 0)}</span>
                <span class="stat-pill ltr-num">❤ +${formatNumber(f.healthRestore, 0)}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag ltr-num">${formatUsd(f.price, 0)}</span>
                <div class="card-btn-row">
                  <button class="btn btn-success btn-sm"
                    data-buy-cat="food" data-buy-id="${f.id}" data-buy-qty="1"
                    data-buy-price="${f.price}" data-buy-name="${escapeHtml(fName)}"
                    ${canBuy1 ? '' : 'disabled'}>
                    +1
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-buy-cat="food" data-buy-id="${f.id}" data-buy-qty="5"
                    data-buy-price="${f.price * 5}" data-buy-name="5x ${escapeHtml(fName)}"
                    ${canBuy5 ? '' : 'disabled'}>
                    x5
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('');
    }
  }
}
