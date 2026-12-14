import Phaser from 'phaser';
import { FLOOR_STYLES } from '../data/styles';
import {
  ISO_TILE_H,
  ISO_TILE_W,
  createCanvas,
  createFootprintCanvas,
  drawIsoBox,
  drawIsoDiamond,
  drawPixelLine,
  fillQuad,
  isoPt,
  px,
  rect,
  registerSprite,
} from './IsometricSprites';

function genStyledFloorTile(
  tileA: string,
  tileB: string,
  seam: string,
  highlight: string,
  pattern: 'wood' | 'concrete' | 'tile' | 'patterned' | 'technical',
  variant: 'a' | 'b',
): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(ISO_TILE_W, ISO_TILE_H);
  const cx = ISO_TILE_W / 2;
  const cy = ISO_TILE_H / 2;
  const base = variant === 'a' ? tileA : tileB;
  drawIsoDiamond(ctx, cx, cy, ISO_TILE_W, ISO_TILE_H, base, seam);

  if (pattern === 'wood') {
    for (let dy = -6; dy <= 6; dy += 3) {
      const span = Math.round((1 - Math.abs(dy) / 12) * 16);
      drawPixelLine(ctx, cx - span, cy + dy, cx + span, cy + dy - 2, seam);
      if (dy % 6 === 0) {
        px(ctx, cx - Math.floor(span / 2), cy + dy, highlight);
      }
    }
  } else if (pattern === 'concrete') {
    for (let i = 0; i < 10; i++) {
      const ox = ((i * 11 + (variant === 'a' ? 3 : 7)) % 22) - 11;
      const oy = ((i * 7 + 2) % 10) - 5;
      if (Math.abs(ox) / 24 + Math.abs(oy) / 12 < 0.72) {
        px(ctx, cx + ox, cy + oy, i % 3 === 0 ? highlight : seam);
      }
    }
  } else if (pattern === 'tile') {
    drawPixelLine(ctx, cx - 10, cy - 5, cx + 10, cy + 5, seam);
    drawPixelLine(ctx, cx + 10, cy - 5, cx - 10, cy + 5, seam);
    px(ctx, cx - 2, cy - 3, highlight);
    px(ctx, cx + 3, cy + 2, highlight);
  } else if (pattern === 'patterned') {
    drawIsoDiamond(ctx, cx, cy, 22, 11, variant === 'a' ? tileB : tileA, highlight);
    px(ctx, cx, cy, highlight);
  } else if (pattern === 'technical') {
    drawIsoDiamond(ctx, cx, cy, 24, 12, base, seam);
    for (let gx = -6; gx <= 6; gx += 4) {
      px(ctx, cx + gx, cy - 2, seam);
      px(ctx, cx + gx, cy + 2, seam);
    }
    if (variant === 'a') {
      px(ctx, cx - 6, cy, highlight);
      px(ctx, cx + 6, cy, highlight);
    }
  }

  return canvas;
}

function genYardGroundTile(kind: 'grass_a' | 'grass_b' | 'path' | 'parking' | 'helipad'): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(ISO_TILE_W, ISO_TILE_H);
  const cx = ISO_TILE_W / 2;
  const cy = ISO_TILE_H / 2;

  if (kind === 'grass_a' || kind === 'grass_b') {
    const base = kind === 'grass_a' ? '#3f6a34' : '#39612f';
    drawIsoDiamond(ctx, cx, cy, ISO_TILE_W, ISO_TILE_H, base, '#2e4e25');
    const tuft = kind === 'grass_a' ? '#518542' : '#4a7a3c';
    const dark = '#2a4a22';
    px(ctx, cx - 7, cy - 2, tuft);
    px(ctx, cx - 6, cy - 3, tuft);
    px(ctx, cx + 5, cy + 1, tuft);
    px(ctx, cx + 8, cy - 1, dark);
    px(ctx, cx - 2, cy + 3, dark);
    px(ctx, cx + 1, cy - 4, tuft);
  } else if (kind === 'path') {
    drawIsoDiamond(ctx, cx, cy, ISO_TILE_W, ISO_TILE_H, '#747b84', '#50565e');
    drawIsoDiamond(ctx, cx, cy, 34, 17, '#89909a', '#5e656f');
    px(ctx, cx - 5, cy - 1, '#9ea5af');
    px(ctx, cx + 4, cy + 2, '#626872');
  } else if (kind === 'parking') {
    drawIsoDiamond(ctx, cx, cy, ISO_TILE_W, ISO_TILE_H, '#2c333f', '#1b2029');
    drawPixelLine(ctx, cx - 18, cy, cx - 2, cy - 8, '#eab308');
    drawPixelLine(ctx, cx + 2, cy + 8, cx + 18, cy, '#eab308');
    px(ctx, cx - 4, cy + 1, '#475569');
    px(ctx, cx + 5, cy - 2, '#3b4554');
  } else {
    drawIsoDiamond(ctx, cx, cy, ISO_TILE_W, ISO_TILE_H, '#363f4d', '#1e242e');
    drawIsoDiamond(ctx, cx, cy, 34, 17, '#3f4a5a', '#f59e0b');
    // Pixel 'H' emblem
    drawPixelLine(ctx, cx - 5, cy - 2, cx - 1, cy + 1, '#fbbf24');
    drawPixelLine(ctx, cx + 1, cy - 1, cx + 5, cy + 2, '#fbbf24');
    drawPixelLine(ctx, cx - 3, cy, cx + 3, cy, '#fbbf24');
  }

  return canvas;
}

