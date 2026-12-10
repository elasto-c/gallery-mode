# Via Gallery

Via Gallery turns the images, GIFs, animated WebPs, and directly discoverable videos on the current webpage into a clean, touch- and desktop-accessible media collection. It is available both as a userscript and as a Chromium Manifest V3 browser extension.

## Installation

> **Note:** If you switch between the userscript and the Chromium extension, disable or remove the other copy so only one distribution runs on a webpage at a time.

### Pre-built userscript

Install `dist/via-gallery.user.js` directly in your browser's userscript manager:

1. **Via Browser (Android):**
   - Open **Settings → Scripts** (the exact menu wording can vary by version).
   - Choose **Import from file** and select `dist/via-gallery.user.js` (or install from the raw file URL).
   - Confirm the installation. When updating, replace or disable any older Via Gallery copy so only one version is active.
2. **Desktop browsers (Tampermonkey, Violentmonkey, or Greasemonkey):**
   - Open your userscript manager dashboard and import `dist/via-gallery.user.js` (or paste its contents into a new script and save).
3. Visit any webpage containing eligible media. The floating launcher appears as soon as the script discovers its first media item; the rest of the page does not need to finish loading.

The userscript manager also receives an **Open Via Gallery** menu command when `GM_registerMenuCommand` is available. Persistent preferences use `GM_getValue` and `GM_setValue` when supported by the manager; the corresponding grants are included in the generated userscript. If the manager does not expose value storage, Gallery still runs with its documented defaults but cannot remember preferences.

### Chromium extension (unpacked)

Load `dist/chromium/` directly in Chrome, Edge, Brave, or another Chromium-based browser:

1. Build the project (`npm run build`) or use the pre-built `dist/chromium/` directory.
2. Open `chrome://extensions` in your browser and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/chromium/` folder.
4. Visit any HTTP or HTTPS webpage containing eligible media:
   - Click the **Via Gallery** toolbar icon to toggle the gallery open or closed, or
   - Click the floating launcher button on the page once eligible media is discovered.

### Building from source

Via Gallery is organized into a shared core (`src/core/`) with separate platform adapters and entry points under `src/adapters/`, `src/entries/`, and `src/extension/`, bundled by a zero-dependency Node build script (`build.mjs`):

```bash
git clone https://github.com/<your-username>/via-gallery.git
cd via-gallery
node build.mjs
```

Available npm scripts:

- `npm run build` — builds both `dist/via-gallery.user.js` and `dist/chromium/`.
- `npm run build:userscript` — builds only `dist/via-gallery.user.js`.
- `npm run build:chromium` — builds only `dist/chromium/`.
- `npm run validate` — validates the generated userscript, extension manifest, icons, and bundle boundaries.
- `npm test` — runs dependency-free regression checks for intrinsic dimensions, orientation and size filtering, duplicate handling, modulo masonry/density, collection composition, appearance preferences, and feature integration contracts.

## Repository layout

```text
via-gallery/
├── .gitignore
├── package.json
├── build.mjs
├── README.md
├── assets/
│   └── icons/
│       ├── icon-16.png
│       ├── icon-32.png
│       ├── icon-48.png
│       └── icon-128.png
├── src/
│   ├── core/
│   │   ├── constants.js
│   │   ├── state.js
│   │   ├── webp-prober.js
│   │   ├── discovery.js
│   │   ├── grid.js
│   │   ├── viewer.js
│   │   ├── template.js
│   │   └── app.js
│   ├── adapters/
│   │   ├── userscript.js
│   │   └── chromium.js
│   ├── entries/
│   │   ├── userscript.entry.js
│   │   └── chromium.entry.js
│   └── extension/
│       ├── manifest.template.json
│       └── service-worker.js
├── tests/
│   └── regression.test.mjs
└── dist/
    ├── via-gallery.user.js
    └── chromium/
        ├── manifest.json
        ├── content.js
        ├── service-worker.js
        └── icons/
            ├── icon-16.png
            ├── icon-32.png
            ├── icon-48.png
            └── icon-128.png
```

## Extension permissions

The Chromium Manifest V3 extension requests only the permissions required to match Via Gallery's existing capabilities:

- **`downloads`:** Initiates direct media downloads through Chrome's Downloads API while preserving original file extensions (`.webp`, `.gif`, `.mp4`, `.jpg`, `.png`, etc.), falling back to page-level links for `blob:` and `data:` sources.
- **`storage`:** Stores the user's small, allow-listed global preference set and separate per-origin theme choices locally in the extension profile. Via Gallery does not store discovered media, page contents, or source URLs.
- **`*://*/*` host access:** Allows the content script to discover media on arbitrary HTTP(S) webpages and lets the background service worker inspect cross-origin `.webp` headers. GIF playback uses the original media URL and does not require a separate fetch permission or metadata inspection path.

## Features

### Media discovery & animated format detection

