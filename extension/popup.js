let songs = [];
let searchTerm = '';

const songList = document.getElementById('songList');
const btnScan = document.getElementById('btnScan');
const btnScrollLoad = document.getElementById('btnScrollLoad');
const btnDownload = document.getElementById('btnDownload');
const selectAll = document.getElementById('selectAll');
const selectedCount = document.getElementById('selectedCount');
const totalCount = document.getElementById('totalCount');
const statusBar = document.getElementById('statusBar');
const searchInfo = document.getElementById('searchInfo');
const formatSelect = document.getElementById('formatSelect');
const savePath = document.getElementById('savePath');

const pathPreview = document.getElementById('pathPreview');
const btnPickFolder = document.getElementById('btnPickFolder');

// Load saved settings from storage
chrome.storage.local.get(['savePath', 'useAskPrompt'], (result) => {
  if (result.savePath) savePath.value = result.savePath;
  updatePathPreview();
});

// When user types or pastes a path
savePath.addEventListener('input', () => {
  const val = savePath.value.trim();

  // Detect if user pasted a full absolute path like D:\Music or C:/Users/...
  const isAbsolute = /^[A-Z]:[/\\]/i.test(val) || val.startsWith('/');

  if (isAbsolute) {
    // They want to save to a specific location — enable "ask where to save"
    chrome.storage.local.set({ savePath: val, useAskPrompt: true });
    updatePathPreview();
  } else {
    chrome.storage.local.set({ savePath: val, useAskPrompt: false });
    updatePathPreview();
  }
});

function updatePathPreview() {
  const val = savePath.value.trim() || 'suno_downloads';
  const isAbsolute = /^[A-Z]:[/\\]/i.test(val) || val.startsWith('/');
  const sub = searchTerm ? ` / ${searchTerm} /` : ' /';

  if (isAbsolute) {
    pathPreview.innerHTML = `Files save to: <strong>${escapeHtml(val)}</strong>${sub} (Chrome will ask to confirm)`;
  } else {
    pathPreview.innerHTML = `Files save to: Chrome Downloads / <strong>${escapeHtml(val)}</strong>${sub}`;
  }
}

// Open Chrome download settings
btnPickFolder.addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://settings/downloads' });
});

function setStatus(msg, type = '') {
  statusBar.textContent = msg;
  statusBar.className = 'status-bar' + (type ? ` ${type}` : '');
}

function updateCounts() {
  const checked = document.querySelectorAll('.song-checkbox:checked').length;
  selectedCount.textContent = checked;
  totalCount.textContent = songs.length;
  btnDownload.disabled = checked === 0;
}

function renderSongs() {
  if (songs.length === 0) {
    songList.innerHTML = `
      <div class="empty-state">
        <p>No songs found on this page.</p>
        <p>Make sure you're on <strong>suno.com/library</strong><br>with search results visible.</p>
      </div>`;
    return;
  }

  songList.innerHTML = songs.map((song, i) => `
    <div class="song-item">
      <input type="checkbox" class="song-checkbox" data-index="${i}" checked>
      <div class="song-info">
        <div class="song-title" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</div>
        <div class="song-meta">${song.tags ? escapeHtml(song.tags) : ''}${song.duration ? ` · ${formatDuration(song.duration)}` : ''}</div>
      </div>
      <div class="song-id">${song.id.slice(0, 8)}</div>
    </div>
  `).join('');

  document.querySelectorAll('.song-checkbox').forEach(cb => {
    cb.addEventListener('change', updateCounts);
  });

  selectAll.checked = true;
  updateCounts();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatDuration(seconds) {
  if (!seconds) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function getActiveTab() {
  return chrome.tabs.query({ active: true, currentWindow: true });
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'ping' });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    });
    await new Promise(r => setTimeout(r, 300));
  }
}

// --- Scan Page (just grabs what's currently visible + anything already accumulated) ---
btnScan.addEventListener('click', async () => {
  const [tab] = await getActiveTab();
  if (!tab?.url?.includes('suno.com')) {
    setStatus('Navigate to suno.com first!', 'error');
    return;
  }

  setStatus('Scanning page...');
  btnScan.disabled = true;

  try {
    await ensureContentScript(tab.id);
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'scan' });

    if (response && response.songs && response.songs.length > 0) {
      songs = response.songs;
      searchTerm = response.searchTerm || '';
      searchInfo.innerHTML = searchTerm
        ? `Search: <strong>"${escapeHtml(searchTerm)}"</strong>`
        : 'Showing all visible songs';
      renderSongs();
      updatePathPreview();
      setStatus(`Found ${songs.length} songs`, 'success');
    } else {
      setStatus('No songs found. Make sure songs are visible on the page.', 'error');
    }
  } catch (e) {
    setStatus('Error: ' + (e.message || 'reload the Suno page and try again'), 'error');
    console.error('Scan error:', e);
  }

  btnScan.disabled = false;
});

