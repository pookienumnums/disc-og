// Content script — runs on suno.com pages

(() => {
  // Persistent accumulator — songs collected across scroll cycles
  const accumulated = new Map();

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'ping') {
      sendResponse({ ok: true });
      return;
    }

    if (request.action === 'scan') {
      harvestCurrentDOM();
      const songs = [...accumulated.values()];
      sendResponse({ songs, searchTerm: getSearchTerm(), total: songs.length });
      return;
    }

    if (request.action === 'debug') {
      sendResponse(debugPage());
      return;
    }

    if (request.action === 'scrollAndCollect') {
      scrollAndCollect().then(result => sendResponse(result));
      return true;
    }

    if (request.action === 'clearAccumulated') {
      accumulated.clear();
      sendResponse({ cleared: true });
      return;
    }
  });

  // --- Harvest songs currently visible in the DOM ---
  function harvestCurrentDOM() {
    // Primary method: find all /song/ links (these are inside .clip-title-wrapper)
    document.querySelectorAll('a[href*="/song/"]').forEach(a => {
      const match = a.href.match(/\/song\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
      if (!match) return;
      const clipId = match[1];
      if (accumulated.has(clipId)) return;

      // Title is the link text
      const title = a.textContent.trim();

      // Try to get extra info from the parent row
      const row = a.closest('[class*="clip"]')?.parentElement?.closest('div')
        || a.closest('tr')
        || a.closest('[class*="row"]')
        || a.parentElement?.parentElement;

      let tags = '';
      let duration = null;

      if (row) {
        // Look for genre/tag info in the row
        const allText = row.innerText || '';
        // Duration often appears as M:SS
        const durMatch = allText.match(/(\d{1,2}):(\d{2})\s*$/m);
        if (durMatch) {
          duration = parseInt(durMatch[1]) * 60 + parseInt(durMatch[2]);
        }
      }

      accumulated.set(clipId, {
        id: clipId,
        title: title || `Untitled_${clipId.slice(0, 8)}`,
        mp3_url: `https://cdn1.suno.ai/${clipId}.mp3`,
        mp4_url: `https://cdn1.suno.ai/${clipId}.mp4`,
        image_url: `https://cdn1.suno.ai/image_${clipId}.png`,
        tags,
        duration
      });
    });

    // Fallback: data-clip-id attributes
    document.querySelectorAll('[data-clip-id]').forEach(el => {
      const clipId = el.getAttribute('data-clip-id');
      if (!clipId || accumulated.has(clipId)) return;
      accumulated.set(clipId, makeSong(clipId, findTextInElement(el)));
    });

    // Fallback: CDN image sources
    const cdnRe = /cdn[12]\.suno\.ai\/image_(?:large_)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
    document.querySelectorAll('img[src*="suno.ai"]').forEach(img => {
      const match = img.src.match(cdnRe);
      if (!match) return;
      const clipId = match[1];
      if (accumulated.has(clipId)) return;
      accumulated.set(clipId, makeSong(clipId, findTextInElement(img)));
    });
  }

  // --- Scroll the page and collect songs as new ones appear ---
  async function scrollAndCollect() {
    accumulated.clear();

    // The actual scrollable container is .clip-browser-list-scroller
    const scroller = document.querySelector('.clip-browser-list-scroller');
    if (!scroller) {
      // Fallback: find any element with overflow scroll/auto that has large scrollHeight
      const allEls = document.querySelectorAll('*');
      let best = null;
      for (const el of allEls) {
        const s = getComputedStyle(el);
        if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight * 1.5) {
          if (!best || el.scrollHeight > best.scrollHeight) best = el;
        }
      }
      if (best) {
        return doScrollCollect(best);
      }
      // Last resort: use window
      return doScrollCollect(null);
    }

    return doScrollCollect(scroller);
  }

  async function doScrollCollect(scroller) {
    const doScroll = (pos) => {
      if (!scroller) { window.scrollTo(0, pos); }
      else { scroller.scrollTop = pos; }
    };
    const getScrollPos = () => {
      if (!scroller) return window.scrollY;
      return scroller.scrollTop;
    };
    const getScrollMax = () => {
      if (!scroller) return document.body.scrollHeight - window.innerHeight;
      return scroller.scrollHeight - scroller.clientHeight;
    };

    // Harvest what's currently visible
    harvestCurrentDOM();
    console.log(`[Suno DL] Start: ${accumulated.size} songs. Scroller: ${scroller ? scroller.className.slice(0,40) : 'window'}, scrollMax: ${getScrollMax()}`);

    let stableCount = 0;
    let lastSize = accumulated.size;
    let scrollPos = 0;
    doScroll(0);
    await new Promise(r => setTimeout(r, 500));

    while (stableCount < 10) {
      // Scroll down incrementally — small steps to make sure lazy loading triggers
      scrollPos += 500;
      doScroll(scrollPos);

      await new Promise(r => setTimeout(r, 800));

      // Harvest after each scroll
      harvestCurrentDOM();

      if (accumulated.size === lastSize) {
        stableCount++;
        // If we haven't reached the bottom yet, keep going even without new songs
        if (scrollPos < getScrollMax()) {
          stableCount = Math.min(stableCount, 3);
        }
      } else {
        stableCount = 0;
      }

      if (accumulated.size !== lastSize || stableCount % 3 === 0) {
        console.log(`[Suno DL] ${accumulated.size} songs collected | scroll ${Math.round(scrollPos)}/${getScrollMax()} | stable: ${stableCount}/10`);
      }

      lastSize = accumulated.size;
    }

    // Scroll back to top
    doScroll(0);

    const songs = [...accumulated.values()];
    console.log(`[Suno DL] Done! ${songs.length} songs collected.`);

    return {
      songs,
      searchTerm: getSearchTerm(),
      total: songs.length
    };
  }

  // --- Debug ---
  function debugPage() {
    return {
      url: window.location.href,
      accumulated: accumulated.size,
      songLinks: document.querySelectorAll('a[href*="/song/"]').length,
      clipIdElements: document.querySelectorAll('[data-clip-id]').length,
      cdnImages: document.querySelectorAll('img[src*="suno.ai"]').length,
      scrollableDiv: !!document.querySelector('.overflow-y-auto'),
      sampleSongs: [...accumulated.values()].slice(0, 3).map(s => ({ title: s.title, id: s.id.slice(0, 8) }))
    };
  }

  // --- Helpers ---
  function makeSong(clipId, title) {
    return {
      id: clipId,
      title: title || `Untitled_${clipId.slice(0, 8)}`,
      mp3_url: `https://cdn1.suno.ai/${clipId}.mp3`,
      mp4_url: `https://cdn1.suno.ai/${clipId}.mp4`,
      image_url: `https://cdn1.suno.ai/image_${clipId}.png`,
      tags: '',
      duration: null
    };
  }

  function findTextInElement(el) {
    const row = el.closest('[class*="clip"]') || el.closest('tr') || el.parentElement;
    if (row) {
      const link = row.querySelector('a[href*="/song/"]');
      if (link) return link.textContent.trim();
    }
    const text = el.textContent?.trim();
    if (text && text.length > 0 && text.length < 200) return text.split('\n')[0].trim();
    return '';
  }

  function getSearchTerm() {
    // Suno uses Chakra UI — look for input elements
    const selectors = [
      'input[type="search"]',
      'input[placeholder*="earch"]',
      'input[aria-label*="earch"]',
      'input[placeholder*="Search"]',
      'input[placeholder*="filter"]',
      'input[class*="search"]',
      'input[class*="chakra"]'
    ];
    for (const sel of selectors) {
      const input = document.querySelector(sel);
      if (input && input.value.trim()) return input.value.trim();
    }
    // Try all visible inputs as last resort
    for (const input of document.querySelectorAll('input')) {
      if (input.value.trim() && input.offsetParent !== null) {
        return input.value.trim();
      }
    }
    return '';
  }
})();
