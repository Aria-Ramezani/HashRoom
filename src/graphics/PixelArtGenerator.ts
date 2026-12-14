import Phaser from 'phaser';
import { ISO_CANVAS_CACHE, registerIsometricTextures } from './IsometricSprites';

type Palette = Record<string, string>;

const canvasCache = new Map<string, HTMLCanvasElement>();
const dataUrlCache = new Map<string, string>();

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context');
  }
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function rect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function outlineRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
}

function drawMatrix(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  rows: readonly string[],
  palette: Palette
): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const color = palette[ch];
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    }
  }
}

// ============================================================================
// FLOOR & WALL TILES (32x32)
// ============================================================================

function genTileFloorStarter(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Warm wood-plank / garage concrete hybrid tile
  rect(ctx, 0, 0, 32, 32, '#4a3b2c');
  // Horizontal planks
  const plankColors = ['#544332', '#4d3d2d', '#594735', '#463829'];
  for (let i = 0; i < 4; i++) {
    const y = i * 8;
    rect(ctx, 0, y, 32, 7, plankColors[i]);
    rect(ctx, 0, y + 7, 32, 1, '#362a1e'); // seam
    // Plank vertical joints
    const jointX = (i * 11 + 6) % 28;
    rect(ctx, jointX, y, 1, 7, '#362a1e');
    // Subtle wood grain pixels
    px(ctx, (jointX + 5) % 30, y + 2, '#624e3b');
    px(ctx, (jointX + 6) % 30, y + 2, '#624e3b');
    px(ctx, (jointX + 14) % 30, y + 5, '#413325');
    px(ctx, (jointX + 15) % 30, y + 5, '#413325');
  }
  return canvas;
}

function genTileFloorIndustrial(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Dark slate grid tiles with subtle metallic rivets
  rect(ctx, 0, 0, 32, 32, '#222834');
  rect(ctx, 1, 1, 14, 14, '#2a3241');
  rect(ctx, 17, 1, 14, 14, '#28303e');
  rect(ctx, 1, 17, 14, 14, '#28303e');
  rect(ctx, 17, 17, 14, 14, '#2a3241');
  // Highlights on top-left of each subtile
  rect(ctx, 1, 1, 14, 1, '#343e50');
  rect(ctx, 17, 1, 14, 1, '#323c4e');
  rect(ctx, 1, 17, 14, 1, '#323c4e');
  rect(ctx, 17, 17, 14, 1, '#343e50');
  // Corner rivets
  const rivets = [
    [2, 2], [13, 2], [2, 13], [13, 13],
    [18, 2], [29, 2], [18, 13], [29, 13],
    [2, 18], [13, 18], [2, 29], [13, 29],
    [18, 18], [29, 18], [18, 29], [29, 29],
  ];
  for (const [rx, ry] of rivets) {
    px(ctx, rx, ry, '#181c24');
  }
  return canvas;
}

function genTileFloorAnnex(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  rect(ctx, 0, 0, 32, 32, '#2e3848');
  rect(ctx, 1, 1, 14, 14, '#3a4659');
  rect(ctx, 17, 1, 14, 14, '#364152');
  rect(ctx, 1, 17, 14, 14, '#364152');
  rect(ctx, 17, 17, 14, 14, '#3a4659');
  rect(ctx, 1, 1, 14, 1, '#4b5a73');
  rect(ctx, 17, 17, 14, 1, '#4b5a73');
  return canvas;
}

function genTileFloorDatacenter(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  rect(ctx, 0, 0, 32, 32, '#111622');
  rect(ctx, 1, 1, 30, 30, '#182030');
  outlineRect(ctx, 2, 2, 28, 28, '#233047');
  for (let y = 6; y < 26; y += 4) {
    for (let x = 6; x < 26; x += 4) {
      px(ctx, x, y, '#0b1019');
      px(ctx, x + 1, y, '#0b1019');
    }
  }
  rect(ctx, 4, 29, 24, 1, '#0891b2');
  return canvas;
}

function genTileWallTop(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Brick/panel wall with baseboard
  rect(ctx, 0, 0, 32, 32, '#1b202b');
  rect(ctx, 0, 0, 32, 4, '#2d3548'); // top cap
  rect(ctx, 0, 4, 32, 1, '#3d4760');
  // Wall panels
  rect(ctx, 1, 6, 14, 18, '#232a38');
  rect(ctx, 17, 6, 14, 18, '#232a38');
  rect(ctx, 1, 6, 14, 1, '#2d3648');
  rect(ctx, 17, 6, 14, 1, '#2d3648');
  // Baseboard
  rect(ctx, 0, 26, 32, 6, '#141820');
  rect(ctx, 0, 26, 32, 1, '#333d52');
  return canvas;
}

function genTileWallSide(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  rect(ctx, 0, 0, 32, 32, '#181d27');
  rect(ctx, 0, 0, 4, 32, '#2a3244');
  rect(ctx, 28, 0, 4, 32, '#12161e');
  // Vertical conduit pipe
  rect(ctx, 14, 0, 3, 32, '#2d3748');
  rect(ctx, 15, 0, 1, 32, '#4a5568');
  // Pipe clamps
  rect(ctx, 13, 8, 5, 2, '#1a202c');
  rect(ctx, 13, 22, 5, 2, '#1a202c');
  return canvas;
}

function genTileDoor(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Wall background
  rect(ctx, 0, 0, 32, 32, '#1b202b');
  // Door frame
  rect(ctx, 4, 2, 24, 30, '#3a4254');
  // Door body
  rect(ctx, 6, 4, 20, 28, '#5c3c28');
  rect(ctx, 7, 5, 18, 27, '#6e4930');
  // Door panels
  outlineRect(ctx, 9, 7, 14, 10, '#4d3220');
  outlineRect(ctx, 9, 19, 14, 10, '#4d3220');
  // Doorknob + EXIT sign LED
  rect(ctx, 22, 16, 2, 3, '#f6ad55');
  rect(ctx, 12, 0, 8, 3, '#1a202c');
  rect(ctx, 13, 1, 6, 1, '#48bb78');
  return canvas;
}

