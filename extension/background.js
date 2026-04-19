// Background service worker — handles batch downloads with queuing

let batchProgress = null; // { completed, failed, total, active }

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'downloadSongs') {
    downloadBatch(request.songs, request.format, request.baseFolder, request.subfolder, request.isAbsolute, request.maxConcurrent || 3);
    sendResponse({ started: true });
  }
  if (request.action === 'getProgress') {
    sendResponse(batchProgress);
  }
});

// Wait for a specific download to fully complete (not just start)
function waitForDownload(downloadId) {
  return new Promise((resolve, reject) => {
    function onChange(delta) {
      if (delta.id !== downloadId) return;

      if (delta.state) {
        if (delta.state.current === 'complete') {
          chrome.downloads.onChanged.removeListener(onChange);
          resolve('complete');
        } else if (delta.state.current === 'interrupted') {
          chrome.downloads.onChanged.removeListener(onChange);
          reject(new Error(delta.error?.current || 'Download interrupted'));
        }
      }
    }
    chrome.downloads.onChanged.addListener(onChange);

    // Safety timeout — 5 min per file max
    setTimeout(() => {
      chrome.downloads.onChanged.removeListener(onChange);
      reject(new Error('Download timed out'));
    }, 300000);
  });
}

async function downloadBatch(songs, format, baseFolder, subfolder, isAbsolute, maxConcurrent) {
  const sanitize = name => name.replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);

  const sub = subfolder ? sanitize(subfolder) : '';
  let folder;

  if (isAbsolute) {
    folder = sub ? `${sub}/` : '';
  } else {
    const base = sanitize(baseFolder || 'suno_downloads');
    folder = sub ? `${base}/${sub}/` : `${base}/`;
  }

  batchProgress = { completed: 0, failed: 0, total: songs.length, active: 0, running: true };

  // Build the queue of download tasks
  const queue = songs.map((song, i) => {
    const title = sanitize(song.title || `Song_${song.id.slice(0, 8)}`);
    const ext = format === 'mp4' ? 'mp4' : 'mp3';
    const url = song[`${ext}_url`] || `https://cdn1.suno.ai/${song.id}.${ext}`;
    const filename = `${folder}${title} [${song.id.slice(0, 8)}].${ext}`;
    return { url, filename, title, index: i, isFirst: i === 0 };
  });

  // Process queue with concurrency limit
  let cursor = 0;

  async function worker() {
    while (cursor < queue.length) {
      const task = queue[cursor++];
      batchProgress.active++;

      try {
        const downloadId = await new Promise((resolve, reject) => {
          const opts = {
            url: task.url,
            filename: task.filename,
            conflictAction: 'uniquify'
          };

          if (isAbsolute && task.isFirst) {
            opts.saveAs = true;
          }

          chrome.downloads.download(opts, (id) => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError);
            } else {
              resolve(id);
            }
          });
        });

        // Wait for the download to actually finish writing to disk
        await waitForDownload(downloadId);
        batchProgress.completed++;
        console.log(`[${batchProgress.completed + batchProgress.failed}/${batchProgress.total}] OK: ${task.title}`);
      } catch (e) {
        batchProgress.failed++;
        console.error(`[${batchProgress.completed + batchProgress.failed}/${batchProgress.total}] FAIL: ${task.title}`, e.message);
      }

      batchProgress.active--;

      // Small breathing room between downloads
      await new Promise(r => setTimeout(r, 200));
    }
  }

  // Spawn workers up to maxConcurrent
  const workers = [];
  for (let i = 0; i < maxConcurrent; i++) {
    workers.push(worker());
  }

  await Promise.all(workers);

  batchProgress.running = false;
  console.log(`Download batch complete: ${batchProgress.completed} ok, ${batchProgress.failed} failed out of ${batchProgress.total}`);
}
