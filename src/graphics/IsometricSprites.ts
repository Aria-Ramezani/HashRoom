import Phaser from 'phaser';
import { registerExpansionIsoSprites } from './ExpansionIsoSprites';

export const ISO_TILE_W = 48;
export const ISO_TILE_H = 24;

export interface IsoAnchor {
  ax: number;
  ay: number;
}

export const ISO_SPRITE_ANCHORS: Record<string, IsoAnchor> = {};
export const ISO_CANVAS_CACHE = new Map<string, HTMLCanvasElement>();

export function createCanvas(width: number, height: number): {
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

export function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

export function rect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  ctx.fillStyle = color;
  while (true) {
    ctx.fillRect(ix0, iy0, 1, 1);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

/**
 * Draws a crisp 2:1 pixel-art isometric diamond centered at (cx, cy).
 */
export function drawIsoDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const iw = Math.round(w);
  const ih = Math.round(h);
  const halfH = ih / 2;
  const topY = Math.round(icy - halfH);

  ctx.fillStyle = fill;
  for (let row = 0; row < ih; row++) {
    const t = row < halfH ? (row + 0.5) / halfH : (ih - row - 0.5) / halfH;
    const halfW = Math.max(1, Math.round((t * iw) / 2));
    ctx.fillRect(icx - halfW, topY + row, halfW * 2, 1);
  }

  if (stroke) {
    ctx.fillStyle = stroke;
    for (let row = 0; row < ih; row++) {
      const t = row < halfH ? (row + 0.5) / halfH : (ih - row - 0.5) / halfH;
      const halfW = Math.max(1, Math.round((t * iw) / 2));
      const y = topY + row;
      ctx.fillRect(icx - halfW, y, 1, 1);
      ctx.fillRect(icx + halfW - 1, y, 1, 1);
      if (halfW > 1 && (row === 0 || row === ih - 1)) {
        ctx.fillRect(icx - halfW, y, halfW * 2, 1);
      }
    }
  }
}

/**
 * Draws a crisp 2:1 pixel-art isometric 3D box whose bottom-most front vertex
 * sits at (cx, bottomY) with grid footprint (wx, wy) and vertical height.
 */
export function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  bottomY: number,
  wx: number,
  wy: number,
  height: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  outlineColor: string
): void {
  const fx = Math.round(cx);
  const fy = Math.round(bottomY);
  const h = Math.round(height);

  // Base footprint corners in 2:1 iso (48x24 per tile)
  const lx = Math.round(fx - wx * 24);
  const ly = Math.round(fy - wx * 12);
  const rx = Math.round(fx + wy * 24);
  const ry = Math.round(fy - wy * 12);
  const bx = Math.round(fx + (wy - wx) * 24);
  const by = Math.round(fy - (wx + wy) * 12);

  // Top face corners
  const fTopY = fy - h;
  const lTopY = ly - h;
  const rTopY = ry - h;
  const bTopY = by - h;

  // 1. Top face parallelogram scanline fill (B_top -> R_top -> F_top -> L_top)
  const topStartY = bTopY;
  const topEndY = fTopY;
  const verts = [
    { x: bx, y: bTopY },
    { x: rx, y: rTopY },
    { x: fx, y: fTopY },
    { x: lx, y: lTopY },
  ];

  ctx.fillStyle = topColor;
  for (let y = topStartY; y < topEndY; y++) {
    const sy = y + 0.5;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < 4; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % 4];
      if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) {
        const ix = a.x + ((sy - a.y) / (b.y - a.y)) * (b.x - a.x);
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
      }
    }
    if (minX < maxX) {
      const x0 = Math.round(minX);
      const x1 = Math.round(maxX);
      if (x1 > x0) {
        ctx.fillRect(x0, y, x1 - x0, 1);
      }
    }
  }

  // 2. Left face (lx..fx-1, sloping down-right 1px per 2px)
  ctx.fillStyle = leftColor;
  for (let x = lx; x < fx; x++) {
    const yTop = lTopY + Math.floor((x - lx) * 0.5);
    ctx.fillRect(x, yTop, 1, h);
  }

  // 3. Right face (fx..rx-1, sloping up-right 1px per 2px)
  ctx.fillStyle = rightColor;
  for (let x = fx; x < rx; x++) {
    const yTop = fTopY - Math.floor((x - fx + 1) * 0.5);
    ctx.fillRect(x, yTop, 1, h);
  }

  // 4. Crisp 1px outlines & inner creases
  drawPixelLine(ctx, bx, bTopY, lx, lTopY, outlineColor);
  drawPixelLine(ctx, bx, bTopY, rx, rTopY, outlineColor);
  drawPixelLine(ctx, lx, lTopY, fx, fTopY, outlineColor);
  drawPixelLine(ctx, rx, rTopY, fx, fTopY, outlineColor);
  drawPixelLine(ctx, lx, lTopY, lx, ly - 1, outlineColor);
  drawPixelLine(ctx, rx, rTopY, rx, ry - 1, outlineColor);
  drawPixelLine(ctx, fx, fTopY, fx, fy - 1, outlineColor);
  drawPixelLine(ctx, lx, ly - 1, fx, fy - 1, outlineColor);
  drawPixelLine(ctx, rx, ry - 1, fx, fy - 1, outlineColor);
}

/** Helper: fills an arbitrary 4-vertex polygon/parallelogram using crisp scanlines */
export function fillQuad(
  ctx: CanvasRenderingContext2D,
  verts: { x: number; y: number }[],
  fillColor: string,
  outlineColor?: string
): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of verts) {
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  const startY = Math.floor(minY);
  const endY = Math.ceil(maxY);

  ctx.fillStyle = fillColor;
  for (let y = startY; y <= endY; y++) {
    const sy = y + 0.5;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < 4; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % 4];
      if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) {
        const ix = a.x + ((sy - a.y) / (b.y - a.y)) * (b.x - a.x);
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
      }
    }
    if (minX < maxX) {
      const x0 = Math.round(minX);
      const x1 = Math.round(maxX);
      if (x1 > x0) {
        ctx.fillRect(x0, y, x1 - x0, 1);
      }
    }
  }

  if (outlineColor) {
    for (let i = 0; i < 4; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % 4];
      drawPixelLine(ctx, a.x, a.y, b.x, b.y, outlineColor);
    }
  }
}

/** Helper: converts footprint (gxOffset, gyOffset, zOffset) relative to front vertex (fx, fy) */
export function isoPt(
  fx: number,
  fy: number,
  wx: number,
  wy: number,
  gx: number,
  gy: number,
  z = 0
): { x: number; y: number } {
  // (wx, wy) is at (fx, fy); (0, 0) is back corner
  const dx = gx - wx;
  const dy = gy - wy;
  return {
    x: Math.round(fx + (dx - dy) * 24),
    y: Math.round(fy + (dx + dy) * 12 - z),
  };
}