function genTileElectricalPanel(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Wall backdrop
  rect(ctx, 0, 0, 32, 32, '#1b202b');
  // Conduit top
  rect(ctx, 14, 0, 4, 5, '#4a5568');
  // Breaker box
  rect(ctx, 6, 5, 20, 23, '#2d3748');
  outlineRect(ctx, 6, 5, 20, 23, '#1a202c');
  rect(ctx, 7, 6, 18, 1, '#718096');
  // Inner door
  outlineRect(ctx, 9, 8, 14, 17, '#4a5568');
  // Yellow lightning hazard badge
  px(ctx, 16, 11, '#ecc94b');
  px(ctx, 15, 12, '#ecc94b');
  px(ctx, 16, 12, '#ecc94b');
  px(ctx, 15, 13, '#ecc94b');
  px(ctx, 16, 13, '#ecc94b');
  px(ctx, 17, 13, '#ecc94b');
  px(ctx, 16, 14, '#ecc94b');
  px(ctx, 15, 15, '#ecc94b');
  // Status LEDs
  rect(ctx, 11, 20, 2, 2, '#48bb78');
  rect(ctx, 15, 20, 2, 2, '#48bb78');
  rect(ctx, 19, 20, 2, 2, '#f56565');
  return canvas;
}

// ============================================================================
// RACKS (32x32, 64x32, 64x64)
// ============================================================================

function genRackBasic(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Dark metallic 2-slot starter rack
  rect(ctx, 3, 2, 26, 28, '#1a202c');
  // Outer frame
  rect(ctx, 4, 2, 2, 28, '#4a5568');
  rect(ctx, 26, 2, 2, 28, '#4a5568');
  rect(ctx, 4, 2, 24, 2, '#718096');
  // Inner cavity
  rect(ctx, 6, 4, 20, 24, '#0f131a');
  // Shelf divider
  rect(ctx, 6, 15, 20, 2, '#4a5568');
  rect(ctx, 6, 26, 20, 2, '#4a5568');
  // Subtle rail holes
  for (let y = 6; y < 26; y += 3) {
    px(ctx, 5, y, '#a0aec0');
    px(ctx, 26, y, '#a0aec0');
  }
  // Feet
  rect(ctx, 4, 29, 3, 2, '#2d3748');
  rect(ctx, 25, 29, 3, 2, '#2d3748');
  return canvas;
}

function genRackStandard(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(64, 32);
  // 2-bay wide standard rack (4 slots)
  rect(ctx, 2, 2, 60, 28, '#171c26');
  // Frame posts (left, center, right)
  rect(ctx, 3, 2, 2, 28, '#4a5568');
  rect(ctx, 31, 2, 2, 28, '#3b4454');
  rect(ctx, 59, 2, 2, 28, '#4a5568');
  // Top bar
  rect(ctx, 3, 2, 58, 2, '#718096');
  // Left & right cavities
  rect(ctx, 5, 4, 26, 24, '#0d1118');
  rect(ctx, 33, 4, 26, 24, '#0d1118');
  // Shelves
  rect(ctx, 5, 15, 26, 2, '#4a5568');
  rect(ctx, 33, 15, 26, 2, '#4a5568');
  rect(ctx, 5, 26, 26, 2, '#4a5568');
  rect(ctx, 33, 26, 26, 2, '#4a5568');
  // Power strip LEDs
  px(ctx, 31, 5, '#48bb78');
  px(ctx, 31, 17, '#48bb78');
  // Feet
  rect(ctx, 3, 29, 3, 2, '#2d3748');
  rect(ctx, 31, 29, 2, 2, '#2d3748');
  rect(ctx, 58, 29, 3, 2, '#2d3748');
  return canvas;
}

function genRackIndustrial(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(64, 64);
  // Heavy 64x64 industrial server cage (8 slots: 2 cols x 4 rows)
  rect(ctx, 3, 2, 58, 60, '#141821');
  // Reinforced posts
  rect(ctx, 3, 2, 3, 60, '#3b4454');
  rect(ctx, 31, 2, 2, 60, '#2d3748');
  rect(ctx, 58, 2, 3, 60, '#3b4454');
  // Top crown with cyan accent strip
  rect(ctx, 3, 2, 58, 3, '#64748b');
  rect(ctx, 6, 3, 52, 1, '#38bdf8');
  // Cavities
  rect(ctx, 6, 5, 25, 54, '#0b0e14');
  rect(ctx, 33, 5, 25, 54, '#0b0e14');
  // 4 shelf levels
  for (const sy of [18, 31, 44, 57]) {
    rect(ctx, 6, sy, 25, 2, '#475569');
    rect(ctx, 33, sy, 25, 2, '#475569');
    rect(ctx, 6, sy, 25, 1, '#64748b');
    rect(ctx, 33, sy, 25, 1, '#64748b');
  }
  // Vertical power rail LEDs
  for (const ly of [8, 21, 34, 47]) {
    px(ctx, 31, ly, '#22d3ee');
    px(ctx, 32, ly, '#22d3ee');
  }
  // Heavy feet
  rect(ctx, 3, 61, 4, 2, '#1e293b');
  rect(ctx, 57, 61, 4, 2, '#1e293b');
  return canvas;
}

// ============================================================================
// 5 MINING MACHINES (24x24)
// ============================================================================

function genMachineMinihash(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Boxy beige/blue beginner rig with 1 fan & green LED
  rect(ctx, 2, 4, 20, 16, '#1a202c');
  rect(ctx, 3, 5, 18, 14, '#d6ccb8'); // beige case
  rect(ctx, 3, 5, 18, 2, '#ebe3d5'); // top highlight
  rect(ctx, 3, 17, 18, 2, '#a89f8d'); // bottom shade
  // Blue front trim
  rect(ctx, 3, 7, 4, 10, '#2b6cb0');
  // Single fan grill on right
  rect(ctx, 9, 7, 10, 10, '#2d3748');
  outlineRect(ctx, 9, 7, 10, 10, '#4a5568');
  // Fan blades
  rect(ctx, 13, 8, 2, 8, '#718096');
  rect(ctx, 10, 11, 8, 2, '#718096');
  rect(ctx, 13, 11, 2, 2, '#a0aec0'); // hub
  // Green power LED + switch
  px(ctx, 4, 9, '#48bb78');
  px(ctx, 5, 9, '#68d391');
  rect(ctx, 4, 13, 2, 2, '#1a202c');
  return canvas;
}