// ---------- Workstations ----------

function genIsoWorkstation(variant: 'office' | 'tech' | 'trader' | 'adv_trader'): {
  canvas: HTMLCanvasElement;
  ax: number;
  ay: number;
} {
  const wx = 2;
  const wy = variant === 'adv_trader' ? 2 : 1;
  const maxZ = variant === 'adv_trader' ? 40 : 34;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 56, maxZ);

  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  // Chair tucked in front of desk (player-facing side)
  const chairX = 1.0;
  const chairY = wy === 2 ? 1.55 : 0.72;
  const chCenter = pt(chairX, chairY, 0);
  const chairSeatColor = variant === 'adv_trader' ? '#f59e0b' : variant === 'trader' ? '#1e293b' : '#334155';
  drawIsoBox(ctx, chCenter.x, chCenter.y, 0.35, 0.35, 10, '#475569', '#1e293b', '#334155', '#0f172a');
  drawIsoBox(ctx, chCenter.x, chCenter.y - 10, 0.42, 0.42, 5, chairSeatColor, '#0f172a', '#1e293b', '#090d16');
  // Chair backrest
  const b0 = pt(chairX - 0.15, chairY + 0.15, 14);
  const b1 = pt(chairX + 0.2, chairY + 0.15, 14);
  const b2 = pt(chairX + 0.2, chairY + 0.15, 25);
  const b3 = pt(chairX - 0.15, chairY + 0.15, 25);
  fillQuad(ctx, [b0, b1, b2, b3], '#1e293b', '#0f172a');

  // Desk tabletop & legs
  const topPalette =
    variant === 'tech'
      ? { top: '#64748b', l: '#334155', r: '#475569', out: '#1e293b' }
      : variant === 'trader'
        ? { top: '#334155', l: '#1e293b', r: '#273549', out: '#0f172a' }
        : variant === 'adv_trader'
          ? { top: '#1e293b', l: '#0f172a', r: '#172033', out: '#06b6d4' }
          : { top: '#a8764a', l: '#6e4a2b', r: '#855a37', out: '#3b2413' };

  const deskY = wy === 2 ? 0.45 : 0.1;
  const deskDepth = wy === 2 ? 0.95 : 0.68;
  const legs = [
    [0.12, deskY + 0.08],
    [1.82, deskY + 0.08],
    [0.12, deskY + deskDepth - 0.12],
    [1.82, deskY + deskDepth - 0.12],
  ];
  for (const [lx, ly] of legs) {
    const p0 = pt(lx, ly, 0);
    const p1 = pt(lx, ly, 16);
    drawPixelLine(ctx, p0.x, p0.y, p1.x, p1.y, '#1e293b');
    drawPixelLine(ctx, p0.x + 1, p0.y, p1.x + 1, p1.y, '#334155');
  }

  const deskOrigin = pt(1.9, deskY + deskDepth, 16);
  drawIsoBox(ctx, deskOrigin.x, deskOrigin.y, 1.85, deskDepth, 4, topPalette.top, topPalette.l, topPalette.r, topPalette.out);

  // Monitors & Equipment on top of desk (z=20)
  const monBaseZ = 20;
  if (variant === 'office') {
    const m = pt(1.0, deskY + 0.25, monBaseZ);
    rect(ctx, m.x - 1, m.y - 4, 3, 4, '#334155');
    fillQuad(
      ctx,
      [pt(0.7, deskY + 0.2, monBaseZ + 4), pt(1.3, deskY + 0.2, monBaseZ + 4), pt(1.3, deskY + 0.2, monBaseZ + 14), pt(0.7, deskY + 0.2, monBaseZ + 14)],
      '#1e293b',
      '#0f172a',
    );
    fillQuad(
      ctx,
      [pt(0.75, deskY + 0.21, monBaseZ + 5), pt(1.25, deskY + 0.21, monBaseZ + 5), pt(1.25, deskY + 0.21, monBaseZ + 13), pt(0.75, deskY + 0.21, monBaseZ + 13)],
      '#0284c7',
    );
    // Keyboard
    fillQuad(
      ctx,
      [pt(0.75, deskY + 0.48, monBaseZ), pt(1.25, deskY + 0.48, monBaseZ), pt(1.25, deskY + 0.58, monBaseZ), pt(0.75, deskY + 0.58, monBaseZ)],
      '#cbd5e1',
      '#475569',
    );
  } else if (variant === 'tech') {
    // Oscilloscope / diagnostic terminal + red toolbox
    const scope = pt(0.75, deskY + 0.35, monBaseZ);
    drawIsoBox(ctx, scope.x, scope.y, 0.55, 0.32, 10, '#94a3b8', '#475569', '#64748b', '#1e293b');
    px(ctx, scope.x - 4, scope.y - 7, '#22c55e');
    px(ctx, scope.x - 2, scope.y - 8, '#22c55e');
    px(ctx, scope.x, scope.y - 6, '#22c55e');
    const box = pt(1.6, deskY + 0.42, monBaseZ);
    drawIsoBox(ctx, box.x, box.y, 0.45, 0.28, 7, '#ef4444', '#991b1b', '#dc2626', '#450a0a');
    drawPixelLine(ctx, box.x - 3, box.y - 8, box.x + 2, box.y - 8, '#cbd5e1');
  } else if (variant === 'trader' || variant === 'adv_trader') {
    const monitors = variant === 'adv_trader' ? [0.45, 1.0, 1.55] : [0.65, 1.35];
    for (let i = 0; i < monitors.length; i++) {
      const mx = monitors[i];
      const basePt = pt(mx, deskY + 0.22, monBaseZ);
      drawPixelLine(ctx, basePt.x, basePt.y, basePt.x, basePt.y - 4, '#475569');
      fillQuad(
        ctx,
        [pt(mx - 0.26, deskY + 0.18, monBaseZ + 4), pt(mx + 0.26, deskY + 0.18, monBaseZ + 4), pt(mx + 0.26, deskY + 0.18, monBaseZ + 16), pt(mx - 0.26, deskY + 0.18, monBaseZ + 16)],
        '#090d16',
        variant === 'adv_trader' ? '#22d3ee' : '#1e293b',
      );
      fillQuad(
        ctx,
        [pt(mx - 0.22, deskY + 0.19, monBaseZ + 5), pt(mx + 0.22, deskY + 0.19, monBaseZ + 5), pt(mx + 0.22, deskY + 0.19, monBaseZ + 15), pt(mx - 0.22, deskY + 0.19, monBaseZ + 15)],
        '#061224',
      );
      // Candlestick chart pixels
      const cp = pt(mx, deskY + 0.19, monBaseZ + 9);
      px(ctx, cp.x - 4, cp.y + 1, '#ef4444');
      px(ctx, cp.x - 2, cp.y, '#22c55e');
      px(ctx, cp.x, cp.y - 2, '#22c55e');
      px(ctx, cp.x + 2, cp.y - 1, '#ef4444');
      px(ctx, cp.x + 4, cp.y - 3, '#22c55e');
    }
    if (variant === 'adv_trader') {
      // Glowing cyan ticker & side server console
      const tower = pt(0.25, deskY + 0.72, monBaseZ);
      drawIsoBox(ctx, tower.x, tower.y, 0.25, 0.35, 11, '#334155', '#0f172a', '#1e293b', '#22d3ee');
    }
  }

  return { canvas, ax, ay };
}

