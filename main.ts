// THE WORLD TODAY - Sunday 6 December 2026
// A one-image editorial summary of the day's world news.
// Node stdlib only: own rasteriser, own stroke font, own PNG encoder (zlib).
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const W = 1024, H = 1024, SS = 2;            // logical size, supersample factor
const CW = W * SS, CH = H * SS;
const buf = new Float32Array(CW * CH * 3);    // RGB, 0..255

type Col = [number, number, number];
const C = {
  cream: [246, 239, 222] as Col, paper: [255, 253, 247] as Col,
  navy: [18, 32, 58] as Col, ink: [24, 28, 38] as Col,
  red: [188, 36, 42] as Col, darkred: [128, 24, 32] as Col,
  gold: [232, 176, 72] as Col, orange: [232, 116, 40] as Col,
  teal: [18, 116, 120] as Col, sky: [150, 198, 226] as Col,
  sea: [28, 92, 140] as Col, green: [54, 128, 76] as Col,
  grey: [104, 112, 126] as Col, lgrey: [206, 208, 210] as Col,
  brown: [122, 82, 52] as Col, sand: [226, 198, 146] as Col,
  purple: [92, 64, 140] as Col, white: [255, 255, 255] as Col,
  black: [16, 16, 20] as Col, yellow: [250, 208, 64] as Col,
  pink: [238, 160, 140] as Col,
};

// ---------- raster core (all coordinates in logical 1024-space) ----------
let clip = { x0: 0, y0: 0, x1: W, y1: H };
function withClip(x: number, y: number, w: number, h: number, fn: () => void) {
  const old = clip;
  clip = { x0: Math.max(old.x0, x), y0: Math.max(old.y0, y),
           x1: Math.min(old.x1, x + w), y1: Math.min(old.y1, y + h) };
  fn(); clip = old;
}
function px(x: number, y: number, col: Col, a = 1) {
  if (x < clip.x0 * SS || y < clip.y0 * SS || x >= clip.x1 * SS || y >= clip.y1 * SS) return;
  if (x < 0 || y < 0 || x >= CW || y >= CH) return;
  const i = (y * CW + x) * 3;
  buf[i]     = buf[i]     * (1 - a) + col[0] * a;
  buf[i + 1] = buf[i + 1] * (1 - a) + col[1] * a;
  buf[i + 2] = buf[i + 2] * (1 - a) + col[2] * a;
}
function rect(x: number, y: number, w: number, h: number, col: Col, a = 1) {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) px(i, j, col, a);
}
function ellipse(cx: number, cy: number, rx: number, ry: number, col: Col, a = 1) {
  const x0 = Math.floor((cx - rx) * SS), x1 = Math.ceil((cx + rx) * SS);
  const y0 = Math.floor((cy - ry) * SS), y1 = Math.ceil((cy + ry) * SS);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const dx = (i / SS - cx) / rx, dy = (j / SS - cy) / ry;
    if (dx * dx + dy * dy <= 1) px(i, j, col, a);
  }
}
const circle = (cx: number, cy: number, r: number, col: Col, a = 1) => ellipse(cx, cy, r, r, col, a);