function genMachineByteminer(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Black/cyan dual-fan ASIC
  rect(ctx, 1, 4, 22, 16, '#0f172a');
  rect(ctx, 2, 5, 20, 14, '#1e293b');
  rect(ctx, 2, 5, 20, 1, '#38bdf8'); // cyan top stripe
  // Dual fans
  for (const fx of [3, 13]) {
    rect(ctx, fx, 8, 8, 8, '#0b1120');
    outlineRect(ctx, fx, 8, 8, 8, '#334155');
    // Blades
    rect(ctx, fx + 3, 9, 2, 6, '#0ea5e9');
    rect(ctx, fx + 1, 11, 6, 2, '#0ea5e9');
    rect(ctx, fx + 3, 11, 2, 2, '#bae6fd');
  }
  // Status LEDs
  px(ctx, 11, 7, '#22d3ee');
  px(ctx, 12, 7, '#22d3ee');
  px(ctx, 11, 17, '#4ade80');
  return canvas;
}

function genMachineHashpro(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Gunmetal/amber 4-blade server rig
  rect(ctx, 1, 3, 22, 18, '#111827');
  rect(ctx, 2, 4, 20, 16, '#374151');
  rect(ctx, 2, 4, 20, 2, '#4b5563');
  // 4 server blade slots
  for (let i = 0; i < 4; i++) {
    const by = 6 + i * 3;
    rect(ctx, 3, by, 18, 2, '#1f2937');
    // Amber LEDs & vents
    px(ctx, 4, by, '#f59e0b');
    rect(ctx, 7, by, 12, 1, '#4b5563');
  }
  // Bottom intake grill
  rect(ctx, 3, 18, 18, 1, '#f59e0b');
  return canvas;
}

function genMachineTitan(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Heavy red/dark-steel industrial tower
  rect(ctx, 2, 2, 20, 20, '#0f131a');
  rect(ctx, 3, 3, 18, 18, '#262b36');
  // Red armor plates
  rect(ctx, 3, 3, 18, 3, '#991b1b');
  rect(ctx, 3, 3, 18, 1, '#ef4444');
  rect(ctx, 3, 18, 18, 3, '#7f1d1d');
  // Heavy core turbine
  rect(ctx, 6, 7, 12, 10, '#111827');
  outlineRect(ctx, 6, 7, 12, 10, '#dc2626');
  rect(ctx, 11, 8, 2, 8, '#9ca3af');
  rect(ctx, 7, 11, 10, 2, '#9ca3af');
  rect(ctx, 10, 10, 4, 4, '#ef4444');
  // Corner bolts
  px(ctx, 4, 4, '#fca5a5');
  px(ctx, 19, 4, '#fca5a5');
  return canvas;
}

function genMachineQuantum(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Sleek purple/cyan glowing quantum core rig
  rect(ctx, 2, 2, 20, 20, '#090d16');
  rect(ctx, 3, 3, 18, 18, '#1e1b4b');
  outlineRect(ctx, 3, 3, 18, 18, '#6366f1');
  // Quantum chamber
  rect(ctx, 6, 6, 12, 12, '#0f172a');
  // Glowing cyan/magenta core
  rect(ctx, 9, 9, 6, 6, '#06b6d4');
  rect(ctx, 10, 10, 4, 4, '#67e8f9');
  rect(ctx, 11, 11, 2, 2, '#ffffff');
  // Energy conduits
  rect(ctx, 11, 4, 2, 3, '#a855f7');
  rect(ctx, 11, 17, 2, 3, '#a855f7');
  rect(ctx, 4, 11, 3, 2, '#22d3ee');
  rect(ctx, 17, 11, 3, 2, '#22d3ee');
  return canvas;
}

function genMachineQuantumZero(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Zero-draw superconducting pearl-white & emerald-cyan chassis
  rect(ctx, 2, 2, 20, 20, '#090d16');
  rect(ctx, 3, 3, 18, 18, '#e2e8f0');
  outlineRect(ctx, 3, 3, 18, 18, '#10b981');
  rect(ctx, 5, 5, 14, 14, '#0f172a');
  // Superconducting emerald ring & white core
  rect(ctx, 7, 7, 10, 10, '#059669');
  rect(ctx, 9, 9, 6, 6, '#34d399');
  rect(ctx, 10, 10, 4, 4, '#ecfeff');
  // Cooling fins & 0W badge dots
  px(ctx, 4, 4, '#22d3ee');
  px(ctx, 19, 4, '#22d3ee');
  px(ctx, 4, 19, '#10b981');
  px(ctx, 19, 19, '#10b981');
  return canvas;
}