// ---------- Wall-Mounted Cooling & Wall Decor ----------

function genWallMountedSprite(
  kind: 'wall_ac' | 'wall_poster' | 'wall_painting' | 'wall_sign' | 'wall_clock' | 'wall_shelf' | 'wall_lamp' | 'wall_elec_panel',
  side: 'left' | 'right',
): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const w = kind === 'wall_ac' ? 46 : 30;
  const h = kind === 'wall_ac' ? 36 : 32;
  const { canvas, ctx } = createCanvas(w, h);
  const cx = Math.floor(w / 2);
  const cy = Math.floor(h / 2);
  // True isometric wall shear direction matching gridToIso:
  // Back-left wall (gx=0, moving rightwards toward (0,0)) slopes -0.5;
  // Back-right wall (gy=0, moving rightwards toward (width,0)) slopes +0.5.
  const s = side === 'left' ? -0.5 : 0.5;
  // Slight 3D depth protrusion away from the wall into the room
  const dX = side === 'left' ? 3 : -3;
  const dY = 1.5;

  const drawWallPanel = (hw: number, hh: number, fill: string, border: string, shadow = '#0f172a', depthSide?: string) => {
    const pts = [
      { x: Math.round(cx - hw), y: Math.round(cy - hh - hw * s) },
      { x: Math.round(cx + hw), y: Math.round(cy - hh + hw * s) },
      { x: Math.round(cx + hw), y: Math.round(cy + hh + hw * s) },
      { x: Math.round(cx - hw), y: Math.round(cy + hh - hw * s) },
    ];
    fillQuad(
      ctx,
      [
        { x: Math.round(pts[0].x - dX * 0.6), y: Math.round(pts[0].y + 2) },
        { x: Math.round(pts[1].x - dX * 0.6), y: Math.round(pts[1].y + 2) },
        { x: Math.round(pts[2].x - dX * 0.6), y: Math.round(pts[2].y + 2) },
        { x: Math.round(pts[3].x - dX * 0.6), y: Math.round(pts[3].y + 2) },
      ],
      shadow,
    );
    if (depthSide) {
      // Bottom thickness bevel projecting toward the viewer
      fillQuad(
        ctx,
        [
          pts[3],
          pts[2],
          { x: Math.round(pts[2].x + dX), y: Math.round(pts[2].y + dY) },
          { x: Math.round(pts[3].x + dX), y: Math.round(pts[3].y + dY) },
        ],
        depthSide,
        border,
      );
      const facePts = pts.map((p) => ({ x: Math.round(p.x + dX), y: Math.round(p.y + dY) }));
      fillQuad(ctx, facePts, fill, border);
      return facePts;
    }
    fillQuad(ctx, pts, fill, border);
    return pts;
  };

  if (kind === 'wall_ac') {
    drawWallPanel(17, 6, '#e2e8f0', '#475569', '#334155', '#94a3b8');
    // Louver vent slit sheared flush with wall
    drawPixelLine(ctx, cx - 12 + dX, Math.round(cy + 2 + dY - 12 * s), cx + 12 + dX, Math.round(cy + 2 + dY + 12 * s), '#1e293b');
    drawPixelLine(ctx, cx - 12 + dX, Math.round(cy + 4 + dY - 12 * s), cx + 12 + dX, Math.round(cy + 4 + dY + 12 * s), '#67e8f9');
    px(ctx, Math.round(cx + 10 + dX), Math.round(cy - 2 + dY + 10 * s), '#22c55e');
  } else if (kind === 'wall_poster') {
    drawWallPanel(8, 10, '#1e293b', '#e2e8f0');
    drawWallPanel(6, 7, '#0284c7', '#38bdf8');
    px(ctx, cx - 2, Math.round(cy - 2 - 2 * s), '#facc15');
    px(ctx, cx + 1, Math.round(cy + 1 * s), '#facc15');
    px(ctx, cx, cy - 3, '#fde047');
  } else if (kind === 'wall_painting') {
    drawWallPanel(10, 7, '#78350f', '#451a03');
    drawWallPanel(8, 5, '#fb923c', '#fde68a');
    drawPixelLine(ctx, cx - 6, Math.round(cy + 1 - 6 * s), cx + 6, Math.round(cy + 1 + 6 * s), '#1e293b');
  } else if (kind === 'wall_sign') {
    drawWallPanel(11, 5, '#090d16', '#1e293b', '#0f172a', '#1e293b');
    for (let x = -7; x <= 7; x += 3) {
      px(ctx, Math.round(cx + x + dX), Math.round(cy + dY + x * s), '#22d3ee');
      px(ctx, Math.round(cx + x + 1 + dX), Math.round(cy - 1 + dY + (x + 1) * s), '#67e8f9');
    }
  } else if (kind === 'wall_clock') {
    drawWallPanel(6, 6, '#f8fafc', '#1e293b');
    px(ctx, cx, cy, '#0f172a');
    px(ctx, cx, cy - 3, '#ef4444');
    px(ctx, cx + 2, cy + Math.round(2 * s), '#0f172a');
  } else if (kind === 'wall_shelf') {
    drawWallPanel(10, 3, '#92400e', '#451a03', '#0f172a', '#78350f');
    // Trophy & router positioned accurately along wall slope
    const tx = cx - 4;
    const ty = Math.round(cy - 4 - 4 * s);
    rect(ctx, tx, ty - 2, 3, 4, '#f59e0b');
    const rx = cx + 2;
    const ry = Math.round(cy - 3 + 2 * s);
    rect(ctx, rx, ry - 2, 4, 3, '#334155');
    px(ctx, rx + 1, ry - 1, '#22c55e');
  } else if (kind === 'wall_lamp') {
    drawWallPanel(4, 6, '#334155', '#0f172a', '#0f172a', '#1e293b');
    rect(ctx, Math.round(cx - 2 + dX), Math.round(cy - 3 + dY), 5, 5, '#fbbf24');
    px(ctx, Math.round(cx + dX), Math.round(cy - 1 + dY), '#fef08a');
  } else if (kind === 'wall_elec_panel') {
    drawWallPanel(7, 9, '#475569', '#1e293b', '#0f172a', '#334155');
    drawWallPanel(4, 4, '#0f172a', '#334155');
    px(ctx, cx - 1, Math.round(cy - 1 - s), '#22c55e');
    px(ctx, cx + 1, Math.round(cy + 1 + s), '#06b6d4');
  }

  return { canvas, ax: 0.5, ay: 0.5 };
}