export function registerSprite(
  scene: Phaser.Scene,
  key: string,
  canvas: HTMLCanvasElement,
  ax: number,
  ay: number
): void {
  ISO_SPRITE_ANCHORS[key] = { ax, ay };
  ISO_CANVAS_CACHE.set(key, canvas);
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.addCanvas(key, canvas);
    if (tex) {
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
  }
}

export function createFootprintCanvas(
  wx: number,
  wy: number,
  height: number,
  maxZ = 0
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  fx: number;
  fy: number;
  ax: number;
  ay: number;
} {
  const w = Math.ceil((wx + wy) * 24) + 8;
  // Ensure top diamond + max vertical height + padding NEVER clips at y < 0
  const minSafeHeight = Math.ceil((wx + wy) * 12) + maxZ + 8;
  const h = Math.max(height, minSafeHeight);
  const { canvas, ctx } = createCanvas(w, h);
  const fx = 4 + Math.round(wx * 24);
  const fy = h - 3;
  const centerX = fx - (wx - wy) * 12;
  const centerY = fy - (wx + wy) * 6;
  return {
    canvas,
    ctx,
    fx,
    fy,
    ax: centerX / w,
    ay: centerY / h,
  };
}

// ============================================================================
// 1. FLOOR TILES (48x24 diamond, anchor 0.5, 0.5)
// ============================================================================

function genIsoTileStarter(variant: 'a' | 'b'): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(ISO_TILE_W, ISO_TILE_H);
  const base = variant === 'a' ? '#80513D' : '#774B38';
  const seam = '#543426';
  const darkSeam = '#333744';
  const hi = variant === 'a' ? '#94624B' : '#8C5C46';

  drawIsoDiamond(ctx, 24, 12, ISO_TILE_W, ISO_TILE_H, base, seam);

  // Diagonal plank lines parallel to top-right -> bottom-left axis (2:1)
  for (let offset = -12; offset <= 12; offset += 6) {
    for (let x = 2; x < 46; x++) {
      const y = Math.round(12 + (x - 24) * 0.5 + offset);
      if (y >= 1 && y < 23) {
        // Check inside diamond bounds
        const dy = Math.abs(y - 11.5);
        const maxDx = 24 * (1 - dy / 12);
        if (Math.abs(x - 23.5) < maxDx - 1) {
          px(ctx, x, y, seam);
          if (y + 1 < 23 && Math.abs(x - 23.5) < maxDx - 2) {
            px(ctx, x, y + 1, hi);
          }
        }
      }
    }
  }

  // Subtle cross-plank end joints & wood grain
  if (variant === 'a') {
    px(ctx, 17, 9, darkSeam);
    px(ctx, 18, 10, seam);
    px(ctx, 20, 11, seam);
    px(ctx, 28, 14, hi);
    px(ctx, 30, 15, hi);
    px(ctx, 25, 7, darkSeam);
  } else {
    px(ctx, 15, 13, hi);
    px(ctx, 17, 14, hi);
    px(ctx, 31, 9, seam);
    px(ctx, 32, 10, darkSeam);
    px(ctx, 21, 16, darkSeam);
  }

  return canvas;
}

function genIsoTileIndustrial(variant: 'a' | 'b'): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(ISO_TILE_W, ISO_TILE_H);
  const base = variant === 'a' ? '#2a3342' : '#252d3b';
  const border = '#1a202c';
  const bevel = '#3a4659';
  const rivet = '#52627a';

  drawIsoDiamond(ctx, 24, 12, ISO_TILE_W, ISO_TILE_H, base, border);
  // Inner bevel diamond
  drawIsoDiamond(ctx, 24, 12, 40, 20, base, bevel);

  // Corner rivets
  px(ctx, 24, 4, rivet);
  px(ctx, 24, 19, rivet);
  px(ctx, 7, 12, rivet);
  px(ctx, 40, 12, rivet);

  if (variant === 'b') {
    // Subtle cross-seam
    drawPixelLine(ctx, 15, 8, 32, 16, border);
    drawPixelLine(ctx, 15, 16, 32, 8, border);
  }

  return canvas;
}

function genIsoTileAnnex(variant: 'a' | 'b'): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(ISO_TILE_W, ISO_TILE_H);
  const base = variant === 'a' ? '#3a4659' : '#354052';
  const border = '#242c38';
  const bevel = '#4c5c75';

  drawIsoDiamond(ctx, 24, 12, ISO_TILE_W, ISO_TILE_H, base, border);
  drawIsoDiamond(ctx, 24, 12, 38, 19, base, bevel);
  if (variant === 'a') {
    px(ctx, 24, 12, bevel);
  }
  return canvas;
}

function genIsoTileDatacenter(variant: 'a' | 'b'): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(ISO_TILE_W, ISO_TILE_H);
  const base = variant === 'a' ? '#161f30' : '#131b29';
  const border = '#0b1019';
  const grid = '#23324d';
  const glow = '#06b6d4';

  drawIsoDiamond(ctx, 24, 12, ISO_TILE_W, ISO_TILE_H, base, border);
  drawIsoDiamond(ctx, 24, 12, 36, 18, base, grid);
  // Perforated server-floor dots
  for (const [dx, dy] of [[20, 11], [24, 10], [28, 11], [24, 13]]) {
    px(ctx, dx, dy, border);
  }
  if (variant === 'b') {
    px(ctx, 24, 12, glow);
  }
  return canvas;
}

// ============================================================================
// 2. RACKS
// ============================================================================

function genIsoRackBasic(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  // Top cap shelf reaches z = 37 -> maxZ = 40 guarantees zero top-corner clipping!
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 68, 40);

  // Base plinth (z = 0..4)
  drawIsoBox(ctx, fx, fy, 1, 1, 4, '#2d3545', '#212734', '#181d28', '#0d1017');

  // Back & side corner posts (z = 4..34) drawn behind shelves
  const postHeight = 30;
  const backPosts = [
    isoPt(fx, fy, 1, 1, 0.08, 0.08, 4),
    isoPt(fx, fy, 1, 1, 0.92, 0.08, 4),
    isoPt(fx, fy, 1, 1, 0.08, 0.92, 4),
  ];
  for (const c of backPosts) {
    rect(ctx, c.x - 1, c.y - postHeight, 2, postHeight, '#3a4559');
    rect(ctx, c.x, c.y - postHeight, 1, postHeight, '#1b212e');
  }

  // Middle wooden/steel shelf (z = 17..20)
  drawIsoBox(ctx, fx, fy - 17, 1, 1, 3, '#6e5640', '#54402f', '#3d2e22', '#17120e');

  // Top cap shelf (z = 34..37)
  drawIsoBox(ctx, fx, fy - 34, 1, 1, 3, '#785e46', '#5c4634', '#423224', '#17120e');

  // Front corner post (z = 4..34) framing the open bay
  const frontPost = isoPt(fx, fy, 1, 1, 0.92, 0.92, 4);
  rect(ctx, frontPost.x - 1, frontPost.y - postHeight, 2, postHeight, '#475569');
  rect(ctx, frontPost.x, frontPost.y - postHeight, 1, postHeight, '#1e293b');

  // Cable ties & LED strip accent on front post
  px(ctx, frontPost.x, frontPost.y - 8, '#00e5ff');
  px(ctx, frontPost.x, frontPost.y - 22, '#00e5ff');
  px(ctx, frontPost.x - 1, frontPost.y - 4, '#f59e0b');

  return { canvas, ax, ay };
}