- **Comprehensive DOM discovery:** Scans `<img>`, `<picture>`, `<video>`, `<source>`, lazy-loading attributes, `srcset` descriptors, and direct media links, updating incrementally via `MutationObserver`.
- **Strict animated classification:** Only `.gif` (`data:image/gif`) and header-verified animated `.webp` (`data:image/webp`) files are classified as animated GIFs; static `.webp` images and extensionless URLs remain standard images.
- **21-byte RIFF `VP8X` inspection:** Verifies WebP animation via `Range: bytes=0-31` requests with immediate stream cancellation (falling back to `GM_xmlhttpRequest` in the userscript or the extension service worker in Chromium when CORS headers are omitted), deduplicated and capped at 4 concurrent probes.
- **Original filename preservation:** Downloads keep their native extensions (`.gif`, `.webp`, `.jpg`, `.png`, `.mp4`, etc.).

### Gallery & Details

- **Two-tab layout:** Equal-width Gallery and Details tabs in an isolated Shadow DOM overlay.
- **Responsive masonry grid:** JavaScript distributes filtered media into independent column stacks using the item index modulo the active column count. This preserves row-major discovery assignment across columns while each column independently stacks variable-height, naturally proportioned media. The default remains three columns on mobile and four on desktop; **Details → Grid → Masonry density** offers Larger tiles, Default, and Denser grid presets within safe minimum tile widths.
- **Independent animated-media playback:** Open **Details → Playback → Play GIFs in grid** to enable grid animation. It remains off by default, with static canvas previews or the existing placeholder fallback otherwise. Lightroom displays the original animated source independently of this setting. The browser's own animation preference determines whether GIF and animated WebP media loop or play once.
- **Collection filters & metadata:** Filter by media type (All, Images, Videos), orientation (All, Landscape, Portrait, Square), minimum width/height, tiny media (`< 96 × 96 px`), and duplicate URLs, alongside page Open Graph / HTML metadata. Orientation and active minimum-dimension filters require a complete, valid intrinsic width/height pair; items whose dimensions are unavailable remain in All but do not qualify for those specific filters. The optional dimension-availability note explains when this affects results. Hide tiny media retains its separate rule: an item is hidden only when both known dimensions are below 96 px.
- **Collection composition:** Details shows the current collection's total, image and video counts, plus an image-orientation breakdown (Portrait, Landscape, Square and Unknown). The summary uses the same orientation classifier as filtering and is not changed by the other active filters. Unknown means image dimensions are unavailable, not a separate image orientation.

### Appearance

The **Details → Appearance** control offers **System**, **Light**, and **Dark**. System follows the browser/device `prefers-color-scheme` setting and updates while Via Gallery is open. Explicit Light or Dark choices override the system setting. The appearance is applied across the launcher, Grid, Details, Lightroom, overlays, controls and native form surfaces using a shared set of CSS theme tokens inside the gallery's Shadow DOM.

Theme selection is remembered **per site origin**: scheme, hostname and non-default port identify the site; page paths, query strings and fragments do not create separate preferences. For example, pages on `https://example.com` share a theme choice, while `http://example.com` and `https://shop.example.com` are separate sites. An origin that cannot be reliably identified uses System without persistence.

### Remembered preferences

Via Gallery remembers a small set of preferences across webpages and future sessions in the current installation profile: grid GIF playback, filter selections, and masonry density. Theme selection is stored separately per site origin. The userscript uses the userscript manager's value storage; the Chromium extension uses `chrome.storage.local`. Only validated preference values are stored. Discovered media, page content, media URLs, and browsing history are not persisted. Resetting filters restores filter defaults without resetting unrelated preferences such as grid playback, masonry density, or the site's theme.

### Lightroom viewer

#### Touch & pointer controls

- **Top HUD controls:** Return to the grid, navigate the mixed-media collection, download the original media, locate the current media's source element on the webpage, open its contextual information panel, and switch image presentation between Fit and native `1:1` size. The controls remain compact and contextual. The counter is separated from adjacent controls by a 7px column gap.
- **Desktop side navigation:** Previous and Next frosted-glass pills sit on the left and right edges on pointer/desktop viewports and automatically disable at collection boundaries.
- **Viewer information:** The Info control shows available media type/format, intrinsic dimensions, video duration, alt/title text, source host, and a safely extracted filename. Unavailable values are omitted; full source URLs and query parameters are not exposed.
- **Find on page:** Uses a target/reticle icon, closes the gallery, restores page scrolling, scrolls to the original connected source element, and briefly highlights it. The action is unavailable when the source element is no longer connected.
- **Native-size view:** The `1:1` control maps intrinsic image CSS pixels to CSS pixels, integrated with the existing zoom and pan system. It is not a promise of physical display-pixel accuracy and is not offered for video.
- **Zoom & pan:**
  - **Touch:** Pinch to zoom (`1×`–`4×`), double-tap to toggle `2.5×` zoom, one-finger drag to pan when zoomed, horizontal swipe for previous/next media, vertical swipe to return to the grid, and tap the image to toggle HUD controls.
  - **Mouse & trackpad:** Double-click to toggle `2.5×` zoom, click-and-drag to pan when zoomed, and single-click the image to toggle HUD controls. Trackpad pinch and two-finger vertical scrolling zoom the image. Ordinary mouse-wheel input is left untouched; browsers do not expose a universal hardware identifier, so only conservative pixel-delta patterns are claimed as trackpad gestures.