// ---------- Yard Power Equipment & Yard Decor ----------

function genIsoSolar(pro: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = 2;
  const wy = pro ? 2 : 1;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 48, 30);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  // Mounting struts
  const postPos = pro
    ? [[0.5, 0.5], [1.5, 0.5], [1.0, 1.5]]
    : [[0.4, 0.5], [1.6, 0.5]];
  for (const [gx, gy] of postPos) {
    const b = pt(gx, gy, 0);
    const t = pt(gx, gy, 10);
    drawPixelLine(ctx, b.x, b.y, t.x, t.y, '#64748b');
    drawPixelLine(ctx, b.x + 1, b.y, t.x + 1, t.y, '#94a3b8');
  }

  // Tilted photovoltaic panel surface
  const p0 = pt(0.1, 0.1, 14);
  const p1 = pt(wx - 0.1, 0.1, 14);
  const p2 = pt(wx - 0.1, wy - 0.1, 6);
  const p3 = pt(0.1, wy - 0.1, 6);
  fillQuad(ctx, [p0, p1, p2, p3], '#1e3a8a', '#cbd5e1');

  // Grid cell lines
  drawPixelLine(ctx, Math.round((p0.x + p1.x) / 2), Math.round((p0.y + p1.y) / 2), Math.round((p3.x + p2.x) / 2), Math.round((p3.y + p2.y) / 2), '#60a5fa');
  drawPixelLine(ctx, Math.round((p0.x + p3.x) / 2), Math.round((p0.y + p3.y) / 2), Math.round((p1.x + p2.x) / 2), Math.round((p1.y + p2.y) / 2), '#60a5fa');

  if (pro) {
    const inv = pt(1.75, 1.75, 0);
    drawIsoBox(ctx, inv.x, inv.y, 0.4, 0.35, 9, '#f59e0b', '#b45309', '#d97706', '#451a03');
    px(ctx, inv.x - 2, inv.y - 6, '#22c55e');
  }
  return { canvas, ax, ay };
}

