import { createScene, projectPhoto } from './scene.js';
import { createGestureControls, PALM_TRACKING_GRACE_MS } from './gestures.js';
import { addPhotos, loadPhotos, MAX_PHOTOS, resetPhotos } from './photos.js';

const byId = (id) => document.getElementById(id);
const experience = byId('experience');
const sceneElement = byId('scene');
const photoLayer = byId('photos');
const shapeToggle = byId('shape-toggle');
const uploadButton = byId('upload');
const input = byId('photo-input');
const resetButton = byId('reset-photos');
const fullscreen = byId('fullscreen');
const mouseMode = byId('mouse-mode');
const gestureMode = byId('gesture-mode');
const cameraStatus = byId('camera-status');
const handCanvas = byId('hand-landmarks');
const notice = byId('notice');
const dialog = byId('photo-dialog');
const focusCard = dialog.querySelector('.focus-card');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const coarsePointer = matchMedia('(pointer: coarse)');
const scene = createScene(byId('particles'), byId('effects'));
const centeredPhoto = { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 1 };
const palmEdgeStart = 0.15;
const palmEdgeStop = 0.10;
const palmEdgeWidth = 0.20;

const treePositions = [
  [-0.12, 0.99, 0.37], [0.31, 0.55, 0.43], [-0.52, 0.18, 0.06],
  [0.61, -0.27, 0.53], [-0.62, -0.78, 0.27], [0.23, -1.04, 0.86],
];
const galaxyPositions = [
  [-1.51, 0.73, 0.58], [1.48, 0.88, 0.45], [-1.69, -0.46, 0.89],
  [1.52, -0.54, 0.95], [-0.47, -0.96, 1.28], [0.63, 0.02, -0.98],
];
const handLines = [
  [0,1], [1,2], [2,3], [3,4], [0,5], [5,6], [6,7], [7,8],
  [5,9], [9,10], [10,11], [11,12], [9,13], [13,14], [14,15], [15,16],
  [13,17], [0,17], [17,18], [18,19], [19,20],
];
const cameraText = {
  loading: '正在开启摄像头…',
  preparing: '正在加载手势识别…',
  searching: '举起一只手，手心朝向镜头',
  active: '已识别手势',
};
const cameraFailure = {
  denied: '摄像头权限未开启。允许访问后，再点一次「手势」。',
  unavailable: '未检测到摄像头，或当前网页无法访问摄像头。可使用鼠标或触屏。',
  error: '手势识别暂时无法启动，可以继续用鼠标或触屏。',
};

const handCursor = document.createElement('div');
handCursor.className = 'hand-cursor';
handCursor.hidden = true;
handCursor.setAttribute('aria-hidden', 'true');
experience.append(handCursor);

let mode = 'mouse';
let cameraState = 'off';
let gestureRequest = 0;
let cards = [];
let width = 1;
let height = 1;
let spin = 0.09;
let targetSpin = spin;
let tilt = 0.01;
let targetTilt = tilt;
let velocity = 0;
let palmOriginX = null;
let palmTurnSide = 0;
let palmTurnRate = 0;
let lastPalmSample = -Infinity;
let spread = 0;
let targetSpread = 0;
let flash = 0;
let pointer = null;
let ignoreClickUntil = 0;
let lastTime = 0;
let photoFocus = null;
let lastRelease = -Infinity;
let noticeTimer;
let dragDepth = 0;
let busy = false;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mix = (start, end, amount) => start + (end - start) * amount;

function updateCalendar() {
  const now = new Date();
  let year = now.getFullYear();
  const utcToday = Date.UTC(year, now.getMonth(), now.getDate());
  if (utcToday > Date.UTC(year, 11, 25)) year += 1;
  const days = (Date.UTC(year, 11, 25) - utcToday) / 86400000;
  byId('calendar').textContent = days ? `12.25 · 还有 ${days} 天` : '12.25 · 圣诞快乐';
}

