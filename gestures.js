const visionUrl = new URL('./vendor/mediapipe/vision_bundle.mjs', import.meta.url);
const wasmUrl = new URL('./vendor/mediapipe/wasm', import.meta.url);
const modelUrl = new URL('./vendor/mediapipe/hand_landmarker.task', import.meta.url);
const fingerJoints = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const frameInterval = 1000 / 24;
const gestureFrames = 3;
const handLostAfter = 180;
export const PALM_TRACKING_GRACE_MS = 160;

const clamp = (value) => Math.max(0, Math.min(1, value));
const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
let visionImport;
let visionImportAttempts = 0;

function isFingerExtended(joints, [baseIndex, middleIndex, tipIndex], palmLength) {
  const wrist = joints[0];
  const base = joints[baseIndex];
  const middle = joints[middleIndex];
  const tip = joints[tipIndex];
  const alignment = (middle.x - base.x) * (tip.x - middle.x)
    + (middle.y - base.y) * (tip.y - middle.y)
    + (middle.z - base.z) * (tip.z - middle.z);
  return alignment > 0.4 * distance(base, middle) * distance(middle, tip)
    && distance(tip, wrist) - distance(middle, wrist) > 0.09 * palmLength;
}

function classifyGesture(points, joints, aspectRatio, previousGesture) {
  const wrist = joints[0];
  const palmLength = distance(wrist, joints[9]);
  const extendedFingers = fingerJoints.filter((finger) => isFingerExtended(joints, finger, palmLength)).length;
  const thumbTip = points[4];
  const indexTip = points[8];
  const screenDistance = (first, second) => Math.hypot((first.x - second.x) * aspectRatio, first.y - second.y);
  const screenPalm = Math.max(screenDistance(points[0], points[9]), screenDistance(points[5], points[17]) * 0.85);
  const pinchThreshold = previousGesture === 'pinch' ? 0.43 : 0.32;
  const tipsTouch = screenDistance(thumbTip, indexTip) < screenPalm * pinchThreshold;
  const indexBeyondPalm = distance(joints[8], wrist) > palmLength * 0.94;
  const thumbRaised = distance(joints[4], joints[9]) > palmLength * 0.77
    && distance(joints[4], wrist) > palmLength * 1.2;

  if (tipsTouch && (indexBeyondPalm || extendedFingers > 0)) return 'pinch';
  if (extendedFingers >= 3) return 'open';
  if (extendedFingers === 0 && !thumbRaised) return 'fist';
  return 'neutral';
}

function loadVision() {
  if (!visionImport) {
    const url = new URL(visionUrl);
    // A failed dynamic import can stay in the browser's module map until reload.
    if (visionImportAttempts) url.searchParams.set('retry', visionImportAttempts);
    visionImportAttempts += 1;
    visionImport = import(url.href).catch((error) => {
      visionImport = undefined;
      throw error;
    });
  }
  return visionImport;
}

