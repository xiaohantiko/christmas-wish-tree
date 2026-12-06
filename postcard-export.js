const byId = (id) => document.getElementById(id);
const dialog = byId('postcard-dialog');
const status = byId('postcard-status');
const gif = byId('create-gif');
const video = byId('create-video');
const result = dialog.querySelector('.postcard-result');
const download = byId('postcard-download');
const share = byId('postcard-share');
let makePostcard;
let active;
let file;
let url;

function clearResult() {
  result.hidden = true;
  download.removeAttribute('href');
  if (url) URL.revokeObjectURL(url);
  file = url = null;
}

function setStatus(text) {
  if (status.textContent !== text) status.textContent = text;
}

async function generate(format) {
  if (active) return;
  const controller = new AbortController();
  const { signal } = controller;
  active = controller;
  gif.disabled = video.disabled = true;
  clearResult();
  setStatus('正在准备画面…');
  let postcard;
  try {
    const isGif = format === 'gif';
    const encode = isGif
      ? (await import('./postcard-gif.js')).encodeTreeGif
      : (await import('./postcard-video.js')).recordTreeVideo;
    postcard = await makePostcard(isGif ? 640 : 960);
    if (signal.aborted) return;
    const output = await encode(postcard, {
      signal,
      onProgress(fraction) {
        if (!signal.aborted) setStatus('正在生成 ' + Math.floor(fraction * 100) + '%');
      },
    });
    if (signal.aborted) return;
    file = output;
    url = URL.createObjectURL(file);
    download.href = url;
    download.download = file.name;
    download.textContent = isGif ? '下载 GIF' : '下载视频';
    share.hidden = !navigator.canShare?.({ files: [file] });
    result.hidden = false;
    setStatus('贺卡已生成 · ' + (file.size / 1048576).toFixed(1) + ' MB');
    download.focus();
  } catch (error) {
    if (!signal.aborted) setStatus(error.message || '生成失败，请重新选择格式再试一次。');
  } finally {
    postcard?.dispose();
    if (active === controller) {
      active = null;
      gif.disabled = video.disabled = false;
    }
  }
}

gif.addEventListener('click', () => generate('gif'));
video.addEventListener('click', () => generate('video'));
byId('close-postcard').addEventListener('click', () => dialog.close());
function cancel() {
  active?.abort();
  active = null;
  gif.disabled = video.disabled = false;
  clearResult();
  setStatus('');
}
dialog.addEventListener('close', cancel);
window.addEventListener('pagehide', cancel);
share.addEventListener('click', async () => {
  if (!file) return;
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (error.name !== 'AbortError') setStatus('分享未完成，可以下载文件后发送。');
  }
});

export function openPostcard(create) {
  if (dialog.open) return;
  makePostcard = create;
  dialog.showModal();
  import('./postcard-video.js').then(({ canRecordTreeVideo }) => {
    video.hidden = !canRecordTreeVideo();
  }).catch(() => { video.hidden = true; });
}
