# Changelog

## 1.3.7 — Extension popup, launcher positioning and interaction hardening

- Adds a compact Chromium extension popup for current-tab launch/exit, launcher visibility and preset positions, plus live discovered-media counts.
- Makes the in-page launcher draggable around the viewport perimeter and persists preset or custom edge-relative positions through the existing preference storage.
- Adds a popup recovery path for hidden launchers while keeping the Grid/Details close control independently fixed.
- Hardens the isolated host mount and click boundary for complex interactive pages; makes Find on page wait for the gallery's history restoration before scrolling to the original connected element.
- Refines the viewer target icon's cardinal marks and uses a more subtle dark-toned top gradient in both appearance themes.
- Adds the MIT license and preserves separate third-party licensing obligations.

Release notes for Gallery Mode and its predecessor, Via Gallery. Historical entries retain the product name and context used at the time of each release.

## 1.3.6 — Gallery Mode identity and documentation architecture

- Establishes **Gallery Mode** as the canonical product identity and `gallery-mode` as the project slug.
- Updates active application labels, userscript metadata, Chromium extension metadata, package metadata and generated userscript filename.
- Retains stable internal host identifiers, extension message types, preference-storage keys and the existing userscript namespace for compatibility.
- Reorganises project information into a focused README, changelog, contributor guide, privacy notice, technical documentation and distribution metadata.
- Prepares GitHub and Chrome Web Store listing information without claiming external publication or repository changes.
- Retains existing application functionality and icon assets.

## 1.3.5 — Context-sensitive Lightroom interaction ownership

- Establishes context-sensitive Lightroom input ownership: images/GIFs retain swipe navigation and pinch zoom; paused inline videos allow viewer navigation without video zoom; playing or fullscreen video returns input to the native player.
- Adds conservative touchpad gesture classification for image zoom while ordinary mouse-wheel events are left untouched.
- Fixes WebP prober initialization inside the application before initial media discovery and safely handles missing or failed platform requests.

## 1.3.4 — Collection composition and appearance

- Adds an unfiltered collection-composition summary to Details using the authoritative image-orientation classifier.
- Introduces a launcher-styled close control in Grid and Details, a 7px Lightroom counter gap, and a dedicated target/reticle icon for Find on page.
- Adds Light/Dark/System appearance tokens with theme selection persisted independently for each HTTP(S) site origin.

## 1.3.3 — Filtering reliability and contextual viewer tools

- Hardens intrinsic-dimension filtering with symmetric orientation boundaries and strict unknown-dimension handling for orientation and minimum-size filters.
- Adds a dimension-availability explanation, adjustable responsive masonry density, source-element locating, contextual viewer information, native-size image viewing and locally persisted user preferences for userscript and Chromium distributions.

## 1.3.2 — Native animated media behaviour

- Retains JavaScript-assigned variable-height masonry and restores native GIF/animated-WebP source rendering.
- Removes GIF loop normalization so browser animation preferences govern playback; keeps grid animation opt-in and independent from Lightroom.
- Expands regression coverage for masonry ordering, filtering and native-source behaviour.

## 1.3.1 — JavaScript masonry

- Introduces JavaScript-assigned masonry columns with modulo-based distribution, natural variable-height stacks and responsive column reassignment.
- Adds GIF loop normalization, subsequently removed in 1.3.2.

## 1.3.0 — Chromium extension distribution

- Adds a Chromium Manifest V3 browser extension alongside the existing userscript.
- Shares the gallery core through separate platform adapters and entry points, with a toolbar toggle, service-worker WebP inspection and `chrome.downloads` integration.

## 1.2.2 — Desktop and keyboard Lightroom accessibility

- Adds edge Previous/Next pointer controls, cursor-anchored mouse-wheel zoom, double-click zoom toggle, click-and-drag panning and keyboard shortcuts (`Home`/`End`, `PageUp`/`PageDown`, `+`/`-`/`0`, zoomed arrow panning, `D`, `H`).
- Adds high-contrast `:focus-visible` focus rings, focus preservation on close and polite `aria-live` viewer announcements.

## 1.2.1 — Animated WebP classification and modular build

- Adds animated `.webp` classification via RIFF `VP8X` header inspection and strict `.gif` / animated `.webp` rules.
- Preserves `.webp` download filenames and introduces the modular `src/` plus `build.mjs` build pipeline.

## 1.2.0 — GIF support and hardening

- Adds native GIF support with static-by-default grid previews and optional grid playback.
- Improves early availability, incremental rendering, targeted discovery, lifecycle handling and accessibility.

## 1.1.1 — Video interaction and browser history

- Fixes video-surface swipe navigation and introduces single-entry browser-history handling.

## 1.1.0 — Mixed image and video collections

- Adds mixed image/video collections, native video viewing, media-type filtering and individual video downloads.

## 1.0.0 — Initial image gallery

- Initial image gallery implementation, released under the Via Gallery name.