#### Keyboard & screen-reader accessibility

- **Navigation:** `ArrowLeft` / `ArrowRight` (or `PageUp` / `PageDown`) for previous/next media, `Home` / `End` to jump to the first or last item, and `Esc` to return to the grid (restoring focus to the active tile). Left/Right continue to navigate when an image is zoomed; `ArrowUp` / `ArrowDown` pan the enlarged image.
- **Zoom & pan:** `+` / `=` to zoom in, `-` to zoom out, and `0` to reset zoom.
- **Actions & HUD:** `D` to download the current item; `H` (or `Space` / `Enter` on the media stage) to show or hide viewer controls without losing focus.
- **Assistive technology support:** Modal focus trapping, high-contrast `:focus-visible` outlines across light and dark surfaces, `aria-keyshortcuts` metadata, and polite `aria-live` status announcements for item changes and zoom levels.

#### Masonry reading and focus order

The masonry layout uses independent column containers. As a result, keyboard Tab navigation and the DOM reading sequence traverse items column by column, which can differ from the visual row-major position sequence. Each tile's accessible name includes its position in the filtered collection. A reliable cross-browser correction that preserves the existing masonry layout has not been established; this limitation is documented rather than addressed with positive `tabindex` values or fragile ARIA relationships.

#### Video playback and interaction ownership

- Reuses the Lightroom viewer shell, navigation controls, mixed-media counter, and download button.
- Uses native HTML5 `<video controls>` without autoplay.
- When a video is paused and not fullscreen, Lightroom owns navigation: horizontal touch swipes, left/right arrow keys, and the Previous/Next controls navigate the collection; vertical swipes return to Grid. Video itself is never pinch-zoomed; recognised two-finger touchpad gestures do nothing in this state.
- While a video is playing **or** fullscreen, the native player owns input. Lightroom does not consume its keyboard, touch, pointer, wheel or fullscreen interactions, and the application navigation chevrons are hidden until the player returns to the paused, inline state.
- Playback and fullscreen events update ownership immediately; pausing and leaving fullscreen returns navigation to Lightroom without reopening the viewer.

## Version history

- **1.3.5** — Establishes context-sensitive Lightroom input ownership: images/GIFs retain swipe navigation and pinch zoom; paused inline videos allow viewer navigation without video zoom; playing or fullscreen video returns input to the native player. Touchpad pinch and two-finger vertical scrolling zoom images using conservative pixel-delta classification while ordinary mouse-wheel events are left untouched. Fixes WebP prober initialization inside the application before initial media discovery and safely handles missing or failed platform requests.
- **1.3.4** — Adds an unfiltered collection-composition summary to Details using the authoritative image-orientation classifier; introduces a launcher-styled close control in Grid and Details, a 7px Lightroom counter gap, and a dedicated target/reticle icon for Find on page; adds complete Light/Dark/System appearance tokens with theme selection persisted independently for each HTTP(S) site origin.
- **1.3.3** — Hardens intrinsic-dimension filtering with symmetric orientation boundaries and strict unknown-dimension handling for orientation/minimum-size filters; adds a dimension-availability explanation, adjustable responsive masonry density, source-element locating, contextual viewer information, native-size image viewing, and locally persisted user preferences for both userscript and Chromium distributions.
- **1.3.2** — Retains JavaScript-assigned variable-height masonry and restores native GIF/animated-WebP source rendering. Removes GIF loop normalization so browser animation preferences govern playback; keeps grid animation opt-in and independent from Lightroom, and expands regression coverage for masonry ordering, filtering and native-source behaviour.
- **1.3.1** — Introduces JavaScript-assigned masonry columns with modulo-based distribution, natural variable-height stacks and responsive column reassignment; adds GIF loop normalization (subsequently removed in 1.3.2).
- **1.3.0** — Dual-distribution release adding a Chromium Manifest V3 browser extension alongside the existing userscript, sharing the gallery core through separate platform adapters and entry points, with a toolbar toggle, service-worker WebP inspection, and `chrome.downloads` integration.
- **1.2.2** — Desktop and keyboard Lightroom accessibility: edge Previous/Next pointer controls, cursor-anchored mouse wheel zoom, double-click zoom toggle, click-and-drag panning, keyboard shortcuts (`Home`/`End`, `PageUp`/`PageDown`, `+`/`-`/`0`, zoomed arrow panning, `D`, `H`), high-contrast `:focus-visible` focus rings, focus preservation on close, and polite `aria-live` viewer announcements.
- **1.2.1** — Animated `.webp` classification via 21-byte RIFF `VP8X` header inspection, strict `.gif` / animated `.webp` GIF rules, `.webp` download filename preservation, and modular `src/` + `build.mjs` build pipeline.
- **1.2.0** — Native GIF support with static-by-default grid previews, optional grid playback, earlier availability, incremental rendering, targeted discovery, lifecycle and accessibility hardening.
- **1.1.1** — Video-surface swipe navigation and single-entry browser-history handling.
- **1.1.0** — Mixed image/video collection, native video viewer, media type filter and individual video downloads.
- **1.0.0** — Initial image gallery implementation.