async function fetchAsset(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Hand tracking asset returned HTTP ${response.status}: ${url}`);
  return response;
}

async function loadLandmarkerAssets(signal) {
  const model = fetchAsset(modelUrl, signal).then(async (response) => new Uint8Array(await response.arrayBuffer()));
  const runtime = loadVision().then(async ({ FilesetResolver, HandLandmarker }) => {
    const fileset = await FilesetResolver.forVisionTasks(wasmUrl.href);
    const response = await fetchAsset(fileset.wasmBinaryPath, signal);
    const data = await response.blob();
    return { HandLandmarker, fileset, wasm: data.slice(0, data.size, 'application/wasm') };
  });
  const [assets, modelAssetBuffer] = await Promise.all([runtime, model]);
  return { ...assets, modelAssetBuffer };
}

async function makeLandmarker({ HandLandmarker, fileset, wasm, modelAssetBuffer }, isCurrent) {
  // Reuse the downloaded WASM binary for both delegates while keeping the SDK's own loader.
  const wasmBinaryPath = URL.createObjectURL(wasm);
  const create = (delegate) => HandLandmarker.createFromOptions({ ...fileset, wasmBinaryPath }, {
    baseOptions: { modelAssetBuffer, delegate },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
  });

  try {
    return await create('GPU');
  } catch {
    if (!isCurrent()) return null;
    return await create('CPU');
  } finally {
    URL.revokeObjectURL(wasmBinaryPath);
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function cameraFailure(error) {
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error?.name)) return 'denied';
  if (['NotFoundError', 'DevicesNotFoundError', 'NotReadableError', 'OverconstrainedError'].includes(error?.name)) return 'unavailable';
  return 'error';
}

export function createGestureControls({ video, onGesture, onStatus, onLandmarks }) {
  let currentSession = null;
  let modelInitialization = Promise.resolve();
  let status = 'off';

  function report(nextStatus) {
    if (status === nextStatus) return;
    status = nextStatus;
    onStatus?.(status);
  }

  function releasePinch(session) {
    if (session.gesture !== 'pinch') return;
    session.gesture = 'neutral';
    const point = session.pinchPoint;
    session.pinchPoint = null;
    onGesture?.({ type: 'release', ...point, dx: 0, dy: 0 });
  }

  function endMove(session) {
    if (!session.moving) return;
    session.moving = false;
    onGesture?.({ type: 'move-end' });
  }

  function finish(session, nextStatus) {
    if (session !== currentSession) return;
    currentSession = null;
    session.assetDownload.abort();
    window.removeEventListener('pagehide', stop);
    cancelAnimationFrame(session.frame);
    stopTracks(session.stream);
    video.srcObject = null;
    session.landmarker?.close();
    endMove(session);
    releasePinch(session);
    onLandmarks?.([]);
    report(nextStatus);
  }

  function stop() {
    if (currentSession) finish(currentSession, 'off');
    else report('off');
  }

  function updateHand(session, result, time) {
    const points = result.landmarks[0];
    const palmRecentlySeen = session.moving && time - session.lastMoveAt < PALM_TRACKING_GRACE_MS;
    if (!points) {
      if (!palmRecentlySeen) endMove(session);
      session.position = null;
      session.candidateFrames = 0;
      if (session.lastHandAt !== null && time - session.lastHandAt >= handLostAfter) {
        session.lastHandAt = null;
        session.candidate = 'neutral';
        releasePinch(session);
        session.gesture = 'neutral';
        onLandmarks?.([]);
        report('searching');
      }
      return;
    }

    session.lastHandAt = time;
    report('active');
    onLandmarks?.(points.map(({ x, y, z }) => ({ x: clamp(1 - x), y: clamp(y), z })));

    const aspectRatio = video.videoWidth / video.videoHeight;
    const joints = result.worldLandmarks?.[0] ?? points.map(({ x, y, z }) => ({ x: x * aspectRatio, y, z: z * aspectRatio }));
    const nextGesture = classifyGesture(points, joints, aspectRatio, session.gesture);
    if (nextGesture !== session.candidate) {
      session.candidate = nextGesture;
      session.candidateFrames = 0;
    }
    session.candidateFrames += 1;

    const palmX = clamp(1 - (points[0].x + points[9].x) / 2);
    const palmY = clamp((points[0].y + points[9].y) / 2);
    const previousPosition = session.position ?? { x: palmX, y: palmY };
    const x = previousPosition.x + (palmX - previousPosition.x) * 0.42;
    const y = previousPosition.y + (palmY - previousPosition.y) * 0.42;
    session.position = { x, y };

    const canSwitch = nextGesture !== 'neutral' || !palmRecentlySeen;
    if (canSwitch && session.candidateFrames >= gestureFrames && nextGesture !== session.gesture) {
      if (nextGesture !== 'open') endMove(session);
      releasePinch(session);
      session.gesture = nextGesture;
      if (nextGesture === 'pinch') {
        session.pinchPoint = {
          x: clamp(1 - (points[4].x + points[8].x) / 2),
          y: clamp((points[4].y + points[8].y) / 2),
        };
        onGesture?.({ type: 'pinch', ...session.pinchPoint, dx: 0, dy: 0 });
      } else if (nextGesture !== 'neutral') {
        onGesture?.({ type: nextGesture, x, y, dx: 0, dy: 0 });
      }
      return;
    }

    if (nextGesture !== 'open' && !palmRecentlySeen) endMove(session);
    if (nextGesture === 'open' && session.gesture === 'open') {
      const dx = x - previousPosition.x;
      const dy = y - previousPosition.y;
      session.moving = true;
      session.lastMoveAt = time;
      onGesture?.({
        type: 'move', x, y,
        dx: Math.abs(dx) > 0.0015 ? dx : 0,
        dy: Math.abs(dy) > 0.0015 ? dy : 0,
      });
    }
  }

  function watch(session, time) {
    if (session !== currentSession) return;
    if (time - session.lastFrameAt >= frameInterval && video.readyState >= 2 && video.currentTime !== session.lastVideoTime) {
      session.lastFrameAt = time;
      session.lastVideoTime = video.currentTime;
      try {
        updateHand(session, session.landmarker.detectForVideo(video, time), time);
      } catch (error) {
        console.warn('Hand tracking stopped', error);
        finish(session, 'error');
        return;
      }
    }
    if (session === currentSession) session.frame = requestAnimationFrame((nextTime) => watch(session, nextTime));
  }

  async function activate(session) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
      if (session !== currentSession) {
        stopTracks(stream);
        return false;
      }

      session.stream = stream;
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => finish(session, 'unavailable'), { once: true });
      });
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      report('preparing');
      const [, assets] = await Promise.all([video.play(), loadLandmarkerAssets(session.assetDownload.signal)]);
      if (session !== currentSession) return false;
      const isCurrent = () => session === currentSession;
      const initialization = modelInitialization.then(() => isCurrent() ? makeLandmarker(assets, isCurrent) : null);
      modelInitialization = initialization.then(() => {}, () => {});
      const landmarker = await initialization;
      if (session !== currentSession) {
        landmarker?.close();
        return false;
      }

      session.landmarker = landmarker;
      report('searching');
      session.frame = requestAnimationFrame((time) => watch(session, time));
      return true;
    } catch (error) {
      if (session === currentSession) {
        const nextStatus = session.stream ? 'error' : cameraFailure(error);
        if (nextStatus === 'error') console.warn('Hand tracking failed to start', error);
        finish(session, nextStatus);
      }
      return false;
    }
  }

  function start() {
    if (currentSession) return currentSession.ready;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      report('unavailable');
      return Promise.resolve(false);
    }

    const session = {
      assetDownload: new AbortController(),
      candidate: 'neutral',
      candidateFrames: 0,
      frame: 0,
      gesture: 'neutral',
      landmarker: null,
      lastFrameAt: -Infinity,
      lastHandAt: null,
      lastMoveAt: -Infinity,
      lastVideoTime: -1,
      moving: false,
      pinchPoint: null,
      position: null,
      ready: null,
      stream: null,
    };
    currentSession = session;
    window.addEventListener('pagehide', stop, { once: true });
    report('loading');
    session.ready = activate(session);
    return session.ready;
  }

  return { start, stop };
}
