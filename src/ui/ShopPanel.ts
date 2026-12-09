import { COOLING_ITEMS } from '../data/cooling';
import { DECORATIONS } from '../data/decorations';
import { ELECTRICITY_CONTRACTS, ROOM_UPGRADES } from '../data/floors';
import { FOODS } from '../data/foods';
import { MACHINES } from '../data/machines';
import { RACKS } from '../data/racks';
import { eventBus } from '../game/EventBus';
import { upgradeContract } from '../systems/ElectricitySystem';
import {
  buyCooling,
  buyDecoration,
  buyFood,
  buyMachine,
  buyRack,
} from '../systems/InventorySystem';
import { pushNotification } from '../systems/NotificationSystem';
import { buyRoomUpgrade } from '../systems/PropertySystem';
import type { GameState, ShopCategory } from '../types/game';
import {
  createSpriteImg,
  escapeHtml,
  formatHashrate,
  formatUsd,
  formatWatts,
  showConfirmDialog,
} from './utils';

const CATEGORIES: { id: ShopCategory; label: string }[] = [
  { id: 'machines', label: 'Mining Machines' },
  { id: 'racks', label: 'Mining Racks' },
  { id: 'cooling', label: 'Cooling Equipment' },
  { id: 'electricity', label: 'Electricity Upgrades' },
  { id: 'room_upgrades', label: 'Room Upgrades' },
  { id: 'decorations', label: 'Decorations' },
  { id: 'food', label: 'Food & Supplies' },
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

    const executePurchase = () => {
      let res: { ok: boolean; error?: string } = { ok: false, error: 'Unknown item' };

      switch (cat) {
        case 'machines':
          res = buyMachine(state, id);
          break;
        case 'racks':
          res = buyRack(state, id);
          break;
        case 'cooling':
          res = buyCooling(state, id);
          break;
        case 'decorations':
          res = buyDecoration(state, id);
          break;
        case 'food':
          res = buyFood(state, id, qty);
          break;
        case 'room_upgrades':
          res = buyRoomUpgrade(state, state.activeFloorId, id);
          break;
        case 'electricity':
          res = upgradeContract(state, id);
          break;
      }

      if (res.ok) {
        if (cat !== 'room_upgrades' && cat !== 'electricity') {
          pushNotification(
            state,
            'Purchase Complete',
            `Bought ${qty > 1 ? `${qty}x ` : ''}${name} for ${formatUsd(price)}.`,
            'success',
          );
        }
        eventBus.emit('state:changed', state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
        pushNotification(state, 'Purchase Failed', res.error ?? 'Cannot buy item.', 'danger');
      }
    };

    if (price >= 500) {
      showConfirmDialog({
        title: 'Confirm Purchase',
        message: `Purchase ${name} for ${formatUsd(price)}?`,
        confirmLabel: `Buy (${formatUsd(price)})`,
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
        `<button class="tab-btn ${this.category === c.id ? 'active' : ''}" data-shop-cat="${c.id}">${c.label}</button>`,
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

    switch (this.category) {
      case 'machines':
        return MACHINES.map((m) => {
          const canAfford = state.cash >= m.price;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(m.spriteKey, m.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(m.name)}</div>
                  <span class="badge badge-cyan">Tier ${m.tier} • ${m.category} • ${m.targetCoin}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(m.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">⚡ ${formatHashrate(m.hashrate)}</span>
                <span class="stat-pill">🔌 ${formatWatts(m.powerWatts)}</span>
                <span class="stat-pill">🔥 +${m.heatOutput} Heat (${m.tempLimit}°C)</span>
                <span class="stat-pill">⚙ ${(m.efficiency * 100).toFixed(0)}% Eff</span>
                <span class="stat-pill">🧬 ${m.supportedAlgorithms.join(', ')}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${formatUsd(m.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="machines" data-buy-id="${m.id}"
                  data-buy-price="${m.price}" data-buy-name="${escapeHtml(m.name)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${canAfford ? 'Buy Machine' : 'Need Cash'}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'racks':
        return RACKS.map((r) => {
          const canAfford = state.cash >= r.price;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(r.spriteKey, r.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(r.name)}</div>
                  <span class="badge badge-amber">${r.capacity} Slots</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(r.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">📦 Capacity: ${r.capacity} rigs</span>
                <span class="stat-pill">📐 Size: ${r.width}x${r.height}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${formatUsd(r.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="racks" data-buy-id="${r.id}"
                  data-buy-price="${r.price}" data-buy-name="${escapeHtml(r.name)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${canAfford ? 'Buy Rack' : 'Need Cash'}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'cooling':
        return COOLING_ITEMS.map((c) => {
          const canAfford = state.cash >= c.price;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(c.spriteKey, c.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(c.name)}</div>
                  <span class="badge badge-cyan">Cooling Unit</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(c.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">❄ -${c.coolingPower}°C Power</span>
                <span class="stat-pill">🔌 ${formatWatts(c.powerWatts)}</span>
                <span class="stat-pill">📐 ${c.width}x${c.height}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${formatUsd(c.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="cooling" data-buy-id="${c.id}"
                  data-buy-price="${c.price}" data-buy-name="${escapeHtml(c.name)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${canAfford ? 'Buy Cooling' : 'Need Cash'}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'electricity':
        return ELECTRICITY_CONTRACTS.map((contract) => {
          const isCurrent = state.electricity.contractId === contract.id;
          const canAfford = state.cash >= contract.price;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg('tile_electrical_panel', contract.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(contract.name)}</div>
                  ${isCurrent ? '<span class="badge badge-green">Active Plan</span>' : `<span class="badge badge-amber">${(contract.capacityWatts / 1000).toFixed(0)} kW</span>`}
                </div>
              </div>
              <p class="item-desc">${escapeHtml(contract.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">⚡ Max: ${formatWatts(contract.capacityWatts)}</span>
                <span class="stat-pill">🧾 Fixed: ${formatUsd(contract.monthlyFixedFee, 0)}/mo</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${contract.price === 0 ? 'Starter' : formatUsd(contract.price, 0)}</span>
                <button class="btn ${isCurrent ? '' : 'btn-amber'} btn-sm"
                  data-buy-cat="electricity" data-buy-id="${contract.id}"
                  data-buy-price="${contract.price}" data-buy-name="${escapeHtml(contract.name)}"
                  ${isCurrent || !canAfford ? 'disabled' : ''}>
                  ${isCurrent ? 'Current Plan' : canAfford ? 'Upgrade Plan' : 'Need Cash'}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'room_upgrades':
        return ROOM_UPGRADES.map((u) => {
          const installed = activeFloor ? activeFloor.upgrades.includes(u.id) : false;
          const canAfford = state.cash >= u.price;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg('tile_wall_top', u.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(u.name)}</div>
                  ${installed ? '<span class="badge badge-green">Installed</span>' : `<span class="badge badge-purple">${u.effectType}</span>`}
                </div>
              </div>
              <p class="item-desc">${escapeHtml(u.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">🏢 Floor: ${escapeHtml(activeFloor?.name ?? 'Active')}</span>
                <span class="stat-pill">✨ +${Math.round(u.effectValue * 100)}% Effect</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${formatUsd(u.price, 0)}</span>
                <button class="btn ${installed ? '' : 'btn-primary'} btn-sm"
                  data-buy-cat="room_upgrades" data-buy-id="${u.id}"
                  data-buy-price="${u.price}" data-buy-name="${escapeHtml(u.name)}"
                  ${installed || !canAfford ? 'disabled' : ''}>
                  ${installed ? 'Installed' : canAfford ? 'Install' : 'Need Cash'}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'decorations':
        return DECORATIONS.map((d) => {
          const canAfford = state.cash >= d.price;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(d.spriteKey, d.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(d.name)}</div>
                  <span class="badge badge-purple">Comfort +${d.comfortBonus}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(d.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">📐 ${d.width}x${d.height}</span>
                <span class="stat-pill">🛋 Comfort +${d.comfortBonus}</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${formatUsd(d.price, 0)}</span>
                <button class="btn btn-primary btn-sm"
                  data-buy-cat="decorations" data-buy-id="${d.id}"
                  data-buy-price="${d.price}" data-buy-name="${escapeHtml(d.name)}"
                  ${canAfford ? '' : 'disabled'}>
                  ${canAfford ? 'Buy Decor' : 'Need Cash'}
                </button>
              </div>
            </div>
          `;
        }).join('');

      case 'food':
        return FOODS.map((f) => {
          const canBuy1 = state.cash >= f.price;
          const canBuy5 = state.cash >= f.price * 5;
          const owned = state.inventory.foods[f.id] ?? 0;
          return `
            <div class="pixel-card item-card">
              <div class="item-card-top">
                <div class="sprite-frame">${createSpriteImg(f.spriteKey, f.name)}</div>
                <div>
                  <div class="item-title">${escapeHtml(f.name)}</div>
                  <span class="badge badge-green">Owned: ${owned}</span>
                </div>
              </div>
              <p class="item-desc">${escapeHtml(f.description)}</p>
              <div class="stat-pills">
                <span class="stat-pill">🍖 +${f.hungerRestore} Hunger</span>
                <span class="stat-pill">❤ +${f.healthRestore} Health</span>
              </div>
              <div class="item-card-footer">
                <span class="price-tag">${formatUsd(f.price, 0)}</span>
                <div style="display:flex; gap:6px;">
                  <button class="btn btn-success btn-sm"
                    data-buy-cat="food" data-buy-id="${f.id}" data-buy-qty="1"
                    data-buy-price="${f.price}" data-buy-name="${escapeHtml(f.name)}"
                    ${canBuy1 ? '' : 'disabled'}>
                    Buy 1
                  </button>
                  <button class="btn btn-primary btn-sm"
                    data-buy-cat="food" data-buy-id="${f.id}" data-buy-qty="5"
                    data-buy-price="${f.price * 5}" data-buy-name="5x ${escapeHtml(f.name)}"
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
