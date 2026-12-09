import { audioManager } from '../audio/AudioManager';
import { eventBus } from '../game/EventBus';
import { gameController } from '../game/GameController';
import { hasSavedGame } from '../systems/SaveSystem';
import type { NavSection } from '../types/game';
import { CameraControls } from './CameraControls';
import { CasinoPanel } from './CasinoPanel';
import { ElectricityPanel } from './ElectricityPanel';
import { HUD } from './HUD';
import { InventoryPanel } from './InventoryPanel';
import { MarketPanel } from './MarketPanel';
import { MiningPanel } from './MiningPanel';
import { NavBar } from './NavBar';
import { NotificationToast } from './NotificationToast';
import { PropertyPanel } from './PropertyPanel';
import { QuickInventoryBar } from './QuickInventoryBar';
import { RackModal } from './RackModal';
import { SettingsPanel } from './SettingsPanel';
import { ShopPanel } from './ShopPanel';
import './styles.css';
import { SurvivalPanel } from './SurvivalPanel';
import { TutorialOverlay } from './TutorialOverlay';
import { formatUsd } from './utils';

interface PanelController {
  mount(parent: HTMLElement, state: typeof gameController.state): void;
  unmount(): void;
  render(state: typeof gameController.state): void;
}

const SECTION_TITLES: Record<Exclude<NavSection, 'room'>, string> = {
  shop: 'Hardware & Supply Shop',
  mining: 'Mining Management',
  market: 'Crypto Market Exchange',
  casino: 'Casino — Blackjack & Roulette',
  electricity: 'Electricity & Billing',
  inventory: 'Equipment Inventory',
  property: 'Property & Room Upgrades',
  survival: 'Survival, Stats & Achievements',
  settings: 'Game Settings & Saves',
};

export class UIManager {
  private root: HTMLElement | null = null;
  private activeSection: NavSection = 'room';
  private inMainMenu = true;
  private lastTickRenderMs = 0;

  private hud = new HUD();
  private navBar = new NavBar();
  private cameraControls = new CameraControls();
  private quickInv = new QuickInventoryBar();
  private toast = new NotificationToast();
  private tutorial = new TutorialOverlay();
  private rackModal = new RackModal();

  private shopPanel = new ShopPanel();
  private miningPanel = new MiningPanel();
  private marketPanel = new MarketPanel();
  private casinoPanel = new CasinoPanel();
  private electricityPanel = new ElectricityPanel();
  private inventoryPanel = new InventoryPanel();
  private propertyPanel = new PropertyPanel();
  private survivalPanel = new SurvivalPanel();
  private settingsPanel = new SettingsPanel();

  private panels: Record<Exclude<NavSection, 'room'>, PanelController>;

  private gameShellEl: HTMLElement | null = null;
  private workspaceEl: HTMLElement | null = null;
  private overlayWrapEl: HTMLElement | null = null;
  private panelTitleEl: HTMLElement | null = null;
  private panelBodyEl: HTMLElement | null = null;
  private mainMenuEl: HTMLElement | null = null;

  private mounted = false;

  constructor() {
    this.inventoryPanel.onRequestRoomView = () => {
      this.setActiveSection('room');
    };
    this.cameraControls.onOpenProperty = () => {
      this.setActiveSection('property');
    };
    this.cameraControls.onOpenSettings = () => {
      this.setActiveSection('settings');
    };
    this.quickInv.onOpenMining = () => {
      this.setActiveSection('mining');
    };

    this.panels = {
      shop: this.shopPanel,
      mining: this.miningPanel,
      market: this.marketPanel,
      casino: this.casinoPanel,
      electricity: this.electricityPanel,
      inventory: this.inventoryPanel,
      property: this.propertyPanel,
      survival: this.survivalPanel,
      settings: this.settingsPanel,
    };
  }

