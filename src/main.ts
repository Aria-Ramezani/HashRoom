import Phaser from 'phaser';
import './ui/styles.css';
import { initLanguage } from './i18n';
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { MainMenuScene } from './scenes/MainMenuScene';
import { MiningRoomScene } from './scenes/MiningRoomScene';
import { UIManager } from './ui/UIManager';

initLanguage();

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  backgroundColor: '#19172F',
  pixelArt: true,
  roundPixels: true,
  antialias: false,
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  scene: [BootScene, PreloadScene, MainMenuScene, MiningRoomScene],
};

new Phaser.Game(config);
const ui = new UIManager();
ui.init();
