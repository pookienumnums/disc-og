# Disc OG

A Chrome extension for batch downloading your songs from Suno. Search your library, scan the results, and download everything in one click.

## Features

- **Search & scan** — grabs only the songs visible in your Suno library search results
- **Auto-scroll collection** — scrolls through your entire search results and collects all songs, even with Suno's virtualized list
- **Batch download** — download all selected songs as MP3 or MP4
- **Download queue** — configurable concurrency (1-10 simultaneous downloads) so you don't run out of disk space
- **Custom save path** — set the download subfolder, remembers your preference
- **Select/deselect** — cherry-pick which songs to download

## Install

1. Clone or download this repo
2. Open Chrome and go to `chrome://extensions/`
3. Enable **Developer mode** (toggle in top-right)
4. Click **Load unpacked** and select the `extension/` folder

## Usage

1. Go to [suno.com/library](https://suno.com/library)
2. Type a search keyword to filter your songs
3. Click the Disc OG extension icon
4. Click **Scroll & Load All** to collect all matching songs
5. Select/deselect songs as needed
6. Choose MP3 or MP4 format
7. Set your save path (subfolder inside Chrome's download directory)
8. Click **Download**

## How it works

- The extension reads song links (`/song/<uuid>`) from the Suno page DOM as you scroll
- Songs are downloaded directly from Suno's public CDN (`cdn1.suno.ai`)
- No authentication tokens are sent — the CDN URLs are public once you have the clip ID
- No data is collected, no external servers are contacted, no analytics

## Files

```
extension/        Chrome extension (load this folder)
  manifest.json   Extension manifest (Manifest V3)
  content.js      Content script — scans & scrolls the Suno page
  background.js   Service worker — handles queued downloads
  popup.html      Extension popup UI
  popup.js        Popup logic
  icons/          Extension icons
```

## License

MIT
