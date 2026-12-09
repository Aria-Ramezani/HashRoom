import Phaser from 'phaser';
import { generateAllTextures } from '../graphics/PixelArtGenerator';

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PreloadScene' });
  }

  public create(): void {
    generateAllTextures(this);
    this.scene.start('MainMenuScene');
  }
}