function genIsoRackStandard(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  // Top fan canopy reaches z = 48 -> maxZ = 56
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(2, 1, 92, 56);

  // Base plinth (z = 0..4)
  drawIsoBox(ctx, fx, fy, 2, 1, 4, '#364152', '#262f3d', '#1c232e', '#0d1118');

  // Recessed dark interior bay walls (z = 4..40)
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, 2, 1, 0.08, 0.12, 40),
      isoPt(fx, fy, 2, 1, 1.92, 0.12, 40),
      isoPt(fx, fy, 2, 1, 1.92, 0.12, 4),
      isoPt(fx, fy, 2, 1, 0.08, 0.12, 4),
    ],
    '#0b101a',
    '#060910'
  );
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, 2, 1, 1.92, 0.12, 40),
      isoPt(fx, fy, 2, 1, 1.92, 0.92, 40),
      isoPt(fx, fy, 2, 1, 1.92, 0.92, 4),
      isoPt(fx, fy, 2, 1, 1.92, 0.12, 4),
    ],
    '#141b26',
    '#090d14'
  );

  // Back-left post
  const blPost = isoPt(fx, fy, 2, 1, 0.08, 0.12, 4);
  rect(ctx, blPost.x - 1, blPost.y - 36, 2, 36, '#334155');

  // Middle shelf (z = 20..22)
  drawIsoBox(ctx, fx, fy - 20, 2, 1, 2, '#364152', '#262f3d', '#1c232e', '#0d1118');

  // Top fan canopy (z = 40..44)
  drawIsoBox(ctx, fx, fy - 40, 2, 1, 4, '#364152', '#262f3d', '#1c232e', '#0d1118');
  drawIsoBox(ctx, fx - 6, fy - 44, 1, 1, 4, '#475569', '#334155', '#1e293b', '#0d1118');
  px(ctx, fx - 6, fy - 53, '#0f172a');
  px(ctx, fx - 4, fy - 54, '#38bdf8');
  px(ctx, fx - 8, fy - 52, '#38bdf8');

  // Front corner pillars & center bay divider (z = 4..40)
  for (const gx of [0.06, 1.0, 1.94]) {
    const p = isoPt(fx, fy, 2, 1, gx, 0.94, 4);
    rect(ctx, p.x - 1, p.y - 36, 2, 36, gx === 1.0 ? '#262f3d' : '#475569');
    rect(ctx, p.x, p.y - 36, 1, 36, '#1e293b');
  }

  // Perforated side vents on right face
  for (let v = 0; v < 5; v++) {
    const p = isoPt(fx, fy, 2, 1, 1.94, 0.3 + v * 0.12, 10 + v * 5);
    rect(ctx, p.x, p.y, 3, 2, '#0f172a');
  }

  return { canvas, ax, ay };
}

function genIsoRackIndustrial(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  // 2x2 footprint + top exhaust reaches z = 50 -> maxZ = 54
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(2, 2, 108, 54);

  // Heavy-duty 2x2 base plinth (z = 0..5)
  drawIsoBox(ctx, fx, fy, 2, 2, 5, '#334155', '#242e3d', '#19202b', '#0a0e14');

  // Recessed dark interior walls (z = 5..46)
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, 2, 2, 0.08, 0.16, 46),
      isoPt(fx, fy, 2, 2, 1.92, 0.16, 46),
      isoPt(fx, fy, 2, 2, 1.92, 0.16, 5),
      isoPt(fx, fy, 2, 2, 0.08, 0.16, 5),
    ],
    '#090e17',
    '#05070c'
  );
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, 2, 2, 1.92, 0.16, 46),
      isoPt(fx, fy, 2, 2, 1.92, 1.92, 46),
      isoPt(fx, fy, 2, 2, 1.92, 1.92, 5),
      isoPt(fx, fy, 2, 2, 1.92, 0.16, 5),
    ],
    '#111827',
    '#070a10'
  );

  // Back-left structural post
  const bl = isoPt(fx, fy, 2, 2, 0.08, 0.16, 5);
  rect(ctx, bl.x - 1, bl.y - 41, 2, 41, '#334155');

  // Shelf tier 2 (z = 19..21) and tier 3 (z = 33..35)
  drawIsoBox(ctx, fx, fy - 19, 2, 2, 2, '#334155', '#242e3d', '#19202b', '#0a0e14');
  drawIsoBox(ctx, fx, fy - 33, 2, 2, 2, '#334155', '#242e3d', '#19202b', '#0a0e14');

  // Top status bar & exhaust unit (z = 46..50)
  drawIsoBox(ctx, fx, fy - 46, 2, 2, 4, '#475569', '#334155', '#1e293b', '#0a0e14');
  const s1 = isoPt(fx, fy, 2, 2, 0.3, 2, 48);
  const s2 = isoPt(fx, fy, 2, 2, 1.7, 2, 48);
  drawPixelLine(ctx, s1.x, s1.y, s2.x, s2.y, '#00e5ff');

  // Rugged front & center posts (z = 5..46)
  for (const gx of [0.06, 1.0, 1.94]) {
    const p = isoPt(fx, fy, 2, 2, gx, 1.94, 5);
    rect(ctx, p.x - 1, p.y - 41, 2, 41, gx === 1.0 ? '#242e3d' : '#475569');
    rect(ctx, p.x, p.y - 41, 1, 41, '#1e293b');
  }

  // Right face cooling grille
  for (let row = 0; row < 5; row++) {
    const a = isoPt(fx, fy, 2, 2, 1.95, 0.35, 9 + row * 7);
    const b = isoPt(fx, fy, 2, 2, 1.95, 1.75, 9 + row * 7);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#0a0e14');
  }

  return { canvas, ax, ay };
}

// ============================================================================
// 3. COOLING UNITS
// ============================================================================