function poly(pts: number[][], col: Col, a = 1) {
  let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
  for (const p of pts) { mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]);
                         mny = Math.min(mny, p[1]); mxy = Math.max(mxy, p[1]); }
  const x0 = Math.floor(mnx * SS), x1 = Math.ceil(mxx * SS);
  const y0 = Math.floor(mny * SS), y1 = Math.ceil(mxy * SS);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const x = i / SS, y = j / SS; let inside = false;
    for (let k = 0, l = pts.length - 1; k < pts.length; l = k++) {
      const [xi, yi] = pts[k], [xj, yj] = pts[l];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) px(i, j, col, a);
  }
}
function line(x1: number, y1: number, x2: number, y2: number, w: number, col: Col, a = 1) {
  const r = w / 2;
  const bx0 = Math.floor((Math.min(x1, x2) - r - 1) * SS), bx1 = Math.ceil((Math.max(x1, x2) + r + 1) * SS);
  const by0 = Math.floor((Math.min(y1, y2) - r - 1) * SS), by1 = Math.ceil((Math.max(y1, y2) + r + 1) * SS);
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1e-9;
  for (let j = by0; j < by1; j++) for (let i = bx0; i < bx1; i++) {
    const x = i / SS, y = j / SS;
    let t = ((x - x1) * dx + (y - y1) * dy) / len2; t = Math.max(0, Math.min(1, t));
    const ex = x - (x1 + t * dx), ey = y - (y1 + t * dy);
    if (ex * ex + ey * ey <= r * r) px(i, j, col, a);
  }
}
function pline(pts: number[][], w: number, col: Col, a = 1) {
  for (let k = 0; k + 1 < pts.length; k++) line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], w, col, a);
  for (const p of pts) circle(p[0], p[1], w / 2, col, a);
}
function ring(cx: number, cy: number, r: number, w: number, col: Col, a = 1) {
  const x0 = Math.floor((cx - r - w) * SS), x1 = Math.ceil((cx + r + w) * SS);
  const y0 = Math.floor((cy - r - w) * SS), y1 = Math.ceil((cy + r + w) * SS);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const d = Math.hypot(i / SS - cx, j / SS - cy);
    if (Math.abs(d - r) <= w / 2) px(i, j, col, a);
  }
}
function arc(cx: number, cy: number, r: number, w: number, a0: number, a1: number, col: Col) {
  const steps = 60; let prev: number[] | null = null;
  for (let s = 0; s <= steps; s++) {
    const t = a0 + (a1 - a0) * (s / steps);
    const p = [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    if (prev) line(prev[0], prev[1], p[0], p[1], w, col);
    prev = p;
  }
}

// ---------- stroke font: glyphs on a 4 x 6 grid, drawn as polylines ----------
const G: Record<string, number[][][]> = {
  A: [[[0,6],[2,0],[4,6]],[[1,4],[3,4]]],
  B: [[[0,0],[0,6]],[[0,0],[2.6,0],[3.8,1],[3.8,2],[2.6,3],[0,3]],[[0,3],[3,3],[4,4],[4,5],[3,6],[0,6]]],
  C: [[[4,1.2],[2.8,0],[1.2,0],[0,1.6],[0,4.4],[1.2,6],[2.8,6],[4,4.8]]],
  D: [[[0,0],[0,6]],[[0,0],[2,0],[4,2],[4,4],[2,6],[0,6]]],
  E: [[[4,0],[0,0],[0,6],[4,6]],[[0,3],[3,3]]],
  F: [[[4,0],[0,0],[0,6]],[[0,3],[3,3]]],
  G: [[[4,1.2],[2.8,0],[1.2,0],[0,1.6],[0,4.4],[1.2,6],[2.8,6],[4,5],[4,3.6],[2.4,3.6]]],
  H: [[[0,0],[0,6]],[[4,0],[4,6]],[[0,3],[4,3]]],
  I: [[[0.6,0],[3.4,0]],[[2,0],[2,6]],[[0.6,6],[3.4,6]]],
  J: [[[4,0],[4,4.8],[3,6],[1.2,6],[0,4.8]]],
  K: [[[0,0],[0,6]],[[4,0],[0.4,3.2]],[[1.2,2.6],[4,6]]],
  L: [[[0,0],[0,6],[4,6]]],
  M: [[[0,6],[0,0],[2,3.2],[4,0],[4,6]]],
  N: [[[0,6],[0,0],[4,6],[4,0]]],
  O: [[[1.2,0],[2.8,0],[4,1.4],[4,4.6],[2.8,6],[1.2,6],[0,4.6],[0,1.4],[1.2,0]]],
  P: [[[0,6],[0,0],[2.8,0],[4,1.2],[4,2.6],[2.8,3.8],[0,3.8]]],
  Q: [[[1.2,0],[2.8,0],[4,1.4],[4,4.6],[2.8,6],[1.2,6],[0,4.6],[0,1.4],[1.2,0]],[[2.4,4],[4.2,6.2]]],
  R: [[[0,6],[0,0],[2.8,0],[4,1.2],[4,2.6],[2.8,3.8],[0,3.8]],[[2,3.8],[4,6]]],
  S: [[[4,1.2],[3,0],[1.2,0],[0,1],[0,2.2],[1.2,3],[2.8,3],[4,3.9],[4,5],[3,6],[1,6],[0,4.9]]],
  T: [[[0,0],[4,0]],[[2,0],[2,6]]],
  U: [[[0,0],[0,4.6],[1.2,6],[2.8,6],[4,4.6],[4,0]]],
  V: [[[0,0],[2,6],[4,0]]],
  W: [[[0,0],[0.9,6],[2,2.2],[3.1,6],[4,0]]],
  X: [[[0,0],[4,6]],[[4,0],[0,6]]],
  Y: [[[0,0],[2,3],[4,0]],[[2,3],[2,6]]],
  Z: [[[0,0],[4,0],[0,6],[4,6]]],
  "0": [[[1.2,0],[2.8,0],[4,1.4],[4,4.6],[2.8,6],[1.2,6],[0,4.6],[0,1.4],[1.2,0]],[[3.2,1],[0.8,5]]],
  "1": [[[0.8,1.4],[2.4,0],[2.4,6]],[[0.8,6],[3.8,6]]],
  "2": [[[0.2,1.4],[1.2,0],[2.8,0],[4,1.2],[4,2.4],[0,6],[4,6]]],
  "3": [[[0.2,1.2],[1.4,0],[2.8,0],[4,1.2],[3,3],[1.2,3]],[[3,3],[4,4],[4,5],[2.8,6],[1,6],[0,4.9]]],
  "4": [[[3,6],[3,0],[0,4.2],[4.2,4.2]]],
  "5": [[[4,0],[0.2,0],[0.2,2.8],[2.8,2.8],[4,3.8],[4,5],[2.8,6],[0.8,6],[0,4.9]]],
  "6": [[[3.8,1.2],[2.2,0],[0.4,2],[0,4.8],[1.2,6],[2.8,6],[4,4.9],[4,3.9],[2.8,3],[0.4,3.4]]],
  "7": [[[0,0],[4,0],[1.8,6]]],
  "8": [[[1.2,0],[2.8,0],[3.8,1],[3,3],[1,3],[0.2,1],[1.2,0]],[[1,3],[3,3],[4,4.2],[3,6],[1,6],[0,4.2],[1,3]]],
  "9": [[[0.2,4.8],[1.8,6],[3.6,4],[4,1.2],[2.8,0],[1.2,0],[0,1.1],[0,2.1],[1.2,3],[3.6,2.6]]],
  ".": [[[2,5.8],[2,6]]],
  ",": [[[2.2,5.2],[1.8,6.4]]],
  "-": [[[0.4,3],[3.6,3]]],
  "/": [[[3.6,0],[0.4,6]]],
  ";": [[[2,1.4],[2,1.7]],[[2.2,4.8],[1.8,6.2]]],
  ":": [[[2,1.4],[2,1.7]],[[2,4.6],[2,4.9]]],
  "'": [[[2.2,0],[1.9,1.4]]],
  "$": [[[4,1.2],[3,0.6],[1.2,0.6],[0,1.5],[0,2.5],[1.2,3.2],[2.8,3.2],[4,4.1],[4,5.1],[3,5.6],[1,5.6],[0,4.9]],[[2,0],[2,6.2]]],
  "+": [[[2,1],[2,5]],[[0.4,3],[3.6,3]]],
  "<": [[[3.8,0.6],[0.4,3],[3.8,5.4]]],
  ">": [[[0.2,0.6],[3.6,3],[0.2,5.4]]],
  "(": [[[3.4,0],[1.4,1.6],[1.4,4.4],[3.4,6]]],
  ")": [[[0.6,0],[2.6,1.6],[2.6,4.4],[0.6,6]]],
  "!": [[[2,0],[2,4.2]],[[2,5.7],[2,6]]],
  "?": [[[0.2,1.2],[1.4,0],[2.8,0],[4,1.2],[4,2.4],[2,3.6],[2,4.4]],[[2,5.7],[2,6]]],
  "&": [[[3.8,6],[1,3.4],[0.6,1.4],[1.6,0],[3,0.6],[3,2],[0.4,4.6],[0.6,5.8],[2,6],[4,3.8]]],
  "*": [[[2,0.6],[2,5.4]],[[0.6,1.6],[3.4,4.4]],[[3.4,1.6],[0.6,4.4]]],
};
function textW(s: string, h: number) {
  const u = h / 6; let w = 0;
  for (const ch of s.toUpperCase()) w += (ch === " " ? 2.7 : 4.65) * u;
  return w - 0.65 * u;
}
function text(s: string, x: number, y: number, h: number, col: Col, weight = 0.16, align: "l" | "c" | "r" = "l") {
  s = s.toUpperCase();
  const u = h / 6;
  let cx = align === "c" ? x - textW(s, h) / 2 : align === "r" ? x - textW(s, h) : x;
  const wdt = Math.max(1.4, h * weight);
  for (const ch of s) {
    if (ch !== " ") {
      const glyph = G[ch];
      if (glyph) for (const stroke of glyph)
        pline(stroke.map(p => [cx + p[0] * u, y + p[1] * u]), wdt, col);
    }
    cx += (ch === " " ? 2.7 : 4.65) * u;
  }
}

// ---------- scene painters (drawn inside a panel's picture band) ----------
function flame(cx: number, cy: number, s: number, col: Col) {
  poly([[cx, cy - s], [cx + s * 0.55, cy - s * 0.1], [cx + s * 0.4, cy + s * 0.7],
        [cx, cy + s * 0.9], [cx - s * 0.4, cy + s * 0.7], [cx - s * 0.55, cy - s * 0.1]], col);
}
function sceneUSA(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, [214, 226, 240]);
  // flag, left
  const fx = x + 26, fy = y + 14, fw = 150, fh = 84;
  for (let i = 0; i < 7; i++) rect(fx, fy + i * fh / 7, fw, fh / 7 + 1, i % 2 ? C.white : C.red);
  rect(fx, fy, fw * 0.44, fh * 4 / 7, C.navy);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++)
    circle(fx + 9 + c * 13, fy + 8 + r * 11, 2.6, C.white);
  rect(fx - 5, fy - 6, 5, fh + 26, C.brown);
  // courthouse, right
  const cx = x + w - 128, base = y + h - 16;
  rect(cx - 84, y + 34, 168, base - y - 44, [238, 240, 244]);
  poly([[cx - 88, y + 30], [cx, y + 8], [cx + 88, y + 30]], C.navy);
  rect(cx - 88, y + 30, 176, 8, C.navy);
  for (let i = 0; i < 5; i++) rect(cx - 76 + i * 34, y + 42, 13, base - y - 56, [150, 160, 178]);
  rect(cx - 92, base - 12, 184, 8, C.navy);
  rect(cx - 92, base - 4, 184, 6, C.grey);
  // scales of justice, centre
  const sx = x + w / 2 + 6;
  line(sx, y + 22, sx, y + 78, 5, C.gold);
  line(sx - 42, y + 30, sx + 42, y + 30, 5, C.gold);
  circle(sx, y + 20, 6, C.gold);
  for (const sgn of [-1, 1]) {
    const pxp = sx + sgn * 42;
    line(pxp, y + 30, pxp - 16, y + 58, 3, C.gold);
    line(pxp, y + 30, pxp + 16, y + 58, 3, C.gold);
    arc(pxp, y + 52, 17, 5, 0.15 * Math.PI, 0.85 * Math.PI, C.gold);
  }
  rect(x, y + h - 10, w, 10, C.navy);
}
function sceneChina(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, [52, 58, 74]);
  // hills
  poly([[x, y + h], [x, y + 34], [x + 120, y + 6], [x + 250, y + 30], [x + w, y + 10], [x + w, y + h]], [74, 96, 84]);
  // tunnel mouth
  const cx = x + w / 2, ty = y + 18;
  poly([[cx - 150, y + h], [cx - 150, ty + 52], [cx - 96, ty + 8], [cx + 96, ty + 8],
        [cx + 150, ty + 52], [cx + 150, y + h]], [150, 152, 158]);
  poly([[cx - 122, y + h], [cx - 122, ty + 54], [cx - 78, ty + 24], [cx + 78, ty + 24],
        [cx + 122, ty + 54], [cx + 122, y + h]], [18, 18, 24]);
  // road
  poly([[cx - 122, y + h], [cx - 40, y + h - 44], [cx + 40, y + h - 44], [cx + 122, y + h]], [70, 72, 80]);
  line(cx, y + h - 40, cx, y + h - 4, 5, C.yellow);
  // burning truck
  const tx = cx - 58, tyy = y + h - 62;
  rect(tx, tyy, 74, 40, [196, 60, 44]);
  rect(tx + 74, tyy + 12, 30, 28, [224, 224, 228]);
  rect(tx + 80, tyy + 16, 18, 13, C.sky);
  circle(tx + 18, tyy + 44, 10, C.black); circle(tx + 86, tyy + 44, 10, C.black);
  circle(tx + 18, tyy + 44, 4, C.lgrey); circle(tx + 86, tyy + 44, 4, C.lgrey);
  flame(tx + 16, tyy - 8, 30, C.orange); flame(tx + 44, tyy - 16, 38, C.red);
  flame(tx + 66, tyy - 6, 26, C.orange); flame(tx + 44, tyy - 10, 20, C.yellow);
  // smoke
  for (const [sx, sy, r] of [[cx - 86, ty + 18, 13], [cx - 52, ty + 8, 16], [cx - 14, ty + 12, 13], [cx + 22, ty + 20, 10]] as const)
    circle(sx, sy, r, [40, 40, 48], 0.65);
}
function scenePakistan(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, [238, 214, 170]);
  circle(x + w - 58, y + 30, 20, C.orange);
  // copper mountains
  poly([[x, y + h], [x + 90, y + 22], [x + 190, y + h]], [158, 104, 66]);
  poly([[x + 120, y + h], [x + 250, y + 8], [x + 390, y + h]], [186, 124, 74]);
  poly([[x + 300, y + h], [x + 410, y + 34], [x + w, y + h]], [140, 92, 58]);
  poly([[x + 228, y + 30], [x + 250, y + 8], [x + 274, y + 32], [x + 258, y + 40], [x + 244, y + 34]], C.white);
  // terraced mine benches
  for (let i = 0; i < 4; i++)
    line(x + 162 + i * 8, y + 62 + i * 14, x + 338 - i * 8, y + 62 + i * 14, 7, [104, 62, 36]);
  // mine entrance + tracks
  const mx = x + 86, my = y + h - 46;
  poly([[mx - 34, y + h], [mx - 34, my + 14], [mx, my - 12], [mx + 34, my + 14], [mx + 34, y + h]], [60, 44, 32]);
  poly([[mx - 22, y + h], [mx - 22, my + 16], [mx, my - 2], [mx + 22, my + 16], [mx + 22, y + h]], C.black);
  line(mx - 8, y + h, mx - 26, y + h - 2, 4, C.grey);
  line(mx + 8, y + h, mx + 26, y + h - 2, 4, C.grey);
  // warning triangle
  const wx = x + w - 74, wy = y + h - 58;
  poly([[wx, wy], [wx + 34, wy + 52], [wx - 34, wy + 52]], C.yellow);
  poly([[wx, wy + 9], [wx + 25, wy + 47], [wx - 25, wy + 47]], C.white);
  rect(wx - 3, wy + 20, 6, 17, C.red); circle(wx, wy + 43, 3.4, C.red);
  rect(x, y + h - 8, w, 8, [120, 76, 46]);
}
function sceneHormuz(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, [196, 224, 240]);
  circle(x + 52, y + 28, 18, C.yellow);
  // headlands
  poly([[x, y + 78], [x + 96, y + 52], [x + 150, y + 78]], [196, 160, 110]);
  poly([[x + w, y + 78], [x + w - 110, y + 48], [x + w - 168, y + 78]], [196, 160, 110]);
  // sea
  rect(x, y + 76, w, h - 76, C.sea);
  for (let i = 0; i < 9; i++)
    arc(x + 34 + i * 52, y + 96 + (i % 3) * 12, 13, 3.4, Math.PI * 1.05, Math.PI * 1.95, [170, 214, 240]);
  // tanker
  const tx = x + 66, ty = y + h - 42;
  poly([[tx, ty], [tx + 168, ty], [tx + 148, ty + 20], [tx + 18, ty + 20]], C.darkred);
  rect(tx + 16, ty - 12, 120, 12, [90, 96, 108]);
  rect(tx + 126, ty - 30, 26, 30, C.white);
  rect(tx + 131, ty - 25, 16, 8, C.navy);
  // sea mine
  const mx = x + w - 96, my = y + h - 30;
  for (let k = 0; k < 8; k++) {
    const t = k * Math.PI / 4;
    line(mx, my, mx + 21 * Math.cos(t), my + 21 * Math.sin(t), 5, C.black);
    circle(mx + 22 * Math.cos(t), my + 22 * Math.sin(t), 4, C.black);
  }
  circle(mx, my, 14, [44, 48, 58]);
  // F-16 silhouette, nose down-right with smoke trail
  const jx = x + 238, jy = y + 30;
  pline([[x + 96, y + 8], [jx - 84, jy - 14]], 8, [120, 128, 140], 0.55);
  pline([[x + 96, y + 17], [jx - 84, jy - 4]], 6, [90, 98, 112], 0.5);
  poly([[jx - 72, jy - 10], [jx + 52, jy + 16], [jx + 84, jy + 26], [jx + 48, jy + 28],
        [jx - 4, jy + 20], [jx - 30, jy + 40], [jx - 48, jy + 40], [jx - 40, jy + 16],
        [jx - 68, jy + 10]], [52, 64, 86]);
  poly([[jx - 68, jy - 10], [jx - 90, jy - 32], [jx - 70, jy - 33], [jx - 46, jy - 12]], [52, 64, 86]);
  ellipse(jx + 22, jy + 15, 20, 7, C.sky);
  flame(jx - 78, jy - 4, 15, C.orange);
  // rescue parachute
  const pxp = x + w - 150, pyp = y + 30;
  arc(pxp, pyp + 8, 24, 9, Math.PI, 2 * Math.PI, C.red);
  line(pxp - 22, pyp + 8, pxp, pyp + 34, 2.6, C.ink);
  line(pxp + 22, pyp + 8, pxp, pyp + 34, 2.6, C.ink);
  circle(pxp, pyp + 40, 6, C.ink);
  line(pxp, pyp + 46, pxp, pyp + 60, 5, C.ink);
}
function sceneMarkets(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, [26, 30, 48]);
  // grid
  for (let i = 1; i < 6; i++) line(x + i * w / 6, y + 8, x + i * w / 6, y + h - 8, 1.6, [58, 66, 92]);
  for (let i = 1; i < 4; i++) line(x + 8, y + i * h / 4, x + w - 8, y + i * h / 4, 1.6, [58, 66, 92]);
  // chip
  const cx = x + 104, cy = y + h / 2;
  for (let i = 0; i < 5; i++) {
    const o = -36 + i * 18;
    rect(cx + o - 3, cy - 58, 6, 16, C.gold); rect(cx + o - 3, cy + 42, 6, 16, C.gold);
    rect(cx - 58, cy + o - 3, 16, 6, C.gold); rect(cx + 42, cy + o - 3, 16, 6, C.gold);
  }
  rect(cx - 44, cy - 44, 88, 88, [44, 120, 84]);
  rect(cx - 44, cy - 44, 88, 88, C.green, 0); // keep shape order simple
  rect(cx - 30, cy - 30, 60, 60, [30, 92, 62]);
  text("AI", cx, cy - 17, 34, C.white, 0.2, "c");
  // falling chart
  const pts = [[x + 196, y + 26], [x + 262, y + 44], [x + 306, y + 34], [x + 362, y + 72], [x + 424, y + 104]];
  pline(pts, 8, C.red);
  for (const p of pts) circle(p[0], p[1], 7, C.white);
  poly([[x + 424, y + 104], [x + 398, y + 100], [x + 414, y + 80]], C.red);
  // bitcoin coin, cracked / dropping
  const bx = x + w - 52, by = y + 40;
  circle(bx, by, 27, C.gold); ring(bx, by, 21, 3.4, [176, 128, 32]);
  text("B", bx, by - 15, 30, [120, 84, 16], 0.22, "c");
  line(bx - 8, by - 26, bx + 2, by - 6, 3.4, [120, 84, 16]);
  line(bx + 2, by - 6, bx - 6, by + 12, 3.4, [120, 84, 16]);
  line(bx - 6, by + 12, bx + 6, by + 26, 3.4, [120, 84, 16]);
}
function sceneUkraine(x: number, y: number, w: number, h: number) {
  rect(x, y, w, h, [206, 222, 238]);
  // Ukrainian flag band in sky
  rect(x, y, w, 13, [36, 96, 178]); rect(x, y + 13, w, 13, C.yellow);
  // skyline
  const base = y + h - 12;
  const blocks: [number, number, number][] = [[18, 52, 58], [76, 40, 42], [122, 58, 70], [188, 42, 48],
    [238, 64, 76], [310, 44, 52], [362, 56, 66], [424, 40, 44]];
  for (const [ox, bw, bh] of blocks) {
    rect(x + ox, base - bh, bw, bh, [88, 100, 122]);
    for (let r = 0; r < Math.floor(bh / 18); r++)
      for (let c = 0; c < Math.floor(bw / 16); c++)
        if ((r * 3 + c + ox) % 3 !== 0)
          rect(x + ox + 7 + c * 16, base - bh + 8 + r * 18, 8, 10, [250, 226, 150]);
  }
  // golden dome
  const dx = x + 268;
  rect(dx - 20, base - 78, 40, 18, [240, 238, 230]);
  arc(dx, base - 74, 17, 14, Math.PI, 2 * Math.PI, C.gold);
  line(dx, base - 88, dx, base - 96, 4, C.gold);
  // missile arc + burst
  const mx = x + 152, my = y + 48;
  for (let s = 0; s <= 20; s += 2) {
    const t = s / 20;
    const qx = (1 - t) * (1 - t) * (x + 16) + 2 * (1 - t) * t * (x + 66) + t * t * mx;
    const qy = (1 - t) * (1 - t) * (y + 34) + 2 * (1 - t) * t * (y + 30) + t * t * my;
    circle(qx, qy, 3.2, [240, 240, 244]);
  }
  poly([[mx + 26, my + 12], [mx - 12, my - 8], [mx - 24, my + 8], [mx - 6, my + 18]], [52, 64, 86]);
  flame(mx - 30, my + 2, 14, C.orange);
  // shield
  const sx = x + w - 62, sy = y + 66;
  poly([[sx - 26, sy - 26], [sx + 26, sy - 26], [sx + 26, sy + 6], [sx, sy + 34], [sx - 26, sy + 6]], C.teal);
  poly([[sx - 18, sy - 18], [sx + 18, sy - 18], [sx + 18, sy + 4], [sx, sy + 24], [sx - 18, sy + 4]], [36, 96, 178]);
  rect(x, base, w, 12, [70, 80, 96]);
}

