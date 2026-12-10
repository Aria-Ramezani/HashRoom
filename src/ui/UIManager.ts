import { audioManager } from '../audio/AudioManager';
import { eventBus } from '../game/EventBus';
import { gameController } from '../game/GameController';
import { getLanguage, setLanguage, t, type GameLanguage } from '../i18n';
import {
  SAVE_SLOT_IDS,
  deleteSaveAsync,
  getActiveSaveSlotId,
  hasSavedGame,
  listSaveSlotsAsync,
  loadGameAsync,
  renameSaveSlotAsync,
} from '../systems/SaveSystem';
import type { NavSection } from '../types/game';
import { localizeDigits } from '../utils/numberFormat';
import { CameraControls } from './CameraControls';
import { CasinoPanel } from './CasinoPanel';
import { ElectricityPanel } from './ElectricityPanel';
import { HUD } from './HUD';
import { InventoryPanel } from './InventoryPanel';
import { MarketPanel } from './MarketPanel';
import { MiningPanel } from './MiningPanel';
import { NavBar } from './NavBar';
import { NotificationToast } from './NotificationToast';
import { PayrollPanel } from './PayrollPanel';
import { PropertyPanel } from './PropertyPanel';
import { QuickInventoryBar } from './QuickInventoryBar';
import { RackModal } from './RackModal';
import { SettingsPanel } from './SettingsPanel';
import { ShopPanel } from './ShopPanel';
import { StaffPanel } from './StaffPanel';
import './styles.css';
import { SurvivalPanel } from './SurvivalPanel';
import { TradersPanel } from './TradersPanel';
import { TutorialOverlay } from './TutorialOverlay';
import { VehiclesPanel } from './VehiclesPanel';
import { escapeHtml, formatUsd, showConfirmDialog } from './utils';

interface PanelController {
  mount(parent: HTMLElement, state: typeof gameController.state): void;
  unmount(): void;
  render(state: typeof gameController.state): void;
}