function genPixelFaceAvatar(spec: {
  bg: string;
  skin: string;
  skinShade: string;
  hair: string;
  eyes: string;
  shirt: string;
  female?: boolean;
  glasses?: boolean;
  beard?: boolean;
  longHair?: boolean;
  headset?: boolean;
}): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Backdrop & border
  rect(ctx, 0, 0, 24, 24, spec.bg);
  outlineRect(ctx, 0, 0, 24, 24, '#334155');

  // Back long hair for female styles if enabled
  if (spec.longHair) {
    rect(ctx, 5, 6, 14, 14, spec.hair);
  }

  // Shoulders / Shirt
  rect(ctx, 5, 18, 14, 6, spec.shirt);
  rect(ctx, 9, 17, 6, 3, spec.skinShade);

  // Head / Face
  rect(ctx, 7, 6, 10, 11, spec.skin);
  rect(ctx, 7, 15, 10, 2, spec.skinShade);
  px(ctx, 6, 10, spec.skinShade); // left ear
  px(ctx, 17, 10, spec.skinShade); // right ear

  // Hair crown
  rect(ctx, 7, 4, 10, 3, spec.hair);
  rect(ctx, 6, 5, 12, 2, spec.hair);
  if (spec.female) {
    rect(ctx, 6, 6, 2, 5, spec.hair);
    rect(ctx, 16, 6, 2, 5, spec.hair);
    // Stylish fringe
    rect(ctx, 8, 6, 4, 2, spec.hair);
    px(ctx, 13, 6, spec.hair);
  } else {
    rect(ctx, 6, 6, 1, 3, spec.hair);
    rect(ctx, 17, 6, 1, 3, spec.hair);
  }

  // Eyes & eyebrows
  rect(ctx, 9, 10, 2, 2, '#f8fafc');
  rect(ctx, 13, 10, 2, 2, '#f8fafc');
  px(ctx, 10, 11, spec.eyes);
  px(ctx, 14, 11, spec.eyes);
  rect(ctx, 9, 9, 2, 1, spec.hair);
  rect(ctx, 13, 9, 2, 1, spec.hair);

  // Glasses
  if (spec.glasses) {
    outlineRect(ctx, 8, 9, 4, 4, '#38bdf8');
    outlineRect(ctx, 12, 9, 4, 4, '#38bdf8');
    rect(ctx, 11, 10, 2, 1, '#38bdf8');
  }

  // Headset
  if (spec.headset) {
    rect(ctx, 5, 9, 2, 4, '#22d3ee');
    rect(ctx, 17, 9, 2, 4, '#22d3ee');
    rect(ctx, 6, 4, 12, 1, '#0ea5e9');
  }

  // Beard / Smile
  if (spec.beard) {
    rect(ctx, 8, 14, 8, 3, spec.hair);
    rect(ctx, 10, 14, 4, 1, '#f8fafc');
  } else {
    rect(ctx, 10, 14, 4, 1, spec.female ? '#f43f5e' : '#b45309');
  }

  return canvas;
}

function genMachineLumabox(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Compact brushed-silver & emerald CPU/RandomX miner box
  rect(ctx, 2, 4, 20, 16, '#0f172a');
  rect(ctx, 3, 5, 18, 14, '#cbd5e1');
  rect(ctx, 3, 5, 18, 2, '#f1f5f9');
  rect(ctx, 3, 17, 18, 2, '#94a3b8');
  // Dark front CPU grille
  rect(ctx, 5, 7, 14, 9, '#1e293b');
  outlineRect(ctx, 5, 7, 14, 9, '#475569');
  // Emerald RandomX core indicator
  rect(ctx, 9, 9, 6, 5, '#065f46');
  rect(ctx, 10, 10, 4, 3, '#10b981');
  px(ctx, 11, 11, '#6ee7b7');
  px(ctx, 12, 11, '#6ee7b7');
  // Status LEDs
  px(ctx, 6, 8, '#34d399');
  px(ctx, 17, 8, '#fbbf24');
  return canvas;
}

function genMachinePixelforge(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(24, 24);
  // Open-frame 4-GPU Scrypt rig with glowing cyan/blue fans
  rect(ctx, 1, 3, 22, 18, '#0b1120');
  outlineRect(ctx, 2, 4, 20, 16, '#475569');
  // Horizontal GPU riser bar
  rect(ctx, 2, 15, 20, 3, '#1e293b');
  rect(ctx, 3, 16, 18, 1, '#38bdf8');
  // 4 vertical GPU cards with twin fans
  for (let i = 0; i < 4; i++) {
    const gx = 3 + i * 5;
    rect(ctx, gx, 5, 4, 10, '#1e293b');
    rect(ctx, gx, 5, 4, 1, '#60a5fa');
    rect(ctx, gx + 1, 7, 2, 2, '#0ea5e9');
    rect(ctx, gx + 1, 11, 2, 2, '#0ea5e9');
    px(ctx, gx + 1, 5, '#22d3ee');
  }
  return canvas;
}

// ============================================================================
// 4 COOLING UNITS (32x32)
// ============================================================================

function genCoolVent(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  rect(ctx, 4, 4, 24, 24, '#2d3748');
  outlineRect(ctx, 4, 4, 24, 24, '#4a5568');
  rect(ctx, 6, 6, 20, 20, '#1a202c');
  // Louver slats
  for (let y = 8; y <= 22; y += 3) {
    rect(ctx, 7, y, 18, 2, '#718096');
    rect(ctx, 7, y + 1, 18, 1, '#4a5568');
  }
  // Corner screws
  px(ctx, 5, 5, '#cbd5e0');
  px(ctx, 26, 5, '#cbd5e0');
  px(ctx, 5, 26, '#cbd5e0');
  px(ctx, 26, 26, '#cbd5e0');
  return canvas;
}

function genCoolFan(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Floor standing industrial fan
  rect(ctx, 8, 26, 16, 3, '#2d3748'); // base
  rect(ctx, 14, 20, 4, 6, '#4a5568'); // stand
  // Fan cage
  rect(ctx, 6, 3, 20, 18, '#1a202c');
  outlineRect(ctx, 6, 3, 20, 18, '#64748b');
  // Blades
  rect(ctx, 14, 5, 4, 14, '#38bdf8');
  rect(ctx, 8, 10, 16, 4, '#38bdf8');
  rect(ctx, 14, 10, 4, 4, '#e2e8f0'); // hub
  // Power LED
  px(ctx, 15, 27, '#48bb78');
  return canvas;
}

function genCoolAc(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Portable / split AC unit
  rect(ctx, 4, 4, 24, 24, '#cbd5e1');
  outlineRect(ctx, 4, 4, 24, 24, '#475569');
  rect(ctx, 5, 5, 22, 3, '#f1f5f9');
  // Digital temp display
  rect(ctx, 7, 9, 10, 5, '#0f172a');
  rect(ctx, 9, 11, 6, 1, '#38bdf8');
  // Vent grill
  rect(ctx, 6, 17, 20, 9, '#1e293b');
  for (let y = 18; y <= 24; y += 2) {
    rect(ctx, 7, y, 18, 1, '#64748b');
  }
  // Status LED
  px(ctx, 23, 11, '#22c55e');
  return canvas;
}