function resize() {
  width = experience.clientWidth;
  height = experience.clientHeight;
  const portrait = width < 650 && width < height;
  scene.resize(width, height, width * (portrait ? 0.5 : 0.517), height * (portrait ? 0.46 : 0.465));
  if (cameraState === 'active') drawHand([]);
}

function notify(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 4600);
}

function changeShape(expanded) {
  const next = Number(expanded);
  if (next !== targetSpread) flash = 0.85;
  targetSpread = next;
  shapeToggle.setAttribute('aria-pressed', String(expanded));
  shapeToggle.querySelector('span').textContent = expanded ? '聚成圣诞树' : '散开星河';
  shapeToggle.querySelector('use').setAttribute('href', expanded ? '#i-tree' : '#i-star');
  photoLayer.setAttribute('aria-label', expanded ? '星河中的照片' : '树上的照片');
}

function changeMode(next) {
  mode = next;
  resetPalmTurn();
  document.body.dataset.mode = next;
  mouseMode.setAttribute('aria-pressed', String(next === 'mouse'));
  gestureMode.setAttribute('aria-pressed', String(next === 'gesture'));
  byId('mouse-guide').hidden = next !== 'mouse';
  byId('gesture-guide').hidden = next !== 'gesture';
  if (next === 'mouse') {
    handCursor.hidden = true;
    if (photoFocus?.grabbed) dismissPhoto();
  } else {
    pointer = null;
    velocity = 0;
    sceneElement.classList.remove('dragging');
  }
}

function useMouse() {
  gestureRequest += 1;
  changeMode('mouse');
  hands.stop();
}

async function useGestures() {
  if (mode === 'gesture') return;
  const request = ++gestureRequest;
  changeMode('gesture');
  const enabled = await hands.start();
  if (request === gestureRequest && !enabled && mode === 'gesture') changeMode('mouse');
}

function onCameraStatus(status) {
  cameraState = status;
  const text = cameraText[status];
  if (text) cameraStatus.querySelector('span').textContent = text;
  cameraStatus.classList.toggle('detected', status === 'active');
  if (status !== 'active') {
    resetPalmTurn();
    handCursor.hidden = true;
    drawHand([]);
  }
  if (mode === 'gesture' && cameraFailure[status]) {
    changeMode('mouse');
    notify(cameraFailure[status]);
  }
}

function drawHand(points) {
  const box = handCanvas.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const pixelRatio = Math.min(devicePixelRatio, 2);
  const newWidth = Math.round(box.width * pixelRatio);
  const newHeight = Math.round(box.height * pixelRatio);
  if (handCanvas.width !== newWidth || handCanvas.height !== newHeight) {
    handCanvas.width = newWidth;
    handCanvas.height = newHeight;
  }
  const context = handCanvas.getContext('2d');
  context.clearRect(0, 0, newWidth, newHeight);
  if (points.length < 21 || mode !== 'gesture') {
    handCursor.hidden = true;
    return;
  }

  const coordinate = (point) => [point.x * newWidth, point.y * newHeight * 0.85];
  context.strokeStyle = '#e7c8f1';
  context.fillStyle = '#fff2df';
  context.lineWidth = pixelRatio * 1.1;
  context.lineCap = 'round';
  context.beginPath();
  for (const [start, end] of handLines) {
    context.moveTo(...coordinate(points[start]));
    context.lineTo(...coordinate(points[end]));
  }
  context.stroke();
  for (const point of points) {
    context.beginPath();
    context.arc(...coordinate(point), pixelRatio * 1.65, 0, Math.PI * 2);
    context.fill();
  }

  const x = (points[4].x + points[8].x) * width * 0.5;
  const y = (points[4].y + points[8].y) * height * 0.5;
  handCursor.hidden = dialog.open;
  handCursor.style.transform = `translate3d(${x}px,${y}px,0)`;
}

