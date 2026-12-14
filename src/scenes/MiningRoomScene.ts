import Phaser from 'phaser';
import { COOLING_MAP } from '../data/cooling';
import { DECORATION_MAP } from '../data/decorations';
import { MACHINE_MAP } from '../data/machines';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { RACK_MAP } from '../data/racks';
import { FLOOR_STYLE_MAP, WALLPAPER_STYLE_MAP } from '../data/styles';
import { VEHICLE_MAP } from '../data/vehicles';
import { WORKSTATION_MAP } from '../data/workstations';
import { eventBus } from '../game/EventBus';
import { gameController } from '../game/GameController';
import { t, tItem } from '../i18n';
import { createPreviewPropertyInstance } from '../systems/PropertySystem';
import { getCharacterVisualSpec } from '../graphics/CharacterSprites';
import {
  ISO_SPRITE_ANCHORS,
  ISO_TILE_H,
  ISO_TILE_W,
} from '../graphics/IsometricSprites';
import {
  canPlaceObject,
  canPlaceOnWall,
  getObjectFootprint,
  isWallMountedItem,
  movePlacedObject,
  placeFromInventory,
  removePlacedToInventory,
  toggleCooling,
} from '../systems/PlacementSystem';
import { quotePlacedObjectResale, sellPlacedObject, sellYardObject } from '../systems/SellingSystem';
import {
  canPlaceInYard,
  getActiveProperty,
  getYardFootprint,
  moveYardObject,
  placeYardDecorFromInventory,
  placeYardPowerFromInventory,
  removeYardObjectToInventory,
  repairYardPowerEquipment,
  toggleYardPowerEquipment,
} from '../systems/YardSystem';
import type {
  EmployeeInstance,
  FloorInstance,
  PlaceableCategory,
  PlacedObject,
  PropertyInstance,
  PropertyTierId,
  Rotation,
  YardPlacedObject,
} from '../types/game';
import { showConfirmDialog } from '../ui/utils';
import { formatUsd } from '../utils/numberFormat';
import { renderYardScene } from './YardRenderer';

const SLAB_THICKNESS = 14;
const WALL_HEIGHT = 76;
const DRAG_THRESHOLD_PX = 6;

interface ObjectMeta {
  name: string;
  spriteKey: string;
  width: number;
  height: number;
  rotatable: boolean;
}

interface PlacementState {
  mode: 'inventory' | 'move';
  instanceId: string;
  definitionId: string;
  category: PlaceableCategory;
  rotation: Rotation;
  isYard?: boolean;
  wallSideOverride?: 'left' | 'right';
}

interface BuildingUndoEntry {
  kind: 'floor' | 'yard';
  floorId?: string;
  instanceId: string;
  prevX: number;
  prevY: number;
  prevRot: Rotation;
  nextX: number;
  nextY: number;
  nextRot: Rotation;
  prevWallSide?: 'left' | 'right';
  prevWallU?: number;
  nextWallSide?: 'left' | 'right';
  nextWallU?: number;
}

interface EmployeeRenderHandle {
  emp: EmployeeInstance;
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  repairBg: Phaser.GameObjects.Rectangle;
  repairFill: Phaser.GameObjects.Rectangle;
  vx: number;
  vy: number;
}

interface AnimatedLed {
  rect: Phaser.GameObjects.Rectangle;
  active: boolean;
  phase: number;
  baseAlpha: number;
}

interface AnimatedCooler {
  glow: Phaser.GameObjects.Graphics;
  fanBlades: Phaser.GameObjects.Graphics;
  active: boolean;
  phase: number;
}

interface DustMote {
  rect: Phaser.GameObjects.Rectangle;
  vx: number;
  vy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  phase: number;
}

interface PanDragState {
  startX: number;
  startY: number;
  origPanX: number;
  origPanY: number;
  isRight: boolean;
  moved: boolean;
}

interface PinchState {
  startDist: number;
  startZoom: number;
  lastMidX: number;
  lastMidY: number;
}

export class MiningRoomScene extends Phaser.Scene {
  private worldContainer!: Phaser.GameObjects.Container;
  private roomLayer!: Phaser.GameObjects.Container;
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private hoverGraphics!: Phaser.GameObjects.Graphics;
  private ghostLayer!: Phaser.GameObjects.Container;
  private floatingPnlLayer!: Phaser.GameObjects.Container;
  private ghostSprite?: Phaser.GameObjects.Image;
  private ghostFootprint?: Phaser.GameObjects.Graphics;
  private previewProp: PropertyInstance | null = null;

  private uiLayer!: Phaser.GameObjects.Container;
  private tooltipBg!: Phaser.GameObjects.Rectangle;
  private tooltipText!: Phaser.GameObjects.Text;
  private placementBanner!: Phaser.GameObjects.Container;
  private placementBannerText!: Phaser.GameObjects.Text;
  private actionBar!: Phaser.GameObjects.Container;

  private worldScale = 1.5;
  private userZoom = 1;
  private panOffsetX = 0;
  private panOffsetY = 0;
  private lastOutsideClickMs = 0;

  private hoveredGrid: { x: number; y: number } | null = null;
  private selectedInstanceId: string | null = null;
  private placement: PlacementState | null = null;

  private pendingDrag: {
    obj: PlacedObject | YardPlacedObject;
    isYard: boolean;
    startX: number;
    startY: number;
    active: boolean;
  } | null = null;
  private panDrag: PanDragState | null = null;
  private pinchState: PinchState | null = null;

  private machineLeds: AnimatedLed[] = [];
  private coolerPulses: AnimatedCooler[] = [];
  private decoGlows: AnimatedLed[] = [];
  private dustMotes: DustMote[] = [];
  private panelLed?: Phaser.GameObjects.Rectangle;
  private emergencyOverlay?: Phaser.GameObjects.Graphics;
  private empHandles: EmployeeRenderHandle[] = [];
  private empVisualPos = new Map<string, { x: number; y: number }>();
  private undoStack: BuildingUndoEntry[] = [];
  private redoStack: BuildingUndoEntry[] = [];

  private unsubs: (() => void)[] = [];
  private keyR?: Phaser.Input.Keyboard.Key;
  private keyEsc?: Phaser.Input.Keyboard.Key;
  private keyZ?: Phaser.Input.Keyboard.Key;
  private keyY?: Phaser.Input.Keyboard.Key;

  constructor() {
    super({ key: 'MiningRoomScene' });
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#19172F');
    this.cameras.main.roundPixels = true;
    this.input.mouse?.disableContextMenu();
    this.input.addPointer(2);

    this.worldContainer = this.add.container(0, 0);
    this.roomLayer = this.add.container(0, 0);
    this.gridGraphics = this.add.graphics();
    this.hoverGraphics = this.add.graphics();
    this.ghostLayer = this.add.container(0, 0);
    this.floatingPnlLayer = this.add.container(0, 0).setDepth(5500);

    this.worldContainer.add([
      this.roomLayer,
      this.gridGraphics,
      this.hoverGraphics,
      this.ghostLayer,
      this.floatingPnlLayer,
    ]);

    this.uiLayer = this.add.container(0, 0);
    this.createTooltip();
    this.createPlacementBanner();
    this.actionBar = this.add.container(0, 0).setVisible(false);
    this.uiLayer.add([this.tooltipBg, this.tooltipText, this.placementBanner, this.actionBar]);

    this.registerInput();
    this.registerEvents();

    this.layoutWorld();
    this.renderRoom();

    eventBus.emit('scene:changed', 'room');
  }

  private gridToIso(gx: number, gy: number): { x: number; y: number } {
    return {
      x: (gx - gy) * (ISO_TILE_W / 2),
      y: (gx + gy) * (ISO_TILE_H / 2),
    };
  }

  private isYardView(): boolean {
    return gameController.state.viewMode === 'yard';
  }

  private getDisplayProperty(): PropertyInstance | undefined {
    return this.previewProp ?? getActiveProperty(gameController.state);
  }

  private getActiveDimensions(): { width: number; height: number } {
    if (this.isYardView()) {
      const prop = this.getDisplayProperty();
      if (prop) {
        return { width: prop.yard.width, height: prop.yard.height };
      }
    }
    const floor = this.getActiveFloor();
    return { width: floor?.width ?? 6, height: floor?.height ?? 6 };
  }

  private screenToIsoGrid(
    screenX: number,
    screenY: number,
    floor?: FloorInstance,
  ): { x: number; y: number } | null {
    const dims = this.isYardView()
      ? this.getActiveDimensions()
      : { width: floor?.width ?? this.getActiveDimensions().width, height: floor?.height ?? this.getActiveDimensions().height };
    const lx = (screenX - this.worldContainer.x) / this.worldScale;
    const ly = (screenY - this.worldContainer.y) / this.worldScale;
    const gx = Math.floor((lx / (ISO_TILE_W / 2) + ly / (ISO_TILE_H / 2)) / 2);
    const gy = Math.floor((ly / (ISO_TILE_H / 2) - lx / (ISO_TILE_W / 2)) / 2);
    if (gx >= 0 && gy >= 0 && gx < dims.width && gy < dims.height) {
      return { x: gx, y: gy };
    }

    // Raycast directly onto back-left (gx=0) or back-right (gy=0) walls in interior mode
    if (!this.isYardView() && dims.width > 0 && dims.height > 0) {
      if (lx < 0 && lx >= -dims.height * (ISO_TILE_W / 2)) {
        const gyFloat = -lx / (ISO_TILE_W / 2);
        const baseY = gyFloat * (ISO_TILE_H / 2);
        if (ly >= baseY - WALL_HEIGHT && ly <= baseY + 6) {
          return {
            x: 0,
            y: Math.min(dims.height - 1, Math.max(0, Math.floor(gyFloat))),
          };
        }
      }
      if (lx >= 0 && lx <= dims.width * (ISO_TILE_W / 2)) {
        const gxFloat = lx / (ISO_TILE_W / 2);
        const baseY = gxFloat * (ISO_TILE_H / 2);
        if (ly >= baseY - WALL_HEIGHT && ly <= baseY + 6) {
          return {
            x: Math.min(dims.width - 1, Math.max(0, Math.floor(gxFloat))),
            y: 0,
          };
        }
      }
    }

    return null;
  }

  private createTooltip(): void {
    this.tooltipBg = this.add
      .rectangle(0, 0, 140, 26, 0x0f172a, 0.92)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x334155)
      .setVisible(false);

