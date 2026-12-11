# Feature behaviour and limitations

This document describes the behaviour of Gallery Mode 1.3.7. The README provides a shorter product overview.

## Discovery and media types

The scanner discovers supported `img`, `picture`, `video`, `source` and direct-media link patterns, including lazy-loading attributes and `srcset` candidates. Discovery is incremental and observes relevant DOM changes. It does not crawl linked pages or request a complete site-wide media inventory.

Supported categories include:

- Images.
- GIF files.
- Animated WebP files verified through WebP header inspection; static WebP remains an ordinary image.
- Directly discoverable video elements and supported video sources.

## Grid and filters

The Grid uses JavaScript-assigned masonry columns. The filtered record list is assigned by index modulo the current column count, preserving row-major collection assignment while each column independently stacks media at natural proportions. Default layout uses three columns on narrower/mobile viewports and four on wider/desktop viewports. Details offers Larger tiles, Default and Denser grid presets.

Filters include media type, orientation, minimum intrinsic width/height, tiny media and duplicate source URLs. Orientation and minimum-size filters require valid intrinsic dimensions. The orientation classifier uses a symmetric 1.12 ratio tolerance. Unknown dimensions remain eligible for All but do not pass a selected orientation or active minimum width/height condition. Hide tiny media is a distinct rule: a record is hidden only when both known dimensions are below 96 × 96 px.

Details includes the total/image/video counts, an unfiltered orientation composition summary and a dimension-availability note. Collection composition is based on the deduplicated collection and is not silently altered by active filters.

## Animated media

Grid animation is controlled by **Details → Playback → Play GIFs in grid**, which is off by default. When off, the grid uses a static canvas preview or its existing fallback. Lightroom displays the original animated source independently of the grid setting. The browser's own animation preference decides whether an animated source loops or plays once; Gallery Mode does not rewrite media metadata to force looping.

Animated WebP classification uses a bounded header-inspection request. This can fail where a host, response or platform permission prevents inspection. A failed probe is not proof that a WebP is animated.

## Lightroom viewer

The viewer supports mixed-media previous/next navigation, downloads, Find on page, a contextual media-information overlay and native-size (`1:1`) image presentation. Fit and native size share the existing zoom and pan system; native size maps intrinsic image CSS pixels to CSS pixels and does not promise physical monitor-pixel accuracy.

Images, GIFs and animated WebP use viewer navigation and supported zoom gestures. A paused inline video allows viewer navigation; a playing or fullscreen video gives input ownership to the native player. Native video controls remain in use. See the detailed controls in the README and the release history in [CHANGELOG.md](../CHANGELOG.md).

## Preferences and appearance

Gallery Mode remembers validated grid playback, filter and masonry-density preferences in the current userscript-manager or extension profile. Appearance offers System, Light and Dark. System follows `prefers-color-scheme`; explicit modes override it. Theme choices are stored separately for each exact HTTP(S) origin, including scheme and port, while other preferences remain installation-scoped.

## Known limitations

- Discovery is limited to supported media exposed by the current page and the scanner's supported patterns.
- Cross-origin WebP header inspection may be blocked or unavailable.
- Browser animation preferences determine native GIF/WebP looping.
- The independent masonry columns yield a column-first DOM and keyboard reading sequence that may differ from the visual row-major assignment. No sufficiently robust correction preserving the current masonry layout has been established.
- Browsers do not consistently identify physical wheel hardware. Trackpad gesture recognition therefore uses conservative event characteristics and may not distinguish every high-resolution mouse wheel from a touchpad.
- Browser-restricted pages may prevent content-script or userscript execution.

## In-page launcher and extension popup

The in-page launcher can be dragged around the viewport perimeter. It settles against the nearest edge and stores an edge-relative position with a normalised offset, so it remains sensible after viewport resizing. Its visibility is remembered as a preference. The Chromium toolbar popup controls launch/exit, launcher visibility and eight preset positions, reports custom dragged positions as Custom, and displays a live duplicate-adjusted summary of supported media on the active page. The fixed Grid/Details close button is independent of the launcher position. See [the popup guide](POPUP.md).

## Details and page information

Details includes webpage metadata available from the current document (including relevant HTML head and Open Graph values), collection counts and composition, the dimension-availability explanation, playback preference, masonry-density selector, System/Light/Dark appearance selector and media filters. The composition summary uses the deduplicated collection and authoritative orientation classifier; other active filters do not silently change its totals.

## Detailed viewer controls

### Touchscreen

- Swipe left/right to navigate to the next/previous media item.
- Swipe up/down to return from Lightroom to Grid.
- Pinch outward/inward to zoom an image; double-tap toggles the existing zoom level.
- Drag with one finger to pan when an image is enlarged.
- Tap the media stage to show or hide viewer controls.
- Video input is handed to the native player whenever the video is playing or fullscreen. A paused inline video permits viewer navigation, but is not pinch-zoomed.

### Mouse and touchpad

- Desktop previous/next controls navigate through the collection.
- Double-click toggles zoom; click-and-drag pans an enlarged image; click the stage toggles viewer controls.
- Recognised touchpad pinch and two-finger vertical scrolling zoom images. Ordinary mouse-wheel input is not intentionally claimed as an image-zoom gesture. Hardware identification is browser-dependent, so conservative event-shape heuristics are used.
- Native video interaction takes priority while a video is playing or fullscreen.

### Keyboard

- `ArrowLeft` / `ArrowRight`, or `PageUp` / `PageDown`, navigate previous/next media.
- `Home` / `End` jump to the first/last item.
- `Esc` returns to Grid and restores focus to the active tile.
- `+` / `=` zoom in, `-` zooms out and `0` resets zoom.
- `ArrowUp` / `ArrowDown` pan an enlarged image.
- `D` downloads the current item; `H` toggles viewer controls. `Space` / `Enter` on the media stage also toggles controls.
- Modal focus trapping, visible `:focus-visible` indicators, `aria-keyshortcuts` and polite live announcements support assistive technology.

When a video is playing or fullscreen, viewer navigation handlers stand aside so the native video player can use its own keyboard, touch, pointer and fullscreen controls.
