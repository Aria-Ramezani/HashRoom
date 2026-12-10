import Phaser from 'phaser';
import { DECORATION_MAP } from '../data/decorations';
import { POWER_EQUIPMENT_MAP } from '../data/powerEquipment';
import { VEHICLE_MAP } from '../data/vehicles';
import { ISO_SPRITE_ANCHORS } from '../graphics/IsometricSprites';
import { getYardFootprint } from '../systems/YardSystem';
import type { GameState, PropertyInstance, YardPlacedObject } from '../types/game';

export interface YardRenderContext {
  scene: Phaser.Scene;
  roomLayer: Phaser.GameObjects.Container;
  state: GameState;
  prop: PropertyInstance;
  hiddenInstanceId?: string;
  gridToIso: (gx: number, gy: number) => { x: number; y: number };
  onObjectLed: (led: { rect: Phaser.GameObjects.Rectangle; active: boolean; phase: number; baseAlpha: number }) => void;
}

const YARD_SLAB_THICKNESS = 14;
const FENCE_HEIGHT = 24;
const FACADE_HEIGHT = 78;

export function renderYardScene(ctx: YardRenderContext): void {
  const { scene, roomLayer, state, prop, gridToIso } = ctx;
  const yard = prop.yard;
  const powerOnline = state.electricity.status === 'ONLINE';
  const isNight = state.time.hour < 6 || state.time.hour >= 20;

  // Sky/ground backdrop vignette
  const bg = scene.add.graphics().setDepth(-999);
  bg.fillStyle(isNight ? 0x070d19 : 0x0d1a26, 0.92);
  bg.fillRect(-1000, -1000, 2200, 2200);
  roomLayer.add(bg);

  // Path tiles leading from front bottom walkway to houseDoorY / entrance
  const pathSet = new Set<string>();
  for (let gx = 0; gx <= Math.max(0, yard.houseDoorX + 1); gx++) {
    pathSet.add(`${gx},${yard.houseDoorY}`);
  }
  for (let gy = yard.houseDoorY; gy < yard.height; gy++) {
    pathSet.add(`${Math.min(yard.width - 1, yard.houseDoorX + 1)},${gy}`);
  }

  // Helipad cells
  const helipadCenter = yard.helipad
    ? { x: yard.helipad.gridX, y: yard.helipad.gridY }
    : null;

  // Parking cells
  const parkingSet = new Set<string>();
  for (const slot of yard.parkingSlots) {
    for (let dx = 0; dx < 2; dx++) {
      for (let dy = 0; dy < 2; dy++) {
        parkingSet.add(`${slot.gridX + dx},${slot.gridY + dy}`);
      }
    }
  }

  // Helipad cell set
  const helipadSet = new Set<string>();
  if (helipadCenter) {
    for (let dx = 0; dx < 3; dx++) {
      for (let dy = 0; dy < 3; dy++) {
        helipadSet.add(`${helipadCenter.x + dx},${helipadCenter.y + dy}`);
      }
    }
  }

  // 1. Yard ground tiles
  for (let gy = 0; gy < yard.height; gy++) {
    for (let gx = 0; gx < yard.width; gx++) {
      const keyCoord = `${gx},${gy}`;
      let tileKey = (gx + gy) % 2 === 0 ? 'iso_tile_yard_a' : 'iso_tile_yard_b';
      if (helipadSet.has(keyCoord)) {
        tileKey = 'iso_tile_yard_helipad';
      } else if (parkingSet.has(keyCoord)) {
        tileKey = 'iso_tile_yard_parking';
      } else if (pathSet.has(keyCoord)) {
        tileKey = 'iso_tile_yard_path';
      }

      const pos = gridToIso(gx + 0.5, gy + 0.5);
      const tile = scene.add
        .image(pos.x, pos.y, scene.textures.exists(tileKey) ? tileKey : 'iso_tile_yard_a')
        .setOrigin(0.5, 0.5)
        .setDepth(gx + gy - 100);
      roomLayer.add(tile);
    }
  }

  // 2. Earth cutaway slab below yard
  const pSouth = gridToIso(yard.width, yard.height);
  const pEast = gridToIso(yard.width, 0);
  const pWest = gridToIso(0, yard.height);
  const slab = scene.add.graphics().setDepth(-80);
  slab.fillStyle(0x2a1f16, 1);
  slab.fillPoints(
    [
      pWest,
      pSouth,
      { x: pSouth.x, y: pSouth.y + YARD_SLAB_THICKNESS },
      { x: pWest.x, y: pWest.y + YARD_SLAB_THICKNESS },
    ],
    true,
  );
  slab.fillStyle(0x3a2a1e, 1);
  slab.fillPoints(
    [
      pSouth,
      pEast,
      { x: pEast.x, y: pEast.y + YARD_SLAB_THICKNESS },
      { x: pSouth.x, y: pSouth.y + YARD_SLAB_THICKNESS },
    ],
    true,
  );
  roomLayer.add(slab);

  // 3. Property Perimeter Fence along gx = 0 (left) & Facility Exterior Wall along gy = 0 (back-right)
  const fence = scene.add.graphics().setDepth(-500);
  const p00 = gridToIso(0, 0);

  // Back-left perimeter wall/fence (gx = 0)
  fence.fillStyle(0x3b2f24, 1);
  fence.fillPoints(
    [
      { x: p00.x, y: p00.y - FENCE_HEIGHT },
      p00,
      pWest,
      { x: pWest.x, y: pWest.y - FENCE_HEIGHT },
    ],
    true,
  );
  fence.lineStyle(1, 0x1e1610, 0.9);
  for (let y = 0; y <= yard.height; y++) {
    const pt = gridToIso(0, y);
    fence.lineBetween(pt.x, pt.y, pt.x, pt.y - FENCE_HEIGHT - 2);
  }

  // Back-right exterior house facade (gy = 0)
  fence.fillStyle(0x283548, 1);
  fence.fillPoints(
    [
      { x: p00.x, y: p00.y - FACADE_HEIGHT },
      p00,
      pEast,
      { x: pEast.x, y: pEast.y - FACADE_HEIGHT },
    ],
    true,
  );
  // Roof trim ledge along house facade
  fence.fillStyle(0x475569, 1);
  fence.fillPoints(
    [
      { x: p00.x, y: p00.y - FACADE_HEIGHT - 5 },
      { x: p00.x, y: p00.y - FACADE_HEIGHT + 2 },
      { x: pEast.x, y: pEast.y - FACADE_HEIGHT + 2 },
      { x: pEast.x, y: pEast.y - FACADE_HEIGHT - 5 },
    ],
    true,
  );

  // House Entrance Door on facade near doorX
  const d0 = gridToIso(yard.houseDoorX + 0.15, 0);
  const d1 = gridToIso(Math.min(yard.width, yard.houseDoorX + 0.95), 0);
  fence.fillStyle(0x5c3a21, 1);
  fence.fillPoints(
    [
      { x: d0.x, y: d0.y - 44 },
      { x: d1.x, y: d1.y - 44 },
      d1,
      d0,
    ],
    true,
  );
  fence.lineStyle(1, 0xfbbf24, 0.8);
  fence.strokePoints([{ x: d0.x, y: d0.y - 44 }, { x: d1.x, y: d1.y - 44 }, d1, d0], true, true);

  // Main Utility Electrical Junction Box at (junctionX, junctionY)
  const j0 = gridToIso(yard.junctionX + 0.2, 0);
  const j1 = gridToIso(Math.min(yard.width, yard.junctionX + 0.8), 0);
  fence.fillStyle(0x475569, 1);
  fence.fillPoints([{ x: j0.x, y: j0.y - 36 }, { x: j1.x, y: j1.y - 36 }, { x: j1.x, y: j1.y - 12 }, { x: j0.x, y: j0.y - 12 }], true);
  roomLayer.add(fence);

  const jLedPt = gridToIso(yard.junctionX + 0.5, 0);
  const jLed = scene.add
    .rectangle(Math.round(jLedPt.x), Math.round(jLedPt.y - 24), 4, 4, powerOnline ? 0x22c55e : 0xef4444)
    .setDepth(-480);
  roomLayer.add(jLed);
  ctx.onObjectLed({
    rect: jLed,
    active: powerOnline,
    phase: 0.4,
    baseAlpha: 0.95,
  });

  // 4. Parked Vehicles in yard bays & helipad
  for (const veh of state.vehicles) {
    if (veh.parkedPropertyId !== prop.instanceId) continue;
    const def = VEHICLE_MAP[veh.definitionId];
    if (!def) continue;

    if (def.category === 'car' && veh.parkedSlotIndex !== null) {
      const slot = yard.parkingSlots.find((s) => s.slotIndex === veh.parkedSlotIndex);
      if (!slot) continue;
      const isoKey = `iso_${def.spriteKey}`;
      const texKey = scene.textures.exists(isoKey) ? isoKey : def.spriteKey;
      const anchor = ISO_SPRITE_ANCHORS[isoKey] ?? { ax: 0.5, ay: 0.5 };
      const pos = gridToIso(slot.gridX + 1.0, slot.gridY + 1.0);
      const depth = slot.gridX + 1.0 + slot.gridY + 1.0;

      if (scene.textures.exists('iso_shadow_2x2')) {
        const shA = ISO_SPRITE_ANCHORS['iso_shadow_2x2'] ?? { ax: 0.5, ay: 0.5 };
        const sh = scene.add.image(Math.round(pos.x), Math.round(pos.y), 'iso_shadow_2x2').setOrigin(shA.ax, shA.ay).setDepth(depth - 0.5);
        roomLayer.add(sh);
      }
      const carImg = scene.add.image(Math.round(pos.x), Math.round(pos.y), texKey).setOrigin(anchor.ax, anchor.ay).setDepth(depth);
      roomLayer.add(carImg);
    } else if (def.category === 'helicopter' && yard.helipad) {
      const isoKey = `iso_${def.spriteKey}`;
      const texKey = scene.textures.exists(isoKey) ? isoKey : def.spriteKey;
      const anchor = ISO_SPRITE_ANCHORS[isoKey] ?? { ax: 0.5, ay: 0.5 };
      const pos = gridToIso(yard.helipad.gridX + 1.5, yard.helipad.gridY + 1.5);
      const depth = yard.helipad.gridX + 1.5 + yard.helipad.gridY + 1.5;

      if (scene.textures.exists('iso_shadow_3x3')) {
        const shA = ISO_SPRITE_ANCHORS['iso_shadow_3x3'] ?? { ax: 0.5, ay: 0.5 };
        const sh = scene.add.image(Math.round(pos.x), Math.round(pos.y), 'iso_shadow_3x3').setOrigin(shA.ax, shA.ay).setDepth(depth - 0.5);
        roomLayer.add(sh);
      }
      const heliImg = scene.add.image(Math.round(pos.x), Math.round(pos.y), texKey).setOrigin(anchor.ax, anchor.ay).setDepth(depth);
      roomLayer.add(heliImg);
    }
  }

  // 5. Render Yard Objects (generators, solar panels, wind turbines, batteries, yard decor)
  const sorted = [...yard.objects].sort((a, b) => {
    const fa = getYardFootprint(a.definitionId, a.category, a.rotation);
    const fb = getYardFootprint(b.definitionId, b.category, b.rotation);
    const da = a.gridX + fa.width * 0.5 + a.gridY + fa.height * 0.5;
    const db = b.gridX + fb.width * 0.5 + b.gridY + fb.height * 0.5;
    return da - db;
  });

  for (const obj of sorted) {
    if (ctx.hiddenInstanceId && obj.instanceId === ctx.hiddenInstanceId) continue;
    renderYardPlacedObject(ctx, obj);
  }
}