function genCoolAdvanced(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Liquid / Cryo chiller tower
  rect(ctx, 4, 2, 24, 28, '#0f172a');
  outlineRect(ctx, 4, 2, 24, 28, '#38bdf8');
  rect(ctx, 5, 3, 22, 26, '#1e293b');
  // Coolant glass tubes
  rect(ctx, 8, 6, 5, 18, '#0284c7');
  rect(ctx, 9, 7, 2, 16, '#7dd3fc');
  rect(ctx, 19, 6, 5, 18, '#0284c7');
  rect(ctx, 20, 7, 2, 16, '#7dd3fc');
  // Center gauge & pipes
  rect(ctx, 14, 9, 4, 8, '#334155');
  rect(ctx, 15, 11, 2, 2, '#22d3ee');
  rect(ctx, 6, 25, 20, 3, '#475569');
  return canvas;
}

// ============================================================================
// 7 DECORATIONS (32x32)
// ============================================================================

function genDecoDesk(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Desk legs & surface
  rect(ctx, 3, 15, 26, 4, '#8b5a2b');
  rect(ctx, 3, 15, 26, 1, '#a67241');
  rect(ctx, 4, 19, 3, 11, '#4a3219');
  rect(ctx, 25, 19, 3, 11, '#4a3219');
  // Tiny monitor on desk!
  rect(ctx, 9, 5, 14, 9, '#1e293b');
  rect(ctx, 10, 6, 12, 7, '#0ea5e9');
  rect(ctx, 11, 7, 5, 1, '#bae6fd'); // code line
  rect(ctx, 11, 9, 8, 1, '#38bdf8');
  rect(ctx, 11, 11, 6, 1, '#4ade80');
  rect(ctx, 14, 14, 4, 1, '#475569'); // stand
  // Keyboard & coffee mug
  rect(ctx, 10, 16, 10, 2, '#334155');
  rect(ctx, 23, 13, 3, 2, '#f8fafc');
  return canvas;
}

function genDecoChair(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Gaming/office chair
  rect(ctx, 10, 4, 12, 12, '#1e293b');
  rect(ctx, 11, 5, 10, 10, '#dc2626'); // red cushion
  rect(ctx, 13, 6, 6, 8, '#1e293b');
  // Seat
  rect(ctx, 9, 16, 14, 4, '#1e293b');
  rect(ctx, 10, 16, 12, 2, '#dc2626');
  // Stem & wheels
  rect(ctx, 15, 20, 2, 6, '#64748b');
  rect(ctx, 10, 26, 12, 2, '#334155');
  rect(ctx, 9, 28, 2, 2, '#0f172a');
  rect(ctx, 21, 28, 2, 2, '#0f172a');
  return canvas;
}

function genDecoFridge(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  rect(ctx, 7, 3, 18, 26, '#cbd5e1');
  outlineRect(ctx, 7, 3, 18, 26, '#475569');
  rect(ctx, 8, 4, 16, 1, '#f8fafc');
  // Freezer divider
  rect(ctx, 8, 11, 16, 1, '#64748b');
  // Handles
  rect(ctx, 21, 6, 1, 4, '#64748b');
  rect(ctx, 21, 14, 1, 7, '#64748b');
  // Small magnet
  rect(ctx, 11, 15, 3, 3, '#38bdf8');
  return canvas;
}

function genDecoBoxes(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Stacked cardboard boxes
  rect(ctx, 4, 16, 13, 13, '#b7791f');
  outlineRect(ctx, 4, 16, 13, 13, '#744210');
  rect(ctx, 5, 17, 11, 2, '#d69e2e');
  rect(ctx, 16, 18, 12, 11, '#975a16');
  outlineRect(ctx, 16, 18, 12, 11, '#744210');
  // Top box
  rect(ctx, 9, 6, 12, 11, '#d69e2e');
  outlineRect(ctx, 9, 6, 12, 11, '#744210');
  rect(ctx, 13, 6, 4, 3, '#fefcbf'); // tape
  return canvas;
}

function genDecoLamp(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Warm floor lamp
  rect(ctx, 10, 4, 12, 7, '#f6e05e');
  rect(ctx, 11, 4, 10, 2, '#ecc94b');
  outlineRect(ctx, 10, 4, 12, 7, '#b7791f');
  // Pole & base
  rect(ctx, 15, 11, 2, 15, '#94a3b8');
  rect(ctx, 11, 26, 10, 3, '#475569');
  return canvas;
}

function genDecoPlant(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Terracotta pot
  rect(ctx, 10, 20, 12, 9, '#c05621');
  rect(ctx, 9, 19, 14, 2, '#dd6b20');
  // Leaves
  rect(ctx, 14, 10, 4, 9, '#2f855a');
  rect(ctx, 8, 12, 6, 4, '#38a169');
  rect(ctx, 18, 11, 6, 4, '#38a169');
  rect(ctx, 11, 6, 4, 5, '#48bb78');
  rect(ctx, 17, 7, 4, 5, '#48bb78');
  return canvas;
}

function genDecoPoster(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(32, 32);
  // Framed pixel crypto poster
  rect(ctx, 6, 4, 20, 24, '#1e293b');
  outlineRect(ctx, 6, 4, 20, 24, '#64748b');
  rect(ctx, 8, 6, 16, 20, '#312e81');
  // Pixel rocket/coin graphic
  rect(ctx, 13, 9, 6, 6, '#facc15');
  rect(ctx, 14, 10, 4, 4, '#fef08a');
  rect(ctx, 10, 18, 12, 2, '#38bdf8');
  rect(ctx, 12, 22, 8, 1, '#94a3b8');
  return canvas;
}

