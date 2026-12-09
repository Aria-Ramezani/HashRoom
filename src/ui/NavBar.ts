import type { GameState, NavSection } from '../types/game';

interface NavItem {
  id: NavSection;
  label: string;
  tooltip: string;
  iconSvg: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'room',
    label: 'Room',
    tooltip: 'Room View — Inspect & place hardware in your mining room',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M2 7L8 2l6 5v7h-4V9H6v5H2V7z"/></svg>',
  },
  {
    id: 'shop',
    label: 'Shop',
    tooltip: 'Shop — Buy ASICs, racks, cooling, power upgrades & food',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M2 3h12l-1 5H3L2 3zm1 6h10v5H3V9zm2 1v3h2v-3H5z"/></svg>',
  },
  {
    id: 'mining',
    label: 'Mining',
    tooltip: 'Mining Management — Monitor rigs, hashrate, heat & repairs',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2h12v4H2V2zm0 5h12v4H2V7zm0 5h12v2H2v-2zm2-9v2h2V3H4zm0 5v2h2V8H4z"/></svg>',
  },
  {
    id: 'market',
    label: 'Market',
    tooltip: 'Crypto Market — Track coin prices & sell mined crypto',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M2 13V3h2v8h10v2H2zm3-3l3-3 2 2 4-5v3h1V3h-4v1h2l-3 3-2-2-4 4 1 1z"/></svg>',
  },
  {
    id: 'casino',
    label: 'Casino',
    tooltip: 'Casino — Play Blackjack & European Roulette with fictional chips',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1L3 7l5 8 5-8-5-6zm0 2.6L10.6 7 8 11.4 5.4 7 8 3.6z"/></svg>',
  },
  {
    id: 'electricity',
    label: 'Power',
    tooltip: 'Power & Billing — Manage grid capacity & pay utility bills',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M9 1L3 9h4l-1 6 7-8H9l0-6z"/></svg>',
  },
  {
    id: 'inventory',
    label: 'Equip',
    tooltip: 'Build & Equip — Place racks, cooling units & decorations',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M2 4l6-3 6 3v8l-6 3-6-3V4zm6 1L4 3.5 8 2l4 1.5L8 5zm-5 1v5.2l4.5 2.2V8.2L3 6zm10 0L8.5 8.2v5.2l4.5-2.2V6z"/></svg>',
  },
  {
    id: 'property',
    label: 'Floors',
    tooltip: 'Floors & Upgrades — Expand property & room infrastructure',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M2 14V2h7v4h5v8H2zm2-10v2h2V4H4zm0 4v2h2V8H4zm6 0v2h2V8h-2z"/></svg>',
  },
  {
    id: 'survival',
    label: 'Survival',
    tooltip: 'Survival & Stats — Hunger, health, stats & achievements',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M8 14s-5-3.4-5-7.2C3 4.7 4.7 3 6.5 3c1 0 1.5.6 1.5.6S8.5 3 9.5 3C11.3 3 13 4.7 13 6.8 13 10.6 8 14 8 14z"/></svg>',
  },
  {
    id: 'settings',
    label: 'Settings',
    tooltip: 'Settings & Saves — Audio, save slots & game preferences',
    iconSvg:
      '<svg class="nav-icon" viewBox="0 0 16 16" fill="currentColor"><path d="M9.5 1h-3l-.5 2-1.8.8-1.8-1-2.1 2.1 1 1.8L.5 8.5v3l2 .5.8 1.8-1 1.8 2.1 2.1 1.8-1 1.8.8.5 2h3l.5-2 1.8-.8 1.8 1 2.1-2.1-1-1.8.8-1.8 2-.5v-3l-2-.5-.8-1.8 1-1.8-2.1-2.1-1.8 1-1.8-.8-.5-2zM8 10.5a2.5 2.5 0 110-5 2.5 2.5 0 010 5z"/></svg>',
  },
];

export class NavBar {
  private el: HTMLElement;
  public onSelect: ((section: NavSection) => void) | null = null;

  constructor() {
    this.el = document.createElement('nav');
    this.el.className = 'bottom-dock pixel-hardware';
    this.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-nav]');
      if (!btn) return;
      const section = btn.dataset.nav as NavSection;
      this.onSelect?.(section);
    });
  }

  public getElement(): HTMLElement {
    return this.el;
  }

  public render(state: GameState, activeSection: NavSection): void {
    const unpaidBills = state.bills.filter((b) => !b.paid).length;
    const invCount =
      state.inventory.racks.length +
      state.inventory.machines.length +
      state.inventory.cooling.length +
      state.inventory.decorations.length;

    this.el.innerHTML = NAV_ITEMS.map((item) => {
      let badgeHtml = '';
      if (item.id === 'electricity' && (unpaidBills > 0 || state.electricity.status !== 'ONLINE')) {
        const isDanger = state.electricity.status !== 'ONLINE';
        badgeHtml = `<span class="nav-badge ${isDanger ? 'nav-badge-danger' : ''}">${isDanger ? '!' : unpaidBills}</span>`;
      } else if (item.id === 'inventory' && invCount > 0) {
        badgeHtml = `<span class="nav-badge">${invCount}</span>`;
      } else if (item.id === 'survival' && state.hunger <= 25) {
        badgeHtml = `<span class="nav-badge nav-badge-danger">!</span>`;
      }

      return `
        <button class="nav-btn ${activeSection === item.id ? 'active' : ''}" data-nav="${item.id}" title="${item.tooltip}">
          ${item.iconSvg}
          <span>${item.label}</span>
          ${badgeHtml}
        </button>
      `;
    }).join('');
  }
}