  public init(rootElement?: HTMLElement | null): void {
    if (this.mounted) return;
    const target = rootElement ?? document.getElementById('ui-root');
    if (!target) {
      throw new Error('UIManager: #ui-root element not found');
    }

    this.root = target;
    this.mounted = true;

    this.buildLayout();
    this.bindEvents();

    if (gameController.state.hasStarted) {
      this.inMainMenu = false;
    }

    this.syncVisibility();
    this.renderAll();
  }

  public setSceneMode(mode: 'menu' | 'game'): void {
    this.inMainMenu = mode === 'menu';
    this.syncVisibility();
    this.renderAll();
  }

  public setActiveSection(section: NavSection): void {
    if (this.activeSection === section) {
      if (section !== 'room') {
        this.setActiveSection('room');
      }
      return;
    }

    if (this.activeSection !== 'room') {
      this.panels[this.activeSection].unmount();
    }

    this.activeSection = section;
    eventBus.emit('sound:play', { key: 'click' });

    if (!this.overlayWrapEl || !this.panelTitleEl || !this.panelBodyEl) return;

    if (section === 'room') {
      this.overlayWrapEl.style.display = 'none';
    } else {
      this.overlayWrapEl.style.display = 'flex';
      this.panelTitleEl.textContent = SECTION_TITLES[section];
      this.panelBodyEl.innerHTML = '';
      this.panels[section].mount(this.panelBodyEl, gameController.state);
    }

    const state = gameController.state;
    const isRoom = this.activeSection === 'room';
    this.navBar.render(state, this.activeSection);
    this.cameraControls.render(state, isRoom);
    this.quickInv.render(state, isRoom);
  }