function resetPalmTurn(origin = null) {
  palmOriginX = origin;
  palmTurnSide = 0;
  palmTurnRate = 0;
  lastPalmSample = -Infinity;
}

function steerWithPalm(x, dx, dy) {
  lastPalmSample = performance.now();
  palmOriginX ??= x;
  const offset = x - 0.5;
  const distanceFromCenter = Math.abs(offset);
  targetTilt = clamp(targetTilt + dy * 1.2, -0.28, 0.28);
  if (!palmTurnSide) {
    targetSpin += dx * 8.6;
    if (distanceFromCenter <= palmEdgeStart) {
      palmOriginX = x;
      return;
    }

    const side = Math.sign(offset);
    if (side * (x - palmOriginX) < 0.025) return;
    palmTurnSide = side;
  }

  const towardEdge = palmTurnSide * offset;
  if (towardEdge <= palmEdgeStop) {
    palmTurnRate = 0;
    // Rearm the swipe only after the palm settles at center or crosses it.
    if ((distanceFromCenter <= palmEdgeStop && dx === 0) || towardEdge < -0.06) resetPalmTurn(x);
    return;
  }

  const edgeStrength = clamp((towardEdge - palmEdgeStop) / palmEdgeWidth, 0, 1);
  palmTurnRate = palmTurnSide * 2.7 * edgeStrength ** 2 * (3 - 2 * edgeStrength);
}

function onGesture({ type, x, y, dx = 0, dy = 0 }) {
  if (byId('postcard-dialog').open) return;
  if (mode !== 'gesture') return;
  if (type === 'move') {
    if (!dialog.open) steerWithPalm(x, dx, dy);
    return;
  }
  if (type === 'move-end') {
    palmTurnRate = 0;
    return;
  }

  resetPalmTurn(type === 'open' ? x : null);
  if (type === 'release') {
    lastRelease = performance.now();
    if (photoFocus?.grabbed) dismissPhoto();
  } else if (type === 'pinch') {
    const card = photoFocus?.closing ? photoFocus.card : nearestPhoto(x * width, y * height);
    if (card) focusPhoto(card, true);
  } else if (type === 'open' && performance.now() - lastRelease > 350) {
    changeShape(true);
  } else if (type === 'fist') {
    if (photoFocus?.grabbed) {
      dismissPhoto().then((returned) => { if (returned) changeShape(false); });
    } else {
      changeShape(false);
    }
  }
}

const hands = createGestureControls({
  video: byId('camera'),
  onGesture,
  onStatus: onCameraStatus,
  onLandmarks: drawHand,
});

function nearestPhoto(x, y) {
  let closest = null;
  let distance = Infinity;
  for (const card of cards) {
    if (!card.visible) continue;
    const d = Math.hypot(x - card.x, y - card.y) - card.size * 0.25;
    if (d < distance) {
      distance = d;
      closest = card;
    }
  }
  return closest;
}

function thumbnailPose(card) {
  if (!card.visible || !card.button.isConnected) {
    return { transform: 'translate3d(0, 12px, 0) rotate(0deg) scale(.94)', opacity: 0 };
  }
  const thumbnail = card.button.getBoundingClientRect();
  const frame = dialog.getBoundingClientRect();
  const offsetX = thumbnail.left + thumbnail.width / 2 - frame.left - frame.width / 2;
  const offsetY = thumbnail.top + thumbnail.height / 2 - frame.top - frame.height / 2;
  const scaleX = card.size * card.horizontal / frame.width;
  const scaleY = card.size * card.button.offsetHeight / card.button.offsetWidth / frame.height;
  return {
    transform: `translate3d(${offsetX}px, ${offsetY}px, 0) rotate(${card.angle}deg) scale(${scaleX}, ${scaleY})`,
    opacity: Number(card.button.style.opacity),
  };
}

function currentPhotoPose() {
  const style = getComputedStyle(focusCard);
  return { transform: style.transform, opacity: style.opacity };
}

