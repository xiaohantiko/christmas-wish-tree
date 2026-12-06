const byId = id => document.getElementById(id);
const menu = byId('music-menu'), panel = byId('music-panel');
const input = byId('music-input'), choose = byId('music-choose'), play = byId('music-play');
const remove = byId('music-remove'), status = byId('music-status');
const defaultMusic = readDefaultTrack();
let selected = null;
let loading = null;

function readDefaultTrack() {
  const src = panel.dataset.defaultSrc?.trim();
  if (!src) return null;
  try {
    const url = new URL(src, document.baseURI);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== location.origin ||
        url.username || url.password) return null;
    return {url: url.href, name: panel.dataset.defaultName?.trim() || '默认配乐'};
  } catch {
    return null;
  }
}

// The export keeps its own source and starts independently of the preview position.
export function getMusicForExport() {
  return selected?.file ?? (selected ? new URL(selected.url) : null);
}

function dispose(item) {
  if (!item) return;
  item.audio.pause();
  item.audio.removeAttribute('src');
  item.audio.load();
  item.audio.remove();
  if (item.file) URL.revokeObjectURL(item.url);
}

function showControls() {
  play.disabled = !selected;
  play.textContent = selected && !selected.audio.paused ? '暂停' : '播放';
  remove.hidden = !selected?.file && !loading?.file;
  remove.textContent = defaultMusic ? '使用默认音乐' : '移除本机音乐';
  choose.textContent = selected?.file ? '更换本机音乐' : '本机选曲';
  byId('music-track').textContent = selected?.name ?? '尚未选择音乐';
  byId('music-source').hidden = !selected;
  byId('music-source').textContent = selected?.file ? '本机音乐' : '默认音乐';
}

function useTrack(name, url, file) {
  const previousLoad = loading;
  loading = null;
  dispose(previousLoad);
  const audio = new Audio();
  const item = {file, audio, url, name};
  loading = item;
  audio.preload = file ? 'metadata' : 'none';
  audio.loop = true;
  audio.hidden = true;
  function ready() {
    if (loading !== item) return;
    const old = selected;
    selected = item;
    loading = null;
    dispose(old);
    panel.append(audio);
    status.textContent = '点击播放音乐。';
    showControls();
  }
  audio.addEventListener('error', () => {
    if (loading === item) loading = null;
    else if (selected === item) selected = null;
    else return;
    dispose(item);
    status.textContent = selected ? '无法读取新音乐，已保留原曲。' : '无法播放这段音频，请尝试其他曲目。';
    showControls();
  });
  for (const event of ['play', 'pause']) {
    audio.addEventListener(event, () => {
      if (selected !== item) return;
      showControls();
      status.textContent = audio.paused ? '已暂停。' : '正在循环播放。';
    });
  }
  status.textContent = '正在读取音乐…';
  audio.addEventListener('loadedmetadata', ready, {once:true});
  audio.src = url;
  // The public default should not download until playback or export is requested.
  if (!file) ready();
  showControls();
}

function useDefault() {
  if (defaultMusic) {
    useTrack(defaultMusic.name, defaultMusic.url, null);
  } else {
    const old = selected, pending = loading;
    selected = loading = null;
    dispose(pending);
    dispose(old);
    status.textContent = '';
    showControls();
  }
}

function setPanel(open) {
  panel.hidden = !open;
  menu.setAttribute('aria-expanded', String(open));
}
menu.addEventListener('click', () => setPanel(panel.hidden));
document.addEventListener('pointerdown', event => {
  if (!panel.hidden && !menu.parentElement.contains(event.target)) setPanel(false);
});
panel.parentElement.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) { setPanel(false); menu.focus(); }
});
choose.addEventListener('click', () => input.click());
input.addEventListener('change', () => {
  const file = input.files?.[0];
  input.value = '';
  if (file) useTrack(file.name, URL.createObjectURL(file), file);
});
remove.addEventListener('click', () => {
  useDefault();
  if (!defaultMusic) status.textContent = '已移除本机音乐。';
  choose.focus();
});
play.addEventListener('click', async () => {
  const item = selected;
  if (!item) return;
  if (!item.audio.paused) { item.audio.pause(); return; }
  try { await item.audio.play(); }
  catch (error) {
    if (item === selected && error.name !== 'AbortError') {
      status.textContent = '播放未能开始，请重试或更换音乐。';
      showControls();
    }
  }
});

useDefault();

window.addEventListener('pagehide', event => {
  selected?.audio.pause();
  if (!event.persisted) {
    dispose(loading);
    dispose(selected);
  }
});
