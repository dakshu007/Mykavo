/**
 * The little world behind the answer-style slider: a grass field for Simple,
 * snow for Balanced, fire for Technical. Drawn as pixels into a small image
 * that the page scales up, in the same pixel art as Kavo. A position between
 * two styles shows both worlds, so dragging melts one into the next. Pure
 * maths on a byte array: no DOM here, and only run while the slider is seen.
 */

export const SCENE_W = 132;
export const SCENE_H = 46;

type Rgb = readonly [number, number, number];

const GROUND = SCENE_H - 9;

/** Black, through deep red and orange, to pale yellow. */
const FIRE: readonly Rgb[] = Array.from({ length: 37 }, (_, i) => {
  const t = i / 36;
  return [Math.min(255, 20 + 330 * t), Math.min(255, Math.max(0, 300 * t - 45)), Math.min(230, Math.max(8, 620 * t - 420))] as const;
});

/** How much of each world shows at a slider position from 0 to 2. */
export function sceneWeights(pos: number): readonly [number, number, number] {
  const p = Math.min(2, Math.max(0, pos));
  return [Math.max(0, 1 - p), 1 - Math.abs(p - 1), Math.max(0, p - 1)];
}

/** The nearest of the three stops. */
export function nearestStop(pos: number): 0 | 1 | 2 {
  return Math.min(2, Math.max(0, Math.round(pos))) as 0 | 1 | 2;
}

export interface Scene {
  /** Moves the world on by one frame and paints it. */
  step: (pos: number) => void;
  /** RGBA, SCENE_W by SCENE_H. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

export function createScene(random: () => number = Math.random): Scene {
  const pixels = new Uint8ClampedArray(SCENE_W * SCENE_H * 4);
  const heat = new Uint8Array(SCENE_W * SCENE_H);
  const flakes = Array.from({ length: 46 }, () => ({ x: random() * SCENE_W, y: random() * GROUND, v: 0.16 + random() * 0.34, s: random() * 6.3 }));
  const embers = Array.from({ length: 12 }, () => ({ x: random() * SCENE_W, y: random() * SCENE_H, v: 0.3 + random() * 0.6 }));
  const blades = Array.from({ length: SCENE_W }, () => ({ h: 2 + Math.floor(random() * 6), tone: random(), s: random() * 6.3 }));
  const flowers = Array.from({ length: 7 }, (_, i) => ({ x: Math.floor(8 + i * 18 + random() * 8), colour: i % 3 }));
  let t = 0;

  const hill = (x: number, height: number, length: number, shift: number) => GROUND - height * (0.5 + 0.5 * Math.sin(x / length + shift));

  function burn(strength: number) {
    // The bottom row is the source; every pixel cools a little on its way up.
    for (let x = 0; x < SCENE_W; x++) heat[(SCENE_H - 1) * SCENE_W + x] = Math.round(36 * strength);
    for (let y = 1; y < SCENE_H; y++) {
      for (let x = 0; x < SCENE_W; x++) {
        const from = heat[y * SCENE_W + x]!;
        const r = random();
        const to = (y - 1) * SCENE_W + ((x - Math.floor(r * 3) + 1 + SCENE_W) % SCENE_W);
        heat[to] = Math.max(0, from - (random() < 0.8 ? 1 : 0) - (r > 0.66 ? 1 : 0));
      }
    }
  }

  function step(pos: number) {
    t += 1;
    const [field, snow, fire] = sceneWeights(pos);
    if (fire > 0) burn(Math.min(1, 0.45 + fire * 0.55));
    const wind = Math.sin(t / 26);

    const paint = (x: number, y: number, c: Rgb) => {
      const px = Math.round(x);
      const py = Math.round(y);
      if (px < 0 || py < 0 || px >= SCENE_W || py >= SCENE_H) return;
      const i = (py * SCENE_W + px) * 4;
      pixels[i] = c[0];
      pixels[i + 1] = c[1];
      pixels[i + 2] = c[2];
    };
    const blend = (x: number, y: number, c: Rgb, a: number) => {
      const px = Math.round(x);
      const py = Math.round(y);
      if (a <= 0 || px < 0 || py < 0 || px >= SCENE_W || py >= SCENE_H) return;
      const i = (py * SCENE_W + px) * 4;
      for (let k = 0; k < 3; k++) pixels[i + k] = pixels[i + k]! + (c[k]! - pixels[i + k]!) * a;
    };

    // Sky, hills and ground of all three worlds, mixed by weight.
    for (let y = 0; y < SCENE_H; y++) {
      const d = y / SCENE_H;
      for (let x = 0; x < SCENE_W; x++) {
        let a: Rgb = [150 + 70 * d, 212 + 24 * d, 246 - 10 * d];
        if (y > hill(x, 13, 21, 1)) a = [142, 205, 116];
        if (y > hill(x, 7, 14, 4)) a = [103, 180, 82];
        if (y >= GROUND) a = [74, 154, 62];
        let b: Rgb = [64 + 66 * d, 92 + 72 * d, 146 + 60 * d];
        if (y > hill(x, 15, 17, 2.4)) b = [150, 178, 214];
        if (y > hill(x, 8, 24, 0.6)) b = [205, 221, 240];
        if (y >= GROUND) b = [240, 246, 253];
        const c = FIRE[heat[y * SCENE_W + x]!]!;
        paint(x, y, [
          a[0] * field + b[0] * snow + c[0] * fire,
          a[1] * field + b[1] * snow + c[1] * fire,
          a[2] * field + b[2] * snow + c[2] * fire,
        ]);
      }
    }

    if (field > 0) {
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 17) blend(112 + x, 10 + y, [255, 212, 0], field);
      blades.forEach((b, x) => {
        for (let k = 0; k < b.h; k++) {
          const lean = (k / b.h) * (1.7 * wind + Math.sin(t / 13 + b.s + x / 9));
          blend(x + lean, GROUND - k, b.tone > 0.5 ? [58, 138, 50] : [120, 196, 84], field);
        }
      });
      flowers.forEach((f) => {
        const x = f.x + 1.2 * wind;
        const colour: Rgb = f.colour === 0 ? [255, 212, 0] : f.colour === 1 ? [255, 255, 255] : [240, 98, 110];
        for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) blend(x + dx!, GROUND - 7 + dy!, colour, field);
        blend(x, GROUND - 7, [190, 120, 0], field);
      });
    }
    if (snow > 0) {
      for (const [x, size] of [[14, 13], [27, 9], [104, 12], [121, 15]] as const) {
        for (let row = 0; row < size; row++) {
          const half = Math.floor((row % 5) / 1.4 + row / 4);
          for (let dx = -half; dx <= half; dx++) blend(x + dx, GROUND - size + row, row % 5 < 1 || dx === -half ? [236, 243, 252] : [44, 92, 88], snow);
        }
      }
      for (const f of flakes) {
        f.y += f.v;
        if (f.y > GROUND + 2) {
          f.y = -1;
          f.x = random() * SCENE_W;
        }
        blend((f.x + 3 * Math.sin(t / 34 + f.s) + SCENE_W) % SCENE_W, f.y, [255, 255, 255], snow * (f.v > 0.34 ? 1 : 0.7));
      }
    }
    if (fire > 0) {
      for (const e of embers) {
        e.y -= e.v;
        if (e.y < 0) {
          e.y = SCENE_H - 8;
          e.x = random() * SCENE_W;
        }
        blend(e.x + 2 * Math.sin(t / 9 + e.v * 20), e.y, [255, 196, 84], fire * Math.min(1, e.y / 18));
      }
    }
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  }

  return { step, pixels };
}