    this.tooltipText = this.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#e2e8f0',
      })
      .setOrigin(0, 0)
      .setVisible(false);
  }

  private createPlacementBanner(): void {
    this.placementBanner = this.add.container(0, 0).setVisible(false);
    const compact = this.scale.width < 520;
    const bannerW = compact ? Math.max(280, this.scale.width - 20) : 460;
    const bg = this.add
      .rectangle(0, 0, bannerW, compact ? 38 : 32, 0x0f172a, 0.94)
      .setOrigin(0.5, 0.5)
      .setStrokeStyle(2, 0x22d3ee);

    this.placementBannerText = this.add
      .text(-bannerW / 2 + 12, 0, compact ? 'Tap tile to place' : 'Click to Place  |  [R] Rotate  |  [ESC] Cancel', {
        fontFamily: 'monospace',
        fontSize: compact ? '11px' : '12px',
        color: '#e2e8f0',
      })
      .setOrigin(0, 0.5);

    const rotX = bannerW / 2 - 114;
    const rotateBtn = this.add
      .rectangle(rotX, 0, 62, compact ? 28 : 22, 0x1e293b, 1)
      .setOrigin(0.5, 0.5)
      .setStrokeStyle(1, 0x38bdf8)
      .setInteractive({ useHandCursor: true });

    const rotateLabel = this.add
      .text(rotX, 0, 'ROTATE', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#e0f2fe',
      })
      .setOrigin(0.5, 0.5);

    rotateBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.rotateActivePlacement();
    });

    const cancelX = bannerW / 2 - 42;
    const cancelBtn = this.add
      .rectangle(cancelX, 0, 66, compact ? 28 : 22, 0x991b1b, 1)
      .setOrigin(0.5, 0.5)
      .setStrokeStyle(1, 0xf87171)
      .setInteractive({ useHandCursor: true });

    const cancelLabel = this.add
      .text(cancelX, 0, 'CANCEL', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#fee2e2',
      })
      .setOrigin(0.5, 0.5);

    cancelBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.cancelPlacement();
    });

    this.placementBanner.add([bg, this.placementBannerText, rotateBtn, rotateLabel, cancelBtn, cancelLabel]);
  }

  private registerInput(): void {
    if (this.input.keyboard) {
      this.keyR = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
      this.keyEsc = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
      this.keyZ = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
      this.keyY = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Y);

      this.keyR.on('down', () => {
        if (this.placement) {
          this.rotateActivePlacement();
        } else if (this.selectedInstanceId) {
          this.rotateSelectedObject();
        }
      });

      this.keyEsc.on('down', () => {
        if (this.placement) {
          this.cancelPlacement();
        } else if (this.selectedInstanceId) {
          this.selectedInstanceId = null;
          this.rebuildActionBar();
          this.drawGridOverlay();
        }
      });

      this.keyZ.on('down', (ev: KeyboardEvent) => {
        if (ev.ctrlKey || ev.metaKey) this.undoLastBuildingAction();
      });

      this.keyY.on('down', (ev: KeyboardEvent) => {
        if (ev.ctrlKey || ev.metaKey) this.redoLastBuildingAction();
      });
    }

    this.input.on(
      'wheel',
      (
        _pointer: Phaser.Input.Pointer,
        _currentlyOver: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number,
      ) => {
        const factor = deltaY > 0 ? 0.9 : 1.1;
        this.userZoom = Phaser.Math.Clamp(this.userZoom * factor, 0.55, 2.5);
        this.layoutWorld();
      },
    );

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
        this.pendingDrag = null;
        this.panDrag = null;
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;

        if (!this.pinchState) {
          this.pinchState = {
            startDist: Math.max(10, dist),
            startZoom: this.userZoom,
            lastMidX: midX,
            lastMidY: midY,
          };
        } else {
          const ratio = dist / this.pinchState.startDist;
          this.userZoom = Phaser.Math.Clamp(this.pinchState.startZoom * ratio, 0.55, 2.5);
          this.panOffsetX += midX - this.pinchState.lastMidX;
          this.panOffsetY += midY - this.pinchState.lastMidY;
          this.pinchState.lastMidX = midX;
          this.pinchState.lastMidY = midY;
          this.layoutWorld();
        }
        return;
      }

      if (this.panDrag && pointer.isDown) {
        const dx = pointer.x - this.panDrag.startX;
        const dy = pointer.y - this.panDrag.startY;
        if (Math.hypot(dx, dy) >= 4) {
          this.panDrag.moved = true;
          this.panOffsetX = this.panDrag.origPanX + dx;
          this.panOffsetY = this.panDrag.origPanY + dy;
          this.layoutWorld();
        }
        return;
      }

      if (this.pendingDrag && !this.pendingDrag.active && pointer.isDown) {
        const dist = Phaser.Math.Distance.Between(
          this.pendingDrag.startX,
          this.pendingDrag.startY,
          pointer.x,
          pointer.y,
        );
        if (dist >= DRAG_THRESHOLD_PX) {
          this.beginDragMove(this.pendingDrag.obj, this.pendingDrag.isYard);
          this.pendingDrag.active = true;
        }
      }

      this.updateHoverFromPointer(pointer);
      if (this.placement) {
        this.updateGhostPreview();
      }
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
        this.pendingDrag = null;
        this.panDrag = null;
        this.pinchState = {
          startDist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
          startZoom: this.userZoom,
          lastMidX: (p1.x + p2.x) / 2,
          lastMidY: (p1.y + p2.y) / 2,
        };
        return;
      }

      if (pointer.middleButtonDown() || pointer.rightButtonDown()) {
        this.panDrag = {
          startX: pointer.x,
          startY: pointer.y,
          origPanX: this.panOffsetX,
          origPanY: this.panOffsetY,
          isRight: pointer.rightButtonDown(),
          moved: false,
        };
        return;
      }

      const floor = this.getActiveFloor();
      const prop = this.getDisplayProperty();
      if (!floor && !prop) return;

      const grid = this.screenToIsoGrid(pointer.x, pointer.y, floor);
      if (this.previewProp) {
        this.selectedInstanceId = null;
        this.rebuildActionBar();
        this.drawGridOverlay();
        return;
      }
      if (!grid) {
        const now = this.time.now;
        if (now - this.lastOutsideClickMs < 320) {
          this.userZoom = 1;
          this.panOffsetX = 0;
          this.panOffsetY = 0;
          this.layoutWorld();
          this.lastOutsideClickMs = 0;
        } else {
          this.lastOutsideClickMs = now;
        }

        if (!this.placement) {
          this.selectedInstanceId = null;
          this.rebuildActionBar();
          this.drawGridOverlay();
        }
        return;
      }

      if (this.placement) {
        this.confirmPlacementAt(grid.x, grid.y);
        return;
      }

      if (this.isYardView() && prop) {
        const yardHit = this.findYardObjectAt(prop.yard, grid.x, grid.y);
        if (yardHit) {
          this.pendingDrag = {
            obj: yardHit,
            isYard: true,
            startX: pointer.x,
            startY: pointer.y,
            active: false,
          };
        } else {
          this.selectedInstanceId = null;
          this.rebuildActionBar();
          this.drawGridOverlay();
        }
        return;
      }

      const hit = floor ? this.findObjectAt(floor, grid.x, grid.y) : undefined;
      if (hit) {
        this.pendingDrag = {
          obj: hit,
          isYard: false,
          startX: pointer.x,
          startY: pointer.y,
          active: false,
        };
      } else {
        this.selectedInstanceId = null;
        this.rebuildActionBar();
        this.drawGridOverlay();
      }
    });

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (this.pinchState) {
        if (!this.input.pointer1.isDown || !this.input.pointer2.isDown) {
          this.pinchState = null;
        }
        return;
      }

      if (this.panDrag) {
        const drag = this.panDrag;
        this.panDrag = null;
        if (!drag.moved && drag.isRight) {
          if (this.placement) {
            this.cancelPlacement();
          } else {
            this.selectedInstanceId = null;
            this.rebuildActionBar();
            this.drawGridOverlay();
          }
        }
        return;
      }

      if (!this.pendingDrag) return;
      const drag = this.pendingDrag;
      this.pendingDrag = null;

      const floor = this.getActiveFloor();
      if (drag.active && this.placement?.mode === 'move') {
        const grid = this.screenToIsoGrid(pointer.x, pointer.y, floor);
        if (grid) {
          this.confirmPlacementAt(grid.x, grid.y);
        } else {
          this.cancelPlacement();
        }
        return;
      }

      this.handleObjectClick(drag.obj, drag.isYard);
    });

    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);
  }

  private registerEvents(): void {
    this.unsubs.push(
      eventBus.on('state:changed', () => {
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('floor:changed', () => {
        this.selectedInstanceId = null;
        this.userZoom = 1;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.cancelPlacement(true);
        this.layoutWorld();
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('placement:start', (payload) => {
        const isYardItem =
          payload.category === 'yard_power' ||
          payload.category === 'yard_decor' ||
          (payload.category === 'decoration' && DECORATION_MAP[payload.definitionId]?.outdoorOnly);
        const targetView: 'interior' | 'yard' = isYardItem ? 'yard' : 'interior';
        if (gameController.state.viewMode !== targetView) {
          gameController.state.viewMode = targetView;
          eventBus.emit('viewMode:changed', targetView);
        }
        this.selectedInstanceId = null;
        this.rebuildActionBar();
        this.startPlacement({
          mode: 'inventory',
          instanceId: payload.instanceId,
          definitionId: payload.definitionId,
          category: payload.category,
          rotation: 0,
          isYard: isYardItem,
        });
      }),
      eventBus.on('viewMode:changed', () => {
        this.selectedInstanceId = null;
        this.floatingPnlLayer.removeAll(true);
        this.userZoom = 1;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.layoutWorld();
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('property:changed', () => {
        this.previewProp = null;
        this.selectedInstanceId = null;
        this.empVisualPos.clear();
        this.floatingPnlLayer.removeAll(true);
        this.undoStack = [];
        this.redoStack = [];
        this.userZoom = 1;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.cancelPlacement(true);
        this.layoutWorld();
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('property:preview-start', ({ propertyDefId }) => {
        const preview = createPreviewPropertyInstance(propertyDefId as PropertyTierId);
        if (!preview) return;
        this.previewProp = preview;
        this.selectedInstanceId = null;
        this.floatingPnlLayer.removeAll(true);
        this.cancelPlacement(true);
        this.userZoom = 1;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.layoutWorld();
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('property:preview-stop', () => {
        if (!this.previewProp) return;
        this.previewProp = null;
        this.selectedInstanceId = null;
        this.floatingPnlLayer.removeAll(true);
        this.userZoom = 1;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.layoutWorld();
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('language:changed', () => {
        this.renderRoom();
        this.rebuildActionBar();
      }),
      eventBus.on('trader:floatingPnl', (payload) => {
        this.spawnTraderFloatingPnl(payload);
      }),
      eventBus.on('placement:cancel', () => {
        this.cancelPlacement(true);
      }),
      eventBus.on('game:menu', () => {
        this.scene.start('MainMenuScene');
      }),
      eventBus.on('camera:zoom', (delta: number) => {
        this.userZoom = Phaser.Math.Clamp(this.userZoom + delta, 0.75, 2.5);
        this.layoutWorld();
      }),
      eventBus.on('camera:zoom-set', (zoom: number) => {
        this.userZoom = Phaser.Math.Clamp(zoom, 0.75, 2.5);
        this.layoutWorld();
      }),
      eventBus.on('camera:pan', ({ dx, dy }) => {
        this.panOffsetX += dx;
        this.panOffsetY += dy;
        this.layoutWorld();
      }),
      eventBus.on('camera:reset', () => {
        this.userZoom = 1;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.layoutWorld();
      }),
    );
  }

  private handleResize(): void {
    this.layoutWorld();
    this.positionUiElements();
  }

  private getActiveFloor(): FloorInstance | undefined {
    if (this.previewProp) {
      return this.previewProp.floors[0];
    }
    const { state } = gameController;
    return (
      state.floors.find((f) => f.instanceId === state.activeFloorId) ??
      state.floors[0]
    );
  }

  private getObjectMeta(
    defId: string,
    category: PlaceableCategory,
  ): ObjectMeta {
    if (category === 'rack') {
      const def = RACK_MAP[defId];
      return {
        name: def?.name ?? 'Rack',
        spriteKey: def?.spriteKey ?? 'rack_basic',
        width: def?.width ?? 1,
        height: def?.height ?? 1,
        rotatable: def?.rotatable ?? true,
      };
    }
    if (category === 'cooling') {
      const def = COOLING_MAP[defId];
      return {
        name: def?.name ?? 'Cooling',
        spriteKey: def?.spriteKey ?? 'cool_vent',
        width: def?.width ?? 1,
        height: def?.height ?? 1,
        rotatable: def?.rotatable ?? true,
      };
    }
    if (category === 'workstation') {
      const def = WORKSTATION_MAP[defId];
      return {
        name: def?.name ?? 'Workstation',
        spriteKey: def?.spriteKey ?? 'ws_office_desk',
        width: def?.width ?? 2,
        height: def?.height ?? 1,
        rotatable: def?.rotatable ?? true,
      };
    }
    if (category === 'yard_power') {
      const def = POWER_EQUIPMENT_MAP[defId];
      return {
        name: def?.name ?? 'Power Unit',
        spriteKey: def?.spriteKey ?? 'power_solar_basic',
        width: def?.width ?? 2,
        height: def?.height ?? 1,
        rotatable: def?.rotatable ?? true,
      };
    }
    const def = DECORATION_MAP[defId];
    return {
      name: def?.name ?? 'Decoration',
      spriteKey: def?.spriteKey ?? 'deco_boxes',
      width: def?.width ?? 1,
      height: def?.height ?? 1,
      rotatable: def?.rotatable ?? false,
    };
  }

  private layoutWorld(): void {
    const dims = this.getActiveDimensions();
    if (!dims.width || !dims.height) return;

    const viewW = this.scale.width;
    const viewH = this.scale.height;

    const north = this.gridToIso(0, 0);
    const east = this.gridToIso(dims.width, 0);
    const south = this.gridToIso(dims.width, dims.height);
    const west = this.gridToIso(0, dims.height);

    const minX = west.x;
    const maxX = east.x;
    const minY = north.y - WALL_HEIGHT;
    const maxY = south.y + SLAB_THICKNESS;

    const rawW = maxX - minX + 32;
    const rawH = maxY - minY + 32;

    const marginLeft = 28;
    const marginRight = 28;
    const marginTop = 68;
    const marginBottom = 92;

    const availW = Math.max(260, viewW - marginLeft - marginRight);
    const availH = Math.max(220, viewH - marginTop - marginBottom);

    const fitScale = Math.min(availW / rawW, availH / rawH);
    this.worldScale = Phaser.Math.Clamp(fitScale * this.userZoom, 0.55, 2.5);

    const centerX = marginLeft + availW / 2;
    const centerY = marginTop + availH / 2;
    const localCenterX = (minX + maxX) / 2;
    const localCenterY = (minY + maxY) / 2;

    const offsetX = Math.round(centerX - localCenterX * this.worldScale + this.panOffsetX);
    const offsetY = Math.round(centerY - localCenterY * this.worldScale + this.panOffsetY);

    this.worldContainer.setPosition(offsetX, offsetY);
    this.worldContainer.setScale(this.worldScale);
    this.positionUiElements();
  }

  private positionUiElements(): void {
    const viewW = this.scale.width;
    const viewH = this.scale.height;
    const centerX = viewW / 2;
    this.placementBanner.setPosition(Math.round(centerX), viewH - 108);
    this.actionBar.setPosition(Math.round(centerX), viewH - 86);
  }

  private renderRoom(): void {
    this.roomLayer.removeAll(true);
    this.machineLeds = [];
    this.coolerPulses = [];
    this.decoGlows = [];
    this.dustMotes = [];
    this.empHandles = [];
    this.panelLed = undefined;
    this.emergencyOverlay = undefined;

    if (this.isYardView()) {
      const prop = this.getDisplayProperty();
      if (!prop) return;
      renderYardScene({
        scene: this,
        roomLayer: this.roomLayer,
        state: gameController.state,
        prop,
        hiddenInstanceId:
          this.placement?.mode === 'move' && this.placement.isYard
            ? this.placement.instanceId
            : undefined,
        gridToIso: (gx, gy) => this.gridToIso(gx, gy),
        onObjectLed: (led) => this.machineLeds.push(led),
      });
      this.roomLayer.sort('depth');
      this.drawGridOverlay();
      return;
    }

    const floor = this.getActiveFloor();
    if (!floor) return;

    const isStarter = floor.definitionId === 'starter_room';
    const powerOnline = gameController.state.electricity.status === 'ONLINE';

    this.drawBackdropAndShadow(floor);
    this.drawFloorTiles(floor, isStarter);
    this.drawCutawaySlab(floor, isStarter);
    this.drawBackWalls(floor, isStarter);
    this.drawWallDetails(floor, isStarter, powerOnline);

    const sortedObjects = [...floor.objects].sort((a, b) => {
      const fa = getObjectFootprint(a.definitionId, a.category, a.rotation);
      const fb = getObjectFootprint(b.definitionId, b.category, b.rotation);
      const da = a.gridX + fa.width * 0.5 + a.gridY + fa.height * 0.5;
      const db = b.gridX + fb.width * 0.5 + b.gridY + fb.height * 0.5;
      return da - db;
    });

    for (const obj of sortedObjects) {
      if (this.placement?.mode === 'move' && !this.placement.isYard && this.placement.instanceId === obj.instanceId) {
        continue;
      }
      this.renderPlacedObject(obj, powerOnline);
    }

    if (!this.previewProp) {
      this.renderEmployeesOnFloor(floor);
    }

    if (!powerOnline) {
      this.drawEmergencyTint(floor);
    }

    this.createDustMotes(floor);
    this.roomLayer.sort('depth');
    this.drawGridOverlay();
  }

  private drawBackdropAndShadow(floor: FloorInstance): void {
    const center = this.gridToIso(floor.width * 0.5, floor.height * 0.5);
    const spanW = (floor.width + floor.height) * (ISO_TILE_W * 0.52);
    const spanH = (floor.width + floor.height) * (ISO_TILE_H * 0.65);

    const glow = this.add.graphics().setDepth(-2000);
    glow.fillStyle(0x1f1c3d, 0.55);
    glow.fillEllipse(center.x, center.y - 16, spanW * 1.35, spanH * 1.35);
    glow.fillStyle(0x2d2854, 0.42);
    glow.fillEllipse(center.x, center.y - 24, spanW * 0.9, spanH * 0.9);
    this.roomLayer.add(glow);

    const pN = this.gridToIso(0, 0);
    const pE = this.gridToIso(floor.width, 0);
    const pS = this.gridToIso(floor.width, floor.height);
    const pW = this.gridToIso(0, floor.height);
    const dropY = SLAB_THICKNESS + 10;

    const shadow = this.add.graphics().setDepth(-1500);
    shadow.fillStyle(0x020408, 0.32);
    shadow.fillPoints(
      [
        { x: pN.x, y: pN.y + dropY - 4 },
        { x: pE.x + 8, y: pE.y + dropY + 2 },
        { x: pS.x, y: pS.y + dropY + 8 },
        { x: pW.x - 8, y: pW.y + dropY + 2 },
      ],
      true,
    );
    shadow.fillStyle(0x020408, 0.55);
    shadow.fillPoints(
      [
        { x: pN.x, y: pN.y + dropY },
        { x: pE.x, y: pE.y + dropY },
        { x: pS.x, y: pS.y + dropY },
        { x: pW.x, y: pW.y + dropY },
      ],
      true,
    );
    this.roomLayer.add(shadow);
  }

  private drawFloorTiles(floor: FloorInstance, isStarter: boolean): void {
    const customStyle = floor.floorStyleId ? FLOOR_STYLE_MAP[floor.floorStyleId] : undefined;
    const customPrefix = customStyle ? `iso_style_${customStyle.id}_` : null;
    const prefixMap: Record<string, string> = {
      starter_room: 'iso_tile_starter_',
      small_floor: 'iso_tile_annex_',
      medium_floor: 'iso_tile_industrial_',
      large_floor: 'iso_tile_datacenter_',
    };
    const defaultPrefix = prefixMap[floor.definitionId] ?? (isStarter ? 'iso_tile_starter_' : 'iso_tile_industrial_');
    const prefix =
      customPrefix && this.textures.exists(`${customPrefix}a`) ? customPrefix : defaultPrefix;
    for (let gy = 0; gy < floor.height; gy++) {
      for (let gx = 0; gx < floor.width; gx++) {
        const variant = (gx + gy) % 2 === 0 ? 'a' : 'b';
        const pos = this.gridToIso(gx + 0.5, gy + 0.5);
        const tile = this.add
          .image(pos.x, pos.y, `${prefix}${variant}`)
          .setOrigin(0.5, 0.5)
          .setDepth(gx + gy - 100);
        this.roomLayer.add(tile);
      }
    }

    // Subtle ambient occlusion along walls (gx = 0 and gy = 0)
    const ao = this.add.graphics().setDepth(-65);
    const p00 = this.gridToIso(0, 0);
    const p0h = this.gridToIso(0, floor.height);
    const p0hIn = this.gridToIso(0.35, floor.height);
    const p00InX = this.gridToIso(0.35, 0);
    ao.fillStyle(0x000000, 0.22);
    ao.fillPoints([p00, p0h, p0hIn, p00InX], true);

    const pw0 = this.gridToIso(floor.width, 0);
    const pw0In = this.gridToIso(floor.width, 0.35);
    const p00InY = this.gridToIso(0, 0.35);
    ao.fillPoints([p00, pw0, pw0In, p00InY], true);
    this.roomLayer.add(ao);
  }

  private drawCutawaySlab(floor: FloorInstance, isStarter: boolean): void {
    const slab = this.add.graphics().setDepth(-60);
    const pW = this.gridToIso(0, floor.height);
    const pS = this.gridToIso(floor.width, floor.height);
    const pE = this.gridToIso(floor.width, 0);

    const halfT = Math.floor(SLAB_THICKNESS / 2);

    const leftTop = isStarter ? 0x5e3b2b : 0x1e293b;
    const leftBot = isStarter ? 0x4b2e21 : 0x0f172a;
    const leftHi = isStarter ? 0x94624b : 0x475569;

    const rightTop = isStarter ? 0x4b2e21 : 0x151e2e;
    const rightBot = isStarter ? 0x3a2319 : 0x0b111e;
    const rightHi = isStarter ? 0x94624b : 0x334155;

    const outline = isStarter ? 0x333744 : 0x070a10;

    // Front-left slab edge (gy = floor.height, gx = 0..width)
    slab.fillStyle(leftTop, 1);
    slab.fillPoints(
      [
        { x: pW.x, y: pW.y },
        { x: pS.x, y: pS.y },
        { x: pS.x, y: pS.y + halfT },
        { x: pW.x, y: pW.y + halfT },
      ],
      true,
    );
    slab.fillStyle(leftBot, 1);
    slab.fillPoints(
      [
        { x: pW.x, y: pW.y + halfT },
        { x: pS.x, y: pS.y + halfT },
        { x: pS.x, y: pS.y + SLAB_THICKNESS },
        { x: pW.x, y: pW.y + SLAB_THICKNESS },
      ],
      true,
    );

    // Front-right slab edge (gx = floor.width, gy = 0..height)
    slab.fillStyle(rightTop, 1);
    slab.fillPoints(
      [
        { x: pS.x, y: pS.y },
        { x: pE.x, y: pE.y },
        { x: pE.x, y: pE.y + halfT },
        { x: pS.x, y: pS.y + halfT },
      ],
      true,
    );
    slab.fillStyle(rightBot, 1);
    slab.fillPoints(
      [
        { x: pS.x, y: pS.y + halfT },
        { x: pE.x, y: pE.y + halfT },
        { x: pE.x, y: pE.y + SLAB_THICKNESS },
        { x: pS.x, y: pS.y + SLAB_THICKNESS },
      ],
      true,
    );

    // 1px top highlights & dark outline
    slab.lineStyle(1, leftHi, 0.9);
    slab.lineBetween(pW.x, pW.y, pS.x, pS.y);
    slab.lineStyle(1, rightHi, 0.85);
    slab.lineBetween(pS.x, pS.y, pE.x, pE.y);

    slab.lineStyle(1, outline, 1);
    slab.lineBetween(pW.x, pW.y, pW.x, pW.y + SLAB_THICKNESS);
    slab.lineBetween(pS.x, pS.y, pS.x, pS.y + SLAB_THICKNESS);
    slab.lineBetween(pE.x, pE.y, pE.x, pE.y + SLAB_THICKNESS);
    slab.lineBetween(pW.x, pW.y + SLAB_THICKNESS, pS.x, pS.y + SLAB_THICKNESS);
    slab.lineBetween(pS.x, pS.y + SLAB_THICKNESS, pE.x, pE.y + SLAB_THICKNESS);

    this.roomLayer.add(slab);
  }

  private drawBackWalls(floor: FloorInstance, isStarter: boolean): void {
    const walls = this.add.graphics().setDepth(-500);
    const p0 = this.gridToIso(0, 0);
    const pL = this.gridToIso(0, floor.height);
    const pR = this.gridToIso(floor.width, 0);

    const t0 = { x: p0.x, y: p0.y - WALL_HEIGHT };
    const tL = { x: pL.x, y: pL.y - WALL_HEIGHT };
    const tR = { x: pR.x, y: pR.y - WALL_HEIGHT };

    const wp = floor.wallpaperStyleId ? WALLPAPER_STYLE_MAP[floor.wallpaperStyleId] : undefined;
    const leftBase = wp ? wp.leftBase : isStarter ? 0x9fb672 : 0x1a2232;
    const leftTrim = wp ? wp.leftTrim : isStarter ? 0x8fa663 : 0x243044;
    const leftBoard = wp ? wp.baseboard : isStarter ? 0xd9ded1 : 0x0f172a;
    const leftCap = wp ? wp.cap : isStarter ? 0xd9ded1 : 0x334155;

    const rightBase = wp ? wp.rightBase : isStarter ? 0xb5cc86 : 0x202a3d;
    const rightTrim = wp ? wp.rightTrim : isStarter ? 0xa6be77 : 0x2b3850;
    const rightBoard = wp ? wp.baseboard : isStarter ? 0xd9ded1 : 0x131c2e;
    const rightCap = wp ? wp.cap : isStarter ? 0xd9ded1 : 0x3e4e68;

    // Back-left wall (gx = 0)
    walls.fillStyle(leftBase, 1);
    walls.fillPoints([t0, p0, pL, tL], true);

    // Baseboard (bottom 8px)
    walls.fillStyle(leftBoard, 1);
    walls.fillPoints(
      [
        { x: p0.x, y: p0.y - 8 },
        p0,
        pL,
        { x: pL.x, y: pL.y - 8 },
      ],
      true,
    );

    // Top cap (top 5px)
    walls.fillStyle(leftCap, 1);
    walls.fillPoints(
      [
        t0,
        { x: t0.x, y: t0.y + 5 },
        { x: tL.x, y: tL.y + 5 },
        tL,
      ],
      true,
    );

    // Panel seams every 2 tiles
    walls.lineStyle(1, leftTrim, 0.85);
    for (let gy = 2; gy < floor.height; gy += 2) {
      const b = this.gridToIso(0, gy);
      walls.lineBetween(b.x, b.y - 8, b.x, b.y - WALL_HEIGHT + 5);
    }

    // Cable raceway along left baseboard
    walls.lineStyle(2, isStarter ? 0x475569 : 0x38bdf8, 0.45);
    walls.lineBetween(p0.x, p0.y - 10, pL.x, pL.y - 10);

    // Back-right wall (gy = 0)
    walls.fillStyle(rightBase, 1);
    walls.fillPoints([t0, p0, pR, tR], true);

    // Baseboard
    walls.fillStyle(rightBoard, 1);
    walls.fillPoints(
      [
        { x: p0.x, y: p0.y - 8 },
        p0,
        pR,
        { x: pR.x, y: pR.y - 8 },
      ],
      true,
    );

    // Top cap
    walls.fillStyle(rightCap, 1);
    walls.fillPoints(
      [
        t0,
        { x: t0.x, y: t0.y + 5 },
        { x: tR.x, y: tR.y + 5 },
        tR,
      ],
      true,
    );

    // Panel seams every 2 tiles
    walls.lineStyle(1, rightTrim, 0.85);
    for (let gx = 2; gx < floor.width; gx += 2) {
      const b = this.gridToIso(gx, 0);
      walls.lineBetween(b.x, b.y - 8, b.x, b.y - WALL_HEIGHT + 5);
    }

    // Cable raceway along right baseboard
    walls.lineStyle(2, isStarter ? 0x475569 : 0x38bdf8, 0.45);
    walls.lineBetween(p0.x, p0.y - 10, pR.x, pR.y - 10);

    // Corner pillar at (0, 0)
    walls.fillStyle(leftBoard, 1);
    walls.fillRect(p0.x - 2, p0.y - WALL_HEIGHT, 2, WALL_HEIGHT);
    walls.fillStyle(rightCap, 1);
    walls.fillRect(p0.x, p0.y - WALL_HEIGHT, 2, WALL_HEIGHT);

    // Crisp outer wall outlines
    walls.lineStyle(1, isStarter ? 0x333744 : 0x0b0f17, 0.95);
    walls.lineBetween(tL.x, tL.y, t0.x, t0.y);
    walls.lineBetween(t0.x, t0.y, tR.x, tR.y);
    walls.lineBetween(tL.x, tL.y, pL.x, pL.y);
    walls.lineBetween(tR.x, tR.y, pR.x, pR.y);

    this.roomLayer.add(walls);
  }

  private drawWallDetails(
    floor: FloorInstance,
    isStarter: boolean,
    powerOnline: boolean,
  ): void {
    const details = this.add.graphics().setDepth(-490);

    const wallQuad = (
      side: 'left' | 'right',
      u0: number,
      u1: number,
      z0: number,
      z1: number,
    ): { x: number; y: number }[] => {
      const a = side === 'left' ? this.gridToIso(0, u0) : this.gridToIso(u0, 0);
      const b = side === 'left' ? this.gridToIso(0, u1) : this.gridToIso(u1, 0);
      return [
        { x: a.x, y: a.y - z1 },
        { x: b.x, y: b.y - z1 },
        { x: b.x, y: b.y - z0 },
        { x: a.x, y: a.y - z0 },
      ];
    };

    // 1. Night Window on back-left wall (gy = 2..3.7 if height >= 5)
    if (floor.height >= 5) {
      const wU0 = 2.15;
      const wU1 = 3.85;
      const wZ0 = 26;
      const wZ1 = 58;

      details.fillStyle(isStarter ? 0x1e1915 : 0x0f172a, 1);
      details.fillPoints(wallQuad('left', wU0 - 0.1, wU1 + 0.1, wZ0 - 2, wZ1 + 2), true);

      details.fillStyle(0x0b162c, 1);
      details.fillPoints(wallQuad('left', wU0, wU1, wZ0, wZ1), true);

      // Tiny pixel stars & distant city window dots
      const starCoords = [
        { u: 2.4, z: 50, c: 0xe2e8f0 },
        { u: 3.1, z: 53, c: 0x93c5fd },
        { u: 3.55, z: 46, c: 0xe2e8f0 },
        { u: 2.65, z: 33, c: 0xfbbf24 },
        { u: 2.95, z: 31, c: 0xf59e0b },
        { u: 3.35, z: 34, c: 0xfbbf24 },
      ];
      for (const s of starCoords) {
        const p = this.gridToIso(0, s.u);
        details.fillStyle(s.c, 0.9);
        details.fillRect(Math.round(p.x), Math.round(p.y - s.z), 2, 2);
      }

      // Window cross-bar
      const midU = (wU0 + wU1) / 2;
      const midP = this.gridToIso(0, midU);
      details.lineStyle(1, isStarter ? 0x3f342e : 0x334155, 0.9);
      details.lineBetween(midP.x, midP.y - wZ0, midP.x, midP.y - wZ1);

      // Moonlight cast onto floor
      const moon = this.add.graphics().setDepth(-64);
      moon.fillStyle(0x38bdf8, 0.08);
      moon.fillPoints(
        [
          this.gridToIso(0, wU0),
          this.gridToIso(0, wU1),
          this.gridToIso(2.3, wU1),
          this.gridToIso(2.3, wU0),
        ],
        true,
      );
      this.roomLayer.add(moon);
    }

    // 2. Door projected onto closest back wall
    const doorOnRight = floor.doorY <= floor.doorX;
    const doorSide: 'left' | 'right' = doorOnRight ? 'right' : 'left';
    const doorU = doorOnRight
      ? Phaser.Math.Clamp(floor.doorX, 0.3, floor.width - 1.3)
      : Phaser.Math.Clamp(floor.doorY, 0.3, floor.height - 1.3);

    details.fillStyle(isStarter ? 0x1c1512 : 0x0f172a, 1);
    details.fillPoints(wallQuad(doorSide, doorU - 0.08, doorU + 1.08, 0, 56), true);

    details.fillStyle(isStarter ? 0x4b382a : 0x2a364a, 1);
    details.fillPoints(wallQuad(doorSide, doorU + 0.04, doorU + 0.96, 1, 52), true);

    // Door handle
    const handleBase =
      doorSide === 'right'
        ? this.gridToIso(doorU + 0.78, 0)
        : this.gridToIso(0, doorU + 0.78);
    details.fillStyle(isStarter ? 0xfbbf24 : 0x94a3b8, 1);
    details.fillRect(Math.round(handleBase.x - 1), Math.round(handleBase.y - 24), 3, 3);

    // Threshold mat
    const mat = this.add.graphics().setDepth(-64);
    mat.fillStyle(isStarter ? 0x7c2d12 : 0x1e3a5f, 0.55);
    if (doorSide === 'right') {
      mat.fillPoints(
        [
          this.gridToIso(doorU + 0.1, 0.05),
          this.gridToIso(doorU + 0.9, 0.05),
          this.gridToIso(doorU + 0.9, 0.65),
          this.gridToIso(doorU + 0.1, 0.65),
        ],
        true,
      );
    } else {
      mat.fillPoints(
        [
          this.gridToIso(0.05, doorU + 0.1),
          this.gridToIso(0.65, doorU + 0.1),
          this.gridToIso(0.65, doorU + 0.9),
          this.gridToIso(0.05, doorU + 0.9),
        ],
        true,
      );
    }
    this.roomLayer.add(mat);

    // 3. Electrical Breaker Panel projected onto closest back wall
    const panelOnRight = floor.panelY <= floor.panelX;
    const panelSide: 'left' | 'right' = panelOnRight ? 'right' : 'left';
    const panelU = panelOnRight
      ? Phaser.Math.Clamp(floor.panelX, 0.4, floor.width - 1.1)
      : Phaser.Math.Clamp(floor.panelY, 0.4, floor.height - 1.1);

    const pConduit =
      panelSide === 'right'
        ? this.gridToIso(panelU + 0.35, 0)
        : this.gridToIso(0, panelU + 0.35);
    details.lineStyle(2, 0x475569, 1);
    details.lineBetween(pConduit.x, pConduit.y - 8, pConduit.x, pConduit.y - WALL_HEIGHT + 5);

    details.fillStyle(0x334155, 1);
    details.fillPoints(wallQuad(panelSide, panelU + 0.05, panelU + 0.72, 22, 52), true);
    details.fillStyle(0x1e293b, 1);
    details.fillPoints(wallQuad(panelSide, panelU + 0.12, panelU + 0.65, 25, 49), true);

    // Hazard stripe at bottom of breaker box
    details.fillStyle(0xfacc15, 0.9);
    details.fillPoints(wallQuad(panelSide, panelU + 0.1, panelU + 0.67, 22, 25), true);

    // Animated panel status LED
    const ledBase =
      panelSide === 'right'
        ? this.gridToIso(panelU + 0.52, 0)
        : this.gridToIso(0, panelU + 0.52);
    this.panelLed = this.add
      .rectangle(
        Math.round(ledBase.x),
        Math.round(ledBase.y - 43),
        4,
        4,
        powerOnline ? 0x4ade80 : 0xef4444,
        1,
      )
      .setOrigin(0.5, 0.5)
      .setDepth(-485);
    this.roomLayer.add(this.panelLed);

    // 4. Framed Pixel Crypto Poster on back-right wall
    const posterU =
      floor.width >= 6
        ? Math.min(floor.width - 1.8, Math.max(2.2, Math.floor(floor.width * 0.62)))
        : -1;
    if (posterU >= 0) {
      details.fillStyle(0x0f172a, 1);
      details.fillPoints(wallQuad('right', posterU, posterU + 1.15, 28, 54), true);
      details.fillStyle(0x312e81, 1);
      details.fillPoints(wallQuad('right', posterU + 0.08, posterU + 1.07, 30, 52), true);
      details.fillStyle(0xf59e0b, 1);
      details.fillPoints(wallQuad('right', posterU + 0.42, posterU + 0.72, 37, 45), true);
    }

    // 5. Electric cable bundles along baseboard from breaker panel toward back corner (0, 0)
    const pCorner = this.gridToIso(0, 0);
    const pPanelBase =
      panelSide === 'right'
        ? this.gridToIso(panelU + 0.35, 0)
        : this.gridToIso(0, panelU + 0.35);
    details.lineStyle(2, 0x333744, 0.9);
    details.lineBetween(pPanelBase.x, pPanelBase.y - 22, pPanelBase.x, pPanelBase.y - 10);
    details.lineBetween(pPanelBase.x, pPanelBase.y - 10, pCorner.x, pCorner.y - 10);
    details.lineStyle(1, 0x17c6c1, powerOnline ? 0.55 : 0.18);
    details.lineBetween(pPanelBase.x, pPanelBase.y - 12, pCorner.x, pCorner.y - 12);

    // 6. Wall light switch & power outlet near the door
    const maxDoorWallU = doorSide === 'right' ? floor.width : floor.height;
    const switchU =
      doorU + 1.35 < maxDoorWallU
        ? doorU + 1.18
        : Math.max(0.15, doorU - 0.3);
    // Light switch plate
    details.fillStyle(0x333744, 1);
    details.fillPoints(wallQuad(doorSide, switchU - 0.02, switchU + 0.18, 25, 33), true);
    details.fillStyle(0xd9ded1, 1);
    details.fillPoints(wallQuad(doorSide, switchU, switchU + 0.16, 26, 32), true);
    details.fillStyle(0x333744, 1);
    details.fillPoints(wallQuad(doorSide, switchU + 0.05, switchU + 0.11, 28, 30), true);
    // Power outlet below switch
    details.fillStyle(0x333744, 1);
    details.fillPoints(wallQuad(doorSide, switchU - 0.02, switchU + 0.18, 11, 18), true);
    details.fillStyle(0xd9ded1, 1);
    details.fillPoints(wallQuad(doorSide, switchU, switchU + 0.16, 12, 17), true);
    const outletP =
      doorSide === 'right'
        ? this.gridToIso(switchU + 0.08, 0)
        : this.gridToIso(0, switchU + 0.08);
    details.fillStyle(0x333744, 1);
    details.fillRect(Math.round(outletP.x - 2), Math.round(outletP.y - 15), 1, 2);
    details.fillRect(Math.round(outletP.x + 1), Math.round(outletP.y - 15), 1, 2);

    // 7. Wall-mounted clock on the back-right wall
    const clockCandidates = [1.35, 4.6, 8.8, floor.width - 1.1];
    const clockU =
      clockCandidates.find((u) => {
        if (u < 0.6 || u > floor.width - 0.8) return false;
        if (doorSide === 'right' && u > doorU - 0.5 && u < doorU + 1.5) return false;
        if (panelSide === 'right' && u > panelU - 0.5 && u < panelU + 1.2) return false;
        if (posterU >= 0 && u > posterU - 0.5 && u < posterU + 1.5) return false;
        return true;
      }) ?? 1.35;
    if (floor.width >= 3) {
      const clockPos = this.gridToIso(clockU, 0);
      const cx = Math.round(clockPos.x);
      const cy = Math.round(clockPos.y - 44);
      details.fillStyle(0x333744, 1);
      details.fillEllipse(cx, cy, 14, 16);
      details.fillStyle(0xf6f1e7, 1);
      details.fillEllipse(cx, cy, 10, 12);
      // Clock ticks & hands
      details.fillStyle(0x333744, 1);
      details.fillRect(cx, cy - 5, 1, 1);
      details.fillRect(cx, cy + 4, 1, 1);
      details.lineStyle(1, 0x333744, 1);
      details.lineBetween(cx, cy, cx, cy - 4);
      details.lineBetween(cx, cy, cx + 3, cy + 1);
      details.fillStyle(0x17c6c1, 1);
      details.fillRect(cx, cy, 1, 1);
    }

    // 8. Wall sconce light on the back-left wall casting a soft warm amber glow
    if (floor.height >= 3) {
      const sconceU =
        doorSide === 'left' && doorU < 2.2
          ? Math.min(floor.height - 0.9, doorU + 1.5)
          : 1.15;
      const sPos = this.gridToIso(0, sconceU);
      const sx = Math.round(sPos.x);
      const sy = Math.round(sPos.y - 40);
      const amberAlpha = powerOnline ? 0.14 : 0.04;

      // Soft warm amber glow onto wall
      const wallGlow = this.add.graphics().setDepth(-488);
      wallGlow.fillStyle(0xf2b84b, amberAlpha);
      wallGlow.fillEllipse(sx, sy + 2, 34, 28);
      wallGlow.fillStyle(0xf2b84b, amberAlpha * 0.65);
      wallGlow.fillEllipse(sx, sy + 6, 52, 42);
      this.roomLayer.add(wallGlow);

      // Soft warm amber glow onto floor
      this.addFloorLightPool(0, Math.max(0, sconceU - 0.6), 1.4, 1.4, 0xf2b84b, amberAlpha * 0.65);

      // Sconce fixture
      details.fillStyle(0x333744, 1);
      details.fillRect(sx - 2, sy + 2, 4, 5);
      details.fillStyle(powerOnline ? 0xf2b84b : 0x94a3b8, 1);
      details.fillRect(sx - 3, sy - 3, 6, 5);
      details.fillStyle(powerOnline ? 0xfef3c7 : 0xcbd5e1, 1);
      details.fillRect(sx - 2, sy - 2, 4, 2);
    }

    this.roomLayer.add(details);
  }

  private renderPlacedObject(obj: PlacedObject, powerOnline: boolean): void {
    const meta = this.getObjectMeta(obj.definitionId, obj.category);
    const footprint = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);

    if (isWallMountedItem(obj.definitionId, obj.category)) {
      const wallSide: 'left' | 'right' = obj.wallSide ?? (obj.gridX === 0 ? 'left' : 'right');
      const wallU = obj.wallU ?? (wallSide === 'left' ? obj.gridY : obj.gridX);
      const wallZ = obj.wallZ ?? 38;
      const uMid = wallU + Math.max(1, footprint.width) * 0.5;
      const base = wallSide === 'left' ? this.gridToIso(0, uMid) : this.gridToIso(uMid, 0);
      const orientedKey = `iso_${meta.spriteKey}_${wallSide === 'left' ? 'l' : 'r'}`;
      const fallbackKey = `iso_${meta.spriteKey}`;
      const texKey = this.textures.exists(orientedKey)
        ? orientedKey
        : this.textures.exists(fallbackKey)
          ? fallbackKey
          : meta.spriteKey;
      const anchor = ISO_SPRITE_ANCHORS[orientedKey] ?? ISO_SPRITE_ANCHORS[fallbackKey] ?? { ax: 0.5, ay: 0.5 };
      const sprite = this.add
        .image(Math.round(base.x), Math.round(base.y - wallZ), texKey)
        .setOrigin(anchor.ax, anchor.ay)
        .setDepth(-420 + uMid * 0.1);
      if (obj.category === 'cooling' && obj.enabled === false) {
        sprite.setTint(0x64748b);
      }
      this.roomLayer.add(sprite);

      if (obj.definitionId === 'wall_ac') {
        const isActive = obj.enabled !== false && powerOnline;
        const glow = this.add.graphics().setDepth(-419 + uMid * 0.1);
        if (isActive) {
          glow.fillStyle(0x38bdf8, 0.16);
          glow.fillEllipse(Math.round(base.x), Math.round(base.y - wallZ + 12), 24, 14);
        }
        this.roomLayer.add(glow);
        const dummyFan = this.add.graphics().setPosition(Math.round(base.x), Math.round(base.y - wallZ)).setAlpha(0);
        this.roomLayer.add(dummyFan);
        this.coolerPulses.push({
          glow,
          fanBlades: dummyFan,
          active: isActive,
          phase: wallU * 0.7,
        });
      } else if (obj.definitionId === 'wall_lamp' || obj.definitionId === 'wall_sign') {
        const isCyan = obj.definitionId === 'wall_sign';
        const glowRect = this.add
          .rectangle(
            Math.round(base.x),
            Math.round(base.y - wallZ),
            isCyan ? 20 : 12,
            isCyan ? 10 : 12,
            isCyan ? 0x22d3ee : 0xfbbf24,
            0.18,
          )
          .setDepth(-421 + uMid * 0.1);
        this.roomLayer.add(glowRect);
        this.decoGlows.push({ rect: glowRect, active: true, baseAlpha: 0.18, phase: wallU });
      }
      return;
    }

    const isoKey = `iso_${meta.spriteKey}`;
    const texKey = this.textures.exists(isoKey) ? isoKey : meta.spriteKey;
    const anchor = ISO_SPRITE_ANCHORS[isoKey] ?? { ax: 0.5, ay: 0.5 };

    const center = this.gridToIso(
      obj.gridX + footprint.width / 2,
      obj.gridY + footprint.height / 2,
    );
    const objDepth = obj.gridX + footprint.width * 0.5 + obj.gridY + footprint.height * 0.5;

    // Contact shadow grounded onto the floor
    const shadowKey =
      footprint.width === 2 && footprint.height === 2
        ? 'iso_shadow_2x2'
        : footprint.width === 2 || footprint.height === 2
          ? 'iso_shadow_2x1'
          : 'iso_shadow_1x1';
    if (this.textures.exists(shadowKey)) {
      const shadowAnchor = ISO_SPRITE_ANCHORS[shadowKey] ?? { ax: 0.5, ay: 0.5 };
      const shadow = this.add
        .image(Math.round(center.x), Math.round(center.y), shadowKey)
        .setOrigin(shadowAnchor.ax, shadowAnchor.ay)
        .setDepth(objDepth - 0.5);
      if (footprint.width === 1 && footprint.height === 2) {
        shadow.setFlipX(true);
      }
      this.roomLayer.add(shadow);
    }

    const sprite = this.add
      .image(Math.round(center.x), Math.round(center.y), texKey)
      .setOrigin(anchor.ax, anchor.ay)
      .setDepth(objDepth);

    if (obj.rotation === 90 || obj.rotation === 270) {
      sprite.setFlipX(true);
    }

    this.roomLayer.add(sprite);

    if (obj.category === 'rack') {
      const hasActive = (obj.slots ?? []).some((id) => {
        if (!id) return false;
        const m = gameController.state.machinesById[id];
        return Boolean(m && m.enabled && m.durability > 0 && powerOnline);
      });
      if (hasActive) {
        this.addFloorLightPool(obj.gridX, obj.gridY, footprint.width, footprint.height, 0x22d3ee, 0.14);
      }
      this.renderRackMachines(obj, objDepth, powerOnline);
    } else if (obj.category === 'cooling') {
      const enabled = obj.enabled !== false;
      const isCoolingActive = enabled && powerOnline;
      if (!enabled) {
        sprite.setTint(0x64748b);
      }
      const glow = this.addIsoDiamondGlow(
        obj.gridX,
        obj.gridY,
        footprint.width,
        footprint.height,
        0x17c6c1,
        isCoolingActive ? 0.16 : 0,
      );
      const fanBlades = this.add
        .graphics()
        .setPosition(Math.round(center.x), Math.round(center.y - 12))
        .setDepth(objDepth + 0.03);
      fanBlades.lineStyle(2, 0x17c6c1, 0.9);
      fanBlades.lineBetween(-5, 0, 5, 0);
      fanBlades.lineBetween(0, -5, 0, 5);
      fanBlades.fillStyle(0x67e8f9, 1);
      fanBlades.fillCircle(0, 0, 1.5);
      fanBlades.setAlpha(isCoolingActive ? 0.85 : 0.2);
      this.roomLayer.add(fanBlades);

      this.coolerPulses.push({
        glow,
        fanBlades,
        active: isCoolingActive,
        phase: obj.gridX * 0.7 + obj.gridY * 0.5,
      });
    } else if (obj.category === 'decoration') {
      if (meta.spriteKey === 'deco_lamp' || meta.spriteKey === 'deco_desk') {
        const color = meta.spriteKey === 'deco_lamp' ? 0xc084fc : 0x38bdf8;
        this.addFloorLightPool(obj.gridX, obj.gridY, footprint.width, footprint.height, color, 0.18);
        const glow = this.add
          .rectangle(Math.round(center.x), Math.round(center.y - 14), 18, 12, color, 0.2)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(objDepth + 0.02);
        this.roomLayer.add(glow);
        this.decoGlows.push({
          rect: glow,
          active: true,
          phase: obj.gridX + obj.gridY,
          baseAlpha: 0.2,
        });
      }
    }
  }

  private addFloorLightPool(
    gx: number,
    gy: number,
    fw: number,
    fh: number,
    color: number,
    alpha: number,
  ): void {
    const g = this.add.graphics().setDepth(-58).setBlendMode(Phaser.BlendModes.ADD);
    const c = this.gridToIso(gx + fw * 0.5, gy + fh * 0.5);
    g.fillStyle(color, alpha);
    g.fillEllipse(c.x, c.y, (fw + fh) * 20, (fw + fh) * 10);
    this.roomLayer.add(g);
  }

  private addIsoDiamondGlow(
    gx: number,
    gy: number,
    fw: number,
    fh: number,
    color: number,
    alpha: number,
  ): Phaser.GameObjects.Graphics {
    const g = this.add
      .graphics()
      .setDepth(-57)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(alpha);
    g.fillStyle(color, 1);
    g.fillPoints(
      [
        this.gridToIso(gx, gy),
        this.gridToIso(gx + fw, gy),
        this.gridToIso(gx + fw, gy + fh),
        this.gridToIso(gx, gy + fh),
      ],
      true,
    );
    this.roomLayer.add(g);
    return g;
  }

  private renderRackMachines(
    rack: PlacedObject,
    rackDepth: number,
    powerOnline: boolean,
  ): void {
    const slots = rack.slots ?? [];
    if (slots.length === 0) return;

    const total = slots.length;
    const cols = total >= 4 ? 2 : 1;
    const flipped = rack.rotation === 90 || rack.rotation === 270;

    slots.forEach((machineId, idx) => {
      if (!machineId) return;
      const machine = gameController.state.machinesById[machineId];
      if (!machine) return;
      const def = MACHINE_MAP[machine.definitionId];
      if (!def) return;

      const col = idx % cols;
      const row = Math.floor(idx / cols);

      // Compute isometric shelf coordinates matching each rack's open bays
      let localGx = 0.5;
      let localGy = 0.5;
      let shelfZ = 5 + row * 15;

      if (total === 2) {
        // Basic Shelf (1x1, 2 vertical slots)
        localGx = 0.5;
        localGy = 0.5;
        shelfZ = 5 + row * 15;
      } else if (total === 4) {
        // Standard Rack (2x1, 2x2 grid along 2-wide isometric axis)
        const widePos = col === 0 ? 0.56 : 1.44;
        localGx = flipped ? 0.55 : widePos;
        localGy = flipped ? widePos : 0.55;
        shelfZ = 5 + row * 17;
      } else {
        // Industrial Rack (2x2, 2x3 grid along 2-wide isometric axis)
        const widePos = col === 0 ? 0.56 : 1.44;
        localGx = flipped ? 1.15 : widePos;
        localGy = flipped ? widePos : 1.15;
        shelfZ = 5 + row * 15;
      }

      const isoPos = this.gridToIso(rack.gridX + localGx, rack.gridY + localGy);
      const mx = Math.round(isoPos.x);
      const my = Math.round(isoPos.y - shelfZ);

      const isActive = powerOnline && machine.enabled && machine.durability > 0;
      const machineIsoKey = `iso_${def.spriteKey}`;
      const texKey = this.textures.exists(machineIsoKey) ? machineIsoKey : def.spriteKey;
      const anchor = ISO_SPRITE_ANCHORS[machineIsoKey] ?? { ax: 0.5, ay: 0.85 };

      const machineSprite = this.add
        .image(mx, my, texKey)
        .setOrigin(anchor.ax, anchor.ay)
        .setDepth(rackDepth + 0.05 + row * 0.01 + col * 0.002);

      if (flipped) {
        machineSprite.setFlipX(true);
      }
      if (!isActive) {
        machineSprite.setTint(0x64748b);
      }

      this.roomLayer.add(machineSprite);

      const ledColor =
        def.tier >= 4
          ? 0xc084fc
          : def.tier === 3
            ? 0xfbbf24
            : def.tier === 2
              ? 0x22d3ee
              : 0x4ade80;

      const ledX = flipped ? mx - 4 : mx + 4;
      const led = this.add
        .rectangle(ledX, my - 5, 2, 2, isActive ? ledColor : 0x475569, 1)
        .setOrigin(0.5, 0.5)
        .setDepth(rackDepth + 0.08 + row * 0.01 + col * 0.002);

      this.roomLayer.add(led);
      this.machineLeds.push({
        rect: led,
        active: isActive,
        phase: idx * 1.1 + rack.gridX * 0.6,
        baseAlpha: 1,
      });
    });
  }

  private drawEmergencyTint(floor: FloorInstance): void {
    const overlay = this.add.graphics().setDepth(900);
    overlay.fillStyle(0xef4444, 0.09);
    overlay.fillPoints(
      [
        this.gridToIso(0, 0),
        this.gridToIso(floor.width, 0),
        this.gridToIso(floor.width, floor.height),
        this.gridToIso(0, floor.height),
      ],
      true,
    );
    this.roomLayer.add(overlay);
    this.emergencyOverlay = overlay;
  }

  private createDustMotes(floor: FloorInstance): void {
    const pW = this.gridToIso(0, floor.height);
    const pE = this.gridToIso(floor.width, 0);
    const pN = this.gridToIso(0, 0);
    const pS = this.gridToIso(floor.width, floor.height);

    const minX = pW.x + 12;
    const maxX = pE.x - 12;
    const minY = pN.y - WALL_HEIGHT * 0.6;
    const maxY = pS.y - 8;

    for (let i = 0; i < 18; i++) {
      const rx = minX + ((i * 53) % Math.max(20, maxX - minX));
      const ry = minY + ((i * 37) % Math.max(20, maxY - minY));
      const size = i % 3 === 0 ? 2 : 1;
      const rect = this.add
        .rectangle(rx, ry, size, size, 0xe2e8f0, 0.25)
        .setDepth(850);
      this.roomLayer.add(rect);
      this.dustMotes.push({
        rect,
        vx: (i % 2 === 0 ? 1 : -1) * (3 + (i % 4)),
        vy: -2 - (i % 3),
        minX,
        maxX,
        minY,
        maxY,
        phase: i * 0.8,
      });
    }
  }

  private drawGridOverlay(): void {
    this.gridGraphics.clear();
    const dims = this.getActiveDimensions();
    if (!dims.width || !dims.height) return;

    const isPlacing = Boolean(this.placement);
    const lineAlpha = isPlacing ? 0.38 : 0.16;
    this.gridGraphics.lineStyle(1, 0x17c6c1, lineAlpha);

    for (let x = 0; x <= dims.width; x++) {
      const a = this.gridToIso(x, 0);
      const b = this.gridToIso(x, dims.height);
      this.gridGraphics.lineBetween(a.x, a.y, b.x, b.y);
    }
    for (let y = 0; y <= dims.height; y++) {
      const a = this.gridToIso(0, y);
      const b = this.gridToIso(dims.width, y);
      this.gridGraphics.lineBetween(a.x, a.y, b.x, b.y);
    }

    if (this.selectedInstanceId) {
      if (this.isYardView()) {
        const prop = this.getDisplayProperty();
        const sel = prop?.yard.objects.find((o) => o.instanceId === this.selectedInstanceId);
        if (sel) {
          const fp = getYardFootprint(sel.definitionId, sel.category, sel.rotation);
          this.gridGraphics.lineStyle(2, 0xfacc15, 0.95);
          this.gridGraphics.strokePoints(
            [
              this.gridToIso(sel.gridX, sel.gridY),
              this.gridToIso(sel.gridX + fp.width, sel.gridY),
              this.gridToIso(sel.gridX + fp.width, sel.gridY + fp.height),
              this.gridToIso(sel.gridX, sel.gridY + fp.height),
            ],
            true,
            true,
          );
        }
        return;
      }

      const floor = this.getActiveFloor();
      const selected = floor?.objects.find((o) => o.instanceId === this.selectedInstanceId);
      if (selected) {
        this.gridGraphics.lineStyle(2, 0xfacc15, 0.95);
        if (isWallMountedItem(selected.definitionId, selected.category)) {
          const baseFp = getObjectFootprint(selected.definitionId, selected.category, 0);
          const span = Math.max(1, baseFp.width);
          const side = selected.wallSide ?? (selected.gridX === 0 ? 'left' : 'right');
          const wallU = selected.wallU ?? (side === 'left' ? selected.gridY : selected.gridX);
          const wallZ = selected.wallZ ?? 38;
          const a = side === 'left' ? this.gridToIso(0, wallU) : this.gridToIso(wallU, 0);
          const b = side === 'left' ? this.gridToIso(0, wallU + span) : this.gridToIso(wallU + span, 0);
          this.gridGraphics.strokePoints(
            [
              { x: a.x, y: a.y - wallZ - 14 },
              { x: b.x, y: b.y - wallZ - 14 },
              { x: b.x, y: b.y - Math.max(4, wallZ - 14) },
              { x: a.x, y: a.y - Math.max(4, wallZ - 14) },
            ],
            true,
            true,
          );
        } else {
          const fp = getObjectFootprint(
            selected.definitionId,
            selected.category,
            selected.rotation,
          );
          this.gridGraphics.strokePoints(
            [
              this.gridToIso(selected.gridX, selected.gridY),
              this.gridToIso(selected.gridX + fp.width, selected.gridY),
              this.gridToIso(selected.gridX + fp.width, selected.gridY + fp.height),
              this.gridToIso(selected.gridX, selected.gridY + fp.height),
            ],
            true,
            true,
          );
        }
      }
    }
  }

  private findObjectAt(
    floor: FloorInstance,
    gridX: number,
    gridY: number,
  ): PlacedObject | undefined {
    const floorMatch = floor.objects.find((obj) => {
      if (isWallMountedItem(obj.definitionId, obj.category)) return false;
      const fp = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);
      return (
        gridX >= obj.gridX &&
        gridX < obj.gridX + fp.width &&
        gridY >= obj.gridY &&
        gridY < obj.gridY + fp.height
      );
    });
    if (floorMatch) return floorMatch;

    return floor.objects.find((obj) => {
      if (!isWallMountedItem(obj.definitionId, obj.category)) return false;
      const fp = getObjectFootprint(obj.definitionId, obj.category, obj.rotation);
      const wallSide = obj.wallSide ?? (obj.gridX === 0 ? 'left' : 'right');
      const wallU = Math.floor(obj.wallU ?? (wallSide === 'left' ? obj.gridY : obj.gridX));
      if (wallSide === 'left' && gridX === 0) {
        return gridY >= wallU && gridY < wallU + Math.max(1, fp.width);
      }
      if (wallSide === 'right' && gridY === 0) {
        return gridX >= wallU && gridX < wallU + Math.max(1, fp.width);
      }
      return false;
    });
  }

  private findYardObjectAt(
    yard: NonNullable<ReturnType<typeof getActiveProperty>>['yard'],
    gridX: number,
    gridY: number,
  ): YardPlacedObject | undefined {
    return yard.objects.find((obj) => {
      const fp = getYardFootprint(obj.definitionId, obj.category, obj.rotation);
      return (
        gridX >= obj.gridX &&
        gridX < obj.gridX + fp.width &&
        gridY >= obj.gridY &&
        gridY < obj.gridY + fp.height
      );
    });
  }

  private updateHoverFromPointer(pointer: Phaser.Input.Pointer): void {
    const floor = this.getActiveFloor();
    const prop = this.getDisplayProperty();
    if (!floor && !prop) {
      this.hoveredGrid = null;
      this.hoverGraphics.clear();
      this.tooltipBg.setVisible(false);
      this.tooltipText.setVisible(false);
      return;
    }

    const grid = this.screenToIsoGrid(pointer.x, pointer.y, floor);
    this.hoveredGrid = grid;
    this.hoverGraphics.clear();

    if (!grid) {
      this.tooltipBg.setVisible(false);
      this.tooltipText.setVisible(false);
      return;
    }

    if (!this.placement) {
      this.hoverGraphics.lineStyle(1.5, 0x22d3ee, 0.85);
      this.hoverGraphics.strokePoints(
        [
          this.gridToIso(grid.x, grid.y),
          this.gridToIso(grid.x + 1, grid.y),
          this.gridToIso(grid.x + 1, grid.y + 1),
          this.gridToIso(grid.x, grid.y + 1),
        ],
        true,
        true,
      );
    }

    let label = `Tile (${grid.x}, ${grid.y})`;
    if (this.isYardView() && prop) {
      const yard = prop.yard;
      const yHit = this.findYardObjectAt(yard, grid.x, grid.y);
      if (yHit) {
        const meta = this.getObjectMeta(yHit.definitionId, yHit.category);
        label =
          yHit.category === 'yard_power'
            ? `${tItem('all', yHit.definitionId, 'name', meta.name)} [${yHit.enabled ? t('common.on') : t('common.off')} • ${Math.round(yHit.condition)}%]`
            : tItem('all', yHit.definitionId, 'name', meta.name);
      } else {
        const slot = yard.parkingSlots.find(
          (s) => grid.x >= s.gridX && grid.x < s.gridX + 2 && grid.y >= s.gridY && grid.y < s.gridY + 2,
        );
        const parkedVeh = slot
          ? gameController.state.vehicles.find(
              (v) => v.parkedPropertyId === prop.instanceId && v.parkedSlotIndex === slot.slotIndex,
            )
          : yard.helipad &&
              grid.x >= yard.helipad.gridX &&
              grid.x < yard.helipad.gridX + 3 &&
              grid.y >= yard.helipad.gridY &&
              grid.y < yard.helipad.gridY + 3
            ? gameController.state.vehicles.find(
                (v) => v.parkedPropertyId === prop.instanceId && v.category === 'helicopter',
              )
            : undefined;
        if (parkedVeh) {
          label = tItem('vehicles', parkedVeh.definitionId, 'name', VEHICLE_MAP[parkedVeh.definitionId]?.name ?? t('scene.parkedVehicle'));
        } else if (slot) {
          label = t('scene.parkingBay', { num: slot.slotIndex + 1 });
        } else if (
          yard.helipad &&
          grid.x >= yard.helipad.gridX &&
          grid.x < yard.helipad.gridX + 3 &&
          grid.y >= yard.helipad.gridY &&
          grid.y < yard.helipad.gridY + 3
        ) {
          label = t('scene.helipad');
        } else if (grid.x === yard.junctionX && grid.y === yard.junctionY) {
          label = `${t('scene.junction')} (${gameController.state.electricity.status})`;
        } else if (grid.x === yard.houseDoorX && grid.y === yard.houseDoorY) {
          label = t('scene.entrance');
        }
      }
    } else if (floor) {
      const hit = this.findObjectAt(floor, grid.x, grid.y);
      if (hit) {
        const meta = this.getObjectMeta(hit.definitionId, hit.category);
        const itemLabel = tItem('all', hit.definitionId, 'name', meta.name);
        if (hit.category === 'rack') {
          const installed = (hit.slots ?? []).filter(Boolean).length;
          const total = hit.slots?.length ?? 0;
          label = `${itemLabel} [${installed}/${total}]`;
        } else if (hit.category === 'cooling') {
          const status = hit.enabled === false ? t('common.off') : t('common.on');
          label = `${itemLabel} [${status}]`;
        } else if (hit.category === 'workstation') {
          const emp = hit.assignedEmployeeId
            ? gameController.state.employees.find((e) => e.instanceId === hit.assignedEmployeeId)
            : undefined;
          label = emp ? `${itemLabel} (${emp.name})` : `${itemLabel} (${t('common.available')})`;
        } else {
          label = itemLabel;
        }
      } else if (grid.x === floor.doorX && grid.y === floor.doorY) {
        label = t('scene.roomDoor');
      } else if (grid.x === floor.panelX && grid.y === floor.panelY) {
        label = `${t('scene.elecPanel')} (${gameController.state.electricity.status})`;
      }
    }

    this.tooltipText.setText(label);
    const padX = 8;
    const padY = 5;
    const w = this.tooltipText.width + padX * 2;
    const h = this.tooltipText.height + padY * 2;
    const tx = Phaser.Math.Clamp(pointer.x + 14, 8, this.scale.width - w - 8);
    const ty = Phaser.Math.Clamp(pointer.y - h - 8, 56, this.scale.height - h - 8);

    this.tooltipBg.setPosition(tx, ty).setSize(w, h).setVisible(true);
    this.tooltipText.setPosition(tx + padX, ty + padY).setVisible(true);
  }

  private handleObjectClick(obj: PlacedObject | YardPlacedObject, isYard = false): void {
    this.selectedInstanceId = obj.instanceId;

    if (isYard) {
      const yObj = obj as YardPlacedObject;
      if (yObj.category === 'yard_power') {
        toggleYardPowerEquipment(gameController.state, yObj.instanceId);
        eventBus.emit('state:changed', gameController.state);
      } else {
        eventBus.emit('sound:play', { key: 'click' });
      }
      this.rebuildActionBar();
      this.drawGridOverlay();
      return;
    }

    const pObj = obj as PlacedObject;
    const floor = this.getActiveFloor();
    if (!floor) return;

    if (pObj.category === 'rack') {
      eventBus.emit('sound:play', { key: 'click' });
      eventBus.emit('rack:selected', {
        floorId: floor.instanceId,
        rackInstanceId: pObj.instanceId,
      });
    } else if (pObj.category === 'cooling') {
      toggleCooling(gameController.state, floor.instanceId, pObj.instanceId);
      eventBus.emit('state:changed', gameController.state);
      this.renderRoom();
    } else {
      eventBus.emit('sound:play', { key: 'click' });
    }

    this.rebuildActionBar();
    this.drawGridOverlay();
  }

  private startPlacement(state: PlacementState): void {
    if (this.previewProp) return;
    this.placement = state;
    this.ghostLayer.removeAll(true);

    const meta = this.getObjectMeta(state.definitionId, state.category);
    const isoKey = `iso_${meta.spriteKey}`;
    const texKey = this.textures.exists(isoKey) ? isoKey : meta.spriteKey;
    const anchor = ISO_SPRITE_ANCHORS[isoKey] ?? { ax: 0.5, ay: 0.5 };

    this.ghostSprite = this.add
      .image(0, 0, texKey)
      .setOrigin(anchor.ax, anchor.ay)
      .setAlpha(0.75);

    this.ghostFootprint = this.add.graphics();
    this.ghostLayer.add([this.ghostFootprint, this.ghostSprite]);

    this.placementBanner.setVisible(true);
    const displayName = tItem('all', state.definitionId, 'name', meta.name);
    const hint = isWallMountedItem(state.definitionId, state.category)
      ? t('scene.mountHint', { name: displayName })
      : state.mode === 'move'
        ? t('scene.movingHint', { name: displayName })
        : t('scene.placingHint', { name: displayName });
    this.placementBannerText.setText(hint);

    this.drawGridOverlay();
    this.updateGhostPreview();
  }

  private beginDragMove(obj: PlacedObject | YardPlacedObject, isYard = false): void {
    if (this.previewProp) return;
    this.selectedInstanceId = obj.instanceId;
    this.rebuildActionBar();
    const pObj = obj as PlacedObject;
    this.startPlacement({
      mode: 'move',
      instanceId: obj.instanceId,
      definitionId: obj.definitionId,
      category: obj.category,
      rotation: obj.rotation,
      isYard,
      wallSideOverride: pObj.wallSide,
    });
    this.renderRoom();
  }

  private rotateActivePlacement(): void {
    if (!this.placement) return;
    if (isWallMountedItem(this.placement.definitionId, this.placement.category)) {
      this.placement.wallSideOverride =
        this.placement.wallSideOverride === 'right' ? 'left' : 'right';
      eventBus.emit('sound:play', { key: 'click' });
      this.updateGhostPreview();
      return;
    }

    const meta = this.getObjectMeta(
      this.placement.definitionId,
      this.placement.category,
    );
    if (!meta.rotatable) return;

    this.placement.rotation = (((this.placement.rotation + 90) % 360) as Rotation);
    eventBus.emit('sound:play', { key: 'click' });
    this.updateGhostPreview();
  }

  private rotateSelectedObject(): void {
    if (this.previewProp) return;
    if (this.isYardView()) {
      const prop = getActiveProperty(gameController.state);
      const yObj = prop?.yard.objects.find((o) => o.instanceId === this.selectedInstanceId);
      if (!prop || !yObj) return;
      const meta = this.getObjectMeta(yObj.definitionId, yObj.category);
      if (!meta.rotatable) return;
      const prevRot = yObj.rotation;
      const nextRot = (((prevRot + 90) % 360) as Rotation);
      const res = moveYardObject(gameController.state, yObj.instanceId, yObj.gridX, yObj.gridY, nextRot);
      if (res.ok) {
        this.pushUndoEntry({
          kind: 'yard',
          instanceId: yObj.instanceId,
          prevX: yObj.gridX,
          prevY: yObj.gridY,
          prevRot,
          nextX: yObj.gridX,
          nextY: yObj.gridY,
          nextRot,
        });
        eventBus.emit('sound:play', { key: 'move' });
        eventBus.emit('state:changed', gameController.state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
      }
      return;
    }

    const floor = this.getActiveFloor();
    if (!floor || !this.selectedInstanceId) return;

    const obj = floor.objects.find((o) => o.instanceId === this.selectedInstanceId);
    if (!obj) return;

    // Wall-mounted items rotate by flipping between the left wall and right wall
    if (isWallMountedItem(obj.definitionId, obj.category)) {
      const fp = getObjectFootprint(obj.definitionId, obj.category, 0);
      const span = Math.max(1, fp.width);
      const prevSide = obj.wallSide ?? (obj.gridX === 0 ? 'left' : 'right');
      const prevU = obj.wallU ?? (prevSide === 'left' ? obj.gridY : obj.gridX);
      const nextSide: 'left' | 'right' = prevSide === 'left' ? 'right' : 'left';
      const maxU = Math.max(0.25, (nextSide === 'left' ? floor.height : floor.width) - span - 0.25);
      const nextU = Phaser.Math.Clamp(prevU, 0.25, maxU);
      const nextX = nextSide === 'left' ? 0 : Math.floor(nextU);
      const nextY = nextSide === 'right' ? 0 : Math.floor(nextU);

      const res = movePlacedObject(
        gameController.state,
        floor.instanceId,
        obj.instanceId,
        nextX,
        nextY,
        obj.rotation,
        { wallSide: nextSide, wallU: nextU, wallZ: obj.wallZ ?? 38 },
      );
      if (res.ok) {
        this.pushUndoEntry({
          kind: 'floor',
          floorId: floor.instanceId,
          instanceId: obj.instanceId,
          prevX: obj.gridX,
          prevY: obj.gridY,
          prevRot: obj.rotation,
          prevWallSide: prevSide,
          prevWallU: prevU,
          nextX,
          nextY,
          nextRot: obj.rotation,
          nextWallSide: nextSide,
          nextWallU: nextU,
        });
        eventBus.emit('sound:play', { key: 'move' });
        eventBus.emit('state:changed', gameController.state);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
      }
      return;
    }

    const meta = this.getObjectMeta(obj.definitionId, obj.category);
    if (!meta.rotatable) return;

    const prevRot = obj.rotation;
    const nextRot = (((prevRot + 90) % 360) as Rotation);
    const res = movePlacedObject(
      gameController.state,
      floor.instanceId,
      obj.instanceId,
      obj.gridX,
      obj.gridY,
      nextRot,
    );

    if (res.ok) {
      this.pushUndoEntry({
        kind: 'floor',
        floorId: floor.instanceId,
        instanceId: obj.instanceId,
        prevX: obj.gridX,
        prevY: obj.gridY,
        prevRot,
        nextX: obj.gridX,
        nextY: obj.gridY,
        nextRot,
      });
      eventBus.emit('sound:play', { key: 'move' });
      eventBus.emit('state:changed', gameController.state);
    } else {
      eventBus.emit('sound:play', { key: 'error' });
    }
  }

  private resolveWallHover(
    floor: FloorInstance,
    defId: string,
    category: PlaceableCategory,
    gx: number,
    gy: number,
    preferredSide?: 'left' | 'right',
  ): { wallSide: 'left' | 'right'; wallU: number; wallZ: number } | null {
    const fp = getObjectFootprint(defId, category, 0);
    const span = Math.max(1, fp.width);

    if (gx === 0 && gy === 0) {
      const side = preferredSide ?? 'left';
      const maxU = (side === 'left' ? floor.height : floor.width) - span - 0.25;
      const wallU = Phaser.Math.Clamp(0.25, 0.25, Math.max(0.25, maxU));
      return { wallSide: side, wallU, wallZ: 38 };
    }
    if (gx === 0) {
      const wallU = Phaser.Math.Clamp(gy, 0.25, Math.max(0.25, floor.height - span - 0.25));
      return { wallSide: 'left', wallU, wallZ: 38 };
    }
    if (gy === 0) {
      const wallU = Phaser.Math.Clamp(gx, 0.25, Math.max(0.25, floor.width - span - 0.25));
      return { wallSide: 'right', wallU, wallZ: 38 };
    }
    return null;
  }

  private updateGhostPreview(): void {
    if (!this.placement || !this.ghostSprite || !this.ghostFootprint) return;
    if (!this.hoveredGrid) {
      this.ghostLayer.setVisible(false);
      return;
    }

    if (this.placement.isYard || this.isYardView()) {
      const prop = getActiveProperty(gameController.state);
      if (!prop) {
        this.ghostLayer.setVisible(false);
        return;
      }
      this.ghostLayer.setVisible(true);
      const yCat = this.placement.category === 'yard_power' ? 'yard_power' : 'yard_decor';
      const fp = getYardFootprint(this.placement.definitionId, yCat, this.placement.rotation);
      const valid = canPlaceInYard(
        prop.yard,
        this.placement.definitionId,
        yCat,
        this.hoveredGrid.x,
        this.hoveredGrid.y,
        this.placement.rotation,
        this.placement.mode === 'move' ? this.placement.instanceId : undefined,
      );
      const center = this.gridToIso(
        this.hoveredGrid.x + fp.width / 2,
        this.hoveredGrid.y + fp.height / 2,
      );
      this.ghostSprite
        .setPosition(Math.round(center.x), Math.round(center.y))
        .setFlipX(this.placement.rotation === 90 || this.placement.rotation === 270)
        .setTint(valid ? 0x4ade80 : 0xef4444);

      const pts = [
        this.gridToIso(this.hoveredGrid.x, this.hoveredGrid.y),
        this.gridToIso(this.hoveredGrid.x + fp.width, this.hoveredGrid.y),
        this.gridToIso(this.hoveredGrid.x + fp.width, this.hoveredGrid.y + fp.height),
        this.gridToIso(this.hoveredGrid.x, this.hoveredGrid.y + fp.height),
      ];
      this.ghostFootprint.clear();
      this.ghostFootprint.fillStyle(valid ? 0x22c55e : 0xef4444, 0.28);
      this.ghostFootprint.fillPoints(pts, true);
      this.ghostFootprint.lineStyle(2, valid ? 0x4ade80 : 0xf87171, 0.92);
      this.ghostFootprint.strokePoints(pts, true, true);
      return;
    }

    const floor = this.getActiveFloor();
    if (!floor) {
      this.ghostLayer.setVisible(false);
      return;
    }

    this.ghostLayer.setVisible(true);

    if (isWallMountedItem(this.placement.definitionId, this.placement.category)) {
      const fp = getObjectFootprint(this.placement.definitionId, this.placement.category, 0);
      const span = Math.max(1, fp.width);
      const resolved = this.resolveWallHover(
        floor,
        this.placement.definitionId,
        this.placement.category,
        this.hoveredGrid.x,
        this.hoveredGrid.y,
        this.placement.wallSideOverride,
      );
      const valid = Boolean(
        resolved &&
          canPlaceOnWall(
            floor,
            this.placement.definitionId,
            this.placement.category,
            resolved.wallSide,
            resolved.wallU,
            resolved.wallZ,
            this.placement.mode === 'move' ? this.placement.instanceId : undefined,
          ),
      );
      const meta = this.getObjectMeta(this.placement.definitionId, this.placement.category);
      let pts: { x: number; y: number }[];
      if (resolved) {
        const uMid = resolved.wallU + span * 0.5;
        const base =
          resolved.wallSide === 'left' ? this.gridToIso(0, uMid) : this.gridToIso(uMid, 0);
        const orientedKey = `iso_${meta.spriteKey}_${resolved.wallSide === 'left' ? 'l' : 'r'}`;
        if (this.textures.exists(orientedKey)) {
          this.ghostSprite.setTexture(orientedKey).setOrigin(0.5, 0.5);
        }
        this.ghostSprite
          .setPosition(Math.round(base.x), Math.round(base.y - resolved.wallZ))
          .setFlipX(false)
          .setTint(valid ? 0x4ade80 : 0xef4444);

        const gx0 = resolved.wallSide === 'left' ? 0 : resolved.wallU;
        const gy0 = resolved.wallSide === 'right' ? 0 : resolved.wallU;
        const fw = resolved.wallSide === 'left' ? 1 : span;
        const fh = resolved.wallSide === 'left' ? span : 1;
        pts = [
          this.gridToIso(gx0, gy0),
          this.gridToIso(gx0 + fw, gy0),
          this.gridToIso(gx0 + fw, gy0 + fh),
          this.gridToIso(gx0, gy0 + fh),
        ];
      } else {
        const c = this.gridToIso(this.hoveredGrid.x + 0.5, this.hoveredGrid.y + 0.5);
        this.ghostSprite.setPosition(Math.round(c.x), Math.round(c.y - 24)).setTint(0xef4444);
        pts = [
          this.gridToIso(this.hoveredGrid.x, this.hoveredGrid.y),
          this.gridToIso(this.hoveredGrid.x + 1, this.hoveredGrid.y),
          this.gridToIso(this.hoveredGrid.x + 1, this.hoveredGrid.y + 1),
          this.gridToIso(this.hoveredGrid.x, this.hoveredGrid.y + 1),
        ];
      }
      this.ghostFootprint.clear();
      this.ghostFootprint.fillStyle(valid ? 0x22c55e : 0xef4444, 0.28);
      this.ghostFootprint.fillPoints(pts, true);
      this.ghostFootprint.lineStyle(2, valid ? 0x4ade80 : 0xf87171, 0.92);
      this.ghostFootprint.strokePoints(pts, true, true);
      return;
    }

    const fp = getObjectFootprint(
      this.placement.definitionId,
      this.placement.category,
      this.placement.rotation,
    );

    const valid = canPlaceObject(
      floor,
      this.placement.definitionId,
      this.placement.category,
      this.hoveredGrid.x,
      this.hoveredGrid.y,
      this.placement.rotation,
      this.placement.mode === 'move' ? this.placement.instanceId : undefined,
    );

    const center = this.gridToIso(
      this.hoveredGrid.x + fp.width / 2,
      this.hoveredGrid.y + fp.height / 2,
    );

    this.ghostSprite
      .setPosition(Math.round(center.x), Math.round(center.y))
      .setFlipX(this.placement.rotation === 90 || this.placement.rotation === 270)
      .setTint(valid ? 0x4ade80 : 0xef4444);

    const pts = [
      this.gridToIso(this.hoveredGrid.x, this.hoveredGrid.y),
      this.gridToIso(this.hoveredGrid.x + fp.width, this.hoveredGrid.y),
      this.gridToIso(this.hoveredGrid.x + fp.width, this.hoveredGrid.y + fp.height),
      this.gridToIso(this.hoveredGrid.x, this.hoveredGrid.y + fp.height),
    ];

    this.ghostFootprint.clear();
    this.ghostFootprint.fillStyle(valid ? 0x22c55e : 0xef4444, 0.28);
    this.ghostFootprint.fillPoints(pts, true);
    this.ghostFootprint.lineStyle(2, valid ? 0x4ade80 : 0xf87171, 0.92);
    this.ghostFootprint.strokePoints(pts, true, true);
  }

  private confirmPlacementAt(gridX: number, gridY: number): void {
    if (!this.placement) return;
    const current = this.placement;

    if (current.isYard || this.isYardView()) {
      const prop = getActiveProperty(gameController.state);
      if (!prop) return;
      const yCat = current.category === 'yard_power' ? 'yard_power' : 'yard_decor';
      const existing =
        current.mode === 'move'
          ? prop.yard.objects.find((o) => o.instanceId === current.instanceId)
          : undefined;
      const res =
        current.mode === 'inventory'
          ? yCat === 'yard_power'
            ? placeYardPowerFromInventory(gameController.state, current.instanceId, gridX, gridY, current.rotation)
            : placeYardDecorFromInventory(gameController.state, current.instanceId, gridX, gridY, current.rotation)
          : moveYardObject(gameController.state, current.instanceId, gridX, gridY, current.rotation);

      if (res.ok) {
        if (existing) {
          this.pushUndoEntry({
            kind: 'yard',
            instanceId: current.instanceId,
            prevX: existing.gridX,
            prevY: existing.gridY,
            prevRot: existing.rotation,
            nextX: gridX,
            nextY: gridY,
            nextRot: current.rotation,
          });
        }
        const fp = getYardFootprint(current.definitionId, yCat, current.rotation);
        this.placement = null;
        this.ghostLayer.removeAll(true);
        this.placementBanner.setVisible(false);
        eventBus.emit('state:changed', gameController.state);
        this.flashPlacementDiamond(gridX, gridY, fp.width, fp.height);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
      }
      return;
    }

    const floor = this.getActiveFloor();
    if (!floor) return;

    const wallMounted = isWallMountedItem(current.definitionId, current.category);
    const wallCoords = wallMounted
      ? this.resolveWallHover(
          floor,
          current.definitionId,
          current.category,
          gridX,
          gridY,
          current.wallSideOverride,
        ) ?? undefined
      : undefined;

    if (current.mode === 'inventory') {
      const res = placeFromInventory(
        gameController.state,
        floor.instanceId,
        current.instanceId,
        current.category,
        gridX,
        gridY,
        current.rotation,
        wallCoords,
      );
      if (res.ok) {
        const fp = getObjectFootprint(current.definitionId, current.category, current.rotation);
        const span = Math.max(1, fp.width);
        const fx = wallCoords ? (wallCoords.wallSide === 'left' ? 0 : Math.floor(wallCoords.wallU)) : gridX;
        const fy = wallCoords ? (wallCoords.wallSide === 'right' ? 0 : Math.floor(wallCoords.wallU)) : gridY;
        const fw = wallCoords ? (wallCoords.wallSide === 'left' ? 1 : span) : fp.width;
        const fh = wallCoords ? (wallCoords.wallSide === 'left' ? span : 1) : fp.height;
        this.placement = null;
        this.ghostLayer.removeAll(true);
        this.placementBanner.setVisible(false);
        eventBus.emit('state:changed', gameController.state);
        this.flashPlacementDiamond(fx, fy, fw, fh);
      } else {
        eventBus.emit('sound:play', { key: 'error' });
      }
      return;
    }

    const prevObj = floor.objects.find((o) => o.instanceId === current.instanceId);
    const prevSnapshot = prevObj
      ? {
          x: prevObj.gridX,
          y: prevObj.gridY,
          rot: prevObj.rotation,
          wallSide: prevObj.wallSide,
          wallU: prevObj.wallU,
        }
      : null;

    const res = movePlacedObject(
      gameController.state,
      floor.instanceId,
      current.instanceId,
      gridX,
      gridY,
      current.rotation,
      wallCoords,
    );
    if (res.ok) {
      if (prevSnapshot) {
        this.pushUndoEntry({
          kind: 'floor',
          floorId: floor.instanceId,
          instanceId: current.instanceId,
          prevX: prevSnapshot.x,
          prevY: prevSnapshot.y,
          prevRot: prevSnapshot.rot,
          prevWallSide: prevSnapshot.wallSide,
          prevWallU: prevSnapshot.wallU,
          nextX: wallCoords ? (wallCoords.wallSide === 'left' ? 0 : Math.floor(wallCoords.wallU)) : gridX,
          nextY: wallCoords ? (wallCoords.wallSide === 'right' ? 0 : Math.floor(wallCoords.wallU)) : gridY,
          nextRot: current.rotation,
          nextWallSide: wallCoords?.wallSide,
          nextWallU: wallCoords?.wallU,
        });
      }
      const fp = getObjectFootprint(current.definitionId, current.category, current.rotation);
      const span = Math.max(1, fp.width);
      const fx = wallCoords ? (wallCoords.wallSide === 'left' ? 0 : Math.floor(wallCoords.wallU)) : gridX;
      const fy = wallCoords ? (wallCoords.wallSide === 'right' ? 0 : Math.floor(wallCoords.wallU)) : gridY;
      const fw = wallCoords ? (wallCoords.wallSide === 'left' ? 1 : span) : fp.width;
      const fh = wallCoords ? (wallCoords.wallSide === 'left' ? span : 1) : fp.height;
      eventBus.emit('sound:play', { key: 'move' });
      this.placement = null;
      this.ghostLayer.removeAll(true);
      this.placementBanner.setVisible(false);
      eventBus.emit('state:changed', gameController.state);
      this.flashPlacementDiamond(fx, fy, fw, fh);
    } else {
      eventBus.emit('sound:play', { key: 'error' });
    }
  }

  private flashPlacementDiamond(
    gridX: number,
    gridY: number,
    width: number,
    height: number,
  ): void {
    const center = this.gridToIso(gridX + width * 0.5, gridY + height * 0.5);
    const pts = [
      this.gridToIso(gridX, gridY),
      this.gridToIso(gridX + width, gridY),
      this.gridToIso(gridX + width, gridY + height),
      this.gridToIso(gridX, gridY + height),
    ].map((p) => ({ x: p.x - center.x, y: p.y - center.y }));

    const flash = this.add
      .graphics()
      .setPosition(center.x, center.y)
      .setDepth(1000);
    flash.fillStyle(0x17c6c1, 0.36);
    flash.fillPoints(pts, true);
    flash.lineStyle(2, 0x17c6c1, 0.95);
    flash.strokePoints(pts, true, true);
    this.roomLayer.add(flash);

    this.tweens.add({
      targets: flash,
      alpha: 0,
      scaleX: 1.12,
      scaleY: 1.12,
      duration: 280,
      ease: 'Quad.Out',
      onComplete: () => flash.destroy(),
    });
  }

  private cancelPlacement(silent = false): void {
    const wasMove = this.placement?.mode === 'move';
    this.placement = null;
    this.pendingDrag = null;
    this.ghostLayer.removeAll(true);
    this.placementBanner.setVisible(false);
    this.drawGridOverlay();

    if (wasMove) {
      this.renderRoom();
    }
    if (!silent) {
      eventBus.emit('sound:play', { key: 'click' });
    }
  }

  private rebuildActionBar(): void {
    this.actionBar.removeAll(true);
    if (!this.selectedInstanceId || this.placement || this.previewProp) {
      this.actionBar.setVisible(false);
      return;
    }

    const isYard = this.isYardView();
    const prop = getActiveProperty(gameController.state);
    const floor = this.getActiveFloor();

    const obj: PlacedObject | YardPlacedObject | undefined = isYard
      ? prop?.yard.objects.find((o) => o.instanceId === this.selectedInstanceId)
      : floor?.objects.find((o) => o.instanceId === this.selectedInstanceId);

    if (!obj || (!isYard && !floor)) {
      this.selectedInstanceId = null;
      this.actionBar.setVisible(false);
      return;
    }

    const meta = this.getObjectMeta(obj.definitionId, obj.category);
    const displayName = tItem('all', obj.definitionId, 'name', meta.name);
    const buttons: { label: string; color: number; onClick: () => void }[] = [];

    if (isYard) {
      const yObj = obj as YardPlacedObject;
      if (yObj.category === 'yard_power') {
        buttons.push({
          label: yObj.enabled ? t('scene.turnOff') : t('scene.turnOn'),
          color: 0x0e7490,
          onClick: () => {
            toggleYardPowerEquipment(gameController.state, yObj.instanceId);
            eventBus.emit('state:changed', gameController.state);
          },
        });
        if (yObj.condition < 99.5) {
          buttons.push({
            label: t('scene.repair'),
            color: 0x15803d,
            onClick: () => {
              repairYardPowerEquipment(gameController.state, yObj.instanceId);
              eventBus.emit('state:changed', gameController.state);
            },
          });
        }
      }
      if (meta.rotatable) {
        buttons.push({
          label: t('scene.rotate'),
          color: 0x334155,
          onClick: () => this.rotateSelectedObject(),
        });
      }
      buttons.push({
        label: t('scene.move'),
        color: 0x334155,
        onClick: () => this.beginDragMove(yObj, true),
      });
      buttons.push({
        label: t('scene.store'),
        color: 0x7f1d1d,
        onClick: () => {
          removeYardObjectToInventory(gameController.state, yObj.instanceId);
          this.selectedInstanceId = null;
          eventBus.emit('state:changed', gameController.state);
        },
      });
      const quote = quotePlacedObjectResale(gameController.state, yObj);
      buttons.push({
        label: `${t('common.sell')} ${formatUsd(quote.salePrice, 0)}`,
        color: 0xb45309,
        onClick: () => {
          showConfirmDialog({
            title: t('selling.confirmSellTitle'),
            message: t('selling.confirmSellMsg', {
              name: displayName,
              price: formatUsd(quote.salePrice),
              pct: Math.round(quote.depreciationRate * 100),
            }),
            confirmLabel: t('common.sell'),
            danger: true,
            onConfirm: () => {
              sellYardObject(gameController.state, yObj.instanceId);
              this.selectedInstanceId = null;
              eventBus.emit('state:changed', gameController.state);
            },
          });
        },
      });
    } else if (floor) {
      const pObj = obj as PlacedObject;
      if (pObj.category === 'rack') {
        buttons.push({
          label: t('scene.openRack'),
          color: 0x0e7490,
          onClick: () => {
            eventBus.emit('rack:selected', {
              floorId: floor.instanceId,
              rackInstanceId: pObj.instanceId,
            });
          },
        });
      } else if (pObj.category === 'cooling') {
        buttons.push({
          label: pObj.enabled === false ? t('scene.turnOn') : t('scene.turnOff'),
          color: 0x0e7490,
          onClick: () => {
            toggleCooling(gameController.state, floor.instanceId, pObj.instanceId);
            eventBus.emit('state:changed', gameController.state);
          },
        });
      }

      if (meta.rotatable || isWallMountedItem(pObj.definitionId, pObj.category)) {
        buttons.push({
          label: t('scene.rotate'),
          color: 0x334155,
          onClick: () => this.rotateSelectedObject(),
        });
      }

      buttons.push({
        label: t('scene.move'),
        color: 0x334155,
        onClick: () => this.beginDragMove(pObj, false),
      });

      buttons.push({
        label: t('scene.store'),
        color: 0x7f1d1d,
        onClick: () => {
          removePlacedToInventory(gameController.state, floor.instanceId, pObj.instanceId);
          this.selectedInstanceId = null;
          eventBus.emit('state:changed', gameController.state);
        },
      });

      const quote = quotePlacedObjectResale(gameController.state, pObj);
      buttons.push({
        label: `${t('common.sell')} ${formatUsd(quote.salePrice, 0)}`,
        color: 0xb45309,
        onClick: () => {
          showConfirmDialog({
            title: t('selling.confirmSellTitle'),
            message: t('selling.confirmSellMsg', {
              name: displayName,
              price: formatUsd(quote.salePrice),
              pct: Math.round(quote.depreciationRate * 100),
            }),
            confirmLabel: t('common.sell'),
            danger: true,
            onConfirm: () => {
              sellPlacedObject(gameController.state, floor.instanceId, pObj.instanceId);
              this.selectedInstanceId = null;
              eventBus.emit('state:changed', gameController.state);
            },
          });
        },
      });
    }

    const compact = this.scale.width < 560;
    const btnW = compact ? 64 : 78;
    const btnH = compact ? 30 : 24;
    const gap = 6;

    if (compact) {
      const barW = Math.min(this.scale.width - 20, Math.max(270, buttons.length * (btnW + gap) + 32));
      const bg = this.add
        .rectangle(0, -12, barW, 64, 0x0f172a, 0.95)
        .setOrigin(0.5, 0.5)
        .setStrokeStyle(2, 0xfacc15);

      const title = this.add
        .text(-barW / 2 + 10, -30, meta.name, {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: '#facc15',
        })
        .setOrigin(0, 0.5);

      const closeBtn = this.add
        .text(barW / 2 - 14, -30, 'X', {
          fontFamily: 'monospace',
          fontSize: '13px',
          color: '#94a3b8',
        })
        .setOrigin(0.5, 0.5)
        .setInteractive({ useHandCursor: true });

      closeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        pointer.event?.stopPropagation?.();
        this.selectedInstanceId = null;
        this.rebuildActionBar();
        this.drawGridOverlay();
      });

      this.actionBar.add([bg, title, closeBtn]);

      const rowWidth = buttons.length * btnW + (buttons.length - 1) * gap;
      let cursorX = -rowWidth / 2 + btnW / 2;
      for (const b of buttons) {
        const rect = this.add
          .rectangle(cursorX, 2, btnW, btnH, b.color, 1)
          .setOrigin(0.5, 0.5)
          .setStrokeStyle(1, 0x64748b)
          .setInteractive({ useHandCursor: true });

        const txt = this.add
          .text(cursorX, 2, b.label, {
            fontFamily: 'monospace',
            fontSize: '10px',
            color: '#f8fafc',
          })
          .setOrigin(0.5, 0.5);

        rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
          pointer.event?.stopPropagation?.();
          b.onClick();
        });

        this.actionBar.add([rect, txt]);
        cursorX += btnW + gap;
      }

      this.actionBar.setVisible(true);
      return;
    }

    const titleW = Math.max(110, meta.name.length * 8 + 16);
    const totalW = titleW + buttons.length * (btnW + gap) + 28;

    const bg = this.add
      .rectangle(0, 0, totalW, 38, 0x0f172a, 0.95)
      .setOrigin(0.5, 0.5)
      .setStrokeStyle(2, 0xfacc15);

    const title = this.add
      .text(-totalW / 2 + 12, 0, meta.name, {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#facc15',
      })
      .setOrigin(0, 0.5);

    this.actionBar.add([bg, title]);

    let cursorX = -totalW / 2 + titleW + btnW / 2;
    for (const b of buttons) {
      const rect = this.add
        .rectangle(cursorX, 0, btnW, btnH, b.color, 1)
        .setOrigin(0.5, 0.5)
        .setStrokeStyle(1, 0x64748b)
        .setInteractive({ useHandCursor: true });

      const txt = this.add
        .text(cursorX, 0, b.label, {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: '#f8fafc',
        })
        .setOrigin(0.5, 0.5);

      rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        pointer.event?.stopPropagation?.();
        b.onClick();
      });

      this.actionBar.add([rect, txt]);
      cursorX += btnW + gap;
    }

    const closeBtn = this.add
      .text(totalW / 2 - 14, 0, 'X', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#94a3b8',
      })
      .setOrigin(0.5, 0.5)
      .setInteractive({ useHandCursor: true });

    closeBtn.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      pointer.event?.stopPropagation?.();
      this.selectedInstanceId = null;
      this.rebuildActionBar();
      this.drawGridOverlay();
    });

    this.actionBar.add(closeBtn);
    this.actionBar.setVisible(true);
  }

  private renderEmployeesOnFloor(floor: FloorInstance): void {
    const activeProp = getActiveProperty(gameController.state);
    const emps = (gameController.state.employees ?? []).filter(
      (e) =>
        (!activeProp || e.propertyId === activeProp.instanceId) &&
        e.floorId === floor.instanceId,
    );

    for (const emp of emps) {
      const prev = this.empVisualPos.get(emp.instanceId) ?? { x: emp.gridX, y: emp.gridY };
      const vx = prev.x;
      const vy = prev.y;
      this.empVisualPos.set(emp.instanceId, { x: vx, y: vy });

      const pos = this.gridToIso(vx + 0.5, vy + 0.5);
      const isSeated = emp.animState === 'sit' || emp.animState === 'work' || emp.animState === 'trade';
      const depth = vx + vy + (isSeated ? 1.15 : 1.05);
      const spec = getCharacterVisualSpec(emp.spriteVariant, emp.animState, emp.facing);

      const sprite = this.add
        .sprite(Math.round(pos.x), Math.round(pos.y), spec.textureKey, 0)
        .setOrigin(spec.anchorX, spec.anchorY)
        .setScale(spec.scale)
        .setFlipX(spec.flipX)
        .setDepth(depth);
      if (spec.animKey && this.anims.exists(spec.animKey)) {
        sprite.play(spec.animKey, true);
      }
      this.roomLayer.add(sprite);

      const labelColor =
        emp.role === 'manager'
          ? '#c084fc'
          : emp.role === 'trader'
            ? '#fbbf24'
            : emp.role === 'accountant'
              ? '#4ade80'
              : '#38bdf8';
      const label = this.add
        .text(Math.round(pos.x), Math.round(pos.y - 58), emp.name.split(' ')[0], {
          fontFamily: 'monospace',
          fontSize: '9px',
          color: labelColor,
          stroke: '#020617',
          strokeThickness: 2,
        })
        .setOrigin(0.5, 1)
        .setDepth(depth + 0.05);
      this.roomLayer.add(label);

      const repairBg = this.add
        .rectangle(Math.round(pos.x), Math.round(pos.y - 64), 26, 4, 0x0f172a, 0.9)
        .setOrigin(0.5, 0.5)
        .setStrokeStyle(1, 0x334155)
        .setVisible(emp.animState === 'repair')
        .setDepth(depth + 0.06);
      const repairFill = this.add
        .rectangle(
          Math.round(pos.x - 12),
          Math.round(pos.y - 64),
          Math.max(1, Math.round(24 * emp.repairProgress)),
          2,
          0x4ade80,
          1,
        )
        .setOrigin(0, 0.5)
        .setVisible(emp.animState === 'repair')
        .setDepth(depth + 0.07);
      this.roomLayer.add([repairBg, repairFill]);

      this.empHandles.push({
        emp,
        sprite,
        label,
        repairBg,
        repairFill,
        vx,
        vy,
      });
    }
  }

  private spawnTraderFloatingPnl(payload: {
    traderId: string;
    name: string;
    pnl: number;
    totalPnl?: number;
    coin?: string;
    deskX: number;
    deskY: number;
  }): void {
    if (this.isYardView() || this.previewProp) return;
    const emp = gameController.state.employees.find((e) => e.instanceId === payload.traderId);
    const activeFloor = this.getActiveFloor();
    if (emp && activeFloor && emp.floorId !== activeFloor.instanceId) return;

    const gx = emp ? emp.gridX : payload.deskX;
    const gy = emp ? emp.gridY : payload.deskY;
    const worldPt = this.gridToIso(gx + 0.5, gy + 0.5);

    const totalVal = Number.isFinite(payload.totalPnl) ? Number(payload.totalPnl) : payload.pnl;
    const sign = totalVal >= 0 ? '+' : '-';
    const totalLabel = gameController.state.language === 'fa' ? 'کل' : 'Total';
    const fontFamily = gameController.state.language === 'fa' ? 'Vazirmatn, monospace' : 'monospace';
    const text = this.add
      .text(
        Math.round(worldPt.x),
        Math.round(worldPt.y - 68),
        `${totalLabel}: ${sign}${formatUsd(Math.abs(totalVal))}`,
        {
          fontFamily,
          fontSize: '12px',
          fontStyle: 'bold',
          color: totalVal >= 0 ? '#4ade80' : '#f87171',
          backgroundColor: 'rgba(2, 6, 23, 0.78)',
          padding: { x: 5, y: 2 },
          stroke: '#020617',
          strokeThickness: 2,
        },
      )
      .setOrigin(0.5, 1)
      .setDepth(5500);
    this.floatingPnlLayer.add(text);

    this.tweens.add({
      targets: text,
      y: text.y - 30,
      alpha: 0,
      duration: 2400,
      ease: 'Cubic.Out',
      onComplete: () => text.destroy(),
    });
  }

  private pushUndoEntry(entry: BuildingUndoEntry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > 30) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  private undoLastBuildingAction(): void {
    const entry = this.undoStack.pop();
    if (!entry) return;
    const res =
      entry.kind === 'yard'
        ? moveYardObject(gameController.state, entry.instanceId, entry.prevX, entry.prevY, entry.prevRot)
        : entry.floorId
          ? movePlacedObject(
              gameController.state,
              entry.floorId,
              entry.instanceId,
              entry.prevX,
              entry.prevY,
              entry.prevRot,
              entry.prevWallSide !== undefined && entry.prevWallU !== undefined
                ? { wallSide: entry.prevWallSide, wallU: entry.prevWallU }
                : undefined,
            )
          : { ok: false };
    if (res.ok) {
      this.redoStack.push(entry);
      eventBus.emit('sound:play', { key: 'move' });
      eventBus.emit('state:changed', gameController.state);
    }
  }

  private redoLastBuildingAction(): void {
    const entry = this.redoStack.pop();
    if (!entry) return;
    const res =
      entry.kind === 'yard'
        ? moveYardObject(gameController.state, entry.instanceId, entry.nextX, entry.nextY, entry.nextRot)
        : entry.floorId
          ? movePlacedObject(
              gameController.state,
              entry.floorId,
              entry.instanceId,
              entry.nextX,
              entry.nextY,
              entry.nextRot,
              entry.nextWallSide !== undefined && entry.nextWallU !== undefined
                ? { wallSide: entry.nextWallSide, wallU: entry.nextWallU }
                : undefined,
            )
          : { ok: false };
    if (res.ok) {
      this.undoStack.push(entry);
      eventBus.emit('sound:play', { key: 'move' });
      eventBus.emit('state:changed', gameController.state);
    }
  }

  public update(time: number, delta: number): void {
    const dt = delta / 1000;
    gameController.update(dt);

    // Smooth employee movement interpolation + animation updates
    let depthChanged = false;
    const lerpAlpha = Math.min(1, dt * 8);
    for (const h of this.empHandles) {
      const dx = h.emp.gridX - h.vx;
      const dy = h.emp.gridY - h.vy;
      if (Math.abs(dx) > 0.005 || Math.abs(dy) > 0.005) {
        h.vx += dx * lerpAlpha;
        h.vy += dy * lerpAlpha;
        this.empVisualPos.set(h.emp.instanceId, { x: h.vx, y: h.vy });
        depthChanged = true;
      } else {
        h.vx = h.emp.gridX;
        h.vy = h.emp.gridY;
        this.empVisualPos.set(h.emp.instanceId, { x: h.vx, y: h.vy });
      }

      const pos = this.gridToIso(h.vx + 0.5, h.vy + 0.5);
      const pxX = Math.round(pos.x);
      const pxY = Math.round(pos.y);
      const isSeated =
        h.emp.animState === 'sit' ||
        h.emp.animState === 'work' ||
        h.emp.animState === 'trade';
      const depth = h.vx + h.vy + (isSeated ? 1.15 : 1.05);

      const spec = getCharacterVisualSpec(h.emp.spriteVariant, h.emp.animState, h.emp.facing);
      h.sprite
        .setPosition(pxX, pxY)
        .setOrigin(spec.anchorX, spec.anchorY)
        .setScale(spec.scale)
        .setFlipX(spec.flipX)
        .setDepth(depth);
      h.label.setPosition(pxX, pxY - 58).setDepth(depth + 0.05);

      if (spec.animKey && this.anims.exists(spec.animKey)) {
        if (h.sprite.anims.currentAnim?.key !== spec.animKey) {
          h.sprite.play(spec.animKey, true);
        }
      } else {
        if (h.sprite.anims.isPlaying) {
          h.sprite.anims.stop();
        }
        if (h.sprite.texture.key !== spec.textureKey) {
          h.sprite.setTexture(spec.textureKey);
        }
      }

      const isRepairing = h.emp.animState === 'repair';
      h.repairBg.setVisible(isRepairing).setPosition(pxX, pxY - 64).setDepth(depth + 0.06);
      h.repairFill
        .setVisible(isRepairing)
        .setPosition(pxX - 12, pxY - 64)
        .setSize(Math.max(1, Math.round(24 * h.emp.repairProgress)), 2)
        .setDepth(depth + 0.07);
    }
    if (depthChanged) {
      this.roomLayer.sort('depth');
    }

    for (const led of this.machineLeds) {
      if (!led.active) {
        led.rect.setAlpha(0.35);
        continue;
      }
      const blink = Math.sin(time * 0.008 + led.phase) > -0.25 ? 1 : 0.25;
      led.rect.setAlpha(blink);
    }

    for (const cooler of this.coolerPulses) {
      if (!cooler.active) {
        cooler.glow.setAlpha(0);
        cooler.fanBlades.setAlpha(0.2);
        continue;
      }
      const pulse = 0.08 + 0.14 * (0.5 + 0.5 * Math.sin(time * 0.006 + cooler.phase));
      cooler.glow.setAlpha(pulse);
      cooler.fanBlades.setAlpha(0.85);
      cooler.fanBlades.rotation += dt * 7.5;
    }

    for (const deco of this.decoGlows) {
      const shimmer = 0.75 + 0.25 * Math.sin(time * 0.003 + deco.phase);
      deco.rect.setAlpha(deco.baseAlpha * shimmer);
    }

    if (this.panelLed) {
      const status = gameController.state.electricity.status;
      if (status === 'ONLINE') {
        this.panelLed.setFillStyle(0x4ade80);
        this.panelLed.setAlpha(0.75 + 0.25 * Math.sin(time * 0.004));
      } else {
        this.panelLed.setFillStyle(0xef4444);
        this.panelLed.setAlpha(Math.sin(time * 0.012) > 0 ? 1 : 0.2);
      }
    }

    if (this.emergencyOverlay) {
      this.emergencyOverlay.setAlpha(0.5 + 0.5 * Math.sin(time * 0.006));
    }

    for (const mote of this.dustMotes) {
      mote.rect.x += mote.vx * dt;
      mote.rect.y += mote.vy * dt;
      if (mote.rect.x < mote.minX) mote.rect.x = mote.maxX;
      if (mote.rect.x > mote.maxX) mote.rect.x = mote.minX;
      if (mote.rect.y < mote.minY) mote.rect.y = mote.maxY;
      if (mote.rect.y > mote.maxY) mote.rect.y = mote.minY;
      mote.rect.setAlpha(0.15 + 0.15 * Math.sin(time * 0.002 + mote.phase));
    }
  }

  private cleanup(): void {
    this.scale.off('resize', this.handleResize, this);
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs = [];
  }
}