function genIsoCoolVent(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 44);

  // Boxy floor ventilation blower
  drawIsoBox(ctx, fx, fy, 1, 1, 18, '#64748b', '#475569', '#334155', '#0f172a');

  // Angled exhaust grille on top
  for (let i = 0; i < 4; i++) {
    const a = isoPt(fx, fy, 1, 1, 0.25 + i * 0.16, 0.25, 18);
    const b = isoPt(fx, fy, 1, 1, 0.25 + i * 0.16, 0.75, 18);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#1e293b');
  }

  // Front intake louver & cyan power dot
  const f1 = isoPt(fx, fy, 1, 1, 0.2, 1, 6);
  const f2 = isoPt(fx, fy, 1, 1, 0.8, 1, 6);
  drawPixelLine(ctx, f1.x, f1.y, f2.x, f2.y, '#0f172a');
  drawPixelLine(ctx, f1.x, f1.y - 4, f2.x, f2.y - 4, '#0f172a');
  px(ctx, fx - 4, fy - 14, '#00e5ff');

  return { canvas, ax, ay };
}

function genIsoCoolFan(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 54);

  // Pedestal base
  drawIsoBox(ctx, fx, fy, 1, 1, 4, '#334155', '#1e293b', '#0f172a', '#090d16');

  // Chrome/steel stand pole
  const baseC = isoPt(fx, fy, 1, 1, 0.5, 0.5, 4);
  rect(ctx, baseC.x - 1, baseC.y - 14, 3, 14, '#64748b');
  rect(ctx, baseC.x, baseC.y - 14, 1, 14, '#94a3b8');

  // Tilted 2:1 isometric cylinder fan housing
  const fanCx = baseC.x;
  const fanCy = baseC.y - 22;
  const r = 9;

  // 1. Rear cylinder depth shell (offset +2, -1 along iso depth axis)
  for (let v = -r; v <= r; v++) {
    for (let u = -r; u <= r; u++) {
      const d2 = u * u + v * v;
      if (d2 <= (r + 1) * (r + 1)) {
        const x = Math.round(fanCx + u * 0.89) + 2;
        const y = Math.round(fanCy + u * 0.445 - v) - 1;
        px(ctx, x, y, d2 > (r - 1) * (r - 1) ? '#0f172a' : '#334155');
      }
    }
  }

  // 2. Front isometric ring & dark recessed interior
  for (let v = -r; v <= r; v++) {
    for (let u = -r; u <= r; u++) {
      const d2 = u * u + v * v;
      const x = Math.round(fanCx + u * 0.89);
      const y = Math.round(fanCy + u * 0.445 - v);
      if (d2 <= r * r && d2 > (r - 1.5) * (r - 1.5)) {
        px(ctx, x, y, '#0f172a');
      } else if (d2 <= (r - 1.5) * (r - 1.5) && d2 >= (r - 3) * (r - 3)) {
        px(ctx, x, y, '#94a3b8');
      } else if (d2 < (r - 3) * (r - 3)) {
        px(ctx, x, y, '#1e293b');
      }
    }
  }

  // 3. Cyan fan blades projected onto the tilted isometric plane
  const blade1A = { x: fanCx - 5 * 0.89, y: fanCy - 5 * 0.445 + 3 };
  const blade1B = { x: fanCx + 5 * 0.89, y: fanCy + 5 * 0.445 - 3 };
  const blade2A = { x: fanCx - 3 * 0.89, y: fanCy - 3 * 0.445 - 5 };
  const blade2B = { x: fanCx + 3 * 0.89, y: fanCy + 3 * 0.445 + 5 };
  drawPixelLine(ctx, blade1A.x, blade1A.y, blade1B.x, blade1B.y, '#38bdf8');
  drawPixelLine(ctx, blade2A.x, blade2A.y, blade2B.x, blade2B.y, '#22d3ee');
  rect(ctx, fanCx - 1, fanCy - 1, 3, 3, '#e2e8f0');

  return { canvas, ax, ay };
}

function genIsoCoolAc(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(2, 1, 74, 32);

  // Sleek white/slate AC unit
  drawIsoBox(ctx, fx, fy, 2, 1, 28, '#e2e8f0', '#cbd5e1', '#94a3b8', '#334155');

  // Top dark exhaust vent
  const v1 = isoPt(fx, fy, 2, 1, 0.3, 0.25, 28);
  const v2 = isoPt(fx, fy, 2, 1, 1.7, 0.25, 28);
  drawPixelLine(ctx, v1.x, v1.y, v2.x, v2.y, '#1e293b');
  drawPixelLine(ctx, v1.x, v1.y + 2, v2.x, v2.y + 2, '#1e293b');

  // Front louvers
  for (let i = 0; i < 3; i++) {
    const a = isoPt(fx, fy, 2, 1, 0.25, 1, 14 + i * 3);
    const b = isoPt(fx, fy, 2, 1, 1.4, 1, 14 + i * 3);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#475569');
  }

  // Digital temperature display
  const disp = isoPt(fx, fy, 2, 1, 1.65, 1, 21);
  rect(ctx, disp.x - 3, disp.y - 2, 6, 4, '#0f172a');
  px(ctx, disp.x - 1, disp.y, '#00e5ff');
  px(ctx, disp.x + 1, disp.y, '#00e5ff');

  return { canvas, ax, ay };
}

function genIsoCoolAdvanced(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(2, 2, 94, 40);

  // Industrial liquid-chiller cabinet
  drawIsoBox(ctx, fx, fy, 2, 2, 36, '#475569', '#334155', '#1e293b', '#0f172a');

  // Twin top exhaust fan rings
  for (const gx of [0.6, 1.4]) {
    const fc = isoPt(fx, fy, 2, 2, gx, 1.0, 36);
    drawIsoDiamond(ctx, fc.x, fc.y, 16, 8, '#0f172a', '#64748b');
    px(ctx, fc.x, fc.y, '#38bdf8');
  }

  // Copper & cyan coolant pipes on left face
  const pA = isoPt(fx, fy, 2, 2, 0.35, 2, 6);
  const pB = isoPt(fx, fy, 2, 2, 0.35, 2, 28);
  drawPixelLine(ctx, pA.x, pA.y, pB.x, pB.y, '#d97706');
  drawPixelLine(ctx, pA.x + 1, pA.y, pB.x + 1, pB.y, '#f59e0b');

  const cA = isoPt(fx, fy, 2, 2, 0.65, 2, 6);
  const cB = isoPt(fx, fy, 2, 2, 0.65, 2, 28);
  drawPixelLine(ctx, cA.x, cA.y, cB.x, cB.y, '#0284c7');
  drawPixelLine(ctx, cA.x + 1, cA.y, cB.x + 1, cB.y, '#00e5ff');

  // Coolant reservoir window on right half of front face
  const res = isoPt(fx, fy, 2, 2, 1.4, 2, 16);
  rect(ctx, res.x - 4, res.y - 6, 8, 12, '#0f172a');
  rect(ctx, res.x - 3, res.y - 3, 6, 8, '#06b6d4');

  return { canvas, ax, ay };
}

// ============================================================================
// 4. DECORATIONS
// ============================================================================

