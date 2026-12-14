import Phaser from 'phaser';
import itTechSheet from '../assets/characters/it_tech.png';
import itTechPortrait from '../assets/characters/it_tech_portrait.png';
import capWorkerSheet from '../assets/characters/cap_worker.png';
import capWorkerPortrait from '../assets/characters/cap_worker_portrait.png';
import traderSuitSheet from '../assets/characters/trader_suit.png';
import traderSuitPortrait from '../assets/characters/trader_suit_portrait.png';

// Official SpriteCook & extracted character production assets
import techBaseUrl from '../assets/generated/spritecook/characters/technician/technician_base.png';
import techBackUrl from '../assets/generated/spritecook/characters/technician/technician_back.png';
import techWalkSheetUrl from '../assets/generated/spritecook/characters/technician/technician_walk.png';
import techRepairSheetUrl from '../assets/generated/spritecook/characters/technician/technician_repair.png';
import traderStaticUrl from '../assets/generated/spritecook/characters/trader/trader.png';
import managerStaticUrl from '../assets/generated/spritecook/characters/manager/manager.png';
import managerPortraitUrl from '../assets/generated/spritecook/characters/manager/manager_portrait.png';

import type { CharacterDirection, CharacterSpriteVariant, EmployeeAnimState } from '../types/game';

export const CHARACTER_FRAME_W = 40;
export const CHARACTER_FRAME_H = 52;
export const CHARACTER_ANCHOR_X = 0.5;
export const CHARACTER_ANCHOR_Y = 50 / 52; // fallback foot anchor

export const SPRITECOOK_KEYS = {
  TECH_BASE: 'sc_tech_base',
  TECH_BACK: 'sc_tech_back',
  TECH_WALK: 'sc_tech_walk',
  TECH_REPAIR: 'sc_tech_repair',
  TECH_WALK_ANIM: 'sc_tech_walk_loop',
  TECH_REPAIR_ANIM: 'sc_tech_repair_loop',
  TRADER_STATIC: 'sc_trader_static',
  MANAGER_STATIC: 'sc_manager_static',
} as const;

export interface CharacterVisualSpec {
  textureKey: string;
  animKey: string | null;
  anchorX: number;
  anchorY: number;
  scale: number;
  flipX: boolean;
}

export const CHARACTER_SHEET_URLS: Record<CharacterSpriteVariant, string> = {
  it_tech: itTechSheet,
  cap_worker: capWorkerSheet,
  trader_suit: traderSuitSheet,
  manager: managerStaticUrl,
  accountant: traderSuitSheet,
};

export const CHARACTER_PORTRAIT_URLS: Record<CharacterSpriteVariant, string> = {
  it_tech: itTechPortrait,
  cap_worker: capWorkerPortrait,
  trader_suit: traderSuitPortrait,
  manager: managerPortraitUrl,
  accountant: traderSuitPortrait,
};

export function getCharacterPortraitUrl(variant: CharacterSpriteVariant): string {
  return CHARACTER_PORTRAIT_URLS[variant] ?? itTechPortrait;
}

export function getCharacterSpriteKey(variant: CharacterSpriteVariant): string {
  return `char_${variant}`;
}

/**
 * Resolves exact texture key, animation key (for Technician walk/repair only),
 * shared ground-aligned anchor, integer-friendly world scale, and facing flip.
 */
export function getCharacterVisualSpec(
  variant: CharacterSpriteVariant,
  animState: EmployeeAnimState,
  facing: CharacterDirection,
): CharacterVisualSpec {
  if (variant === 'accountant') {
    return {
      textureKey: getCharacterSpriteKey('trader_suit'),
      animKey: null,
      anchorX: 0.5,
      anchorY: 50 / 52,
      scale: 1.08,
      flipX: facing === 'left',
    };
  }

  if (variant === 'manager') {
    return {
      textureKey: SPRITECOOK_KEYS.MANAGER_STATIC,
      animKey: null,
      anchorX: 0.5,
      anchorY: 63 / 64,
      scale: 0.88,
      flipX: facing === 'left',
    };
  }

  if (variant === 'cap_worker' || variant === 'trader_suit') {
    return {
      textureKey: SPRITECOOK_KEYS.TRADER_STATIC,
      animKey: null,
      anchorX: 0.5,
      anchorY: 62 / 64,
      scale: 0.94,
      flipX: facing === 'left',
    };
  }

  // Maintenance Technician (it_tech): ONLY role with walking & hardware-repair animations
  if (animState === 'walk') {
    return {
      textureKey: SPRITECOOK_KEYS.TECH_WALK,
      animKey: SPRITECOOK_KEYS.TECH_WALK_ANIM,
      anchorX: 0.5,
      anchorY: 118 / 120,
      scale: 0.52,
      flipX: facing === 'left' || facing === 'back',
    };
  }

  if (animState === 'repair') {
    return {
      textureKey: SPRITECOOK_KEYS.TECH_REPAIR,
      animKey: SPRITECOOK_KEYS.TECH_REPAIR_ANIM,
      anchorX: 0.5,
      anchorY: 118 / 120,
      scale: 0.52,
      flipX: facing === 'left',
    };
  }

  if (facing === 'back') {
    return {
      textureKey: SPRITECOOK_KEYS.TECH_BACK,
      animKey: null,
      anchorX: 0.5,
      anchorY: 62 / 64,
      scale: 0.94,
      flipX: false,
    };
  }

  return {
    textureKey: SPRITECOOK_KEYS.TECH_BASE,
    animKey: null,
    anchorX: 0.5,
    anchorY: 109 / 112,
    scale: 0.52,
    flipX: facing === 'left',
  };
}