// ---------- layout ----------
rect(0, 0, W, H, C.cream);
// masthead
rect(0, 0, W, 118, C.navy);
text("WORLD NEWS - ONE DAY", 512, 8, 16, C.gold, 0.17, "c");
text("THE WORLD TODAY", 512, 38, 56, C.white, 0.19, "c");
rect(212, 104, 600, 3, C.gold);
// date band
rect(0, 118, W, 48, C.red);
text("SUNDAY 6 DECEMBER 2026", 512, 126, 33, C.white, 0.2, "c");
// globe marks flanking masthead
for (const gx of [66, 958]) {
  ring(gx, 62, 40, 4, C.gold);
  line(gx - 40, 62, gx + 40, 62, 3.2, C.gold);
  line(gx, 22, gx, 102, 3.2, C.gold);
  let prev: number[] | null = null;
  for (let s2 = 0; s2 <= 40; s2++) {
    const t = (s2 / 40) * 2 * Math.PI;
    const p = [gx + 18 * Math.cos(t), 62 + 40 * Math.sin(t)];
    if (prev) line(prev[0], prev[1], p[0], p[1], 3, C.gold);
    prev = p;
  }
}

interface Panel {
  tag: string; tagCol: Col; scene: (x: number, y: number, w: number, h: number) => void;
  head: string[]; sub: string[];
}
const panels: Panel[] = [
  { tag: "USA - AMERICAS", tagCol: C.navy, scene: sceneUSA,
    head: ["FORT HOOD ATTACKER", "EXECUTED BY FIRING SQUAD"],
    sub: ["NIDAL HASAN - FIRST SUCH US", "MILITARY EXECUTION IN DECADES"] },
  { tag: "CHINA - ASIA", tagCol: C.darkred, scene: sceneChina,
    head: ["TUNNEL TRUCK FIRE", "KILLS 26 IN FUJIAN"],
    sub: ["BLAZE IN EXPRESSWAY TUNNEL", "IN EASTERN CHINA"] },
  { tag: "PAKISTAN - SOUTH ASIA", tagCol: C.brown, scene: scenePakistan,
    head: ["MINE ATTACK, HOSTAGES", "TAKEN; SEVERAL KILLED"],
    sub: ["MILITANTS HIT BARRICK COPPER-", "GOLD MINE IN BALOCHISTAN"] },
  { tag: "STRAIT OF HORMUZ - GULF", tagCol: C.sea, scene: sceneHormuz,
    head: ["F-16 DOWN NEAR HORMUZ", "US PILOT RESCUED"],
    sub: ["TANKERS REPORTED TO HAVE", "HIT MINES IN THE STRAIT"] },
  { tag: "TECH + MARKETS", tagCol: C.purple, scene: sceneMarkets,
    head: ["NVIDIA TURMOIL;", "BITCOIN BELOW $50,000"],
    sub: ["JENSEN HUANG GRILLED BY", "CONGRESS; SHARES PLUNGE"] },
  { tag: "UKRAINE - EUROPE", tagCol: C.teal, scene: sceneUkraine,
    head: ["UK: 600,000+ RUSSIAN", "TROOPS KILLED IN WAR"],
    sub: ["SPY CHIEF GIVES THE TOLL;", "KYIV STRIKES REPORTED"] },
];