function genIsoDecoDesk(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(2, 1, 72, 34);

  // Desk legs
  for (const [gx, gy] of [
    [0.15, 0.15],
    [1.85, 0.15],
    [0.15, 0.85],
    [1.85, 0.85],
  ]) {
    const p = isoPt(fx, fy, 2, 1, gx, gy, 0);
    rect(ctx, p.x - 1, p.y - 16, 2, 16, '#3f2e21');
  }

  // Warm wooden tabletop
  drawIsoBox(ctx, fx, fy - 14, 2, 1, 4, '#8b6542', '#6e4e32', '#523924', '#261a10');

  // Dual monitors tilted along the 2:1 isometric desk axis (gx axis)
  const monitors = [
    { gx: 0.65, screenCol: '#0ea5e9', hiCol: '#e0f2fe' },
    { gx: 1.35, screenCol: '#10b981', hiCol: '#d1fae5' },
  ];
  for (const mon of monitors) {
    const stand = isoPt(fx, fy, 2, 1, mon.gx, 0.32, 18);
    rect(ctx, stand.x - 1, stand.y - 3, 2, 3, '#475569');

    // Monitor bezel parallelogram along gx axis
    fillQuad(
      ctx,
      [
        isoPt(fx, fy, 2, 1, mon.gx - 0.25, 0.28, 29),
        isoPt(fx, fy, 2, 1, mon.gx + 0.25, 0.28, 29),
        isoPt(fx, fy, 2, 1, mon.gx + 0.25, 0.28, 20),
        isoPt(fx, fy, 2, 1, mon.gx - 0.25, 0.28, 20),
      ],
      '#1e293b',
      '#0f172a'
    );

    // Inner glowing screen parallelogram
    fillQuad(
      ctx,
      [
        isoPt(fx, fy, 2, 1, mon.gx - 0.21, 0.29, 28),
        isoPt(fx, fy, 2, 1, mon.gx + 0.21, 0.29, 28),
        isoPt(fx, fy, 2, 1, mon.gx + 0.21, 0.29, 21),
        isoPt(fx, fy, 2, 1, mon.gx - 0.21, 0.29, 21),
      ],
      mon.screenCol
    );

    // Crisp UI chart/code lines along 2:1 slope
    const c1 = isoPt(fx, fy, 2, 1, mon.gx - 0.14, 0.29, 26);
    const c2 = isoPt(fx, fy, 2, 1, mon.gx + 0.12, 0.29, 26);
    drawPixelLine(ctx, c1.x, c1.y, c2.x, c2.y, mon.hiCol);
    const c3 = isoPt(fx, fy, 2, 1, mon.gx - 0.14, 0.29, 23);
    const c4 = isoPt(fx, fy, 2, 1, mon.gx + 0.04, 0.29, 23);
    drawPixelLine(ctx, c3.x, c3.y, c4.x, c4.y, mon.hiCol);
  }

  // Keyboard, mouse & coffee mug
  const kb = isoPt(fx, fy, 2, 1, 0.95, 0.65, 18);
  drawIsoDiamond(ctx, kb.x, kb.y, 12, 6, '#334155', '#0f172a');
  const mouse = isoPt(fx, fy, 2, 1, 1.45, 0.7, 18);
  rect(ctx, mouse.x - 1, mouse.y - 1, 3, 2, '#94a3b8');
  const mug = isoPt(fx, fy, 2, 1, 1.72, 0.65, 18);
  rect(ctx, mug.x - 1, mug.y - 3, 3, 3, '#f8fafc');
  px(ctx, mug.x, mug.y - 3, '#78350f');

  return { canvas, ax, ay };
}

function genIsoDecoChair(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 58, 34);

  // Base 4-star caster legs
  const c = isoPt(fx, fy, 1, 1, 0.5, 0.5, 0);
  drawPixelLine(ctx, c.x - 6, c.y, c.x + 6, c.y, '#0f172a');
  drawPixelLine(ctx, c.x, c.y - 3, c.x, c.y + 3, '#0f172a');
  drawIsoDiamond(ctx, c.x, c.y, 12, 6, '#1e293b', '#0f172a');
  rect(ctx, c.x - 1, c.y - 8, 2, 8, '#64748b');

  // Isometric seat cushion centered cleanly over base
  const seatPos = isoPt(fx, fy, 1, 1, 0.8, 0.8, 7);
  drawIsoBox(ctx, seatPos.x, seatPos.y, 0.55, 0.55, 3, '#3b4a62', '#263244', '#161e2b', '#090d16');

  // Armrests
  const armL = isoPt(fx, fy, 1, 1, 0.28, 0.72, 10);
  const armR = isoPt(fx, fy, 1, 1, 0.72, 0.28, 10);
  rect(ctx, armL.x - 1, armL.y - 4, 2, 5, '#1e293b');
  rect(ctx, armR.x - 1, armR.y - 4, 2, 5, '#1e293b');

  // Isometric ergonomic backrest tilted along back-left edge
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, 1, 1, 0.28, 0.26, 26),
      isoPt(fx, fy, 1, 1, 0.72, 0.26, 26),
      isoPt(fx, fy, 1, 1, 0.72, 0.26, 10),
      isoPt(fx, fy, 1, 1, 0.28, 0.26, 10),
    ],
    '#273447',
    '#090d16',
  );
  // Cyan lumbar/headrest trim
  const trimA = isoPt(fx, fy, 1, 1, 0.36, 0.28, 23);
  const trimB = isoPt(fx, fy, 1, 1, 0.64, 0.28, 23);
  drawPixelLine(ctx, trimA.x, trimA.y, trimB.x, trimB.y, '#00e5ff');

  return { canvas, ax, ay };
}

function genIsoDecoFridge(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 54);

  // Retro rounded-look mini-fridge
  drawIsoBox(ctx, fx, fy, 1, 1, 28, '#e2e8f0', '#cbd5e1', '#94a3b8', '#334155');

  // Door seam & metallic handle on left face
  const hTop = isoPt(fx, fy, 1, 1, 0.75, 1, 22);
  const hBot = isoPt(fx, fy, 1, 1, 0.75, 1, 14);
  drawPixelLine(ctx, hTop.x, hTop.y, hBot.x, hBot.y, '#475569');

  // Freezer door line
  const f1 = isoPt(fx, fy, 1, 1, 0.05, 1, 20);
  const f2 = isoPt(fx, fy, 1, 1, 0.95, 1, 20);
  drawPixelLine(ctx, f1.x, f1.y, f2.x, f2.y, '#64748b');

  // Colorful sticker
  const st = isoPt(fx, fy, 1, 1, 0.35, 1, 14);
  rect(ctx, st.x - 2, st.y - 2, 4, 3, '#f59e0b');
  px(ctx, st.x, st.y - 1, '#ef4444');

  return { canvas, ax, ay };
}