function genIsoWind(large: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = large ? 2 : 1;
  const wy = large ? 2 : 1;
  const maxZ = large ? 66 : 42;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 70, maxZ);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  // Concrete footing pad
  const pad = pt(wx * 0.9, wy * 0.9, 0);
  drawIsoBox(ctx, pad.x, pad.y, wx * 0.8, wy * 0.8, 3, '#94a3b8', '#475569', '#64748b', '#1e293b');

  const cx = Math.round(fx);
  const base = pt(wx * 0.5, wy * 0.5, 3);
  if (!large) {
    // Sleek vertical-axis Savonius helical turbine
    drawPixelLine(ctx, base.x, base.y, base.x, base.y - 32, '#cbd5e1');
    drawPixelLine(ctx, base.x + 1, base.y, base.x + 1, base.y - 32, '#94a3b8');
    rect(ctx, base.x - 5, base.y - 28, 11, 20, '#0284c7');
    rect(ctx, base.x - 3, base.y - 26, 7, 16, '#38bdf8');
    rect(ctx, base.x - 6, base.y - 19, 13, 2, '#e2e8f0');
    rect(ctx, base.x - 6, base.y - 11, 13, 2, '#e2e8f0');
  } else {
    // Tall mast + 3-blade nacelle
    drawPixelLine(ctx, base.x - 1, base.y, base.x, base.y - 44, '#e2e8f0');
    drawPixelLine(ctx, base.x, base.y, base.x, base.y - 44, '#f8fafc');
    drawPixelLine(ctx, base.x + 1, base.y, base.x + 1, base.y - 44, '#94a3b8');
    const hub = { x: base.x, y: base.y - 45 };
    rect(ctx, hub.x - 4, hub.y - 3, 9, 6, '#e2e8f0');
    // 3 Blades inside bounds
    drawPixelLine(ctx, hub.x, hub.y, hub.x, hub.y - 18, '#f8fafc');
    drawPixelLine(ctx, hub.x, hub.y, hub.x - 15, hub.y + 9, '#e2e8f0');
    drawPixelLine(ctx, hub.x, hub.y, hub.x + 15, hub.y + 9, '#cbd5e1');
    px(ctx, hub.x - 1, hub.y, '#06b6d4');
  }
  px(ctx, cx, fy, '#1e293b');
  return { canvas, ax, ay };
}

function genIsoDiesel(large: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = 2;
  const wy = large ? 2 : 1;
  const maxZ = large ? 38 : 28;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 56, maxZ);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  // Skid base
  drawIsoBox(ctx, fx, fy, wx * 0.92, wy * 0.92, 3, '#334155', '#0f172a', '#1e293b', '#090d16');
  const h = large ? 22 : 14;
  drawIsoBox(ctx, fx, fy - 3, wx * 0.84, wy * 0.84, h, '#f59e0b', '#b45309', '#d97706', '#451a03');

  // Engine vents + warning strip + exhaust pipe
  const vent = pt(wx * 0.85, wy * 0.45, h * 0.65);
  rect(ctx, vent.x - 5, vent.y - 4, 8, 6, '#1e293b');
  const stack = pt(0.35, 0.35, h + 3);
  drawPixelLine(ctx, stack.x, stack.y, stack.x, stack.y - 8, '#475569');
  drawPixelLine(ctx, stack.x + 1, stack.y, stack.x + 1, stack.y - 8, '#94a3b8');
  px(ctx, stack.x, stack.y - 9, '#cbd5e1');
  if (large) {
    const stack2 = pt(0.75, 0.35, h + 3);
    drawPixelLine(ctx, stack2.x, stack2.y, stack2.x, stack2.y - 8, '#475569');
  }
  return { canvas, ax, ay };
}

function genIsoAdvancedPower(fusion: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = 3;
  const wy = fusion ? 3 : 2;
  const maxZ = fusion ? 46 : 38;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 72, maxZ);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  drawIsoBox(ctx, fx, fy, wx * 0.94, wy * 0.94, 4, '#334155', '#0f172a', '#1e293b', '#090d16');
  if (!fusion) {
    // Gas turbine cylinder-like armored skid + exhaust tower
    drawIsoBox(ctx, fx, fy - 4, 2.5, 1.5, 16, '#0d9488', '#0f766e', '#115e59', '#042f2e');
    const chimney = pt(0.55, 0.55, 20);
    drawIsoBox(ctx, chimney.x, chimney.y, 0.65, 0.65, 14, '#cbd5e1', '#475569', '#64748b', '#1e293b');
  } else {
    // Micro-reactor modular cube + glowing cyan core
    drawIsoBox(ctx, fx, fy - 4, 2.5, 2.5, 18, '#1e293b', '#090d16', '#0f172a', '#06b6d4');
    const core = pt(1.5, 1.5, 22);
    drawIsoBox(ctx, core.x, core.y, 1.2, 1.2, 12, '#67e8f9', '#0891b2', '#06b6d4', '#164e63');
    px(ctx, core.x, core.y - 10, '#ecfeff');
  }
  return { canvas, ax, ay };
}

function genIsoBattery(large: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = large ? 2 : 1;
  const wy = 1;
  const maxZ = large ? 28 : 22;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 44, maxZ);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  drawIsoBox(ctx, fx, fy, wx * 0.86, 0.84, large ? 18 : 14, '#e2e8f0', '#475569', '#94a3b8', '#1e293b');
  // Charge LED strip
  const led = pt(wx * 0.6, 0.86, 8);
  rect(ctx, led.x - 3, led.y - 2, 6, 2, '#22d3ee');
  px(ctx, led.x + 2, led.y - 5, '#22c55e');
  return { canvas, ax, ay };
}