  private buildLayout(): void {
    if (!this.root) return;
    this.root.innerHTML = '';

    // Main Game Shell (Top HUD + Full-Screen Relative Workspace Stage)
    this.gameShellEl = document.createElement('div');
    this.gameShellEl.className = 'game-shell';

    this.hud.bindSpeedHandler(gameController.state);
    this.gameShellEl.appendChild(this.hud.getElement());

    this.workspaceEl = document.createElement('div');
    this.workspaceEl.className = 'ui-workspace';

    this.workspaceEl.appendChild(this.cameraControls.getElement());
    this.workspaceEl.appendChild(this.toast.getElement());
    this.workspaceEl.appendChild(this.tutorial.getElement());
    this.workspaceEl.appendChild(this.quickInv.getElement());

    this.navBar.onSelect = (section) => this.setActiveSection(section);
    this.workspaceEl.appendChild(this.navBar.getElement());

    this.overlayWrapEl = document.createElement('div');
    this.overlayWrapEl.className = 'panel-overlay-wrap';
    this.overlayWrapEl.style.display = 'none';
    this.overlayWrapEl.innerHTML = `
      <div class="panel-shell pixel-hardware">
        <div class="panel-header">
          <div class="panel-title">
            <span class="led-dot led-cyan"></span>
            <span id="ui-panel-title"></span>
          </div>
          <button class="panel-close-btn" id="ui-panel-close" title="Close (Return to Room)">X</button>
        </div>
        <div class="panel-body" id="ui-panel-body"></div>
      </div>
    `;

    this.panelTitleEl = this.overlayWrapEl.querySelector('#ui-panel-title');
    this.panelBodyEl = this.overlayWrapEl.querySelector('#ui-panel-body');

    this.overlayWrapEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === this.overlayWrapEl || target.id === 'ui-panel-close') {
        this.setActiveSection('room');
      }
    });

    this.workspaceEl.appendChild(this.overlayWrapEl);
    this.gameShellEl.appendChild(this.workspaceEl);

    this.tutorial.onNavigate = (section) => this.setActiveSection(section);

    this.mainMenuEl = document.createElement('div');
    this.mainMenuEl.className = 'main-menu-overlay';

    this.root.appendChild(this.gameShellEl);
    this.root.appendChild(this.mainMenuEl);
  }

  private bindEvents(): void {
    eventBus.on('state:changed', (state) => {
      this.hud.bindSpeedHandler(state);
      if (state.hasStarted && this.inMainMenu) {
        this.inMainMenu = false;
        this.syncVisibility();
      }
      this.renderAll();
    });

    eventBus.on('time:tick', () => {
      const now = performance.now();
      if (now - this.lastTickRenderMs < 250) return;
      this.lastTickRenderMs = now;
      this.renderAll();
    });

    eventBus.on('floor:changed', () => {
      this.renderAll();
    });

    eventBus.on('notification:added', (notification) => {
      this.toast.push(notification);
    });

    eventBus.on('rack:selected', (payload) => {
      this.rackModal.open(gameController.state, payload);
    });

    eventBus.on('gameover:recovery', (payload) => {
      this.showRecoveryModal(payload);
    });
  }

  private syncVisibility(): void {
    if (!this.gameShellEl || !this.mainMenuEl) return;
    if (this.inMainMenu) {
      this.gameShellEl.style.display = 'none';
      this.mainMenuEl.style.display = 'flex';
      this.renderMainMenu();
    } else {
      this.gameShellEl.style.display = 'flex';
      this.mainMenuEl.style.display = 'none';
    }
  }

  private renderAll(): void {
    if (this.inMainMenu) {
      this.renderMainMenu();
      return;
    }
    const state = gameController.state;
    const isRoom = this.activeSection === 'room';
    this.hud.render(state);
    this.navBar.render(state, this.activeSection);
    this.cameraControls.render(state, isRoom);
    this.quickInv.render(state, isRoom);
    this.tutorial.render(state);

    if (this.activeSection !== 'room') {
      this.panels[this.activeSection].render(state);
    }
    if (this.rackModal.isOpen()) {
      this.rackModal.render(state);
    }
  }

  private renderMainMenu(): void {
    if (!this.mainMenuEl) return;
    const canContinue = hasSavedGame();

    this.mainMenuEl.innerHTML = `
      <div class="main-menu-card">
        <div>
          <div class="main-menu-title">HASHROOM</div>
          <div class="main-menu-subtitle">MINING TYCOON</div>
        </div>
        <p class="item-desc">
          Build a retro crypto mining empire from a cramped basement studio into a multi-floor data center.
        </p>
        <div class="main-menu-buttons">
          <button class="btn btn-primary" data-menu-action="new-game">New Game</button>
          <button class="btn btn-success" data-menu-action="continue" ${canContinue ? '' : 'disabled'}>Continue</button>
          <button class="btn" data-menu-action="settings">Settings</button>
          <button class="btn" data-menu-action="credits">Credits</button>
        </div>
      </div>
    `;

    this.mainMenuEl.onclick = (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-menu-action]');
      if (!btn || btn.disabled) return;
      const action = btn.dataset.menuAction;

      if (action === 'new-game') {
        eventBus.emit('sound:play', { key: 'click' });
        this.showStoryIntroModal();
      } else if (action === 'continue') {
        eventBus.emit('sound:play', { key: 'click' });
        if (gameController.continueGame()) {
          this.inMainMenu = false;
          this.syncVisibility();
          this.renderAll();
        }
      } else if (action === 'settings') {
        eventBus.emit('sound:play', { key: 'click' });
        this.showMenuSettingsModal();
      } else if (action === 'credits') {
        eventBus.emit('sound:play', { key: 'click' });
        this.showCreditsModal();
      }
    };
  }

  private showStoryIntroModal(): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box modal-box-sm">
        <div class="panel-header">
          <div class="panel-title">Your Mining Journey Begins</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <p class="item-desc" style="font-size:13px; color:var(--text-main); line-height:1.6;">
            You just rented a modest basement studio with <strong>$1,200</strong> in savings and a <strong>3 kW</strong> residential breaker.
          </p>
          <p class="item-desc" style="font-size:13px; color:var(--text-main); line-height:1.6;">
            Buy your first rack and mining rig, manage heat and electricity bills, trade PIXEL, HASH, and NOVA on the live market, and keep yourself fed!
          </p>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
            <button class="btn" data-close="true">Back</button>
            <button class="btn btn-primary" data-begin="true">Begin Mining</button>
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.closest('[data-close]')) {
        backdrop.remove();
      } else if (target.closest('[data-begin]')) {
        backdrop.remove();
        gameController.startNewGame();
        this.inMainMenu = false;
        this.activeSection = 'room';
        this.syncVisibility();
        this.renderAll();
      }
    });

    document.body.appendChild(backdrop);
  }

  private showMenuSettingsModal(): void {
    const state = gameController.state;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box modal-box-sm">
        <div class="panel-header">
          <div class="panel-title">Audio Settings</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <label style="display:flex; justify-content:space-between; align-items:center;">
            <span>Music Volume</span>
            <input id="menu-music-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.musicVolume}" />
          </label>
          <label style="display:flex; justify-content:space-between; align-items:center;">
            <span>SFX Volume</span>
            <input id="menu-sfx-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.sfxVolume}" />
          </label>
          <label style="display:flex; gap:8px; align-items:center; cursor:pointer;">
            <input id="menu-mute" type="checkbox" ${state.audio.muted ? 'checked' : ''} />
            <span>Mute All Audio</span>
          </label>
        </div>
      </div>
    `;

    backdrop.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.id === 'menu-music-vol') {
        state.audio.musicVolume = Number(input.value);
      } else if (input.id === 'menu-sfx-vol') {
        state.audio.sfxVolume = Number(input.value);
      }
      audioManager.applySettings(state.audio);
    });

    backdrop.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.id === 'menu-mute') {
        state.audio.muted = input.checked;
        audioManager.applySettings(state.audio);
      }
    });

    backdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.closest('[data-close]')) {
        backdrop.remove();
      }
    });

    document.body.appendChild(backdrop);
  }

  private showCreditsModal(): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box modal-box-sm">
        <div class="panel-header">
          <div class="panel-title">Credits</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <div class="item-title" style="color:var(--accent-cyan);">HASHROOM: Mining Tycoon</div>
          <p class="item-desc">Built with TypeScript, Phaser 3, procedural pixel art, and Web Audio chiptune synthesis.</p>
          <p class="item-desc">Manage hardware, electricity, cooling, crypto markets, and survival to build the ultimate mining empire.</p>
          <div style="display:flex; justify-content:flex-end;">
            <button class="btn btn-primary" data-close="true">Close</button>
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.closest('[data-close]')) {
        backdrop.remove();
      }
    });

    document.body.appendChild(backdrop);
  }

  private showRecoveryModal(payload: {
    cost: number;
    hungerRestored: number;
    healthRestored: number;
  }): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box modal-box-sm" style="border-color:var(--accent-red);">
        <div class="panel-header">
          <div class="panel-title" style="color:var(--accent-red);">Emergency Medical Recovery</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <p class="item-desc" style="font-size:13px; color:var(--text-main); line-height:1.5;">
            You collapsed from starvation and exhaustion! Paramedics provided emergency care.
          </p>
          <div class="stat-pills">
            <span class="stat-pill">🏥 Medical Bill: ${formatUsd(payload.cost)}</span>
            <span class="stat-pill">🍖 Hunger +${payload.hungerRestored}%</span>
            <span class="stat-pill">❤ Health +${payload.healthRestored}%</span>
          </div>
          <p class="item-desc">Remember to buy and eat food regularly to stay healthy.</p>
          <div style="display:flex; justify-content:flex-end;">
            <button class="btn btn-primary" data-close="true">Back to Work</button>
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.closest('[data-close]')) {
        backdrop.remove();
      }
    });

    document.body.appendChild(backdrop);
  }
}

export const uiManager = new UIManager();