function genIsoDecoBoxes(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 46);

  // Bottom large crate
  drawIsoBox(ctx, fx, fy, 1, 1, 14, '#c2925e', '#a37544', '#7d5730', '#3d2814');

  // Packing tape strip across top
  const t1 = isoPt(fx, fy, 1, 1, 0.2, 0.5, 14);
  const t2 = isoPt(fx, fy, 1, 1, 0.8, 0.5, 14);
  drawPixelLine(ctx, t1.x, t1.y, t2.x, t2.y, '#e2c799');

  // Smaller top box offset slightly
  const topBox = isoPt(fx, fy, 1, 1, 0.75, 0.75, 14);
  drawIsoBox(ctx, topBox.x, topBox.y, 0.5, 0.5, 10, '#d4a373', '#b08254', '#8a623c', '#3d2814');

  return { canvas, ax, ay };
}

function genIsoDecoLamp(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 74, 48);

  // Weighted base
  const base = isoPt(fx, fy, 1, 1, 0.5, 0.5, 0);
  drawIsoDiamond(ctx, base.x, base.y, 14, 7, '#1e293b', '#0f172a');

  // Sleek tall pole with glowing neon RGB diffuser strip
  rect(ctx, base.x - 1, base.y - 44, 3, 44, '#1e293b');
  rect(ctx, base.x, base.y - 42, 1, 14, '#00e5ff');
  rect(ctx, base.x, base.y - 28, 1, 14, '#a855f7');
  rect(ctx, base.x, base.y - 14, 1, 12, '#ec4899');

  return { canvas, ax, ay };
}

function genIsoDecoPlant(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 50);

  // Terracotta pot
  const potPos = isoPt(fx, fy, 1, 1, 0.75, 0.75, 0);
  drawIsoBox(ctx, potPos.x, potPos.y, 0.5, 0.5, 12, '#c25e3e', '#a84b2e', '#82361f', '#3d170c');

  // Lush pixel-art monstera / fern leaves
  const c = isoPt(fx, fy, 1, 1, 0.5, 0.5, 12);
  const leaves = [
    { dx: -6, dy: -8, w: 6, h: 4, col: '#16a34a' },
    { dx: 2, dy: -9, w: 6, h: 4, col: '#22c55e' },
    { dx: -4, dy: -14, w: 7, h: 5, col: '#22c55e' },
    { dx: 1, dy: -13, w: 6, h: 4, col: '#4ade80' },
    { dx: -8, dy: -4, w: 5, h: 3, col: '#15803d' },
    { dx: 4, dy: -4, w: 5, h: 3, col: '#16a34a' },
  ];
  for (const lf of leaves) {
    rect(ctx, c.x + lf.dx, c.y + lf.dy, lf.w, lf.h, lf.col);
    px(ctx, c.x + lf.dx + 1, c.y + lf.dy + 1, '#86efac');
  }

  return { canvas, ax, ay };
}

function genIsoDecoPoster(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(1, 1, 32);

  // Pixel-art woven floor rug/mat with crypto emblem
  const c = isoPt(fx, fy, 1, 1, 0.5, 0.5, 0);
  drawIsoDiamond(ctx, c.x, c.y, 40, 20, '#312e81', '#1e1b4b');
  drawIsoDiamond(ctx, c.x, c.y, 32, 16, '#4338ca', '#fbbf24');
  // Central pixel crypto diamond emblem
  drawIsoDiamond(ctx, c.x, c.y, 12, 6, '#f59e0b', '#fef08a');

  return { canvas, ax, ay };
}

// ============================================================================
// 5. ISOMETRIC MINING MACHINES (26x22, anchor 0.5, 0.85)
// ============================================================================

function createMachineCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  fx: number;
  fy: number;
  ax: number;
  ay: number;
} {
  const { canvas, ctx } = createCanvas(26, 22);
  return { canvas, ctx, fx: 13, fy: 19, ax: 0.5, ay: 0.85 };
}

function genIsoMachineMiniHash(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Compact beige/slate beginner ASIC
  drawIsoBox(ctx, fx, fy, wx, wy, 9, '#94a3b8', '#64748b', '#475569', '#0f172a');

  // Recessed circular fan grille on left face
  const fan = isoPt(fx, fy, wx, wy, wx * 0.48, wy, 4.5);
  rect(ctx, fan.x - 2, fan.y - 2, 5, 5, '#1e293b');
  px(ctx, fan.x - 2, fan.y - 2, '#475569');
  px(ctx, fan.x + 2, fan.y - 2, '#475569');
  px(ctx, fan.x - 2, fan.y + 2, '#475569');
  px(ctx, fan.x + 2, fan.y + 2, '#475569');
  px(ctx, fan.x, fan.y, '#cbd5e1');

  // Green status LED
  const led = isoPt(fx, fy, wx, wy, wx * 0.84, wy, 6);
  px(ctx, led.x, led.y, '#22c55e');
  px(ctx, led.x, led.y - 1, '#4ade80');

  return { canvas, ax, ay };
}

function genIsoMachineByteMiner(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Sleek dark-steel dual-fan miner
  drawIsoBox(ctx, fx, fy, wx, wy, 9, '#334155', '#1e293b', '#0f172a', '#090d16');

  // Silver heatsink ridges on top
  for (let i = 0; i < 3; i++) {
    const a = isoPt(fx, fy, wx, wy, 0.08 + i * 0.13, 0.06, 9);
    const b = isoPt(fx, fy, wx, wy, 0.08 + i * 0.13, wy - 0.06, 9);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#94a3b8');
  }

  // Twin cyan-rimmed intake fans on left face
  for (const gx of [wx * 0.3, wx * 0.72]) {
    const f = isoPt(fx, fy, wx, wy, gx, wy, 4.5);
    rect(ctx, f.x - 2, f.y - 2, 4, 4, '#22d3ee');
    rect(ctx, f.x - 1, f.y - 1, 2, 2, '#0f172a');
  }

  return { canvas, ax, ay };
}

function genIsoMachineHashPro(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Gunmetal & amber 4-blade server rig
  drawIsoBox(ctx, fx, fy, wx, wy, 9, '#475569', '#334155', '#1e293b', '#0f172a');

  // Copper/amber heatpipes on top
  for (const gy of [0.1, 0.22]) {
    const a = isoPt(fx, fy, wx, wy, 0.07, gy, 9);
    const b = isoPt(fx, fy, wx, wy, wx - 0.07, gy, 9);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#f59e0b');
  }

  // 4-blade dividers & amber/gold status bar on left face
  for (let i = 1; i <= 3; i++) {
    const t = isoPt(fx, fy, wx, wy, (wx * i) / 4, wy, 8);
    const b = isoPt(fx, fy, wx, wy, (wx * i) / 4, wy, 2);
    drawPixelLine(ctx, t.x, t.y, b.x, b.y, '#0f172a');
  }
  const barA = isoPt(fx, fy, wx, wy, 0.06, wy, 7);
  const barB = isoPt(fx, fy, wx, wy, wx - 0.06, wy, 7);
  drawPixelLine(ctx, barA.x, barA.y, barB.x, barB.y, '#fbbf24');

  return { canvas, ax, ay };
}

