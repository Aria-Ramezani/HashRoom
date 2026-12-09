import Phaser from 'phaser';
import { eventBus } from '../game/EventBus';

interface DustMote {
  rect: Phaser.GameObjects.Rectangle;
  vx: number;
  vy: number;
  baseAlpha: number;
  phase: number;
}

interface LedGlow {
  rect: Phaser.GameObjects.Rectangle;
  normX: number;
  normY: number;
  phase: number;
  speed: number;
}

export class MainMenuScene extends Phaser.Scene {
  private bgImage?: Phaser.GameObjects.Image;
  private vignetteOverlay?: Phaser.GameObjects.Rectangle;
  private dustMotes: DustMote[] = [];
  private ledGlows: LedGlow[] = [];
  private unsubGameStart?: () => void;

  constructor() {
    super({ key: 'MainMenuScene' });
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#070b12');

    this.bgImage = this.add.image(0, 0, 'menu_bg_night').setOrigin(0.5, 0.5);
    this.bgImage.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);

    this.vignetteOverlay = this.add
      .rectangle(0, 0, this.scale.width, this.scale.height, 0x05080f, 0.28)
      .setOrigin(0, 0);

    this.createLedGlows();
    this.createDustMotes();
    this.layoutBackground(this.scale.width, this.scale.height);

    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    this.unsubGameStart = eventBus.on('game:start', () => {
      this.scene.start('MiningRoomScene');
    });

    eventBus.emit('scene:changed', 'menu');
  }

  private createLedGlows(): void {
    this.ledGlows = [];
    const ledColors = [0x22d3ee, 0x4ade80, 0xf59e0b, 0x38bdf8];
    // Server racks in menu_bg_night (320x180) sit around x: 200..295, y: 46..128
    const normalizedPositions: [number, number][] = [
      [214 / 320, 58 / 180],
      [226 / 320, 74 / 180],
      [218 / 320, 96 / 180],
      [256 / 320, 62 / 180],
      [266 / 320, 86 / 180],
      [260 / 320, 110 / 180],
      [66 / 320, 88 / 180], // desk monitor glow
      [99 / 320, 90 / 180], // desk lamp glow
    ];

    normalizedPositions.forEach(([normX, normY], idx) => {
      const color = idx === 7 ? 0xfacc15 : ledColors[idx % ledColors.length];
      const size = idx >= 6 ? 18 : 8;
      const rect = this.add
        .rectangle(0, 0, size, size, color, 0.35)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.ledGlows.push({
        rect,
        normX,
        normY,
        phase: idx * 0.9,
        speed: 0.003 + (idx % 3) * 0.0012,
      });
    });
  }

  private createDustMotes(): void {
    this.dustMotes = [];
    const count = 28;
    const width = this.scale.width;
    const height = this.scale.height;

    for (let i = 0; i < count; i++) {
      const size = i % 3 === 0 ? 3 : 2;
      const color = i % 4 === 0 ? 0x38bdf8 : i % 5 === 0 ? 0x4ade80 : 0xe2e8f0;
      const baseAlpha = 0.15 + (i % 4) * 0.08;
      const rect = this.add.rectangle(
        Math.random() * width,
        Math.random() * height,
        size,
        size,
        color,
        baseAlpha,
      );
      this.dustMotes.push({
        rect,
        vx: (Math.random() - 0.5) * 14,
        vy: -6 - Math.random() * 10,
        baseAlpha,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.layoutBackground(gameSize.width, gameSize.height);
  }

  private layoutBackground(width: number, height: number): void {
    if (!this.bgImage) return;

    const texW = 320;
    const texH = 180;
    const scale = Math.max(width / texW, height / texH);

    this.bgImage.setPosition(width / 2, height / 2);
    this.bgImage.setScale(scale);

    if (this.vignetteOverlay) {
      this.vignetteOverlay.setSize(width, height);
    }

    const bgLeft = width / 2 - (texW * scale) / 2;
    const bgTop = height / 2 - (texH * scale) / 2;
    const bgW = texW * scale;
    const bgH = texH * scale;

    for (const led of this.ledGlows) {
      led.rect.setPosition(bgLeft + led.normX * bgW, bgTop + led.normY * bgH);
      led.rect.setScale(Math.max(1, scale * 0.35));
    }
  }

  public update(time: number, delta: number): void {
    const dt = delta / 1000;
    const width = this.scale.width;
    const height = this.scale.height;

    for (const led of this.ledGlows) {
      const pulse = 0.2 + 0.25 * (0.5 + 0.5 * Math.sin(time * led.speed + led.phase));
      led.rect.setAlpha(pulse);
    }

    for (const mote of this.dustMotes) {
      mote.rect.x += mote.vx * dt;
      mote.rect.y += mote.vy * dt;

      if (mote.rect.y < -8) {
        mote.rect.y = height + 8;
        mote.rect.x = Math.random() * width;
      }
      if (mote.rect.x < -8) mote.rect.x = width + 8;
      if (mote.rect.x > width + 8) mote.rect.x = -8;

      const shimmer = 0.65 + 0.35 * Math.sin(time * 0.002 + mote.phase);
      mote.rect.setAlpha(mote.baseAlpha * shimmer);
    }
  }

  private cleanup(): void {
    this.scale.off('resize', this.handleResize, this);
    if (this.unsubGameStart) {
      this.unsubGameStart();
      this.unsubGameStart = undefined;
    }
  }
}
