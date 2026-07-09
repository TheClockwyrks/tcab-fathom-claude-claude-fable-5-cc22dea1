// Loads the provided sprite sheets from assets/ via the bundler, so every
// frame URL is emitted by Vite and resolves page-relative at any base path
// (specs/assets.md). Also prepares runtime-tinted copies of the grayscale
// sonar-pulse sheet and a few prerendered glow sprites.

const FRAME_URLS = import.meta.glob('../assets/*/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const sheets = {
  glimmerfin: [], // forager, 8 frames
  lanternjaw: [], // the Lure, 16 frames
  gloamfin: [], // the Listener, 8 frames
  flarefish: [], // the Flarefish, 8 frames
  'sonar-pulse': [], // effect, 8 frames 128x128
  'flare-bloom': [], // effect, 8 frames 128x128
  'trench-walls': [], // tiles, 19 frames
};

// sonar-pulse frames multiplied by each emitter's color (specs/assets.md).
export const sonarTinted = { forager: [], listener: [] };

export const glows = {}; // prerendered radial glow canvases by name

function tintFrame(img, color) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, 0, 0);
  return c;
}

function makeGlow(size, color, stops) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [t, a] of stops) grad.addColorStop(t, color + toHex2(a));
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

const toHex2 = (a) =>
  Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0');

export async function loadAssets() {
  const jobs = [];
  for (const [path, url] of Object.entries(FRAME_URLS)) {
    const m = path.match(/assets\/([^/]+)\/(\d+)\.png$/);
    if (!m || !(m[1] in sheets)) continue;
    const [, folder, index] = m;
    const img = new Image();
    img.src = url;
    sheets[folder][Number(index)] = img;
    jobs.push(img.decode());
  }
  await Promise.all(jobs);

  for (const frame of sheets['sonar-pulse']) {
    sonarTinted.forager.push(tintFrame(frame, '#5ef2ff'));
    sonarTinted.listener.push(tintFrame(frame, '#c46bff'));
  }

  glows.plankton = makeGlow(28, '#b8f5c8', [
    [0, 0.9],
    [0.25, 0.5],
    [0.6, 0.14],
  ]);
  glows.forager = makeGlow(256, '#46f0e0', [
    [0, 0.55],
    [0.2, 0.3],
    [0.55, 0.1],
  ]);
  glows.lure = makeGlow(48, '#ffd166', [
    [0, 0.95],
    [0.3, 0.45],
  ]);
  glows.listener = makeGlow(64, '#c46bff', [
    [0, 0.6],
    [0.4, 0.22],
  ]);
  glows.flarefish = makeGlow(64, '#ff7a59', [
    [0, 0.6],
    [0.4, 0.22],
  ]);
  glows.drifter = makeGlow(72, '#9adcff', [
    [0, 0.7],
    [0.35, 0.3],
  ]);
}