function genIsoMachineTitan(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Heavy red/charcoal industrial miner
  drawIsoBox(ctx, fx, fy, wx, wy, 10, '#3f3f46', '#27272a', '#18181b', '#09090b');

  // High-density fin array on top
  for (let i = 0; i < 4; i++) {
    const a = isoPt(fx, fy, wx, wy, 0.06 + i * 0.1, 0.06, 10);
    const b = isoPt(fx, fy, wx, wy, 0.06 + i * 0.1, wy - 0.06, 10);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#71717a');
  }

  // Crimson accent trim along front-top edge
  const t1 = isoPt(fx, fy, wx, wy, 0.04, wy, 9);
  const t2 = isoPt(fx, fy, wx, wy, wx - 0.04, wy, 9);
  drawPixelLine(ctx, t1.x, t1.y, t2.x, t2.y, '#ef4444');

  // Dual heavy exhaust vents (left & right faces)
  const vL = isoPt(fx, fy, wx, wy, wx * 0.5, wy, 4.5);
  rect(ctx, vL.x - 3, vL.y - 2, 6, 4, '#09090b');
  px(ctx, vL.x - 1, vL.y, '#dc2626');
  px(ctx, vL.x + 1, vL.y, '#dc2626');

  const vR = isoPt(fx, fy, wx, wy, wx, wy * 0.5, 5);
  rect(ctx, vR.x - 2, vR.y - 2, 4, 4, '#09090b');

  return { canvas, ax, ay };
}

function genIsoMachineQuantum(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Futuristic obsidian/violet quantum core unit
  drawIsoBox(ctx, fx, fy, wx, wy, 10, '#312e81', '#1e1b4b', '#0f172a', '#090d16');

  // Glowing cyan/purple core crystal strip on top
  const c1 = isoPt(fx, fy, wx, wy, 0.08, wy * 0.5, 10);
  const c2 = isoPt(fx, fy, wx, wy, wx - 0.08, wy * 0.5, 10);
  drawPixelLine(ctx, c1.x, c1.y, c2.x, c2.y, '#00e5ff');
  const mid = isoPt(fx, fy, wx, wy, wx * 0.5, wy * 0.5, 10);
  px(ctx, mid.x, mid.y, '#e879f9');

  // Neon side vents on left & right faces
  for (const z of [4, 7]) {
    const l1 = isoPt(fx, fy, wx, wy, 0.08, wy, z);
    const l2 = isoPt(fx, fy, wx, wy, wx - 0.08, wy, z);
    drawPixelLine(ctx, l1.x, l1.y, l2.x, l2.y, z === 7 ? '#22d3ee' : '#a855f7');
  }
  const rV = isoPt(fx, fy, wx, wy, wx, wy * 0.5, 5);
  rect(ctx, rV.x - 1, rV.y - 2, 2, 4, '#c084fc');

  return { canvas, ax, ay };
}

function genIsoMachineQuantumZero(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Pearl-white & emerald zero-power superconducting rig
  drawIsoBox(ctx, fx, fy, wx, wy, 10, '#f1f5f9', '#cbd5e1', '#94a3b8', '#065f46');

  // Glowing emerald superconducting core on top
  const c1 = isoPt(fx, fy, wx, wy, 0.08, wy * 0.5, 10);
  const c2 = isoPt(fx, fy, wx, wy, wx - 0.08, wy * 0.5, 10);
  drawPixelLine(ctx, c1.x, c1.y, c2.x, c2.y, '#10b981');
  const mid = isoPt(fx, fy, wx, wy, wx * 0.5, wy * 0.5, 10);
  px(ctx, mid.x, mid.y, '#ecfeff');

  // Emerald/cyan energy vents
  for (const z of [4, 7]) {
    const l1 = isoPt(fx, fy, wx, wy, 0.08, wy, z);
    const l2 = isoPt(fx, fy, wx, wy, wx - 0.08, wy, z);
    drawPixelLine(ctx, l1.x, l1.y, l2.x, l2.y, z === 7 ? '#34d399' : '#22d3ee');
  }
  const rV = isoPt(fx, fy, wx, wy, wx, wy * 0.5, 5);
  rect(ctx, rV.x - 1, rV.y - 2, 2, 4, '#34d399');

  return { canvas, ax, ay };
}

function genIsoMachineLumaBox(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.44;
  const wy = 0.34;

  // Brushed-silver & emerald RandomX CPU node
  drawIsoBox(ctx, fx, fy, wx, wy, 9, '#cbd5e1', '#94a3b8', '#64748b', '#0f172a');

  // Top cooling vents
  for (let i = 0; i < 3; i++) {
    const a = isoPt(fx, fy, wx, wy, 0.08 + i * 0.12, 0.08, 9);
    const b = isoPt(fx, fy, wx, wy, 0.08 + i * 0.12, wy - 0.08, 9);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#334155');
  }

  // Emerald RandomX core window on left face
  const core = isoPt(fx, fy, wx, wy, wx * 0.5, wy, 4.5);
  rect(ctx, core.x - 3, core.y - 2, 6, 4, '#064e3b');
  rect(ctx, core.x - 1, core.y - 1, 2, 2, '#10b981');
  px(ctx, core.x, core.y, '#6ee7b7');

  return { canvas, ax, ay };
}

function genIsoMachinePixelForge(): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createMachineCanvas();
  const wx = 0.46;
  const wy = 0.36;

  // Open-frame 4-GPU Scrypt rig
  drawIsoBox(ctx, fx, fy, wx, wy, 9, '#1e293b', '#0f172a', '#090d16', '#020617');

  // 4 GPU blades along top
  for (let i = 0; i < 4; i++) {
    const a = isoPt(fx, fy, wx, wy, 0.06 + i * 0.1, 0.05, 9);
    const b = isoPt(fx, fy, wx, wy, 0.06 + i * 0.1, wy - 0.05, 9);
    drawPixelLine(ctx, a.x, a.y, b.x, b.y, '#38bdf8');
  }

  // Cyan/blue GPU fans on left face
  for (const gx of [wx * 0.28, wx * 0.55, wx * 0.8]) {
    const f = isoPt(fx, fy, wx, wy, gx, wy, 4.5);
    rect(ctx, f.x - 1, f.y - 1, 3, 3, '#0ea5e9');
    px(ctx, f.x, f.y, '#e0f2fe');
  }

  return { canvas, ax, ay };
}

// ============================================================================
// 6. CONTACT SHADOWS
// ============================================================================