function genIsoYardDecor(kind: 'lamp' | 'tree' | 'bench'): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = kind === 'bench' ? 2 : 1;
  const wy = 1;
  const maxZ = kind === 'lamp' ? 42 : kind === 'tree' ? 44 : 18;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 56, maxZ);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  if (kind === 'lamp') {
    const base = pt(0.5, 0.5, 0);
    drawIsoBox(ctx, base.x, base.y, 0.35, 0.35, 3, '#334155', '#0f172a', '#1e293b', '#090d16');
    drawPixelLine(ctx, base.x, base.y - 3, base.x, base.y - 34, '#475569');
    rect(ctx, base.x - 4, base.y - 37, 9, 4, '#1e293b');
    rect(ctx, base.x - 3, base.y - 35, 7, 2, '#fde047');
  } else if (kind === 'tree') {
    const tr = pt(0.5, 0.5, 0);
    drawPixelLine(ctx, tr.x, tr.y, tr.x, tr.y - 14, '#78350f');
    drawPixelLine(ctx, tr.x + 1, tr.y, tr.x + 1, tr.y - 14, '#451a03');
    // Layered pine canopy triangles
    const tiers = [
      { z: 10, r: 11, col: '#166534' },
      { z: 18, r: 9, col: '#15803d' },
      { z: 26, r: 6, col: '#22c55e' },
    ];
    for (const tier of tiers) {
      for (let dy = 0; dy <= tier.r; dy++) {
        const w = Math.max(1, Math.round((tier.r - dy) * 0.9));
        drawPixelLine(ctx, tr.x - w, tr.y - tier.z - dy, tr.x + w, tr.y - tier.z - dy, tier.col);
      }
    }
  } else {
    drawIsoBox(ctx, pt(0.35, 0.5, 0).x, pt(0.35, 0.5, 0).y, 0.25, 0.65, 6, '#334155', '#0f172a', '#1e293b', '#090d16');
    drawIsoBox(ctx, pt(1.65, 0.5, 0).x, pt(1.65, 0.5, 0).y, 0.25, 0.65, 6, '#334155', '#0f172a', '#1e293b', '#090d16');
    drawIsoBox(ctx, fx, fy - 5, 1.75, 0.65, 3, '#b45309', '#78350f', '#92400e', '#451a03');
    // Backrest slat
    fillQuad(ctx, [pt(0.15, 0.2, 8), pt(1.85, 0.2, 8), pt(1.85, 0.2, 13), pt(0.15, 0.2, 13)], '#92400e', '#451a03');
  }
  return { canvas, ax, ay };
}

// ---------- Original Isometric Vehicles (6 Cars + 2 Helicopters) ----------

function genIsoCar(
  id: 'metro_compact' | 'cityline_sedan' | 'ranger_suv' | 'apex_coupe' | 'vortex_supercar' | 'monarch_hypercar',
): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = 2;
  const wy = id === 'metro_compact' ? 1 : 2;
  const palette: Record<typeof id, { top: string; l: string; r: string; out: string; trim: string; cabH: number }> = {
    metro_compact: { top: '#3b82f6', l: '#1d4ed8', r: '#2563eb', out: '#1e3a8a', trim: '#93c5fd', cabH: 8 },
    cityline_sedan: { top: '#cbd5e1', l: '#64748b', r: '#94a3b8', out: '#334155', trim: '#e2e8f0', cabH: 8 },
    ranger_suv: { top: '#15803d', l: '#14532d', r: '#166534', out: '#052e16', trim: '#d97706', cabH: 11 },
    apex_coupe: { top: '#ef4444', l: '#991b1b', r: '#dc2626', out: '#450a0a', trim: '#22d3ee', cabH: 7 },
    vortex_supercar: { top: '#f97316', l: '#9a3412', r: '#ea580c', out: '#0f172a', trim: '#1e293b', cabH: 6 },
    monarch_hypercar: { top: '#1e293b', l: '#090d16', r: '#0f172a', out: '#f59e0b', trim: '#fbbf24', cabH: 6 },
  };
  const pal = palette[id];
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 56, 30);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  // Tires
  const wheelCoords =
    wy === 1
      ? [[0.35, 0.85], [1.6, 0.85]]
      : [[0.45, 1.55], [1.55, 1.55], [1.55, 0.45]];
  for (const [gx, gy] of wheelCoords) {
    const wp = pt(gx, gy, 0);
    rect(ctx, wp.x - 3, wp.y - 4, 6, 5, '#090d16');
    rect(ctx, wp.x - 1, wp.y - 3, 2, 2, '#94a3b8');
  }

  // Lower chassis body
  const chassisBottom = pt(wx * 0.9, wy * 0.86, 3);
  drawIsoBox(ctx, chassisBottom.x, chassisBottom.y, wx * 0.82, wy * 0.65, 8, pal.top, pal.l, pal.r, pal.out);

  // Cabin greenhouse
  const cabOrigin = pt(wx * 0.68, wy * 0.78, 11);
  drawIsoBox(ctx, cabOrigin.x, cabOrigin.y, wx * 0.46, wy * 0.5, pal.cabH, pal.top, '#0f172a', '#1e293b', pal.out);

  // Windshield glint
  const ws = pt(wx * 0.65, wy * 0.55, 12);
  drawPixelLine(ctx, ws.x - 4, ws.y - 2, ws.x + 2, ws.y - 4, '#7dd3fc');

  // Headlights & sport wing
  const hl = pt(wx * 0.88, wy * 0.72, 6);
  px(ctx, hl.x, hl.y, '#fef08a');
  px(ctx, hl.x + 2, hl.y - 1, '#fde047');
  if (id === 'apex_coupe' || id === 'vortex_supercar' || id === 'monarch_hypercar') {
    const wing = pt(0.22, wy * 0.55, 13);
    drawPixelLine(ctx, wing.x - 5, wing.y - 2, wing.x + 5, wing.y + 2, pal.trim);
  }
  return { canvas, ax, ay };
}