// --- Scroll & Collect: scrolls through results, accumulating all songs ---
btnScrollLoad.addEventListener('click', async () => {
  const [tab] = await getActiveTab();
  if (!tab?.url?.includes('suno.com')) {
    setStatus('Navigate to suno.com first!', 'error');
    return;
  }

  setStatus('Scrolling and collecting all search results...');
  btnScrollLoad.disabled = true;
  btnScan.disabled = true;

  try {
    await ensureContentScript(tab.id);
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'scrollAndCollect' });

    if (response && response.songs && response.songs.length > 0) {
      songs = response.songs;
      searchTerm = response.searchTerm || '';
      searchInfo.innerHTML = searchTerm
        ? `Search: <strong>"${escapeHtml(searchTerm)}"</strong>`
        : 'Showing all songs';
      renderSongs();
      updatePathPreview();
      setStatus(`Collected ${songs.length} songs total`, 'success');
    } else {
      setStatus('No songs found after scrolling.', 'error');
    }
  } catch (e) {
    setStatus('Scroll failed: ' + (e.message || 'reload page and try again'), 'error');
    console.error('Scroll error:', e);
  }

  btnScrollLoad.disabled = false;
  btnScan.disabled = false;
});

// --- Debug ---
const btnDebug = document.getElementById('btnDebug');
btnDebug.addEventListener('click', async () => {
  const [tab] = await getActiveTab();
  if (!tab?.url?.includes('suno.com')) {
    setStatus('Navigate to suno.com first!', 'error');
    return;
  }

  setStatus('Gathering page debug info...');
  try {
    await ensureContentScript(tab.id);
    const info = await chrome.tabs.sendMessage(tab.id, { action: 'debug' });
    songList.innerHTML = `<pre style="padding:12px;font-size:11px;color:#aaa;white-space:pre-wrap;word-break:break-all;user-select:text">${escapeHtml(JSON.stringify(info, null, 2))}</pre>`;
    setStatus('Debug info shown below — copy and share it', 'success');
  } catch (e) {
    setStatus('Debug failed: ' + e.message, 'error');
  }
});

// --- Select All ---
selectAll.addEventListener('change', () => {
  const checked = selectAll.checked;
  document.querySelectorAll('.song-checkbox').forEach(cb => {
    cb.checked = checked;
  });
  updateCounts();
});

// --- Download Selected ---
btnDownload.addEventListener('click', async () => {
  const selected = [];
  document.querySelectorAll('.song-checkbox:checked').forEach(cb => {
    const index = parseInt(cb.dataset.index);
    selected.push(songs[index]);
  });

  if (selected.length === 0) {
    setStatus('No songs selected', 'error');
    return;
  }

  const format = formatSelect.value;
  const baseFolder = savePath.value.trim() || 'suno_downloads';
  const isAbsolute = /^[A-Z]:[/\\]/i.test(baseFolder) || baseFolder.startsWith('/');
  const subfolder = searchTerm || '';
  const maxConcurrent = parseInt(document.getElementById('maxConcurrent').value) || 3;

  setStatus(`Starting download of ${selected.length} ${format.toUpperCase()} files (${maxConcurrent} at a time)...`);
  btnDownload.disabled = true;

  try {
    chrome.runtime.sendMessage({
      action: 'downloadSongs',
      songs: selected,
      format: format,
      baseFolder: baseFolder,
      subfolder: subfolder,
      isAbsolute: isAbsolute,
      maxConcurrent: maxConcurrent
    });

    // Start polling progress
    startProgressPolling();
  } catch (e) {
    setStatus('Download failed: ' + e.message, 'error');
    console.error(e);
    btnDownload.disabled = false;
  }
});

let progressInterval = null;

function startProgressPolling() {
  const progressText = document.getElementById('progressText');

  if (progressInterval) clearInterval(progressInterval);

  progressInterval = setInterval(async () => {
    try {
      const progress = await chrome.runtime.sendMessage({ action: 'getProgress' });
      if (!progress) return;

      const { completed, failed, total, active, running } = progress;
      const done = completed + failed;
      progressText.textContent = `${completed} ok / ${failed} err / ${total} total`;

      if (done > 0) {
        setStatus(`Downloading: ${completed} done, ${failed} failed, ${active} active — ${done}/${total}`, 'success');
      }

      if (!running) {
        clearInterval(progressInterval);
        progressInterval = null;
        btnDownload.disabled = false;

        if (failed > 0) {
          setStatus(`Done: ${completed} downloaded, ${failed} failed out of ${total}`, 'error');
        } else {
          setStatus(`Done: all ${completed} files downloaded!`, 'success');
        }
      }
    } catch (e) {
      // service worker might have gone idle
    }
  }, 1000);
}

// --- Brand footer toggle ---
document.getElementById('brandToggle').addEventListener('click', () => {
  const art = document.getElementById('brandArt');
  const arrow = document.getElementById('brandArrow');
  art.classList.toggle('open');
  arrow.classList.toggle('open');
});
