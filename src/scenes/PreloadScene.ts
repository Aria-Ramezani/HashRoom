import Phaser from 'phaser';
import {
  preloadCharacterSpritesheets,
  registerCharacterAnimations,
} from '../graphics/CharacterSprites';
import { generateAllTextures } from '../graphics/PixelArtGenerator';

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PreloadScene' });
  }

  public preload(): void {
    preloadCharacterSpritesheets(this);
  }

  public create(): void {
    generateAllTextures(this);
    registerCharacterAnimations(this);
    this.scene.start('MainMenuScene');
  }
}