function genIsoHelicopter(executive: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const wx = 3;
  const wy = executive ? 3 : 2;
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 72, 46);
  const pt = (gx: number, gy: number, z = 0) => isoPt(fx, fy, wx, wy, gx, gy, z);

  // Landing skids
  drawPixelLine(ctx, pt(0.6, wy * 0.75, 0).x, pt(0.6, wy * 0.75, 0).y, pt(2.2, wy * 0.75, 0).x, pt(2.2, wy * 0.75, 0).y, '#94a3b8');
  drawPixelLine(ctx, pt(0.6, wy * 0.35, 0).x, pt(0.6, wy * 0.35, 0).y, pt(2.2, wy * 0.35, 0).x, pt(2.2, wy * 0.35, 0).y, '#64748b');

  // Tail boom
  const tailStart = pt(1.0, wy * 0.5, 10);
  const tailEnd = pt(0.18, wy * 0.5, 14);
  drawPixelLine(ctx, tailStart.x, tailStart.y, tailEnd.x, tailEnd.y, executive ? '#fbbf24' : '#0284c7');
  drawPixelLine(ctx, tailStart.x, tailStart.y + 1, tailEnd.x, tailEnd.y + 1, '#1e293b');
  drawPixelLine(ctx, tailEnd.x, tailEnd.y, tailEnd.x, tailEnd.y - 8, executive ? '#f59e0b' : '#38bdf8');

  // Fuselage pod
  const pod = pt(2.25, wy * 0.75, 4);
  drawIsoBox(
    ctx,
    pod.x,
    pod.y,
    1.35,
    0.85,
    14,
    executive ? '#1e293b' : '#f8fafc',
    executive ? '#090d16' : '#0284c7',
    executive ? '#0f172a' : '#0ea5e9',
    executive ? '#fbbf24' : '#1e3a8a',
  );
  // Glass canopy highlight
  const glass = pt(2.2, wy * 0.55, 11);
  rect(ctx, glass.x - 4, glass.y - 4, 8, 5, '#38bdf8');
  px(ctx, glass.x + 1, glass.y - 3, '#bae6fd');

  // Rotor mast + blades
  const hub = pt(1.55, wy * 0.5, 19);
  drawPixelLine(ctx, hub.x, hub.y, hub.x, hub.y - 6, '#94a3b8');
  const tip = { x: hub.x, y: hub.y - 6 };
  drawPixelLine(ctx, tip.x - 24, tip.y - 6, tip.x + 24, tip.y + 6, '#e2e8f0');
  drawPixelLine(ctx, tip.x - 20, tip.y + 8, tip.x + 20, tip.y - 8, '#cbd5e1');
  px(ctx, tip.x, tip.y, executive ? '#fbbf24' : '#06b6d4');

  return { canvas, ax, ay };
}

function genIsoShadowRect(wx: number, wy: number): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const { canvas, ctx, fx, fy, ax, ay } = createFootprintCanvas(wx, wy, 12, 0);
  const p0 = isoPt(fx, fy, wx, wy, 0, 0, 0);
  const p1 = isoPt(fx, fy, wx, wy, wx, 0, 0);
  const p2 = isoPt(fx, fy, wx, wy, wx, wy, 0);
  const p3 = isoPt(fx, fy, wx, wy, 0, wy, 0);
  fillQuad(ctx, [p0, p1, p2, p3], 'rgba(5, 8, 16, 0.35)');
  return { canvas, ax, ay };
}