function animatePhoto(focus, from, to, duration, easing) {
  focus.animation?.cancel();
  focus.animation = focusCard.animate([from, to], { duration, easing, fill: 'both' });
  return focus.animation;
}

function focusPhoto(card, grabbed = false) {
  if (dialog.open) {
    if (grabbed && photoFocus?.closing) {
      const from = currentPhotoPose();
      photoFocus.grabbed = true;
      photoFocus.closing = null;
      dialog.classList.remove('returning');
      animatePhoto(photoFocus, from, centeredPhoto, 340, 'cubic-bezier(.18, .72, .24, 1)');
    }
    return;
  }
  const focus = { card, grabbed, animation: null, closing: null };
  photoFocus = focus;
  byId('photo-large').src = card.photo.src;
  byId('photo-large').alt = card.photo.name;
  byId('photo-caption').textContent = card.photo.name;
  handCursor.hidden = true;
  resetPalmTurn();
  dialog.showModal();
  card.button.classList.add('focus-source');
  if (!reducedMotion.matches) {
    animatePhoto(focus, thumbnailPose(card), centeredPhoto, 440, 'cubic-bezier(.18, .72, .24, 1)');
  }
}

function clearPhotoFocus() {
  if (!photoFocus) return;
  photoFocus.animation?.cancel();
  photoFocus.card.button.classList.remove('focus-source');
  photoFocus = null;
  dialog.classList.remove('returning');
}

function dismissPhoto() {
  const focus = photoFocus;
  if (!dialog.open || !focus) return Promise.resolve(false);
  if (focus.closing) return focus.closing;
  if (reducedMotion.matches) {
    dialog.close();
    clearPhotoFocus();
    return Promise.resolve(true);
  }

  const from = currentPhotoPose();
  dialog.classList.add('returning');
  const motion = animatePhoto(focus, from, thumbnailPose(focus.card), 340, 'cubic-bezier(.35, .04, .52, 1)');
  focus.closing = motion.finished.then(() => {
    if (photoFocus !== focus || focus.animation !== motion) return false;
    dialog.close();
    clearPhotoFocus();
    return true;
  }, () => false);
  return focus.closing;
}

function getCardPositions(index) {
  if (index < treePositions.length) return [treePositions[index], galaxyPositions[index]];
  const slot = index - treePositions.length;
  const angle = slot * 2.39996 + 2.65;
  const level = ((slot * 9) % 25) / 24;
  const y = 0.67 - level * 1.78;
  const radius = 0.48 + level * 0.55;
  return [
    [Math.cos(angle) * radius, y, Math.sin(angle) * radius],
    [Math.cos(angle) * (1.3 + level * 0.8), y * 1.23, Math.sin(angle) * (1.1 + level * 0.48)],
  ];
}

function mountPhotos(photos) {
  cards = photos.map((photo, index) => {
    const button = document.createElement('button');
    button.className = 'photo';
    button.type = 'button';
    button.setAttribute('aria-label', `查看照片 ${photo.name}`);
    const img = new Image();
    img.src = photo.src;
    img.alt = '';
    img.draggable = false;
    button.append(img);
    const [tree, galaxy] = getCardPositions(index);
    const card = { photo, button, tree, galaxy, visible: false, x: 0, y: 0, size: 0, angle: 0, horizontal: 1 };
    button.addEventListener('click', (event) => {
      if (event.detail === 0 || performance.now() >= ignoreClickUntil) focusPhoto(card);
    });
    return card;
  });
  photoLayer.replaceChildren(...cards.map(({ button }) => button));
  const demos = photos.every((photo) => photo.id.startsWith('demo-'));
  resetButton.hidden = demos;
  byId('photo-count').textContent = `${photos.length} 张${demos ? '示例' : ''}照片`;
}