// ============================================================================
// 8 FOOD ITEMS (16x16)
// ============================================================================

function genFoodNoodles(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '................',
    '.....y....y.....',
    '....y..y...y....',
    '...bbbbbbbbbb...',
    '..rrrrrrrrrrrr..',
    '..rwwwwwwwwwwr..',
    '..rrrrrrrrrrrr..',
    '...rrrrrrrrrr...',
    '...rryyyyyyrr...',
    '...rrrrrrrrrr...',
    '....rrrrrrrr....',
    '....rrrrrrrr....',
    '.....rrrrrr.....',
    '................',
    '................',
    '................',
  ];
  drawMatrix(ctx, 0, 1, rows, {
    r: '#e53e3e',
    w: '#f7fafc',
    y: '#ecc94b',
    b: '#cbd5e0',
  });
  return canvas;
}

function genFoodWater(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '......bbbb......',
    '......bbbb......',
    '.......cc.......',
    '.....cccccc.....',
    '....cccccccc....',
    '....ccwwwwcc....',
    '....ccbbbbcc....',
    '....ccwwwwcc....',
    '....cccccccc....',
    '....ccddddcc....',
    '....ccddddcc....',
    '....ccddddcc....',
    '.....cccccc.....',
    '................',
  ];
  drawMatrix(ctx, 0, 1, rows, {
    b: '#2b6cb0',
    c: '#63b3ed',
    d: '#3182ce',
    w: '#ebf8ff',
  });
  return canvas;
}

function genFoodBread(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '................',
    '....oooooooo....',
    '..oolllllllloo..',
    '.ollllllllllllo.',
    '.ollllooolllloo.',
    '.ollllllllllllo.',
    '..bbbbbbbbbbbb..',
    '..bttttttttttb..',
    '..bttttttttttb..',
    '..bttttttttttb..',
    '...bbbbbbbbbb...',
    '................',
  ];
  drawMatrix(ctx, 0, 2, rows, {
    o: '#975a16',
    l: '#ecc94b',
    b: '#744210',
    t: '#d69e2e',
  });
  return canvas;
}

function genFoodCanned(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '....ssssssss....',
    '...sdddddddds...',
    '...ssssssssss...',
    '...srrrrrrrrs...',
    '...srwwwwwwrs...',
    '...sryyyyyyrs...',
    '...srrrrrrrrs...',
    '...srrrrrrrrs...',
    '...ssssssssss...',
    '....ssssssss....',
  ];
  drawMatrix(ctx, 0, 3, rows, {
    s: '#a0aec0',
    d: '#718096',
    r: '#c53030',
    w: '#f7fafc',
    y: '#ecc94b',
  });
  return canvas;
}

function genFoodSandwich(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '....bbbbbbbb....',
    '..bbttttttttbb..',
    '..bttttttttttb..',
    '..gggggggggggg..',
    '..rrrrrrrrrrrr..',
    '..yyyyyyyyyyyy..',
    '..bbbbbbbbbbbb..',
    '..bttttttttttb..',
    '...bbbbbbbbbb...',
  ];
  drawMatrix(ctx, 0, 3, rows, {
    b: '#975a16',
    t: '#f6e05e',
    g: '#48bb78',
    r: '#e53e3e',
    y: '#ecc94b',
  });
  return canvas;
}

function genFoodEnergy(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '.....ssssss.....',
    '....sggggggs....',
    '....sggggggs....',
    '....sggyyggs....',
    '....sgyygggs....',
    '....sgyyyygs....',
    '....sggyyggs....',
    '....sgyygggs....',
    '....sggggggs....',
    '....sggggggs....',
    '.....ssssss.....',
  ];
  drawMatrix(ctx, 0, 2, rows, {
    s: '#cbd5e0',
    g: '#1a202c',
    y: '#38bdf8',
  });
  return canvas;
}

function genFoodCheapMeal(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '..bbbbbbbbbbbb..',
    '.bwwwwwwwwwwwwb.',
    '.bwrrrwbbbwyywb.',
    '.bwrrrwbbbwyywb.',
    '.bwwwwwwwwwwwwb.',
    '.bwggggggggggwb.',
    '.bwwwwwwwwwwwwb.',
    '..bbbbbbbbbbbb..',
  ];
  drawMatrix(ctx, 0, 4, rows, {
    b: '#4a5568',
    w: '#e2e8f0',
    r: '#e53e3e',
    y: '#ecc94b',
    g: '#48bb78',
  });
  return canvas;
}

function genFoodPremiumMeal(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const rows = [
    '......yyyy......',
    '....ssyyyyss....',
    '..sswwwwwwwwss..',
    '.swwwrrrrrrwwws.',
    '.swwrrrrrrrrwws.',
    '.swwwggggggwwws.',
    '..sswwwwwwwwss..',
    '....ssssssss....',
  ];
  drawMatrix(ctx, 0, 4, rows, {
    s: '#cbd5e0',
    w: '#f7fafc',
    r: '#9b2c2c',
    g: '#48bb78',
    y: '#f6e05e',
  });
  return canvas;
}

// ============================================================================
// CRYPTO COINS (16x16)
// ============================================================================

function genCoin(bg: string, rim: string, light: string, glyph: readonly string[]): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(16, 16);
  const base = [
    '.....rrrrrr.....',
    '...rrllllllrr...',
    '..rlbbbbbbbblr..',
    '.rlbbbbbbbbbblr.',
    '.rlbbbbbbbbbblr.',
    'rlbbbbbbbbbbbblr',
    'rlbbbbbbbbbbbblr',
    'rlbbbbbbbbbbbblr',
    'rlbbbbbbbbbbbblr',
    'rlbbbbbbbbbbbblr',
    'rlbbbbbbbbbbbblr',
    '.rlbbbbbbbbbblr.',
    '.rlbbbbbbbbbblr.',
    '..rlbbbbbbbblr..',
    '...rrllllllrr...',
    '.....rrrrrr.....',
  ];
  drawMatrix(ctx, 0, 0, base, { b: bg, r: rim, l: light });
  drawMatrix(ctx, 4, 4, glyph, { x: light, w: '#ffffff' });
  return canvas;
}

