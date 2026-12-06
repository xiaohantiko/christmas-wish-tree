import { getMusicForExport } from './music.js';

const seconds = 6;
const fps = 24;
const mp4 = 'video/mp4';
const webm = 'video/webm';

function formats(sound) {
  return sound
    ? [mp4 + ';codecs=avc1.42E01E,mp4a.40.2', mp4, webm + ';codecs=vp9,opus', webm + ';codecs=vp8,opus', webm]
    : [mp4 + ';codecs=avc1.42E01E', mp4, webm + ';codecs=vp9', webm + ';codecs=vp8', webm];
}

export function canRecordTreeVideo() {
  return typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
    typeof window.MediaRecorder?.isTypeSupported === 'function' &&
    formats(false).some(type => MediaRecorder.isTypeSupported(type));
}

// The public track streams from the same site. Local audio goes through a
// short-lived blob URL. A separate element keeps the listener's playhead intact.
async function startSound(music, stream, signal) {
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  if (!AudioEngine) throw Error('这个浏览器无法录制音乐，请使用支持音频录制的浏览器。');
  const context = new AudioEngine();
  const player = new Audio();
  const objectURL = music instanceof Blob ? URL.createObjectURL(music) : null;
  const cleanup = () => {
    player.pause();
    player.removeAttribute('src');
    player.load();
    if (objectURL) URL.revokeObjectURL(objectURL);
    void context.close().catch(() => {});
  };
  signal.addEventListener('abort', cleanup, {once:true});
  try {
    const output = context.createMediaStreamDestination();
    context.createMediaElementSource(player).connect(output);
    stream.addTrack(output.stream.getAudioTracks()[0]);
    player.loop = true;
    player.preload = 'auto';
    player.src = objectURL ?? music.href;
    await Promise.all([context.resume(), player.play()]);
    signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw Error('配乐暂时无法播放。请先在音乐面板试听，或换一首再导出。', {cause:error});
  }
}

function record(postcard, stream, mimeType, signal, onProgress) {
  return new Promise((resolve, reject) => {
    const recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond: 2200000});
    const chunks = [];
    let frame = 0, finishTimer = 0, deadline = 0;
    let previous = -1;
    const started = performance.now();
    function cleanup() {
      cancelAnimationFrame(frame);
      clearTimeout(finishTimer);
      clearTimeout(deadline);
      signal.removeEventListener('abort', abort);
    }
    function fail(error) {
      cleanup();
      if (recorder.state !== 'inactive') recorder.stop();
      reject(error);
    }
    function abort() { fail(signal.reason); }
    function paint(now) {
      const elapsed = Math.min(seconds, (now - started) / 1000);
      if (elapsed - previous >= 1 / fps) {
        try { postcard.draw(elapsed); } catch (error) { fail(error); return; }
        previous = elapsed;
        onProgress?.(elapsed / seconds);
      }
      if (elapsed < seconds && recorder.state === 'recording') frame = requestAnimationFrame(paint);
    }
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => fail(Error('浏览器中断了录制，请重试或改存 GIF。'));
    recorder.onstop = () => {
      cleanup();
      if (signal.aborted) { reject(signal.reason); return; }
      if (!chunks.length) { reject(Error('没有录到视频，请重试或改存 GIF。')); return; }
      const type = (recorder.mimeType || mimeType).split(';')[0];
      resolve(new File(chunks, '圣诞星愿树.' + (type === mp4 ? 'mp4' : 'webm'), {type}));
    };
    signal.throwIfAborted();
    recorder.start(500);
    signal.addEventListener('abort', abort, {once:true});
    frame = requestAnimationFrame(paint);
    finishTimer = setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, seconds * 1000);
    deadline = setTimeout(() => fail(Error('视频保存超时，请重试或改存 GIF。')), (seconds + 6) * 1000);
  });
}

export async function recordTreeVideo(postcard, {signal, onProgress} = {}) {
  if (!canRecordTreeVideo()) throw Error('这个浏览器不支持录制视频，可以保存 GIF 动图。');
  signal?.throwIfAborted();
  const music = getMusicForExport();
  const mimeType = formats(Boolean(music)).find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw Error('这个浏览器不支持所需的视频格式，可以保存 GIF 动图。');
  const stream = postcard.canvas.captureStream(fps);
  const session = new AbortController();
  const abort = () => session.abort(signal.reason);
  const onHidden = () => {
    if (document.hidden) session.abort(Error('页面已离开前台，请回到圣诞树重新录制。'));
  };
  signal?.addEventListener('abort', abort, {once:true});
  document.addEventListener('visibilitychange', onHidden);
  const timeout = setTimeout(() => session.abort(Error('配乐加载超时，请稍后重试。')), 18000);
  try {
    onHidden();
    session.signal.throwIfAborted();
    if (music) {
      const stopped = new Promise((_, reject) => session.signal.addEventListener('abort', () => reject(session.signal.reason), {once:true}));
      await Promise.race([startSound(music, stream, session.signal), stopped]);
    }
    clearTimeout(timeout);
    return await record(postcard, stream, mimeType, session.signal, onProgress);
  } finally {
    clearTimeout(timeout);
    document.removeEventListener('visibilitychange', onHidden);
    signal?.removeEventListener('abort', abort);
    session.abort();
    for (const track of stream.getTracks()) track.stop();
  }
}