/**
 * Preloads SpriteCook character animations, static manager/trader sprites, and backup legacy sheets.
 */
export function preloadCharacterSpritesheets(scene: Phaser.Scene): void {
  // SpriteCook & reference-derived character assets
  if (!scene.textures.exists(SPRITECOOK_KEYS.TECH_BASE)) {
    scene.load.image(SPRITECOOK_KEYS.TECH_BASE, techBaseUrl);
  }
  if (!scene.textures.exists(SPRITECOOK_KEYS.TECH_BACK)) {
    scene.load.image(SPRITECOOK_KEYS.TECH_BACK, techBackUrl);
  }
  if (!scene.textures.exists(SPRITECOOK_KEYS.TECH_WALK)) {
    scene.load.spritesheet(SPRITECOOK_KEYS.TECH_WALK, techWalkSheetUrl, {
      frameWidth: 120,
      frameHeight: 120,
    });
  }
  if (!scene.textures.exists(SPRITECOOK_KEYS.TECH_REPAIR)) {
    scene.load.spritesheet(SPRITECOOK_KEYS.TECH_REPAIR, techRepairSheetUrl, {
      frameWidth: 120,
      frameHeight: 120,
    });
  }
  if (!scene.textures.exists(SPRITECOOK_KEYS.TRADER_STATIC)) {
    scene.load.image(SPRITECOOK_KEYS.TRADER_STATIC, traderStaticUrl);
  }
  if (!scene.textures.exists(SPRITECOOK_KEYS.MANAGER_STATIC)) {
    scene.load.image(SPRITECOOK_KEYS.MANAGER_STATIC, managerStaticUrl);
  }

  // Backup legacy sheets preserved cleanly
  for (const variant of ['it_tech', 'cap_worker', 'trader_suit'] as CharacterSpriteVariant[]) {
    const key = getCharacterSpriteKey(variant);
    if (!scene.textures.exists(key)) {
      scene.load.spritesheet(key, CHARACTER_SHEET_URLS[variant], {
        frameWidth: CHARACTER_FRAME_W,
        frameHeight: CHARACTER_FRAME_H,
      });
    }
  }
}

/**
 * Registers NEAREST pixel filtering and SpriteCook animations for Technician Walk & Repair.
 */
export function registerCharacterAnimations(scene: Phaser.Scene): void {
  const nearestKeys = [
    SPRITECOOK_KEYS.TECH_BASE,
    SPRITECOOK_KEYS.TECH_BACK,
    SPRITECOOK_KEYS.TECH_WALK,
    SPRITECOOK_KEYS.TECH_REPAIR,
    SPRITECOOK_KEYS.TRADER_STATIC,
    SPRITECOOK_KEYS.MANAGER_STATIC,
  ];
  for (const key of nearestKeys) {
    const tex = scene.textures.get(key);
    if (tex) {
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
  }

  if (!scene.anims.exists(SPRITECOOK_KEYS.TECH_WALK_ANIM)) {
    scene.anims.create({
      key: SPRITECOOK_KEYS.TECH_WALK_ANIM,
      frames: scene.anims.generateFrameNumbers(SPRITECOOK_KEYS.TECH_WALK, { start: 0, end: 7 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  if (!scene.anims.exists(SPRITECOOK_KEYS.TECH_REPAIR_ANIM)) {
    scene.anims.create({
      key: SPRITECOOK_KEYS.TECH_REPAIR_ANIM,
      frames: scene.anims.generateFrameNumbers(SPRITECOOK_KEYS.TECH_REPAIR, { start: 0, end: 7 }),
      frameRate: 8,
      repeat: -1,
    });
  }
}