function genCoinPIXEL(): HTMLCanvasElement {
  return genCoin('#22c55e', '#14532d', '#86efac', [
    'wwwwww..',
    'ww...ww.',
    'ww...ww.',
    'wwwwww..',
    'ww......',
    'ww......',
    'ww......',
    'ww......',
  ]);
}

function genCoinHASH(): HTMLCanvasElement {
  return genCoin('#3b82f6', '#1e3a8a', '#93c5fd', [
    '.ww..ww.',
    '.ww..ww.',
    'wwwwwwww',
    '.ww..ww.',
    '.ww..ww.',
    'wwwwwwww',
    '.ww..ww.',
    '.ww..ww.',
  ]);
}

function genCoinNOVA(): HTMLCanvasElement {
  return genCoin('#a855f7', '#581c87', '#e9d5ff', [
    'ww....ww',
    'www...ww',
    'wwww..ww',
    'ww.ww.ww',
    'ww..wwww',
    'ww...www',
    'ww....ww',
    'ww....ww',
  ]);
}

function genCoinBYTE(): HTMLCanvasElement {
  return genCoin('#f59e0b', '#78350f', '#fde68a', [
    'wwwwww..',
    'ww...ww.',
    'ww...ww.',
    'wwwwww..',
    'ww...ww.',
    'ww...ww.',
    'ww...ww.',
    'wwwwww..',
  ]);
}

function genCoinFLUX(): HTMLCanvasElement {
  return genCoin('#14b8a6', '#134e4a', '#99f6e4', [
    'wwwwwwww',
    'ww......',
    'ww......',
    'wwwwww..',
    'ww......',
    'ww......',
    'ww......',
    'ww......',
  ]);
}

function genCoinLUMA(): HTMLCanvasElement {
  return genCoin('#ec4899', '#831843', '#fbcfe8', [
    'ww......',
    'ww......',
    'ww......',
    'ww......',
    'ww......',
    'ww......',
    'wwwwwwww',
    'wwwwwwww',
  ]);
}

// ============================================================================
// MAIN MENU NIGHT BACKGROUND (320x180)
// ============================================================================

function genMenuBgNight(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(320, 180);

  // Dark room walls & floor
  rect(ctx, 0, 0, 320, 130, '#0b101b');
  rect(ctx, 0, 130, 320, 50, '#141a26');
  rect(ctx, 0, 129, 320, 2, '#222b3d');

  // Subtle floor grid lines
  for (let x = 0; x < 320; x += 20) {
    rect(ctx, x, 131, 1, 49, '#1a2232');
  }
  for (let y = 140; y < 180; y += 10) {
    rect(ctx, 0, y, 320, 1, '#1a2232');
  }

  // Window with night city sky (left-center)
  rect(ctx, 28, 18, 92, 62, '#1e293b'); // outer frame
  rect(ctx, 31, 21, 86, 56, '#090d1a'); // night sky
  // Stars & moon
  const stars = [
    [40, 28], [56, 25], [72, 32], [95, 26], [108, 35], [48, 40], [84, 24],
  ];
  for (const [sx, sy] of stars) {
    px(ctx, sx, sy, '#e2e8f0');
  }
  rect(ctx, 98, 28, 8, 8, '#fef08a'); // moon
  rect(ctx, 102, 28, 4, 4, '#090d1a'); // crescent cutout

  // City skyline silhouettes inside window
  const buildings = [
    [32, 52, 14, 25],
    [46, 44, 16, 33],
    [62, 55, 12, 22],
    [74, 40, 18, 37],
    [92, 48, 15, 29],
    [107, 56, 10, 21],
  ];
  for (const [bx, by, bw, bh] of buildings) {
    rect(ctx, bx, by, bw, bh, '#111827');
    // Lit city windows
    for (let wy = by + 4; wy < 74; wy += 5) {
      for (let wx = bx + 3; wx < bx + bw - 3; wx += 4) {
        if ((wx + wy) % 3 === 0) {
          rect(ctx, wx, wy, 2, 2, '#facc15');
        }
      }
    }
  }
  // Window crossbars
  rect(ctx, 73, 21, 2, 56, '#1e293b');
  rect(ctx, 31, 49, 86, 2, '#1e293b');

  // Server racks on the right
  for (const rx of [210, 255]) {
    rect(ctx, rx, 32, 38, 98, '#171d2b');
    outlineRect(ctx, rx, 32, 38, 98, '#334155');
    // Glowing server LEDs
    for (let sy = 38; sy < 122; sy += 9) {
      rect(ctx, rx + 3, sy, 32, 6, '#0f172a');
      rect(ctx, rx + 5, sy + 2, 2, 2, sy % 18 === 2 ? '#22d3ee' : '#4ade80');
      rect(ctx, rx + 9, sy + 2, 2, 2, sy % 27 === 2 ? '#f59e0b' : '#38bdf8');
      rect(ctx, rx + 14, sy + 2, 18, 2, '#1e293b');
    }
  }

  // Cables on floor & wall
  rect(ctx, 195, 132, 25, 2, '#0284c7');
  rect(ctx, 220, 134, 40, 2, '#0284c7');
  rect(ctx, 140, 138, 70, 2, '#475569');

  // Desk & glowing monitor on left-center
  rect(ctx, 36, 102, 76, 6, '#5c3c28');
  rect(ctx, 40, 108, 5, 24, '#3b2416');
  rect(ctx, 102, 108, 5, 24, '#3b2416');
  // Monitor
  rect(ctx, 56, 78, 34, 21, '#1e293b');
  rect(ctx, 58, 80, 30, 17, '#0f172a');
  // Chart lines on monitor
  rect(ctx, 60, 91, 6, 1, '#4ade80');
  rect(ctx, 66, 88, 6, 1, '#4ade80');
  rect(ctx, 72, 85, 6, 1, '#22d3ee');
  rect(ctx, 78, 82, 8, 1, '#22d3ee');
  rect(ctx, 71, 99, 4, 3, '#475569');
  // Desk lamp warm glow
  rect(ctx, 94, 88, 10, 6, '#facc15');
  rect(ctx, 98, 94, 2, 8, '#94a3b8');

  return canvas;
}