function formatPlaytime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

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
  private staffPanel = new StaffPanel();
  private tradersPanel = new TradersPanel();
  private payrollPanel = new PayrollPanel();
  private casinoPanel = new CasinoPanel();
  private electricityPanel = new ElectricityPanel();
  private inventoryPanel = new InventoryPanel();
  private propertyPanel = new PropertyPanel();
  private vehiclesPanel = new VehiclesPanel();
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
    this.electricityPanel.onNavigateToYard = () => {
      this.setActiveSection('room');
    };
    this.propertyPanel.onNavigateToYard = () => {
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
      staff: this.staffPanel,
      traders: this.tradersPanel,
      payroll: this.payrollPanel,
      casino: this.casinoPanel,
      electricity: this.electricityPanel,
      inventory: this.inventoryPanel,
      property: this.propertyPanel,
      vehicles: this.vehiclesPanel,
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
      this.panelTitleEl.textContent = t(`sections.${section}`);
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
          <button class="panel-close-btn" id="ui-panel-close" title="Close">X</button>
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

    eventBus.on('language:changed', () => {
      if (this.panelTitleEl && this.activeSection !== 'room') {
        this.panelTitleEl.textContent = t(`sections.${this.activeSection}`);
      }
      this.renderAll();
    });

    eventBus.on('scene:changed', (mode) => {
      this.setSceneMode(mode === 'menu' ? 'menu' : 'game');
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

    eventBus.on('property:changed', () => {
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
    const lang = getLanguage();

    this.mainMenuEl.innerHTML = `
      <div class="main-menu-card">
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:8px;">
          <span class="badge badge-cyan">v2.0 EXPANSION</span>
          <div style="display:flex; gap:4px;">
            <button class="btn btn-sm ${lang === 'en' ? 'btn-primary' : ''}" data-menu-lang="en">EN</button>
            <button class="btn btn-sm ${lang === 'fa' ? 'btn-primary' : ''}" data-menu-lang="fa">فارسی</button>
          </div>
        </div>
        <div>
          <div class="main-menu-title">${t('app.title')}</div>
          <div class="main-menu-subtitle">${t('app.subtitle')}</div>
        </div>
        <p class="item-desc">${t('app.tagline')}</p>
        <div class="main-menu-buttons">
          <button class="btn btn-success" data-menu-action="continue" ${canContinue ? '' : 'disabled'}>${t('menu.continue')}</button>
          <button class="btn btn-primary" data-menu-action="new-game">${t('menu.newGame')}</button>
          <button class="btn" data-menu-action="load-slots">${t('menu.loadGame')}</button>
          <button class="btn" data-menu-action="settings">${t('menu.settings')}</button>
          <button class="btn" data-menu-action="credits">${t('menu.credits')}</button>
        </div>
      </div>
    `;

    this.mainMenuEl.onclick = (e) => {
      const target = e.target as HTMLElement;
      const langBtn = target.closest<HTMLButtonElement>('[data-menu-lang]');
      if (langBtn) {
        const nextLang = langBtn.dataset.menuLang as GameLanguage;
        gameController.state.language = nextLang;
        setLanguage(nextLang);
        this.renderMainMenu();
        return;
      }

      const btn = target.closest<HTMLButtonElement>('[data-menu-action]');
      if (!btn || btn.disabled) return;
      const action = btn.dataset.menuAction;

      if (action === 'new-game') {
        eventBus.emit('sound:play', { key: 'click' });
        void this.showSaveSlotsModal('new');
      } else if (action === 'load-slots') {
        eventBus.emit('sound:play', { key: 'click' });
        void this.showSaveSlotsModal('load');
      } else if (action === 'continue') {
        eventBus.emit('sound:play', { key: 'click' });
        if (gameController.continueGame(getActiveSaveSlotId())) {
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

  private async showSaveSlotsModal(mode: 'load' | 'new'): Promise<void> {
    const existing = document.getElementById('hashroom-slots-modal');
    if (existing) existing.remove();

    const slots = await listSaveSlotsAsync();
    const byId = new Map(slots.map((s) => [s.slotId, s]));
    const activeSlot = getActiveSaveSlotId();
    const lang = getLanguage();

    const backdrop = document.createElement('div');
    backdrop.id = 'hashroom-slots-modal';
    backdrop.className = 'modal-backdrop';

    const renderList = () => {
      const cardsHtml = SAVE_SLOT_IDS.map((slotId, idx) => {
        const summary = byId.get(slotId);
        const isActive = slotId === activeSlot;
        const slotNum = localizeDigits(String(idx + 1), lang);

        if (!summary) {
          return `
            <div class="save-slot-card ${isActive ? 'active-slot' : ''}">
              <div class="save-slot-header">
                <strong>${t('menu.slotEmpty')} #${slotNum}</strong>
                <span class="badge badge-dim">${slotId}</span>
              </div>
              <div class="save-slot-actions">
                <button class="btn btn-primary btn-sm" data-slot-create="${slotId}">${t('menu.createSlot')}</button>
              </div>
            </div>
          `;
        }

        const dateStr = localizeDigits(
          `D${String(summary.day).padStart(2, '0')}/M${String(summary.month).padStart(2, '0')}/Y${summary.year}`,
          lang,
        );
        const playtimeStr = formatPlaytime(summary.realSecondsPlayed ?? 0);

        return `
          <div class="save-slot-card ${isActive ? 'active-slot' : ''}">
            <div class="save-slot-header">
              <strong>${escapeHtml(summary.label)}</strong>
              <span class="badge ${isActive ? 'badge-cyan' : 'badge-green'}">${t('menu.level', { level: summary.playerLevel ?? 1 })}</span>
            </div>
            <div class="save-slot-meta">
              <span>🏢 ${escapeHtml(summary.propertyName ?? 'Starter House')}</span>
              <span>💵 ${formatUsd(summary.cash, 0)}</span>
              <span>📅 ${dateStr}</span>
              <span>⏱ ${playtimeStr}</span>
              <span>⚙ ${summary.machinesCount ?? 1}</span>
              <span>👷 ${summary.employeesCount ?? 0}</span>
            </div>
            <div class="save-slot-actions">
              ${
                mode === 'load'
                  ? `<button class="btn btn-success btn-sm" data-slot-load="${slotId}">${t('menu.playSlot')}</button>`
                  : `<button class="btn btn-primary btn-sm" data-slot-overwrite="${slotId}">${t('menu.newGame')}</button>`
              }
              <button class="btn btn-sm" data-slot-rename="${slotId}">${t('common.rename')}</button>
              <button class="btn btn-danger btn-sm" data-slot-delete="${slotId}">${t('common.delete')}</button>
            </div>
          </div>
        `;
      }).join('');

      backdrop.innerHTML = `
        <div class="modal-box">
          <div class="panel-header">
            <div class="panel-title">${t('menu.selectSlot')}</div>
            <button class="panel-close-btn" data-close="true">X</button>
          </div>
          <div class="panel-body">
            <div class="save-slots-list">${cardsHtml}</div>
          </div>
        </div>
      `;
    };

    renderList();

    backdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.closest('[data-close]')) {
        backdrop.remove();
        return;
      }

      const createBtn = target.closest<HTMLButtonElement>('[data-slot-create]');
      if (createBtn) {
        const sid = createBtn.dataset.slotCreate!;
        backdrop.remove();
        this.showStoryIntroModal(sid);
        return;
      }

      const overwriteBtn = target.closest<HTMLButtonElement>('[data-slot-overwrite]');
      if (overwriteBtn) {
        const sid = overwriteBtn.dataset.slotOverwrite!;
        const s = byId.get(sid);
        showConfirmDialog({
          title: t('menu.newGame'),
          message: t('menu.confirmOverwriteSlot', { name: s?.label ?? sid }),
          confirmLabel: t('menu.newGame'),
          danger: true,
          onConfirm: () => {
            backdrop.remove();
            this.showStoryIntroModal(sid);
          },
        });
        return;
      }

      const loadBtn = target.closest<HTMLButtonElement>('[data-slot-load]');
      if (loadBtn) {
        const sid = loadBtn.dataset.slotLoad!;
        void loadGameAsync(sid).then((loaded) => {
          if (loaded) {
            backdrop.remove();
            gameController.loadState(loaded, sid);
            this.inMainMenu = false;
            this.activeSection = 'room';
            this.syncVisibility();
            this.renderAll();
          }
        });
        return;
      }

      const renameBtn = target.closest<HTMLButtonElement>('[data-slot-rename]');
      if (renameBtn) {
        const sid = renameBtn.dataset.slotRename!;
        const cur = byId.get(sid)?.label ?? sid;
        const nextName = window.prompt(t('menu.enterSaveName'), cur);
        if (nextName && nextName.trim()) {
          void renameSaveSlotAsync(sid, nextName.trim()).then(async () => {
            const updated = await listSaveSlotsAsync();
            byId.clear();
            for (const u of updated) byId.set(u.slotId, u);
            renderList();
          });
        }
        return;
      }

      const delBtn = target.closest<HTMLButtonElement>('[data-slot-delete]');
      if (delBtn) {
        const sid = delBtn.dataset.slotDelete!;
        const s = byId.get(sid);
        showConfirmDialog({
          title: t('common.delete'),
          message: t('menu.confirmDeleteSlot', { name: s?.label ?? sid }),
          confirmLabel: t('common.delete'),
          danger: true,
          onConfirm: () => {
            void deleteSaveAsync(sid).then(() => {
              byId.delete(sid);
              renderList();
              this.renderMainMenu();
            });
          },
        });
      }
    });

    document.body.appendChild(backdrop);
  }

  private showStoryIntroModal(slotId = getActiveSaveSlotId()): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const slotNum = slotId.replace('slot_', '');
    const defaultName = `Career ${slotNum}`;

    backdrop.innerHTML = `
      <div class="modal-box modal-box-sm">
        <div class="panel-header">
          <div class="panel-title">${t('menu.newGame')}</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <p class="item-desc" style="font-size:13px; color:var(--text-main); line-height:1.6;">
            ${t('app.tagline')}
          </p>
          <label style="display:flex; flex-direction:column; gap:6px;">
            <span style="font-size:12px;">${t('menu.enterSaveName')}</span>
            <input id="new-save-name-input" type="text" class="pixel-input" value="${escapeHtml(defaultName)}" maxlength="32" />
          </label>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
            <button class="btn" data-close="true">${t('common.back')}</button>
            <button class="btn btn-primary" data-begin="true">${t('menu.playSlot')}</button>
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.closest('[data-close]')) {
        backdrop.remove();
      } else if (target.closest('[data-begin]')) {
        const input = backdrop.querySelector<HTMLInputElement>('#new-save-name-input');
        const label = input?.value.trim() || defaultName;
        backdrop.remove();
        gameController.startNewGame(slotId, label);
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
    const lang = getLanguage();

    backdrop.innerHTML = `
      <div class="modal-box modal-box-sm">
        <div class="panel-header">
          <div class="panel-title">${t('menu.settings')}</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <span>${t('settings.languageLabel')}</span>
            <div class="lang-toggle-group">
              <button class="btn btn-sm ${lang === 'en' ? 'btn-primary' : ''}" data-modal-lang="en">${t('settings.langEn')}</button>
              <button class="btn btn-sm ${lang === 'fa' ? 'btn-primary' : ''}" data-modal-lang="fa">${t('settings.langFa')}</button>
            </div>
          </div>
          <label style="display:flex; justify-content:space-between; align-items:center;">
            <span>${t('settings.musicVolume')}</span>
            <input id="menu-music-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.musicVolume}" />
          </label>
          <label style="display:flex; justify-content:space-between; align-items:center;">
            <span>${t('settings.sfxVolume')}</span>
            <input id="menu-sfx-vol" type="range" min="0" max="1" step="0.05" value="${state.audio.sfxVolume}" />
          </label>
          <label style="display:flex; gap:8px; align-items:center; cursor:pointer;">
            <input id="menu-mute" type="checkbox" ${state.audio.muted ? 'checked' : ''} />
            <span>${t('settings.muteAll')}</span>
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
      const langBtn = target.closest<HTMLButtonElement>('[data-modal-lang]');
      if (langBtn) {
        const nextLang = langBtn.dataset.modalLang as GameLanguage;
        state.language = nextLang;
        setLanguage(nextLang);
        backdrop.remove();
        this.showMenuSettingsModal();
        return;
      }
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
          <div class="panel-title">${t('menu.credits')}</div>
          <button class="panel-close-btn" data-close="true">X</button>
        </div>
        <div class="panel-body">
          <div class="item-title" style="color:var(--accent-cyan);">${t('menu.creditsTitle')}</div>
          <p class="item-desc">${t('menu.creditsBody')}</p>
          <div style="display:flex; justify-content:flex-end;">
            <button class="btn btn-primary" data-close="true">${t('common.close')}</button>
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
          <div style="display:flex; justify-content:flex-end;">
            <button class="btn btn-primary" data-close="true">${t('common.close')}</button>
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