export function registerExpansionIsoSprites(scene: Phaser.Scene): void {
  // 1. Floor style tiles
  for (const style of FLOOR_STYLES) {
    registerSprite(
      scene,
      `iso_style_${style.id}_a`,
      genStyledFloorTile(style.tileA, style.tileB, style.seam, style.highlight, style.pattern, 'a'),
      0.5,
      0.5,
    );
    registerSprite(
      scene,
      `iso_style_${style.id}_b`,
      genStyledFloorTile(style.tileA, style.tileB, style.seam, style.highlight, style.pattern, 'b'),
      0.5,
      0.5,
    );
  }

  // 2. Yard terrain tiles
  registerSprite(scene, 'iso_tile_yard_a', genYardGroundTile('grass_a'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_yard_b', genYardGroundTile('grass_b'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_yard_path', genYardGroundTile('path'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_yard_parking', genYardGroundTile('parking'), 0.5, 0.5);
  registerSprite(scene, 'iso_tile_yard_helipad', genYardGroundTile('helipad'), 0.5, 0.5);

  // 3. Workstations
  const wsOffice = genIsoWorkstation('office');
  registerSprite(scene, 'iso_ws_office_desk', wsOffice.canvas, wsOffice.ax, wsOffice.ay);
  const wsTech = genIsoWorkstation('tech');
  registerSprite(scene, 'iso_ws_tech_workbench', wsTech.canvas, wsTech.ax, wsTech.ay);
  const wsTrader = genIsoWorkstation('trader');
  registerSprite(scene, 'iso_ws_trader_desk', wsTrader.canvas, wsTrader.ax, wsTrader.ay);
  const wsAdvTrader = genIsoWorkstation('adv_trader');
  registerSprite(scene, 'iso_ws_advanced_trader_desk', wsAdvTrader.canvas, wsAdvTrader.ax, wsAdvTrader.ay);

  // 4. Wall-mounted Cooling & Wall Decor (neutral/left + right variants)
  const wallDefs: Array<{ spriteKey: string; kind: Parameters<typeof genWallMountedSprite>[0] }> = [
    { spriteKey: 'cool_wall_ac', kind: 'wall_ac' },
    { spriteKey: 'wall_poster', kind: 'wall_poster' },
    { spriteKey: 'wall_painting', kind: 'wall_painting' },
    { spriteKey: 'wall_sign', kind: 'wall_sign' },
    { spriteKey: 'wall_clock', kind: 'wall_clock' },
    { spriteKey: 'wall_shelf', kind: 'wall_shelf' },
    { spriteKey: 'wall_lamp', kind: 'wall_lamp' },
    { spriteKey: 'wall_elec_panel', kind: 'wall_elec_panel' },
  ];
  for (const wd of wallDefs) {
    const leftSpr = genWallMountedSprite(wd.kind, 'left');
    const rightSpr = genWallMountedSprite(wd.kind, 'right');
    registerSprite(scene, `iso_${wd.spriteKey}`, leftSpr.canvas, leftSpr.ax, leftSpr.ay);
    registerSprite(scene, `iso_${wd.spriteKey}_l`, leftSpr.canvas, leftSpr.ax, leftSpr.ay);
    registerSprite(scene, `iso_${wd.spriteKey}_r`, rightSpr.canvas, rightSpr.ax, rightSpr.ay);
  }

  // 5. Yard Power Equipment
  const solBasic = genIsoSolar(false);
  registerSprite(scene, 'iso_power_solar_basic', solBasic.canvas, solBasic.ax, solBasic.ay);
  const solPro = genIsoSolar(true);
  registerSprite(scene, 'iso_power_solar_pro', solPro.canvas, solPro.ax, solPro.ay);
  const wSmall = genIsoWind(false);
  registerSprite(scene, 'iso_power_wind_small', wSmall.canvas, wSmall.ax, wSmall.ay);
  const wLarge = genIsoWind(true);
  registerSprite(scene, 'iso_power_wind_large', wLarge.canvas, wLarge.ax, wLarge.ay);
  const dSmall = genIsoDiesel(false);
  registerSprite(scene, 'iso_power_diesel_small', dSmall.canvas, dSmall.ax, dSmall.ay);
  const dLarge = genIsoDiesel(true);
  registerSprite(scene, 'iso_power_diesel_large', dLarge.canvas, dLarge.ax, dLarge.ay);
  const aTurb = genIsoAdvancedPower(false);
  registerSprite(scene, 'iso_power_adv_turbine', aTurb.canvas, aTurb.ax, aTurb.ay);
  const aFusion = genIsoAdvancedPower(true);
  registerSprite(scene, 'iso_power_adv_fusion', aFusion.canvas, aFusion.ax, aFusion.ay);
  const bSmall = genIsoBattery(false);
  registerSprite(scene, 'iso_power_battery_small', bSmall.canvas, bSmall.ax, bSmall.ay);
  const bLarge = genIsoBattery(true);
  registerSprite(scene, 'iso_power_battery_large', bLarge.canvas, bLarge.ax, bLarge.ay);

  // 6. Yard Decor
  const yLamp = genIsoYardDecor('lamp');
  registerSprite(scene, 'iso_yard_lamp', yLamp.canvas, yLamp.ax, yLamp.ay);
  const yTree = genIsoYardDecor('tree');
  registerSprite(scene, 'iso_yard_tree', yTree.canvas, yTree.ax, yTree.ay);
  const yBench = genIsoYardDecor('bench');
  registerSprite(scene, 'iso_yard_bench', yBench.canvas, yBench.ax, yBench.ay);

  // 7. Vehicles (6 Cars + 2 Helicopters)
  const carIds: Array<'metro_compact' | 'cityline_sedan' | 'ranger_suv' | 'apex_coupe' | 'vortex_supercar' | 'monarch_hypercar'> = [
    'metro_compact',
    'cityline_sedan',
    'ranger_suv',
    'apex_coupe',
    'vortex_supercar',
    'monarch_hypercar',
  ];
  for (const cid of carIds) {
    const spr = genIsoCar(cid);
    registerSprite(scene, `iso_veh_${cid}`, spr.canvas, spr.ax, spr.ay);
  }
  const h1 = genIsoHelicopter(false);
  registerSprite(scene, 'iso_veh_scout_h1', h1.canvas, h1.ax, h1.ay);
  const h9 = genIsoHelicopter(true);
  registerSprite(scene, 'iso_veh_executive_h9', h9.canvas, h9.ax, h9.ay);

  // 8. Large shadows
  const s3x2 = genIsoShadowRect(3, 2);
  registerSprite(scene, 'iso_shadow_3x2', s3x2.canvas, s3x2.ax, s3x2.ay);
  const s3x3 = genIsoShadowRect(3, 3);
  registerSprite(scene, 'iso_shadow_3x3', s3x3.canvas, s3x3.ax, s3x3.ay);
}