function renderYardPlacedObject(ctx: YardRenderContext, obj: YardPlacedObject): void {
  const { scene, roomLayer, gridToIso } = ctx;
  const fp = getYardFootprint(obj.definitionId, obj.category, obj.rotation);
  const spriteBase =
    obj.category === 'yard_power'
      ? POWER_EQUIPMENT_MAP[obj.definitionId]?.spriteKey ?? 'power_solar_basic'
      : DECORATION_MAP[obj.definitionId]?.spriteKey ?? 'yard_tree';

  const isoKey = `iso_${spriteBase}`;
  const texKey = scene.textures.exists(isoKey) ? isoKey : spriteBase;
  const anchor = ISO_SPRITE_ANCHORS[isoKey] ?? { ax: 0.5, ay: 0.5 };
  const center = gridToIso(obj.gridX + fp.width * 0.5, obj.gridY + fp.height * 0.5);
  const depth = obj.gridX + fp.width * 0.5 + obj.gridY + fp.height * 0.5;

  const shadowKey =
    fp.width >= 3 && fp.height >= 3
      ? 'iso_shadow_3x3'
      : fp.width >= 3 || fp.height >= 3
        ? 'iso_shadow_3x2'
        : fp.width === 2 && fp.height === 2
          ? 'iso_shadow_2x2'
          : fp.width === 2 || fp.height === 2
            ? 'iso_shadow_2x1'
            : 'iso_shadow_1x1';
  if (scene.textures.exists(shadowKey)) {
    const shA = ISO_SPRITE_ANCHORS[shadowKey] ?? { ax: 0.5, ay: 0.5 };
    const shadow = scene.add.image(Math.round(center.x), Math.round(center.y), shadowKey).setOrigin(shA.ax, shA.ay).setDepth(depth - 0.5);
    if (fp.width < fp.height) shadow.setFlipX(true);
    roomLayer.add(shadow);
  }

  const sprite = scene.add
    .image(Math.round(center.x), Math.round(center.y), texKey)
    .setOrigin(anchor.ax, anchor.ay)
    .setDepth(depth);
  if (obj.rotation === 90 || obj.rotation === 270) {
    sprite.setFlipX(true);
  }
  if (!obj.enabled) {
    sprite.setTint(0x64748b);
  } else if (obj.condition < 45) {
    sprite.setTint(0xfca5a5);
  }
  roomLayer.add(sprite);

  if (obj.category === 'yard_power') {
    const led = scene.add
      .rectangle(Math.round(center.x), Math.round(center.y - 14), 3, 3, obj.enabled ? 0x22c55e : 0xef4444)
      .setDepth(depth + 0.05);
    roomLayer.add(led);
    ctx.onObjectLed({
      rect: led,
      active: obj.enabled && obj.condition > 5,
      phase: obj.gridX * 0.6 + obj.gridY * 0.4,
      baseAlpha: 0.9,
    });
  }
}
