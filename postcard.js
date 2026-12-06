import { createScene, projectPhoto } from './scene.js';

function surface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function makeBackdrop(width, height) {
  const canvas = surface(width, height);
  const ctx = canvas.getContext('2d');
  ctx.scale(width, height);
  const glow = ctx.createRadialGradient(0.51, 0.41, 0, 0.51, 0.41, 0.81);
  glow.addColorStop(0, '#302652');
  glow.addColorStop(0.3, '#1b1730');
  glow.addColorStop(0.59, '#0c0a19');
  glow.addColorStop(1, '#05050d');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1, 1);
  return canvas;
}

function makeGreeting(width, height, { title, message }) {
  const canvas = surface(width, height);
  const ctx = canvas.getContext('2d');
  const portrait = width < height;
  const textSize = portrait ? width * 0.13 : Math.min(width * 0.081, height * 0.15);
  const x = portrait ? width * 0.5 : width * 0.043;
  const y = portrait ? height * 0.87 : height * 0.75;
  ctx.fillStyle = '#f7e6d5';
  ctx.textAlign = portrait ? 'center' : 'left';
  ctx.shadowColor = '#120a20';
  ctx.shadowBlur = Math.max(2, height * 0.008);
  ctx.font = textSize + 'px "Great Vibes", cursive';
  if (portrait) {
    ctx.fillText(title.join(' '), x, y, width * 0.87);
  } else {
    title.forEach((word, index) => {
      ctx.fillText(word, x + index * textSize * 0.24, y + (index - title.length + 1) * textSize * 0.77, width * 0.37);
    });
  }
  const noteSize = portrait ? width * 0.034 : Math.min(width * 0.016, height * 0.03);
  ctx.fillStyle = '#e0d1d5';
  ctx.font = noteSize + 'px "Songti SC", serif';
  ctx.fillText(message, x, y + textSize * 0.49, width * (portrait ? 0.93 : 0.40));
  return canvas;
}

function drawPhoto(ctx, { image, x, y, size, angle, horizontal, opacity }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle * Math.PI / 180);
  ctx.scale(size / 92 * horizontal, size / 92);
  ctx.globalAlpha = opacity;
  ctx.fillStyle = '#fbf1ec';
  ctx.fillRect(-46, -51, 92, 102);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, -41, -46, 82, 82);
  ctx.fillStyle = '#9e7c77';
  ctx.font = '7px sans-serif';
  ctx.fillText('✦', -39, 46);
  ctx.restore();
}

export async function createPostcard(maxLongEdge, view) {
  const { width, height, cards, greeting, spin, tilt, spread, flash, time } = view;
  const scale = maxLongEdge / Math.max(width, height);
  const even = (value) => Math.max(2, 2 * Math.round(value / 2));
  const canvas = surface(even(width * scale), even(height * scale));
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error('当前浏览器无法创建画面。');
  const photos = cards.map(({ tree, galaxy, button }) => ({ tree, galaxy, image: button.querySelector('img') }));
  await Promise.all(photos.map(({ image }) => image.decode()));
  await document.fonts?.load('32px "Great Vibes"').catch(() => {});
  const particles = surface(1, 1);
  const effects = surface(1, 1);
  const scene = createScene(particles, effects);
  const compact = width < 650 && width < height;
  scene.resize(width, height, width * (compact ? 0.5 : 0.517), height * (compact ? 0.46 : 0.465), scale);
  const backdrop = makeBackdrop(canvas.width, canvas.height);
  const lettering = makeGreeting(canvas.width, canvas.height, greeting);
  function draw(seconds) {
    const state = { width, height, time: time + seconds, spin: spin + seconds * 0.105, tilt, spread, flash: flash * Math.exp(-seconds * 3) };
    scene.render(state);
    ctx.drawImage(backdrop, 0, 0);
    // The WebGL drawing buffer is valid in this render turn, before the browser presents it.
    ctx.drawImage(particles, 0, 0, canvas.width, canvas.height);
    ctx.drawImage(effects, 0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(canvas.width / width, canvas.height / height);
    const poses = photos.map((card, i) => ({ image: card.image, ...projectPhoto(card, i, photos.length, scene, state) }));
    for (const pose of poses.sort((a, b) => a.depth - b.depth)) {
      if (pose.visible) drawPhoto(ctx, pose);
    }
    ctx.restore();
    ctx.drawImage(lettering, 0, 0);
  }
  function dispose() {
    particles.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
    for (const layer of [particles, effects, backdrop, lettering, canvas]) {
      layer.width = layer.height = 1;
    }
  }
  try {
    draw(0);
    return { canvas, draw, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