const MX = 22, GAP = 16, PY = 176, PW = (W - MX * 2 - GAP) / 2, PH = 252;
panels.forEach((p, i) => {
  const x = MX + (i % 2) * (PW + GAP);
  const y = PY + Math.floor(i / 2) * (PH + 12);
  rect(x + 4, y + 5, PW, PH, [216, 206, 184]);            // shadow
  rect(x, y, PW, PH, C.paper);
  rect(x, y, PW, 30, p.tagCol);
  text(p.tag, x + 14, y + 6, 19, C.white, 0.18);
  text(String(i + 1), x + PW - 16, y + 5, 21, C.gold, 0.2, "r");
  withClip(x + 2, y + 32, PW - 4, 104, () => p.scene(x + 2, y + 32, PW - 4, 104));
  rect(x, y + 136, PW, 3, p.tagCol);
  let ty = y + 145;
  for (const lineTxt of p.head) { text(lineTxt, x + 14, ty, 26, C.ink, 0.165); ty += 31; }
  ty += 1;
  for (const lineTxt of p.sub) { text(lineTxt, x + 14, ty, 17.5, [74, 80, 94], 0.15); ty += 22; }
});

// footer ticker: two more of the day's stories
const FY = PY + 3 * PH + 2 * 12 + 10;
rect(0, FY, W, H - FY, C.navy);
rect(0, FY, W, 5, C.gold);
text("ALSO: HOUTHIS THREATEN RIYADH; SAUDI-LED COALITION RESPONDS", 512, FY + 10, 18, C.white, 0.17, "c");
text("DOHA FORUM 2026 UNDER WAY IN QATAR", 512, FY + 34, 18, C.gold, 0.17, "c");

// ---------- downsample + PNG encode ----------
const raw = Buffer.alloc(H * (1 + W * 3));
for (let j = 0; j < H; j++) {
  raw[j * (1 + W * 3)] = 0; // filter: none
  for (let i = 0; i < W; i++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
      const k = ((j * SS + dy) * CW + i * SS + dx) * 3;
      r += buf[k]; g += buf[k + 1]; b += buf[k + 2];
    }
    const o = j * (1 + W * 3) + 1 + i * 3, n = SS * SS;
    raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = process.env.ENTRY_OUTPUT || "/output/entry.png";
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