function genIsoShadow(wx: number, wy: number): {
  canvas: HTMLCanvasElement;
  ax: number;
  ay: number;
} {
  const w = (wx + wy) * 24 + 8;
  const h = (wx + wy) * 12 + 8;
  const { canvas, ctx } = createCanvas(w, h);
  const fx = 4 + wx * 24;
  const fy = h - 4;
  const centerX = fx - (wx - wy) * 12;
  const centerY = fy - (wx + wy) * 6;

  // Outer 1px softer edge
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, wx, wy, -0.04, -0.04, 0),
      isoPt(fx, fy, wx, wy, wx + 0.04, -0.04, 0),
      isoPt(fx, fy, wx, wy, wx + 0.04, wy + 0.04, 0),
      isoPt(fx, fy, wx, wy, -0.04, wy + 0.04, 0),
    ],
    'rgba(5, 8, 15, 0.18)'
  );

  // Inner contact shadow core
  fillQuad(
    ctx,
    [
      isoPt(fx, fy, wx, wy, 0.03, 0.03, 0),
      isoPt(fx, fy, wx, wy, wx - 0.03, 0.03, 0),
      isoPt(fx, fy, wx, wy, wx - 0.03, wy - 0.03, 0),
      isoPt(fx, fy, wx, wy, 0.03, wy - 0.03, 0),
    ],
    'rgba(5, 8, 15, 0.38)'
  );

  return {
    canvas,
    ax: centerX / w,
    ay: centerY / h,
  };
}

// ============================================================================
// PUBLIC REGISTRATION
// ============================================================================

export function registerIsometricTextures(scene: Phaser.Scene): void {
  // 1. Floor tiles (anchor 0.5, 0.5)
  registerSprite(scene, 'iso_tile_starter_a', genIsoTileStarter('a'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_starter_b', genIsoTileStarter('b'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_annex_a', genIsoTileAnnex('a'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_annex_b', genIsoTileAnnex('b'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_industrial_a', genIsoTileIndustrial('a'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_industrial_b', genIsoTileIndustrial('b'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_datacenter_a', genIsoTileDatacenter('a'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_datacenter_b', genIsoTileDatacenter('b'), 0.5, 0.5);

  // 2. Racks
  const rackBasic = genIsoRackBasic();
  registerSprite(scene, 'iso_rack_basic', rackBasic.canvas, rackBasic.ax, rackBasic.ay);
  const rackStd = genIsoRackStandard();
  registerSprite(scene, 'iso_rack_standard', rackStd.canvas, rackStd.ax, rackStd.ay);
  const rackInd = genIsoRackIndustrial();
  registerSprite(scene, 'iso_rack_industrial', rackInd.canvas, rackInd.ax, rackInd.ay);

  // 3. Cooling units
  const coolVent = genIsoCoolVent();
  registerSprite(scene, 'iso_cool_vent', coolVent.canvas, coolVent.ax, coolVent.ay);
  const coolFan = genIsoCoolFan();
  registerSprite(scene, 'iso_cool_fan', coolFan.canvas, coolFan.ax, coolFan.ay);
  const coolAc = genIsoCoolAc();
  registerSprite(scene, 'iso_cool_ac', coolAc.canvas, coolAc.ax, coolAc.ay);
  const coolAdv = genIsoCoolAdvanced();
  registerSprite(scene, 'iso_cool_advanced', coolAdv.canvas, coolAdv.ax, coolAdv.ay);

  // 4. Decorations
  const decoDesk = genIsoDecoDesk();
  registerSprite(scene, 'iso_deco_desk', decoDesk.canvas, decoDesk.ax, decoDesk.ay);
  const decoChair = genIsoDecoChair();
  registerSprite(scene, 'iso_deco_chair', decoChair.canvas, decoChair.ax, decoChair.ay);
  const decoFridge = genIsoDecoFridge();
  registerSprite(scene, 'iso_deco_fridge', decoFridge.canvas, decoFridge.ax, decoFridge.ay);
  const decoBoxes = genIsoDecoBoxes();
  registerSprite(scene, 'iso_deco_boxes', decoBoxes.canvas, decoBoxes.ax, decoBoxes.ay);
  const decoLamp = genIsoDecoLamp();
  registerSprite(scene, 'iso_deco_lamp', decoLamp.canvas, decoLamp.ax, decoLamp.ay);
  const decoPlant = genIsoDecoPlant();
  registerSprite(scene, 'iso_deco_plant', decoPlant.canvas, decoPlant.ax, decoPlant.ay);
  const decoPoster = genIsoDecoPoster();
  registerSprite(scene, 'iso_deco_poster', decoPoster.canvas, decoPoster.ax, decoPoster.ay);

  // 5. Isometric Mining Machines
  const mMini = genIsoMachineMiniHash();
  registerSprite(scene, 'iso_machine_minihash', mMini.canvas, mMini.ax, mMini.ay);
  const mLuma = genIsoMachineLumaBox();
  registerSprite(scene, 'iso_machine_lumabox', mLuma.canvas, mLuma.ax, mLuma.ay);
  const mByte = genIsoMachineByteMiner();
  registerSprite(scene, 'iso_machine_byteminer', mByte.canvas, mByte.ax, mByte.ay);
  const mForge = genIsoMachinePixelForge();
  registerSprite(scene, 'iso_machine_pixelforge', mForge.canvas, mForge.ax, mForge.ay);
  const mPro = genIsoMachineHashPro();
  registerSprite(scene, 'iso_machine_hashpro', mPro.canvas, mPro.ax, mPro.ay);
  const mTitan = genIsoMachineTitan();
  registerSprite(scene, 'iso_machine_titan', mTitan.canvas, mTitan.ax, mTitan.ay);
  const mQuantum = genIsoMachineQuantum();
  registerSprite(scene, 'iso_machine_quantum', mQuantum.canvas, mQuantum.ax, mQuantum.ay);
  const mZero = genIsoMachineQuantumZero();
  registerSprite(scene, 'iso_machine_quantum_zero', mZero.canvas, mZero.ax, mZero.ay);

  // 6. Contact Shadows
  const sh1x1 = genIsoShadow(1, 1);
  registerSprite(scene, 'iso_shadow_1x1', sh1x1.canvas, sh1x1.ax, sh1x1.ay);
  const sh2x1 = genIsoShadow(2, 1);
  registerSprite(scene, 'iso_shadow_2x1', sh2x1.canvas, sh2x1.ax, sh2x1.ay);
  const sh2x2 = genIsoShadow(2, 2);
  registerSprite(scene, 'iso_shadow_2x2', sh2x2.canvas, sh2x2.ax, sh2x2.ay);

  // 7. Expansion isometric textures (styles, yard, power, workstations, wall items, vehicles)
  registerExpansionIsoSprites(scene);
}