// ============================================================================
// REGISTRY & PUBLIC API
// ============================================================================

const GENERATORS: Record<string, () => HTMLCanvasElement> = {
  // Floor & walls
  tile_floor_starter: genTileFloorStarter,
  tile_floor_annex: genTileFloorAnnex,
  tile_floor_industrial: genTileFloorIndustrial,
  tile_floor_datacenter: genTileFloorDatacenter,
  tile_wall_top: genTileWallTop,
  tile_wall_side: genTileWallSide,
  tile_door: genTileDoor,
  tile_electrical_panel: genTileElectricalPanel,

  // Racks
  rack_basic: genRackBasic,
  rack_standard: genRackStandard,
  rack_industrial: genRackIndustrial,

  // Machines
  machine_minihash: genMachineMinihash,
  machine_lumabox: genMachineLumabox,
  machine_byteminer: genMachineByteminer,
  machine_pixelforge: genMachinePixelforge,
  machine_hashpro: genMachineHashpro,
  machine_titan: genMachineTitan,
  machine_quantum: genMachineQuantum,
  machine_quantum_zero: genMachineQuantumZero,

  // Pixel Profile Avatars (3 Male + 3 Female faces)
  avatar_male_1: () =>
    genPixelFaceAvatar({
      bg: '#0c4a6e',
      skin: '#f1c27d',
      skinShade: '#e0ac69',
      hair: '#1e293b',
      eyes: '#0f172a',
      shirt: '#0284c7',
      headset: true,
    }),
  avatar_male_2: () =>
    genPixelFaceAvatar({
      bg: '#14532d',
      skin: '#e0ac69',
      skinShade: '#c68642',
      hair: '#451a03',
      eyes: '#1e293b',
      shirt: '#16a34a',
      glasses: true,
      beard: true,
    }),
  avatar_male_3: () =>
    genPixelFaceAvatar({
      bg: '#312e81',
      skin: '#ffdbac',
      skinShade: '#f1c27d',
      hair: '#f59e0b',
      eyes: '#0284c7',
      shirt: '#6366f1',
    }),
  avatar_female_1: () =>
    genPixelFaceAvatar({
      bg: '#4c1d95',
      skin: '#ffdbac',
      skinShade: '#f1c27d',
      hair: '#1e293b',
      eyes: '#1e293b',
      shirt: '#a855f7',
      female: true,
      longHair: true,
      headset: true,
    }),
  avatar_female_2: () =>
    genPixelFaceAvatar({
      bg: '#831843',
      skin: '#f1c27d',
      skinShade: '#e0ac69',
      hair: '#92400e',
      eyes: '#065f46',
      shirt: '#ec4899',
      female: true,
      longHair: true,
      glasses: true,
    }),
  avatar_female_3: () =>
    genPixelFaceAvatar({
      bg: '#134e4a',
      skin: '#c68642',
      skinShade: '#8d5524',
      hair: '#0f172a',
      eyes: '#0f172a',
      shirt: '#14b8a6',
      female: true,
      longHair: true,
    }),

  // Cooling
  cool_vent: genCoolVent,
  cool_fan: genCoolFan,
  cool_ac: genCoolAc,
  cool_advanced: genCoolAdvanced,

  // Decorations
  deco_desk: genDecoDesk,
  deco_chair: genDecoChair,
  deco_fridge: genDecoFridge,
  deco_boxes: genDecoBoxes,
  deco_lamp: genDecoLamp,
  deco_plant: genDecoPlant,
  deco_poster: genDecoPoster,

  // Food
  food_noodles: genFoodNoodles,
  food_water: genFoodWater,
  food_bread: genFoodBread,
  food_canned: genFoodCanned,
  food_sandwich: genFoodSandwich,
  food_energy: genFoodEnergy,
  food_cheap_meal: genFoodCheapMeal,
  food_premium_meal: genFoodPremiumMeal,

  // Coins
  coin_PIXEL: genCoinPIXEL,
  coin_PXL: genCoinPIXEL,
  coin_BYTE: genCoinBYTE,
  coin_BYT: genCoinBYTE,
  coin_HASH: genCoinHASH,
  coin_NOVA: genCoinNOVA,
  coin_NVA: genCoinNOVA,
  coin_FLUX: genCoinFLUX,
  coin_FLX: genCoinFLUX,
  coin_LUMA: genCoinLUMA,
  coin_LMA: genCoinLUMA,

  // Menu background
  menu_bg_night: genMenuBgNight,
};

function getOrCreateCanvas(key: string): HTMLCanvasElement | null {
  const cached = canvasCache.get(key);
  if (cached) return cached;

  const gen = GENERATORS[key];
  if (!gen) return null;

  const canvas = gen();
  canvasCache.set(key, canvas);
  return canvas;
}

export function generateAllTextures(scene: Phaser.Scene): void {
  for (const key of Object.keys(GENERATORS)) {
    const canvas = getOrCreateCanvas(key);
    if (!canvas) continue;

    if (!scene.textures.exists(key)) {
      const texture = scene.textures.addCanvas(key, canvas);
      if (texture) {
        texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
      }
    }
  }
  registerIsometricTextures(scene);
}

export function getSpriteDataUrl(key: string): string {
  const cachedUrl = dataUrlCache.get(key);
  if (cachedUrl) return cachedUrl;

  const canvas =
    getOrCreateCanvas(key) ??
    ISO_CANVAS_CACHE.get(`iso_${key}`) ??
    ISO_CANVAS_CACHE.get(key);
  if (!canvas) return '';

  const url = canvas.toDataURL('image/png');
  dataUrlCache.set(key, url);
  return url;
}

export const PixelArtGenerator = {
  generateAllTextures,
  getSpriteDataUrl,
};