function moveCards(time) {
  const state = { width, height, time, spin, spread, still: reducedMotion.matches };
  for (const [index, card] of cards.entries()) {
    const pose = projectPhoto(card, index, cards.length, scene, state);
    Object.assign(card, pose);
    const { x, y, size, angle, horizontal, opacity, depth } = pose;
    const badgeScale = size / 92;
    card.button.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) translate(-50%,-50%) rotate(${angle.toFixed(2)}deg) scale(${(badgeScale * horizontal).toFixed(3)},${badgeScale.toFixed(3)})`;
    card.button.style.opacity = opacity.toFixed(2);
    card.button.style.zIndex = depth;
    card.button.style.visibility = card.visible ? 'visible' : 'hidden';
  }
  photoLayer.classList.add('ready');
}

async function receivePhotos(files) {
  if (!files.length || busy) return;
  busy = true;
  uploadButton.disabled = true;
  resetButton.disabled = true;
  try {
    const { photos, added, skipped, persistent } = await addPhotos(files);
    const customCount = photos.filter((photo) => !photo.id.startsWith('demo-')).length;
    mountPhotos(photos);
    const outcome = added ? `已挂上 ${added} 张照片。` : '';
    const rejected = skipped ? (customCount >= MAX_PHOTOS
      ? `最多可保留 ${MAX_PHOTOS} 张，${skipped} 张未加入。`
      : `${skipped} 张图片无法读取。`) : '';
    const storage = added && !persistent ? '浏览器储存不可用，照片仅在本次打开时保留。' : '';
    notify(outcome + rejected + storage);
  } catch {
    notify('照片暂时无法读取，请重新选择。');
  } finally {
    busy = false;
    uploadButton.disabled = false;
    resetButton.disabled = false;
  }
}

function drawFrame(now) {
  const dt = Math.min((now - (lastTime || now)) / 1000, 0.045);
  lastTime = now;
  const animate = !reducedMotion.matches;
  if (mode === 'mouse' && !pointer && !dialog.open) {
    targetSpin += (animate ? 0.105 : 0) * dt + velocity * dt;
    velocity *= Math.exp(-dt * 5.6);
  } else if (mode === 'gesture' && !dialog.open && now - lastPalmSample <= PALM_TRACKING_GRACE_MS) {
    targetSpin += palmTurnRate * dt;
  }
  const spinResponse = mode === 'gesture' ? 17 : 11;
  spin = mix(spin, targetSpin, animate ? 1 - Math.exp(-dt * spinResponse) : 1);
  tilt = mix(tilt, targetTilt, animate ? 1 - Math.exp(-dt * 7.5) : 1);
  spread = mix(spread, targetSpread, animate ? 1 - Math.exp(-dt * 3.8) : 1);
  flash *= animate ? Math.exp(-dt * 3) : 0;
  const time = animate ? now / 1000 : 0;
  scene.render({ time, spin, tilt, spread, flash });
  moveCards(time);
  requestAnimationFrame(drawFrame);
}

byId('open-postcard').addEventListener('click', async () => {
  try {
    const { openPostcard } = await import('./postcard-export.js');
    openPostcard(async (maxLongEdge) => {
      const { createPostcard } = await import('./postcard.js');
      await albumReady;
      return createPostcard(maxLongEdge, {
        width, height, cards: photoLayer.hidden ? [] : cards, spin, tilt, spread, flash,
        time: reducedMotion.matches ? 0 : lastTime / 1000,
        greeting: {
          title: Array.from(document.querySelectorAll('.greeting h1 span'), (node) => node.textContent),
          message: document.querySelector('.greeting p').textContent,
        },
      });
    });
  } catch {
    notify('无法打开贺卡工具，请重试。');
  }
});

shapeToggle.addEventListener('click', () => changeShape(targetSpread === 0));
mouseMode.addEventListener('click', useMouse);
gestureMode.addEventListener('click', useGestures);
uploadButton.addEventListener('click', () => input.click());
input.addEventListener('change', () => {
  const files = Array.from(input.files ?? []);
  input.value = '';
  receivePhotos(files);
});
resetButton.addEventListener('click', async () => {
  if (busy || !confirm('移除这个浏览器里保存的照片，恢复示例照片？')) return;
  busy = true;
  uploadButton.disabled = true;
  resetButton.disabled = true;
  try {
    mountPhotos(await resetPhotos());
    notify('已恢复示例照片。');
  } catch {
    notify('浏览器未能清除已保存的照片。');
  } finally {
    busy = false;
    uploadButton.disabled = false;
    resetButton.disabled = false;
  }
});

fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notify('当前浏览器无法进入全屏。');
  }
});
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? '退出全屏' : '全屏';
  fullscreen.title = label;
  fullscreen.setAttribute('aria-label', label);
});

byId('close-photo').addEventListener('click', dismissPhoto);
dialog.addEventListener('click', (event) => { if (event.target === dialog) dismissPhoto(); });
dialog.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  dismissPhoto();
});
dialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissPhoto();
});
dialog.addEventListener('close', () => { if (!dialog.open) clearPhotoFocus(); });

sceneElement.addEventListener('pointerdown', (event) => {
  if (mode !== 'mouse' || !event.isPrimary || event.button !== 0) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, travel: 0, time: performance.now() };
  velocity = 0;
});
sceneElement.addEventListener('pointermove', (event) => {
  if (pointer?.id !== event.pointerId) return;
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  const now = performance.now();
  pointer.travel += Math.hypot(dx, dy);
  if (!pointer.moved && pointer.travel > 5) {
    pointer.moved = true;
    sceneElement.setPointerCapture(event.pointerId);
    sceneElement.classList.add('dragging');
  }
  if (pointer.moved) {
    const movement = dx * 0.008;
    targetSpin += movement;
    targetTilt = clamp(targetTilt + dy * 0.005, -0.3, 0.3);
    velocity = clamp(movement / Math.max((now - pointer.time) / 1000, 0.01), -3.5, 3.5);
  }
  Object.assign(pointer, { x: event.clientX, y: event.clientY, time: now });
});
function endDrag(event) {
  if (pointer?.id !== event.pointerId) return;
  if (pointer.moved) ignoreClickUntil = performance.now() + 320;
  if (performance.now() - pointer.time > 80) velocity = 0;
  pointer = null;
  sceneElement.classList.remove('dragging');
}
sceneElement.addEventListener('pointerup', endDrag);
sceneElement.addEventListener('pointercancel', endDrag);
sceneElement.addEventListener('lostpointercapture', endDrag);
sceneElement.addEventListener('pointerleave', (event) => {
  if (!pointer?.moved) endDrag(event);
});

window.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || dialog.open || byId('postcard-dialog').open || event.target instanceof HTMLInputElement) return;
  const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (direction) {
    event.preventDefault();
    targetSpin += direction * 0.26;
  } else if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    changeShape(targetSpread === 0);
  }
});

window.addEventListener('dragenter', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  dragDepth += 1;
  experience.classList.add('is-dropping');
});
window.addEventListener('dragover', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) experience.classList.remove('is-dropping');
});
window.addEventListener('drop', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  dragDepth = 0;
  experience.classList.remove('is-dropping');
  receivePhotos(Array.from(event.dataTransfer.files));
});

function updatePointerLabel() {
  byId('mouse-label').textContent = coarsePointer.matches ? '触屏' : '鼠标';
  byId('rotation-hint').textContent = coarsePointer.matches ? '滑动旋转' : '拖动旋转';
}
coarsePointer.addEventListener('change', updatePointerLabel);
window.addEventListener('pagehide', useMouse);
new ResizeObserver(resize).observe(experience);
updatePointerLabel();
updateCalendar();
resize();
requestAnimationFrame(drawFrame);
const albumReady = loadPhotos().then(mountPhotos).catch(() => notify('暂时无法加载照片，可重新上传。'));
