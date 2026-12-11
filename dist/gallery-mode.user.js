// ==UserScript==
// @name         Gallery Mode
// @namespace    https://viayoo.com/userscripts/via-gallery
// @version      1.3.7
// @description  Turn any webpage into a gallery of images and videos.
// @author       OpenAI
// @match        *://*/*
// @run-at       document-end
// @grant        GM_download
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      *
// ==/UserScript==

(function () {
    'use strict';

    // --- src/core/constants.js ---
    const HISTORY_ID = `via-gallery-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const MIN_TINY_EDGE = 96;
    const MAX_SCAN_URL_LENGTH = 8192;
    const MAX_GIF_PREVIEW_CACHE = 32;
    const MIN_MASONRY_TILE_WIDTH = 64;
    const MAX_CONCURRENT_WEBP_PROBES = 4;
    const WEBP_PROBE_TIMEOUT_MS = 5000;
    const WEBP_HEADER_MIN_BYTES = 21;

    const MIN_ZOOM_SCALE = 1;
    const MAX_ZOOM_SCALE = 4;
    const DOUBLE_CLICK_ZOOM_SCALE = 2.5;
    const ZOOM_STEP = 0.5;
    const KEYBOARD_PAN_STEP = 64;

    const GIF_URL_PATTERN = /\.gif(?:$|[?#])/i;
    const GIF_DATA_PATTERN = /^data:image\/gif(?:;|,)/i;
    const WEBP_URL_PATTERN = /\.webp(?:$|[?#])/i;
    const WEBP_DATA_PATTERN = /^data:image\/webp(?:;|,)/i;

    const DIRECT_VIDEO_EXTENSION = /\.(?:mp4|webm|ogv|m4v|mov|3gp|mkv)(?:$|[?#])/i;
    const STREAMING_EXTENSION = /\.(?:m3u8|mpd)(?:$|[?#])/i;

    // --- src/core/state.js ---
    const PREFERENCE_STORAGE_KEY = 'via-gallery.preferences.v1';
    const SITE_THEME_STORAGE_PREFIX = 'via-gallery.theme.v1:';

    function normalizeThemePreference(value) {
        return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
    }

    function siteThemeStorageKey(origin) {
        if (typeof origin !== 'string' || !origin) return null;
        try {
            const url = new URL(origin);
            if (!['http:', 'https:'].includes(url.protocol) || url.origin === 'null' || url.origin !== origin) return null;
            return `${SITE_THEME_STORAGE_PREFIX}${url.origin}`;
        } catch (_) {
            return null;
        }
    }
    function normalizeLauncherPosition(value) {
        const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        const edges = new Set(['top', 'right', 'bottom', 'left']);
        const edge = edges.has(source.edge) ? source.edge : 'bottom';
        const number = Number(source.offset);
        const offset = Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 1;
        return { edge, offset: Math.round(offset * 1000) / 1000 };
    }

    const DEFAULT_PREFERENCES = Object.freeze({
        playGifsInGrid: false,
        hideSmall: true,
        excludeDuplicates: true,
        masonryDensity: 'default',
        mediaType: 'all',
        orientation: 'all',
        minWidth: 0,
        minHeight: 0,
        launcherVisible: true,
        launcherPosition: Object.freeze({ edge: 'bottom', offset: 1 })
    });

    function normalizePreferences(value) {
        const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        const validMediaTypes = new Set(['all', 'image', 'video']);
        const validOrientations = new Set(['all', 'portrait', 'landscape', 'square']);
        const validDensities = new Set(['large', 'default', 'dense']);
        const normalizeRange = (input) => {
            const number = Number(input);
            if (!Number.isFinite(number)) return 0;
            return Math.max(0, Math.min(3000, Math.round(number / 100) * 100));
        };

        return {
            playGifsInGrid: typeof source.playGifsInGrid === 'boolean' ? source.playGifsInGrid : DEFAULT_PREFERENCES.playGifsInGrid,
            hideSmall: typeof source.hideSmall === 'boolean' ? source.hideSmall : DEFAULT_PREFERENCES.hideSmall,
            excludeDuplicates: typeof source.excludeDuplicates === 'boolean' ? source.excludeDuplicates : DEFAULT_PREFERENCES.excludeDuplicates,
            masonryDensity: validDensities.has(source.masonryDensity) ? source.masonryDensity : DEFAULT_PREFERENCES.masonryDensity,
            mediaType: validMediaTypes.has(source.mediaType) ? source.mediaType : DEFAULT_PREFERENCES.mediaType,
            orientation: validOrientations.has(source.orientation) ? source.orientation : DEFAULT_PREFERENCES.orientation,
            minWidth: normalizeRange(source.minWidth),
            minHeight: normalizeRange(source.minHeight),
            launcherVisible: typeof source.launcherVisible === 'boolean' ? source.launcherVisible : DEFAULT_PREFERENCES.launcherVisible,
            launcherPosition: normalizeLauncherPosition(source.launcherPosition)
        };
    }

    function preferenceSnapshot(currentState) {
        return normalizePreferences(currentState);
    }

    const state = {
        records: [],
        recordByElement: new WeakMap(),
        nextRecordOrder: 0,
        pendingElements: new Set(),
        forceFullScan: false,
        tiles: new Map(),
        tileRecordMap: new WeakMap(),
        tileObserver: null,
        gifPreviewCache: new Map(),
        masonryColumnCount: 0,
        masonryDensity: DEFAULT_PREFERENCES.masonryDensity,
        themePreference: 'system',
        activeTab: 'grid',
        viewerIndex: 0,
        filteredRecords: [],
        orientation: DEFAULT_PREFERENCES.orientation,
        mediaType: DEFAULT_PREFERENCES.mediaType,
        minWidth: DEFAULT_PREFERENCES.minWidth,
        minHeight: DEFAULT_PREFERENCES.minHeight,
        hideSmall: DEFAULT_PREFERENCES.hideSmall,
        excludeDuplicates: DEFAULT_PREFERENCES.excludeDuplicates,
        playGifsInGrid: DEFAULT_PREFERENCES.playGifsInGrid,
        isOpen: false,
        isViewerOpen: false,
        controlsVisible: true,
        viewerInfoOpen: false,
        scanTimer: 0,
        observer: null,
        previousOverflow: null,
        historyEntryActive: false,
        lastTouchAt: 0,
        tapTimer: 0,
        gesture: null,
        mousePan: null,
        suppressNextClick: false,
        zoom: { scale: 1, x: 0, y: 0, nativeSize: false, maxScale: 4 },
        restoreFocusElement: null,
        viewerReturnFocusElement: null,
        viewerLoadToken: 0,
        pageSuspended: false,
        fallbackGifRefreshScheduled: false,
        launcherVisible: DEFAULT_PREFERENCES.launcherVisible,
        launcherPosition: { ...DEFAULT_PREFERENCES.launcherPosition },
        scanComplete: false
    };

    // --- src/core/webp-prober.js ---
    function isGifURL(value) {
        return typeof value === 'string' && (GIF_URL_PATTERN.test(value) || GIF_DATA_PATTERN.test(value));
    }

    function isWebpURL(value) {
        return typeof value === 'string' && (WEBP_URL_PATTERN.test(value) || WEBP_DATA_PATTERN.test(value));
    }

    function hasAnimatedWebpHeader(buffer) {
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        if (bytes.length < WEBP_HEADER_MIN_BYTES) return false;

        const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
        const isWebp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
        const isVp8x = bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x58;

        return isRiff && isWebp && isVp8x && (bytes[20] & 0x02) !== 0;
    }

    function isAnimatedDataWebp(dataUrl) {
        const commaIndex = dataUrl.indexOf(',');
        if (commaIndex < 0) return false;
        const header = dataUrl.slice(0, commaIndex);
        const payload = dataUrl.slice(commaIndex + 1);

        if (/;base64/i.test(header)) {
            try {
                // 28 Base64 chars decode to 21 bytes; 44 chars provide safe 4-char alignment (33 bytes).
                const binary = atob(payload.slice(0, 44));
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
                return hasAnimatedWebpHeader(bytes);
            } catch (_) {
                return false;
            }
        }

        try {
            const decoded = decodeURIComponent(payload.slice(0, 96));
            const bytes = new Uint8Array(decoded.length);
            for (let i = 0; i < decoded.length; i += 1) bytes[i] = decoded.charCodeAt(i);
            return hasAnimatedWebpHeader(bytes);
        } catch (_) {
            return false;
        }
    }

    function createWebpAnimationProber(adapter) {
        const probeCache = new Map();
        const queue = [];
        const inFlightControllers = new Map();
        let activeCount = 0;

        function drainQueue() {
            while (activeCount < MAX_CONCURRENT_WEBP_PROBES && queue.length > 0) {
                const task = queue.shift();
                if (!task || task.settled) continue;
                activeCount += 1;
                const controller = typeof AbortController === 'function' ? new AbortController() : null;
                inFlightControllers.set(task.url, controller);

                Promise.resolve()
                    .then(() => {
                        if (!adapter || typeof adapter.fetchHeaderBytes !== 'function') return null;
                        return adapter.fetchHeaderBytes(task.url, WEBP_HEADER_MIN_BYTES, controller);
                    })
                    .then((bytes) => {
                        const animated = Boolean(bytes && hasAnimatedWebpHeader(bytes));
                        task.settled = true;
                        task.resolve(animated);
                    })
                    .catch(() => {
                        probeCache.delete(task.url);
                        task.settled = true;
                        task.resolve(false);
                    })
                    .finally(() => {
                        inFlightControllers.delete(task.url);
                        activeCount = Math.max(0, activeCount - 1);
                        drainQueue();
                    });
            }
        }

        function probe(url) {
            if (!isWebpURL(url)) return Promise.resolve(false);

            if (WEBP_DATA_PATTERN.test(url)) {
                const cached = probeCache.get(url);
                if (cached) return cached;
                const resolved = Promise.resolve(isAnimatedDataWebp(url));
                probeCache.set(url, resolved);
                return resolved;
            }

            const existing = probeCache.get(url);
            if (existing) return existing;

            const promise = new Promise((resolve) => {
                queue.push({ url, resolve, settled: false });
                drainQueue();
            });
            probeCache.set(url, promise);
            return promise;
        }

        function cancelPending() {
            while (queue.length > 0) {
                const task = queue.shift();
                if (task && !task.settled) {
                    probeCache.delete(task.url);
                    task.settled = true;
                    task.resolve(false);
                }
            }
            for (const [url, controller] of inFlightControllers) {
                probeCache.delete(url);
                try { controller?.abort(); } catch (_) { /* Ignore abort errors. */ }
            }
            inFlightControllers.clear();
        }

        return {
            probe,
            cancelPending
        };
    }

    // --- src/core/discovery.js ---
    function toAbsoluteURL(value) {
        if (!value || typeof value !== 'string' || value.length > MAX_SCAN_URL_LENGTH) return '';
        const trimmed = value.trim();
        if (/^(blob:|data:image\/)/i.test(trimmed)) return trimmed;
        try {
            const url = new URL(trimmed, document.baseURI);
            return /^https?:$/i.test(url.protocol) ? url.href : '';
        } catch (_) { return ''; }
    }

    function isDirectVideoURL(value) {
        return typeof value === 'string' && DIRECT_VIDEO_EXTENSION.test(value) && !STREAMING_EXTENSION.test(value);
    }

    function toAbsoluteVideoURL(value) {
        if (!value || typeof value !== 'string' || value.length > MAX_SCAN_URL_LENGTH) return '';
        try {
            const url = new URL(value, document.baseURI);
            if (!/^https?:$/i.test(url.protocol)) return '';
            if (STREAMING_EXTENSION.test(url.href)) return '';
            return url.href;
        } catch (_) { return ''; }
    }

    function readVideoSource(video) {
        const candidates = [];
        const current = toAbsoluteVideoURL(video.currentSrc);
        const ownSource = toAbsoluteVideoURL(video.getAttribute('src') || video.src);
        if (current) candidates.push(current);
        if (ownSource) candidates.push(ownSource);
        video.querySelectorAll('source').forEach((source) => {
            const url = toAbsoluteVideoURL(source.getAttribute('src') || source.src);
            const type = (source.getAttribute('type') || '').toLowerCase();
            if (url && (type.startsWith('video/') || isDirectVideoURL(url))) candidates.push(url);
        });
        const sourceURL = candidates.find((url) => !STREAMING_EXTENSION.test(url)) || '';
        const poster = toAbsoluteURL(video.poster || video.getAttribute('poster') || '');
        const dimensions = intrinsicDimensionPair(video.videoWidth, video.videoHeight);
        const width = dimensions.width;
        const height = dimensions.height;
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        return { sourceURL, poster, width, height, duration };
    }

    function parseSrcset(srcset) {
        if (!srcset || typeof srcset !== 'string' || srcset.startsWith('data:')) return [];
        return srcset.split(',').map((part) => {
            const bits = part.trim().split(/\s+/);
            const url = bits[0];
            const descriptor = bits[1] || '1x';
            let score = 1;
            const width = descriptor.match(/^([\d.]+)w$/);
            const density = descriptor.match(/^([\d.]+)x$/);
            if (width) score = Number(width[1]);
            else if (density) score = Number(density[1]) * 1000;
            return { url: toAbsoluteURL(url), score };
        }).filter((item) => item.url).sort((a, b) => b.score - a.score);
    }

    function classifyImageCandidates(displayURL, linkedOriginal, highestResolution, downloadURL) {
        const orderedCandidates = [displayURL, linkedOriginal, highestResolution, downloadURL].filter(Boolean);
        const directGifURL = orderedCandidates.find(isGifURL) || '';
        if (directGifURL) {
            return {
                gifURL: directGifURL,
                isGif: true,
                gridGifSource: isGifURL(displayURL),
                webpCandidateURL: '',
                webpProbeStatus: 'none'
            };
        }

        const webpCandidateURL = [displayURL, linkedOriginal, highestResolution].find(isWebpURL) || '';
        if (webpCandidateURL) {
            return {
                gifURL: '',
                isGif: false,
                gridGifSource: false,
                webpCandidateURL,
                webpProbeStatus: 'pending'
            };
        }

        return {
            gifURL: '',
            isGif: false,
            gridGifSource: false,
            webpCandidateURL: '',
            webpProbeStatus: 'none'
        };
    }

    function readImageSource(img) {
        const imageAnchor = img.closest('a[href]');
        if (imageAnchor && isDirectVideoURL(toAbsoluteVideoURL(imageAnchor.getAttribute('href')))) {
            return { displayURL: '', downloadURL: '' };
        }
        const lazyCandidates = [
            img.getAttribute('data-original'),
            img.getAttribute('data-src'),
            img.getAttribute('data-lazy-src'),
            img.getAttribute('data-actualsrc'),
            img.getAttribute('data-url'),
            img.getAttribute('src')
        ].map(toAbsoluteURL).filter(Boolean);

        const srcsets = [img.getAttribute('srcset'), img.getAttribute('data-srcset')];
        if (img.parentElement && img.parentElement.tagName === 'PICTURE') {
            img.parentElement.querySelectorAll('source').forEach((source) => {
                srcsets.push(source.getAttribute('srcset'), source.getAttribute('data-srcset'));
            });
        }
        const srcsetCandidates = srcsets.flatMap(parseSrcset).sort((a, b) => b.score - a.score);
        const current = toAbsoluteURL(img.currentSrc);
        const hasLoadedMeaningfully = img.complete && img.naturalWidth > 1 && img.naturalHeight > 1;
        const displayURL = (hasLoadedMeaningfully && current) || lazyCandidates[0] || current || (srcsetCandidates[0] && srcsetCandidates[0].url) || '';
        const highestResolution = srcsetCandidates[0] ? srcsetCandidates[0].url : '';
        const anchor = img.closest('a[href]');
        let linkedOriginal = '';
        if (anchor) {
            const href = toAbsoluteURL(anchor.getAttribute('href'));
            if (href && href !== displayURL && (/\.(?:jpe?g|png|gif|webp|avif|bmp|svg|tiff?)(?:$|[?#])/i.test(href) || anchor.hasAttribute('download'))) {
                linkedOriginal = href;
            }
        }
        const downloadURL = linkedOriginal || highestResolution || current || displayURL;
        const classification = classifyImageCandidates(displayURL, linkedOriginal, highestResolution, downloadURL);
        return {
            displayURL,
            downloadURL,
            ...classification
        };
    }

    function isGifDisplaySource(record) {
        return Boolean(record && (record.gridGifSource || isGifURL(record.src)));
    }

    function intrinsicDimensionPair(width, height) {
        const validWidth = typeof width === 'number' ? width : Number.NaN;
        const validHeight = typeof height === 'number' ? height : Number.NaN;
        if (!Number.isFinite(validWidth) || !Number.isFinite(validHeight) || validWidth <= 0 || validHeight <= 0) {
            return { width: 0, height: 0 };
        }
        return { width: validWidth, height: validHeight };
    }

    function hasValidDimensions(record) {
        return Boolean(record && intrinsicDimensionPair(record.width, record.height).width > 0);
    }

    function imageDimensions(img) {
        // A source may have changed while the element still exposes the previous
        // resource's natural dimensions. Wait for the new image load before using
        // its intrinsic pair for filtering.
        if (img?.complete === false) return { width: 0, height: 0 };
        return intrinsicDimensionPair(img?.naturalWidth, img?.naturalHeight);
    }

    function videoDimensions(video) {
        return intrinsicDimensionPair(video?.videoWidth, video?.videoHeight);
    }

    function isTinyRecord(record) {
        return hasValidDimensions(record)
            && record.width < MIN_TINY_EDGE
            && record.height < MIN_TINY_EDGE;
    }

    function viewportContains(element) {
        if (!element || !element.isConnected) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.bottom >= 0 && rect.top <= window.innerHeight && rect.right >= 0 && rect.left <= window.innerWidth;
    }

    function collectElements(roots, selector) {
        const found = new Set();
        roots.forEach((root) => {
            if (!root || root.nodeType !== 1) return;
            if (root.matches?.(selector)) found.add(root);
            root.querySelectorAll?.(selector).forEach((element) => found.add(element));
        });
        return found;
    }

    function cleanupDetachedRecordElements(removedNodes = null) {
        if (!removedNodes) {
            state.records.forEach((record) => {
                if (record.element && !record.element.isConnected) record.element = null;
            });
            return;
        }
        const removedElements = new Set();
        removedNodes.forEach((node) => {
            if (!node || node.nodeType !== 1) return;
            if (node.matches?.('img, video, a[href]')) removedElements.add(node);
            node.querySelectorAll?.('img, video, a[href]').forEach((element) => removedElements.add(element));
        });
        removedElements.forEach((element) => {
            if (element.isConnected) return;
            const record = state.recordByElement.get(element);
            if (record && record.element === element) record.element = null;
        });
    }

    // --- src/core/grid.js ---
    function getMasonryColumnCountForDensity(baseCount, density, availableWidth, gap = 4) {
        const base = Math.max(1, Math.floor(Number(baseCount) || 3));
        const adjustment = density === 'large' ? -1 : (density === 'dense' ? 1 : 0);
        const width = Number(availableWidth);
        const safeGap = Math.max(0, Number(gap) || 0);
        const widthLimit = Number.isFinite(width) && width > 0
            ? Math.max(1, Math.floor((width + safeGap) / (MIN_MASONRY_TILE_WIDTH + safeGap)))
            : base + adjustment;
        return Math.max(1, Math.min(base + adjustment, widthLimit));
    }

    function distributeMasonryRecords(records, columnCount) {
        const count = Math.max(1, Math.floor(Number(columnCount) || 1));
        const columns = Array.from({ length: count }, () => []);
        records.forEach((record, itemIndex) => {
            columns[itemIndex % count].push({ record, itemIndex });
        });
        return columns;
    }

    function touchGifPreviewCache(record, canvas) {
        state.gifPreviewCache.delete(record);
        state.gifPreviewCache.set(record, canvas);
        while (state.gifPreviewCache.size > MAX_GIF_PREVIEW_CACHE) {
            let evicted = false;
            for (const [candidate, candidateCanvas] of state.gifPreviewCache) {
                if (candidate.tileVisible) continue;
                state.gifPreviewCache.delete(candidate);
                candidate.staticPreviewCanvas = null;
                candidate.staticPreviewSource = '';
                candidateCanvas.width = 1;
                candidateCanvas.height = 1;
                const tile = state.tiles.get(candidate);
                if (tile?.isConnected) updateTile(tile, candidate, state.filteredRecords.indexOf(candidate));
                evicted = true;
                break;
            }
            if (!evicted) break;
        }
    }

    function discardStaticGifPreview(record) {
        const canvas = record.staticPreviewCanvas;
        if (canvas) {
            state.gifPreviewCache.delete(record);
            canvas.width = 1;
            canvas.height = 1;
        }
        record.staticPreviewCanvas = null;
        record.staticPreviewSource = '';
    }

    function clearGifPreviewCache() {
        for (const [record, canvas] of state.gifPreviewCache) {
            canvas.width = 1;
            canvas.height = 1;
            record.staticPreviewCanvas = null;
            record.staticPreviewSource = '';
        }
        state.gifPreviewCache.clear();
    }

    function captureStaticGifPreview(record, image = record.element) {
        if (!record.isGif || !isGifDisplaySource(record) || !(image instanceof HTMLImageElement)) return null;
        if (record.staticPreviewCanvas && record.staticPreviewSource === record.src) {
            touchGifPreviewCache(record, record.staticPreviewCanvas);
            return record.staticPreviewCanvas;
        }
        if (!image.complete || image.naturalWidth < 1 || image.naturalHeight < 1) return null;
        try {
            const naturalWidth = image.naturalWidth;
            const naturalHeight = image.naturalHeight;
            const scale = Math.min(1, 480 / Math.max(naturalWidth, naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(naturalHeight * scale));
            const context = canvas.getContext('2d', { alpha: true });
            if (!context) return null;
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            canvas.className = 'gif-static-preview';
            canvas.setAttribute('aria-hidden', 'true');
            record.staticPreviewCanvas = canvas;
            record.staticPreviewSource = record.src;
            touchGifPreviewCache(record, canvas);
            return canvas;
        } catch (_) {
            return null;
        }
    }

    function uniqueMediaRecords() {
        const seen = new Set();
        return state.records.filter((record) => {
            const identityURL = record.type === 'image' && record.isGif && record.gifURL ? record.gifURL : record.src;
            const key = `${record.type}:${identityURL}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    function collectionRecords() {
        return state.excludeDuplicates ? uniqueMediaRecords() : state.records.slice();
    }

    const ORIENTATION_RATIO_TOLERANCE = 1.12;

    function orientationOf(record) {
        if (!hasValidDimensions(record)) return 'unknown';
        const ratio = Number(record.width) / Number(record.height);
        if (!Number.isFinite(ratio) || ratio <= 0) return 'unknown';
        if (ratio > ORIENTATION_RATIO_TOLERANCE) return 'landscape';
        if (ratio < 1 / ORIENTATION_RATIO_TOLERANCE) return 'portrait';
        return 'square';
    }

    function collectionComposition(records = collectionRecords()) {
        const composition = {
            total: records.length,
            images: 0,
            videos: 0,
            portrait: 0,
            landscape: 0,
            square: 0,
            unknown: 0
        };

        records.forEach((record) => {
            if (record.type === 'image') {
                composition.images += 1;
                composition[orientationOf(record)] += 1;
            } else if (record.type === 'video') {
                composition.videos += 1;
            }
        });
        return composition;
    }

    function filteredRecords() {
        const filtered = collectionRecords().filter((record) => {
            if (state.mediaType !== 'all' && record.type !== state.mediaType) return false;
            if (state.hideSmall && isTinyRecord(record)) return false;
            const orientation = orientationOf(record);
            if (state.orientation !== 'all' && (orientation === 'unknown' || orientation !== state.orientation)) return false;
            if (state.minWidth && (!hasValidDimensions(record) || record.width < state.minWidth)) return false;
            if (state.minHeight && (!hasValidDimensions(record) || record.height < state.minHeight)) return false;
            return true;
        });
        return filtered.sort((a, b) => {
            const aConnected = Boolean(a.element?.isConnected);
            const bConnected = Boolean(b.element?.isConnected);
            if (aConnected && bConnected && a.element !== b.element) {
                const position = a.element.compareDocumentPosition(b.element);
                if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
                if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
            }
            if (aConnected !== bConnected) return aConnected ? -1 : 1;
            return (a.order || 0) - (b.order || 0);
        });
    }

    function formatDuration(seconds) {
        if (!Number.isFinite(seconds) || seconds <= 0) return '';
        const total = Math.floor(seconds);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const secs = total % 60;
        return hours > 0
            ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
            : `${minutes}:${String(secs).padStart(2, '0')}`;
    }

    function playIconMarkup() {
        return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5c0-.8.9-1.3 1.6-.9l9.2 6.5a1.1 1.1 0 0 1 0 1.8l-9.2 6.5c-.7.5-1.6-.1-1.6-.9z"/></svg>';
    }

    function gifsShouldAnimateInGrid() {
        return state.playGifsInGrid && state.activeTab === 'grid' && state.isOpen && !state.isViewerOpen;
    }

    function createVideoPlaceholder(record) {
        const placeholder = document.createElement('span');
        placeholder.className = 'video-placeholder';
        placeholder.innerHTML = playIconMarkup();
        if (record.width && record.height) placeholder.style.aspectRatio = `${record.width} / ${record.height}`;
        return placeholder;
    }

    function tileSignature(record) {
        return [
            record.type, record.src, record.downloadURL, record.gifURL || '',
            record.poster || '', record.width || 0, record.height || 0,
            record.duration || 0, record.alt || '', record.title || '',
            record.isGif ? 1 : 0, gifsShouldAnimateInGrid() ? 1 : 0,
            record.staticPreviewCanvas ? 1 : 0
        ].join('|');
    }

    // --- src/core/viewer.js ---
    function calculateNativeSizeScale(naturalWidth, naturalHeight, displayedWidth, displayedHeight) {
        const dimensions = intrinsicDimensionPair(naturalWidth, naturalHeight);
        const width = Number(displayedWidth);
        const height = Number(displayedHeight);
        if (!hasValidDimensions(dimensions) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
            return null;
        }
        const scale = Math.max(dimensions.width / width, dimensions.height / height);
        if (!Number.isFinite(scale) || scale < 1) return null;
        return Number(scale.toFixed(3));
    }

    function safeFilename(url, index, mediaType = 'image', isGif = false) {
        let name = '';
        try {
            const parsed = new URL(url);
            name = decodeURIComponent(parsed.pathname.split('/').pop() || '');
        } catch (_) { /* Use fallback below. */ }
        name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
        const isWebp = isWebpURL(url);
        const defaultExt = isWebp ? 'webp' : (isGif ? 'gif' : (mediaType === 'video' ? 'mp4' : 'jpg'));
        if (!name || name.length > 120 || !/\.[a-z0-9]{2,8}$/i.test(name)) {
            name = `${mediaType}-${String(index + 1).padStart(3, '0')}.${defaultExt}`;
        }
        if (isWebp && !/\.webp$/i.test(name)) {
            name = name.replace(/\.[a-z0-9]{2,8}$/i, '') + '.webp';
        } else if (isGif && !isWebp && !/\.gif$/i.test(name)) {
            name = name.replace(/\.[a-z0-9]{2,8}$/i, '') + '.gif';
        }
        return `${String(index + 1).padStart(3, '0')}-${name}`;
    }

    function fallbackDownloadOrOpen(url, filename) {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.rel = 'noopener noreferrer';
        if (/^https?:\/\//i.test(url)) link.target = '_blank';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
    }

    function isViewerVideoFullscreen(video, documentRef = document) {
        if (!video) return false;
        let root = null;
        try { root = video.getRootNode?.() || null; } catch (_) { /* Use document-level state below. */ }
        const fullscreenElement = root?.fullscreenElement || documentRef?.fullscreenElement || null;
        const webkitFullscreenElement = root?.webkitFullscreenElement || documentRef?.webkitFullscreenElement || null;
        let matchesFullscreenSelector = false;
        try { matchesFullscreenSelector = Boolean(video.matches?.(':fullscreen')); } catch (_) { /* Unsupported selector. */ }
        return fullscreenElement === video
            || Boolean(fullscreenElement?.contains?.(video))
            || webkitFullscreenElement === video
            || Boolean(webkitFullscreenElement?.contains?.(video))
            || matchesFullscreenSelector
            || video.webkitDisplayingFullscreen === true
            || video.webkitPresentationMode === 'fullscreen';
    }

    function isViewerVideoPlaying(video) {
        return Boolean(video && video.paused === false && video.ended !== true);
    }

    function nativeVideoOwnsInteraction(record, video, documentRef = document) {
        return Boolean(record?.type === 'video'
            && (isViewerVideoPlaying(video) || isViewerVideoFullscreen(video, documentRef)));
    }

    /*
     * Wheel events do not expose a universal hardware identifier. Be conservative:
     * accept browser pinch events (pixel mode + ctrlKey), and small, mostly vertical
     * pixel deltas that are characteristic of two-finger trackpad scrolling. Ignore
     * line/page deltas and larger pixel steps commonly produced by mouse wheels.
     */
    function classifyViewerWheelInput(event) {
        if (!event || event.deltaMode !== 0) return null;
        const deltaX = Number(event.deltaX);
        const deltaY = Number(event.deltaY);
        if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || deltaY === 0) return null;

        if (event.ctrlKey && Math.abs(deltaY) <= 120) return 'pinch';

        const absY = Math.abs(deltaY);
        const absX = Math.abs(deltaX);
        if (absY <= 48 && absX <= Math.max(8, absY * 0.45)) return 'trackpad-scroll';
        return null;
    }

    // --- src/core/template.js ---
    const GALLERY_SHADOW_TEMPLATE = `
      <style>
        :host {
          all: initial;
          position: fixed;
          inset: 0;
          z-index: 2147483647;
          pointer-events: none;
          color-scheme: light;
          --vg-app-bg: #f8f8f6;
          --vg-surface: #ffffff;
          --vg-surface-muted: #fafaf9;
          --vg-surface-subtle: #f3f4f2;
          --vg-text: #202124;
          --vg-text-strong: #171819;
          --vg-text-secondary: #55585a;
          --vg-text-muted: #85878a;
          --vg-text-subtle: #888a8c;
          --vg-border: rgba(25,25,25,.07);
          --vg-border-strong: rgba(25,25,25,.12);
          --vg-divider: #eeeeeb;
          --vg-control-border: #e7e7e3;
          --vg-selected-bg: #292b2d;
          --vg-selected-text: #ffffff;
          --vg-accent: #282a2c;
          --vg-focus: #171819;
          --vg-viewer-focus: #202124;
          --vg-link: #3c5f86;
          --vg-launcher-bg: rgba(24,25,27,.94);
          --vg-launcher-border: rgba(255,255,255,.18);
          --vg-launcher-text: #ffffff;
          --vg-media-bg: #e8e8e5;
          --vg-media-inner: #ececea;
          --vg-placeholder-start: #d8d9d6;
          --vg-placeholder-end: #aeb1ae;
          --vg-gif-start: #e4e5e2;
          --vg-gif-end: #cfd1ce;
          --vg-tabbar-bg: rgba(250,250,248,.97);
          --vg-app-shadow: 0 2px 8px rgba(0,0,0,.025);
          --vg-viewer-bg: #f0f0ed;
          --vg-viewer-text: #202124;
          --vg-viewer-top-gradient: linear-gradient(to bottom, rgba(0,0,0,.40) 0%, rgba(0,0,0,.18) 52%, rgba(0,0,0,0) 100%);
          --vg-viewer-pill-bg: rgba(255,255,255,.78);
          --vg-viewer-pill-border: rgba(25,25,25,.15);
          --vg-viewer-pill-text: #202124;
          --vg-viewer-info-bg: rgba(255,255,255,.96);
          --vg-viewer-info-border: rgba(25,25,25,.12);
          --vg-viewer-info-text: #202124;
          --vg-viewer-info-muted: #686f75;
          --vg-viewer-info-divider: rgba(25,25,25,.10);
          --vg-toast-bg: rgba(255,255,255,.96);
          --vg-toast-border: rgba(25,25,25,.14);
          --vg-toast-text: #202124;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          -webkit-tap-highlight-color: transparent;
        }
        :host([data-theme="dark"]) {
          color-scheme: dark;
          --vg-app-bg: #141719;
          --vg-surface: #1d2226;
          --vg-surface-muted: #252b30;
          --vg-surface-subtle: #293137;
          --vg-text: #eef1f3;
          --vg-text-strong: #f7f8f9;
          --vg-text-secondary: #c6cbd0;
          --vg-text-muted: #9da5ac;
          --vg-text-subtle: #aab1b7;
          --vg-border: rgba(255,255,255,.11);
          --vg-border-strong: rgba(255,255,255,.17);
          --vg-divider: rgba(255,255,255,.10);
          --vg-control-border: #414a51;
          --vg-selected-bg: #e2e8ec;
          --vg-selected-text: #20262b;
          --vg-accent: #dce3e8;
          --vg-focus: #e7edf1;
          --vg-viewer-focus: #ffffff;
          --vg-link: #9bc8f3;
          --vg-launcher-bg: rgba(37,42,46,.97);
          --vg-launcher-border: rgba(255,255,255,.2);
          --vg-launcher-text: #f5f7f8;
          --vg-media-bg: #262d32;
          --vg-media-inner: #20262b;
          --vg-placeholder-start: #3c464d;
          --vg-placeholder-end: #252d33;
          --vg-gif-start: #374149;
          --vg-gif-end: #283138;
          --vg-tabbar-bg: rgba(27,32,36,.98);
          --vg-app-shadow: 0 2px 12px rgba(0,0,0,.22);
          --vg-viewer-bg: #08090a;
          --vg-viewer-text: #ffffff;
          --vg-viewer-top-gradient: linear-gradient(to bottom, rgba(0,0,0,.40) 0%, rgba(0,0,0,.18) 52%, rgba(0,0,0,0) 100%);
          --vg-viewer-pill-bg: rgba(34,35,37,.46);
          --vg-viewer-pill-border: rgba(255,255,255,.19);
          --vg-viewer-pill-text: #ffffff;
          --vg-viewer-info-bg: rgba(27,29,31,.94);
          --vg-viewer-info-border: rgba(255,255,255,.16);
          --vg-viewer-info-text: #ffffff;
          --vg-viewer-info-muted: rgba(255,255,255,.58);
          --vg-viewer-info-divider: rgba(255,255,255,.09);
          --vg-toast-bg: rgba(31,32,34,.92);
          --vg-toast-border: rgba(255,255,255,.12);
          --vg-toast-text: #ffffff;
        }
        *, *::before, *::after { box-sizing: border-box; }
        button, input { font: inherit; }
        button { -webkit-appearance: none; appearance: none; }
        [hidden] { display: none !important; }

        .sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }

        .app :is(button, input, a, [tabindex]):focus-visible {
          outline: 2px solid var(--vg-focus);
          outline-offset: 2px;
        }
        .launcher:focus-visible,
        .app-close:focus-visible {
          outline: 2px solid #ffffff;
          outline-offset: 2px;
          box-shadow: 0 0 0 4px rgba(8,9,10,.78);
        }
        .viewer :is(button, video, [tabindex]):focus-visible {
          outline: 2px solid var(--vg-viewer-focus);
          outline-offset: 2px;
          box-shadow: 0 0 0 4px rgba(8,9,10,.45);
        }

        .launcher {
          position: fixed;
          right: max(16px, env(safe-area-inset-right));
          bottom: max(18px, env(safe-area-inset-bottom));
          width: 50px;
          height: 50px;
          border: 1px solid var(--vg-launcher-border);
          border-radius: 50%;
          display: grid;
          place-items: center;
          color: var(--vg-launcher-text);
          background: var(--vg-launcher-bg);
          box-shadow: 0 5px 22px rgba(0,0,0,.25);
          pointer-events: auto;
          cursor: grab;
          touch-action: none;
          user-select: none;
          -webkit-user-select: none;
          --vg-safe-top: env(safe-area-inset-top, 0px);
          --vg-safe-right: env(safe-area-inset-right, 0px);
          --vg-safe-bottom: env(safe-area-inset-bottom, 0px);
          --vg-safe-left: env(safe-area-inset-left, 0px);
        }
        .launcher.is-dragging { cursor: grabbing; transition: none !important; }
        .safe-area-probe { position: fixed; z-index: -1; width: 0; height: 0; visibility: hidden; pointer-events: none; padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
        .launcher svg { width: 23px; height: 23px; pointer-events: none; }
        .app-close { position: absolute; z-index: 6; right: max(16px, env(safe-area-inset-right)); bottom: max(18px, env(safe-area-inset-bottom)); cursor: pointer; touch-action: manipulation; user-select: auto; -webkit-user-select: auto; }
        .app-close svg { width: 20px; height: 20px; }

        .app {
          position: fixed;
          inset: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          color: var(--vg-text);
          background: var(--vg-app-bg);
          pointer-events: auto;
          overscroll-behavior: none;
        }
        .tabbar {
          flex: 0 0 auto;
          display: grid;
          grid-template-columns: 1fr 1fr;
          padding-top: env(safe-area-inset-top);
          min-height: calc(58px + env(safe-area-inset-top));
          background: var(--vg-tabbar-bg);
          border-bottom: 1px solid var(--vg-border);
          box-shadow: var(--vg-app-shadow);
        }
        .tab {
          position: relative;
          min-width: 0;
          display: grid;
          place-items: center;
          border: 0;
          padding: 10px 0 11px;
          background: transparent;
          color: var(--vg-text-muted);
          cursor: pointer;
          touch-action: manipulation;
        }
        .tab svg { width: 23px; height: 23px; }
        .tab[aria-selected="true"] { color: var(--vg-text-strong); }
        .tab[aria-selected="true"]::after {
          content: "";
          position: absolute;
          bottom: 0;
          left: 25%;
          width: 50%;
          height: 2px;
          border-radius: 2px 2px 0 0;
          background: var(--vg-selected-bg);
        }
        .panel {
          scrollbar-color: var(--vg-control-border) transparent;
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
        }
        .panel::-webkit-scrollbar { width: 7px; }
        .panel::-webkit-scrollbar-thumb { background: var(--vg-control-border); border-radius: 7px; }
        .gallery-panel { padding: 5px 4px max(82px, calc(env(safe-area-inset-bottom) + 70px)); }
        .gallery-grid {
          --gallery-base-column-count: 3;
          --gallery-column-count: 3;
          display: grid;
          grid-template-columns: repeat(var(--gallery-column-count), minmax(0, 1fr));
          align-items: start;
          column-gap: 4px;
        }
        .gallery-column {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 4px;
          min-width: 0;
        }
        .tile {
          position: relative;
          display: block;
          align-self: start;
          width: 100%;
          margin: 0;
          padding: 0;
          overflow: hidden;
          border: 0;
          border-radius: 2px;
          background: var(--vg-media-bg);
          cursor: pointer;
          line-height: 0;
        }
        .tile img, .tile canvas {
          display: block;
          width: 100%;
          height: auto;
          min-height: 48px;
          object-fit: contain;
          background: var(--vg-media-inner);
        }
        .tile.is-broken { min-height: 72px; }
        .video-placeholder {
          display: grid;
          place-items: center;
          width: 100%;
          min-height: 96px;
          aspect-ratio: 16 / 9;
          background: linear-gradient(145deg, var(--vg-placeholder-start), var(--vg-placeholder-end));
          color: var(--vg-text-secondary);
        }
        .video-placeholder svg { width: 34px; height: 34px; }
        .gif-placeholder {
          display: block;
          width: 100%;
          min-height: 64px;
          background: linear-gradient(145deg, var(--vg-gif-start), var(--vg-gif-end));
        }
        .tile-play {
          position: absolute;
          top: 7px;
          right: 7px;
          width: 25px;
          height: 25px;
          display: grid;
          place-items: center;
          border: 1px solid rgba(255,255,255,.26);
          border-radius: 50%;
          background: rgba(0,0,0,.48);
          color: #fff;
          box-shadow: 0 1px 6px rgba(0,0,0,.18);
        }
        .tile-play svg { width: 13px; height: 13px; }
        .tile-duration {
          position: absolute;
          right: 6px;
          bottom: 6px;
          padding: 4px 6px;
          border: 1px solid rgba(255,255,255,.18);
          border-radius: 5px;
          background: rgba(0,0,0,.68);
          color: #fff;
          font-size: 10px;
          font-weight: 650;
          line-height: 1;
          font-variant-numeric: tabular-nums;
        }
        .tile.is-broken::after {
          content: "Image unavailable";
          display: block;
          padding: 22px 5px;
          color: var(--vg-text-muted);
          font-size: 10px;
          line-height: 1.3;
          text-align: center;
        }
        .empty {
          min-height: 50vh;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 32px 24px;
          color: var(--vg-text-muted);
          text-align: center;
        }
        .empty svg { width: 32px; height: 32px; opacity: .55; }
        .empty strong { color: var(--vg-text-strong); font-size: 15px; font-weight: 600; }
        .empty span { max-width: 270px; font-size: 13px; line-height: 1.5; }

        .details-panel {
          padding: 22px 18px max(82px, calc(env(safe-area-inset-bottom) + 70px));
          background: var(--vg-app-bg);
        }
        .section { margin: 0 0 26px; }
        .section-title {
          margin: 0 0 11px;
          color: var(--vg-text-muted);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: .09em;
          text-transform: uppercase;
        }
        .detail-card {
          overflow: hidden;
          border: 1px solid var(--vg-border);
          border-radius: 13px;
          background: var(--vg-surface);
        }
        .detail-row { padding: 12px 14px; border-bottom: 1px solid var(--vg-divider); }
        .detail-row:last-child { border-bottom: 0; }
        .detail-label {
          display: block;
          margin-bottom: 5px;
          color: var(--vg-text-subtle);
          font-size: 10px;
          font-weight: 700;
          letter-spacing: .07em;
          text-transform: uppercase;
        }
        .detail-value {
          display: block;
          overflow-wrap: anywhere;
          color: var(--vg-text);
          font-size: 13px;
          line-height: 1.45;
        }
        a.detail-value { color: var(--vg-link); text-decoration: none; }
        a.detail-value:hover { text-decoration: underline; }
        .stat-grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 7px; }
        .stat {
          min-width: 0;
          padding: 13px 8px;
          border: 1px solid var(--vg-border);
          border-radius: 12px;
          background: var(--vg-surface);
        }
        .stat strong { display: block; color: var(--vg-text-strong); font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; }
        .stat span { display: block; margin-top: 4px; color: var(--vg-text-muted); font-size: 10px; line-height: 1.3; }
        .composition-card { margin-top: 8px; padding: 12px; border: 1px solid var(--vg-border); border-radius: 12px; background: var(--vg-surface); }
        .composition-heading { margin: 0 0 9px; color: var(--vg-text-secondary); font-size: 10px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; }
        .composition-grid { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 6px; }
        .composition-item { min-width: 0; padding: 8px 5px; border-radius: 8px; background: var(--vg-surface-subtle); text-align: center; }
        .composition-item strong { display: block; color: var(--vg-text-strong); font-size: 16px; font-weight: 650; font-variant-numeric: tabular-nums; }
        .composition-item span { display: block; margin-top: 3px; color: var(--vg-text-muted); font-size: 9px; line-height: 1.25; overflow-wrap: anywhere; }
        .composition-note { margin: 8px 0 0; color: var(--vg-text-muted); font-size: 10px; line-height: 1.4; }
        .filter-card { padding: 14px; border: 1px solid var(--vg-border); border-radius: 13px; background: var(--vg-surface); }
        .filter-label { display: block; margin: 0 0 9px; color: var(--vg-text-muted); font-size: 11px; font-weight: 650; }
        .chips { display: grid; grid-template-columns: repeat(4,1fr); gap: 6px; }
        .media-type-chips { grid-template-columns: repeat(3,1fr); }
        .density-control { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 12px; }
        .density-control label, .appearance-control label { color: var(--vg-text-secondary); font-size: 12px; }
        .appearance-control { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 12px; }
        .density-control select, .appearance-control select { min-width: 132px; min-height: 36px; padding: 6px 28px 6px 9px; border: 1px solid var(--vg-control-border); border-radius: 9px; background: var(--vg-surface-muted); color: var(--vg-text); font-size: 12px; }
        .dimension-availability { margin: 13px 0 0; padding: 9px 10px; border-radius: 8px; background: var(--vg-surface-subtle); color: var(--vg-text-secondary); font-size: 11px; line-height: 1.45; }
        .chip {
          min-height: 36px;
          padding: 7px 4px;
          border: 1px solid var(--vg-control-border);
          border-radius: 9px;
          background: var(--vg-surface-muted);
          color: var(--vg-text-secondary);
          font-size: 11px;
          cursor: pointer;
        }
        .chip[aria-pressed="true"] { border-color: var(--vg-selected-bg); background: var(--vg-selected-bg); color: var(--vg-selected-text); }
        .range-block { margin-top: 17px; }
        .range-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 5px; color: var(--vg-text-secondary); font-size: 12px; }
        .range-heading output { color: var(--vg-text); font-weight: 650; font-variant-numeric: tabular-nums; }
        input[type="range"] { display: block; width: 100%; height: 26px; margin: 0; accent-color: var(--vg-accent); }
        .check-row { display: flex; align-items: center; gap: 10px; padding: 10px 0 0; color: var(--vg-text-secondary); font-size: 12px; cursor: pointer; }
        .check-row input { width: 17px; height: 17px; margin: 0; accent-color: var(--vg-text); cursor: pointer; }
        .filter-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 14px; }
        .filter-count { color: var(--vg-text-muted); font-size: 11px; }
        .help-text { margin: 8px 0 0 27px; color: var(--vg-text-muted); font-size: 11px; line-height: 1.45; }
        .text-button { border: 0; padding: 7px 0; background: transparent; color: var(--vg-text-secondary); font-size: 12px; font-weight: 650; cursor: pointer; }

        .viewer {
          position: fixed;
          inset: 0;
          overflow: hidden;
          background: var(--vg-viewer-bg);
          color: var(--vg-viewer-text);
          pointer-events: auto;
          touch-action: none;
          user-select: none;
          -webkit-user-select: none;
        }
        .viewer-stage {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
          touch-action: none;
        }
        .viewer-stage.is-zoomed { cursor: grab; }
        .viewer-stage.is-panning { cursor: grabbing; }
        /* Let the native video player receive touch actions while it owns interaction. */
        .viewer.is-native-player-owner,
        .viewer.is-native-player-owner .viewer-stage,
        .viewer.is-native-player-owner .viewer-video { touch-action: auto; }
        .viewer.is-native-player-owner .viewer-nav { pointer-events: none; }
        .viewer-image {
          display: block;
          max-width: 100%;
          max-height: 100%;
          width: auto;
          height: auto;
          object-fit: contain;
          transform-origin: center center;
          will-change: transform;
          pointer-events: none;
          -webkit-user-drag: none;
        }
        .viewer-image.is-loading { opacity: .001; }
        .viewer-video {
          display: block;
          max-width: 100%;
          max-height: 100%;
          width: 100%;
          height: 100%;
          object-fit: contain;
          background: #000;
          touch-action: manipulation;
        }
        .viewer-video[hidden] { display: none !important; }
        .viewer-top {
          position: absolute;
          z-index: 3;
          top: 0;
          left: 0;
          right: 0;
          display: grid;
          grid-template-columns: auto 1fr auto;
          column-gap: 7px;
          align-items: start;
          padding: calc(env(safe-area-inset-top) + 13px) 15px 42px;
          background: var(--vg-viewer-top-gradient);
          opacity: 1;
          transition: opacity .18s ease;
          pointer-events: none;
        }
        .viewer-top.is-hidden { opacity: 0; visibility: hidden; pointer-events: none; }
        .glass-pill {
          width: 43px;
          height: 43px;
          display: grid;
          place-items: center;
          border: 1px solid var(--vg-viewer-pill-border);
          border-radius: 999px;
          background: var(--vg-viewer-pill-bg);
          color: var(--vg-viewer-pill-text);
          box-shadow: 0 2px 14px rgba(0,0,0,.16);
          -webkit-backdrop-filter: blur(18px) saturate(145%);
          backdrop-filter: blur(18px) saturate(145%);
          cursor: pointer;
          pointer-events: auto;
          touch-action: manipulation;
          transition: background .15s ease, border-color .15s ease, opacity .18s ease;
        }
        .glass-pill svg { width: 20px; height: 20px; }
        .glass-pill:disabled {
          opacity: .32;
          cursor: default;
          pointer-events: none;
        }
        .viewer-back { justify-self: start; }
        .viewer-counter {
          min-width: 76px;
          height: 39px;
          padding: 0 15px;
          display: grid;
          place-items: center;
          border: 1px solid var(--vg-viewer-pill-border);
          border-radius: 999px;
          background: var(--vg-viewer-pill-bg);
          color: var(--vg-viewer-pill-text);
          font-size: 12px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          letter-spacing: .035em;
          box-shadow: 0 2px 14px rgba(0,0,0,.14);
          -webkit-backdrop-filter: blur(18px) saturate(145%);
          backdrop-filter: blur(18px) saturate(145%);
        }
        .viewer-tools { display: flex; align-items: center; justify-self: end; gap: 7px; pointer-events: auto; }
        .viewer-tools .glass-pill { width: 40px; height: 40px; }
        .viewer-native-size { width: 43px !important; font-size: 11px; font-weight: 700; letter-spacing: -.03em; }
        .viewer-download { justify-self: end; }
        .viewer-info-panel {
          position: absolute; z-index: 4; top: calc(env(safe-area-inset-top) + 68px); right: max(14px, env(safe-area-inset-right));
          width: min(320px, calc(100vw - 28px)); max-height: min(58vh, 460px); overflow: auto;
          padding: 14px; border: 1px solid var(--vg-viewer-info-border); border-radius: 14px;
          background: var(--vg-viewer-info-bg); color: var(--vg-viewer-info-text); box-shadow: 0 8px 32px rgba(0,0,0,.35);
          -webkit-backdrop-filter: blur(20px) saturate(135%); backdrop-filter: blur(20px) saturate(135%);
          user-select: text; -webkit-user-select: text;
        }
        .viewer-info-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
        .viewer-info-head strong { font-size: 12px; font-weight: 650; }
        .viewer-info-close { width: 30px; height: 30px; border: 0; border-radius: 50%; background: var(--vg-surface-subtle); color: var(--vg-viewer-info-text); font-size: 19px; line-height: 1; cursor: pointer; }
        .viewer-info-row { display: grid; grid-template-columns: 84px minmax(0,1fr); gap: 10px; padding: 8px 0; border-top: 1px solid var(--vg-viewer-info-divider); }
        .viewer-info-label { color: var(--vg-viewer-info-muted); font-size: 10px; }
        .viewer-info-value { min-width: 0; overflow-wrap: anywhere; color: var(--vg-viewer-info-text); font-size: 11px; line-height: 1.4; }
        .viewer-info-empty { color: var(--vg-viewer-info-muted); font-size: 11px; line-height: 1.45; }
        .viewer-nav {
          position: absolute;
          z-index: 3;
          top: 50%;
          transform: translateY(-50%);
          display: none;
        }
        .viewer-nav.is-hidden { opacity: 0; visibility: hidden; pointer-events: none; }
        .viewer-prev { left: max(18px, env(safe-area-inset-left)); }
        .viewer-next { right: max(18px, env(safe-area-inset-right)); }
        @media (hover: hover) and (pointer: fine), (min-width: 680px) {
          .viewer-nav { display: grid; }
        }
        @media (hover: hover) {
          .launcher:hover, .app-close:hover { filter: brightness(.92); }
          .tab:hover { color: var(--vg-text-strong); }
          .tile:hover { opacity: .94; }
          .chip:not([aria-pressed="true"]):hover { border-color: var(--vg-border-strong); color: var(--vg-text-strong); }
          .text-button:hover { color: var(--vg-text-strong); }
          .glass-pill:not(:disabled):hover {
            background: var(--vg-viewer-pill-bg);
            border-color: var(--vg-viewer-pill-border);
          }
        }
        .toast {
          position: fixed;
          z-index: 5;
          left: 50%;
          bottom: max(24px, env(safe-area-inset-bottom));
          max-width: calc(100vw - 40px);
          transform: translateX(-50%);
          padding: 10px 14px;
          border: 1px solid var(--vg-toast-border);
          border-radius: 999px;
          background: var(--vg-toast-bg);
          color: var(--vg-toast-text);
          font-size: 12px;
          line-height: 1.35;
          text-align: center;
          box-shadow: 0 5px 24px rgba(0,0,0,.22);
          pointer-events: none;
        }
        @media (max-width: 380px) {
          .viewer-top { grid-template-columns: auto minmax(0,1fr) auto; column-gap: 7px; padding-left: 10px; padding-right: 10px; }
          .viewer-counter { min-width: 56px; padding-left: 8px; padding-right: 8px; font-size: 10px; }
          .viewer-tools { gap: 3px; }
          .viewer-tools .glass-pill { width: 34px; height: 34px; }
          .viewer-tools .viewer-native-size { width: 36px !important; }
        }
        @media (min-width: 680px) {
          .gallery-panel { padding-left: 10px; padding-right: 10px; }
          .gallery-grid { --gallery-base-column-count: 4; --gallery-column-count: 4; column-gap: 7px; }
          .gallery-column { gap: 7px; }
          .details-panel { padding-left: max(24px, calc((100vw - 700px)/2)); padding-right: max(24px, calc((100vw - 700px)/2)); }
          .viewer-top { padding-left: 22px; padding-right: 22px; }
          .viewer-image { max-width: min(100%, 1400px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .viewer-top, .glass-pill { transition: none; }
        }
      </style>

      <div class="safe-area-probe" id="safeAreaProbe" aria-hidden="true"></div>
      <button class="launcher" id="launcher" type="button" aria-label="Open Gallery Mode" title="Open Gallery Mode" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/></svg>
      </button>

      <section class="app" id="app" role="dialog" aria-modal="true" aria-label="Gallery Mode" tabindex="-1" hidden>
        <nav class="tabbar" role="tablist" aria-label="Gallery Mode views">
          <button class="tab" id="gridTab" type="button" role="tab" aria-controls="galleryPanel" aria-label="Gallery" aria-selected="true" title="Gallery">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
          </button>
          <button class="tab" id="detailsTab" type="button" role="tab" aria-controls="detailsPanel" aria-label="Details and filters" aria-selected="false" title="Details">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>
          </button>
        </nav>

        <section class="panel gallery-panel" id="galleryPanel" role="tabpanel" aria-labelledby="gridTab" aria-label="Media gallery">
          <div class="gallery-grid" id="galleryGrid"></div>
          <div class="empty" id="galleryEmpty" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
            <strong id="emptyTitle">No media to show</strong>
            <span id="emptyMessage">There are no media items matching the current filters. Check the Details tab.</span>
          </div>
        </section>

        <section class="panel details-panel" id="detailsPanel" role="tabpanel" aria-labelledby="detailsTab" aria-label="Page details and filters" hidden>
          <div class="section">
            <h2 class="section-title">Webpage</h2>
            <div class="detail-card" id="metadataCard"></div>
          </div>
          <div class="section">
            <h2 class="section-title">Media collection</h2>
            <div class="stat-grid">
              <div class="stat"><strong id="statDiscovered">0</strong><span>Total items</span></div>
              <div class="stat"><strong id="statImages">0</strong><span>Images</span></div>
              <div class="stat"><strong id="statVideos">0</strong><span>Videos</span></div>
            </div>
            <div class="composition-card" id="compositionSummary" role="group" aria-labelledby="compositionHeading">
              <div class="composition-heading" id="compositionHeading">Image orientation</div>
              <div class="composition-grid">
                <div class="composition-item"><strong id="statPortrait">0</strong><span>Portrait</span></div>
                <div class="composition-item"><strong id="statLandscape">0</strong><span>Landscape</span></div>
                <div class="composition-item"><strong id="statSquare">0</strong><span>Square</span></div>
                <div class="composition-item"><strong id="statUnknownOrientation">0</strong><span>Unknown</span></div>
              </div>
              <p class="composition-note">Counts use the current collection (after duplicate exclusion, when enabled) and ignore other filters. Unknown means image dimensions are unavailable, not a separate image orientation.</p>
            </div>
          </div>
          <div class="section">
            <h2 class="section-title">Playback</h2>
            <div class="filter-card">
              <label class="check-row"><input id="playGifsInGrid" type="checkbox"><span>Play GIFs in grid</span></label>
              <p class="help-text">GIF and animated WebP previews stay still until enabled. In Lightroom, animation follows your browser’s settings.</p>
            </div>
          </div>
          <div class="section">
            <h2 class="section-title">Grid</h2>
            <div class="filter-card density-control">
              <label for="masonryDensity">Masonry density</label>
              <select id="masonryDensity" aria-label="Masonry density">
                <option value="large">Larger tiles</option>
                <option value="default">Default</option>
                <option value="dense">Denser grid</option>
              </select>
            </div>
          </div>
          <div class="section">
            <h2 class="section-title">Appearance</h2>
            <div class="filter-card appearance-control">
              <label for="themeMode">Theme</label>
              <select id="themeMode" aria-label="Appearance theme">
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
            <p class="help-text">Remembered separately for each site origin.</p>
          </div>
          <div class="section">
            <h2 class="section-title">Filters</h2>
            <div class="filter-card">
              <span class="filter-label">Media type</span>
              <div class="chips media-type-chips" id="mediaTypeChips">
                <button class="chip" type="button" data-media-type="all" aria-pressed="true">All</button>
                <button class="chip" type="button" data-media-type="image" aria-pressed="false">Images</button>
                <button class="chip" type="button" data-media-type="video" aria-pressed="false">Videos</button>
              </div>
              <span class="filter-label" style="margin-top:16px">Orientation</span>
              <div class="chips" id="orientationChips">
                <button class="chip" type="button" data-orientation="all" aria-pressed="true">All</button>
                <button class="chip" type="button" data-orientation="landscape" aria-pressed="false">Landscape</button>
                <button class="chip" type="button" data-orientation="portrait" aria-pressed="false">Portrait</button>
                <button class="chip" type="button" data-orientation="square" aria-pressed="false">Square</button>
              </div>
              <div class="range-block">
                <label class="range-heading" for="minWidth"><span>Minimum width</span><output id="minWidthOutput">Any</output></label>
                <input id="minWidth" type="range" min="0" max="3000" step="100" value="0">
              </div>
              <div class="range-block">
                <label class="range-heading" for="minHeight"><span>Minimum height</span><output id="minHeightOutput">Any</output></label>
                <input id="minHeight" type="range" min="0" max="3000" step="100" value="0">
              </div>
              <p class="dimension-availability" id="dimensionAvailabilityNote" role="status" hidden></p>
              <label class="check-row"><input id="hideSmall" type="checkbox" checked><span>Hide tiny media (under 96 × 96 px)</span></label>
              <label class="check-row"><input id="excludeDuplicates" type="checkbox" checked><span>Exclude duplicate media URLs</span></label>
              <div class="filter-foot">
                <span class="filter-count" id="filterCount">Showing all media</span>
                <button class="text-button" id="resetFilters" type="button">Reset filters</button>
              </div>
            </div>
          </div>
        </section>
        <button class="launcher app-close" id="appClose" type="button" aria-label="Close Gallery Mode" title="Close Gallery Mode">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </section>

      <section class="viewer" id="viewer" role="dialog" aria-modal="true" aria-label="Media viewer" aria-hidden="true" tabindex="-1" hidden>
        <div class="viewer-stage" id="viewerStage" role="region" aria-label="Media stage" tabindex="0">
          <img class="viewer-image" id="viewerImage" alt="" draggable="false">
          <video class="viewer-video" id="viewerVideo" controls playsinline preload="metadata" tabindex="0" hidden></video>
        </div>
        <div class="sr-only" id="viewerStatus" role="status" aria-live="polite" aria-atomic="true"></div>
        <div class="viewer-top" id="viewerTop">
          <button class="glass-pill viewer-back" id="viewerBack" type="button" aria-label="Back to gallery" aria-keyshortcuts="Escape" title="Back to gallery (Esc)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <div class="viewer-counter" id="viewerCounter" aria-hidden="true">01 / 01</div>
          <div class="viewer-tools" id="viewerTools">
            <button class="glass-pill" id="viewerLocate" type="button" aria-label="Find on page" title="Find on page" disabled>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="6.4"/><path d="M12 2.5v6.2M21.5 12h-6.2M12 21.5v-6.2M2.5 12h6.2"/></svg>
            </button>
            <button class="glass-pill" id="viewerInfoToggle" type="button" aria-label="Show media information" aria-controls="viewerInfoPanel" aria-expanded="false" title="Media information">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>
            </button>
            <button class="glass-pill viewer-native-size" id="viewerNativeSize" type="button" aria-label="View at native size" aria-pressed="false" title="View at native size (1:1)" hidden>1:1</button>
            <button class="glass-pill viewer-download" id="viewerDownload" type="button" aria-label="Download image" aria-keyshortcuts="d" title="Download image (D)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
            </button>
          </div>
        </div>
        <aside class="viewer-info-panel" id="viewerInfoPanel" role="region" aria-label="Media information" hidden>
          <div class="viewer-info-head"><strong>Media information</strong><button class="viewer-info-close" id="viewerInfoClose" type="button" aria-label="Close media information">×</button></div>
          <div id="viewerInfoContent"></div>
        </aside>
        <button class="glass-pill viewer-nav viewer-prev" id="viewerPrev" type="button" aria-label="Previous media" aria-keyshortcuts="ArrowLeft PageUp" title="Previous media (Left arrow)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button class="glass-pill viewer-nav viewer-next" id="viewerNext" type="button" aria-label="Next media" aria-keyshortcuts="ArrowRight PageDown" title="Next media (Right arrow)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </section>
      <div class="toast" id="toast" role="status" aria-live="polite" hidden></div>
    `;

    // --- src/core/app.js ---
    async function initViaGallery(adapter) {
        if (document.getElementById('via-gallery-host')) return;

        // Construct the platform-backed WebP prober inside this application instance
        // before the initial scan can schedule any asynchronous probes.
        const webpProber = createWebpAnimationProber(adapter || {});

        let themeSiteOrigin = null;
        try {
            const pageURL = new URL(window.location.href);
            if (['http:', 'https:'].includes(pageURL.protocol) && pageURL.origin !== 'null') {
                themeSiteOrigin = pageURL.origin;
            }
        } catch (_) { /* Opaque or unavailable origins use System without persistence. */ }

        const [preferencesResult, siteThemeResult] = await Promise.allSettled([
            Promise.resolve().then(() => adapter.loadPreferences?.() ?? null),
            Promise.resolve().then(() => (
                themeSiteOrigin && typeof adapter.loadSiteTheme === 'function'
                    ? adapter.loadSiteTheme(themeSiteOrigin)
                    : null
            ))
        ]);
        Object.assign(state, normalizePreferences(preferencesResult.status === 'fulfilled' ? preferencesResult.value : null));
        state.themePreference = normalizeThemePreference(siteThemeResult.status === 'fulfilled' ? siteThemeResult.value : null);

        const systemThemeQuery = typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;

        const host = document.createElement('div');
        host.id = 'via-gallery-host';
        host.setAttribute('data-via-gallery', '');
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = GALLERY_SHADOW_TEMPLATE;
        const initialResolvedTheme = state.themePreference === 'system'
            ? (systemThemeQuery?.matches ? 'dark' : 'light')
            : state.themePreference;
        host.setAttribute('data-theme', initialResolvedTheme);
        host.setAttribute('data-theme-mode', state.themePreference);
        host.style.colorScheme = initialResolvedTheme;

        (document.documentElement || document.body).appendChild(host);
        // Keep the isolated UI mount stable if a host-page widget replaces a large
        // DOM subtree. The host is restored at the next safe launch or observer turn.
        function ensureHostAttached() {
            if (host.isConnected) return true;
            const root = document.documentElement;
            if (!root) return false;
            root.appendChild(host);
            return host.isConnected;
        }

        host.addEventListener('click', (event) => {
            // Keep Gallery Mode controls from bubbling into page-level delegated
            // click handlers (for example, embedded chatbot launchers and cards).
            event.stopPropagation();
        });

        const $ = (id) => shadow.getElementById(id);
        const launcher = $('launcher');
        const safeAreaProbe = $('safeAreaProbe');
        const app = $('app');
        const gridTab = $('gridTab');
        const detailsTab = $('detailsTab');
        const galleryPanel = $('galleryPanel');
        const detailsPanel = $('detailsPanel');
        const galleryGrid = $('galleryGrid');
        const galleryEmpty = $('galleryEmpty');
        const viewer = $('viewer');
        const viewerStage = $('viewerStage');
        const viewerStatus = $('viewerStatus');
        const viewerBack = $('viewerBack');
        const viewerPrev = $('viewerPrev');
        const viewerNext = $('viewerNext');
        const viewerImage = $('viewerImage');
        const viewerVideo = $('viewerVideo');
        const viewerDownload = $('viewerDownload');
        const viewerLocate = $('viewerLocate');
        const viewerInfoToggle = $('viewerInfoToggle');
        const viewerNativeSize = $('viewerNativeSize');
        const viewerInfoPanel = $('viewerInfoPanel');
        const viewerInfoClose = $('viewerInfoClose');
        const viewerTop = $('viewerTop');
        const viewerCounter = $('viewerCounter');
        const appClose = $('appClose');
        const themeModeSelect = $('themeMode');
        const toast = $('toast');
        let masonryColumns = [];
        let masonryResizeObserver = null;
        let preferenceSaveTimer = 0;
        let preferenceWriteQueue = Promise.resolve();
        let themeWriteQueue = Promise.resolve();
        let themePreferenceChanged = false;
        let sourceHighlightTimer = 0;
        let sourceHighlightCleanup = null;
        let launcherDrag = null;
        let suppressLauncherClick = false;

        function applyTheme() {
            const resolved = state.themePreference === 'system'
                ? (systemThemeQuery?.matches ? 'dark' : 'light')
                : state.themePreference;
            host.setAttribute('data-theme', resolved);
            host.setAttribute('data-theme-mode', state.themePreference);
            host.style.colorScheme = resolved;
        }

        function saveSiteThemePreference() {
            if (!themeSiteOrigin || typeof adapter.saveSiteTheme !== 'function') return;
            const preference = normalizeThemePreference(state.themePreference);
            themeWriteQueue = themeWriteQueue
                .catch(() => {})
                .then(() => adapter.saveSiteTheme(themeSiteOrigin, preference))
                .catch(() => {});
        }

        function setThemePreference(value) {
            state.themePreference = normalizeThemePreference(value);
            themePreferenceChanged = true;
            themeModeSelect.value = state.themePreference;
            applyTheme();
            saveSiteThemePreference();
        }

        if (systemThemeQuery) {
            const handleSystemThemeChange = () => {
                if (state.themePreference === 'system') applyTheme();
            };
            if (typeof systemThemeQuery.addEventListener === 'function') {
                systemThemeQuery.addEventListener('change', handleSystemThemeChange);
            } else if (typeof systemThemeQuery.addListener === 'function') {
                systemThemeQuery.addListener(handleSystemThemeChange);
            }
        }

        function scheduleWebpProbe(record) {
            if (!record || record.type !== 'image' || !record.webpCandidateURL || record.webpProbeStatus !== 'pending') return;
            if (state.hideSmall && isTinyRecord(record)) return;

            const targetURL = record.webpCandidateURL;
            Promise.resolve()
                .then(() => webpProber.probe(targetURL))
                .then((isAnimated) => {
                    if (record.webpCandidateURL !== targetURL) return;
                    if (isAnimated) {
                        record.webpProbeStatus = 'animated';
                        record.isGif = true;
                        record.gifURL = targetURL;
                        record.gridGifSource = targetURL === record.src;
                        if (record.gridGifSource && !gifsShouldAnimateInGrid() && (viewportContains(record.element) || record.tileVisible)) {
                            captureStaticGifPreview(record, record.element);
                        }
                        updateLauncher();
                        if (state.isOpen) renderCurrentView();
                    } else {
                        record.webpProbeStatus = 'static';
                        record.isGif = false;
                    }
                })
                .catch(() => {
                    // A failed probe must not interrupt the surrounding media scan.
                    // Keep the original WebP as a standard image unless classification succeeds.
                    if (record.webpCandidateURL !== targetURL) return;
                    record.webpProbeStatus = 'static';
                    record.isGif = false;
                });
        }

        function scheduleDeferredWebpProbes() {
            if (state.hideSmall) return;
            state.records.forEach((record) => {
                if (record.type === 'image' && record.webpProbeStatus === 'pending') {
                    scheduleWebpProbe(record);
                }
            });
        }

        function scanMedia(targetElements = null) {
            const isFullScan = !targetElements;
            const roots = isFullScan ? [document.documentElement] : Array.from(targetElements);
            const imgs = isFullScan ? document.querySelectorAll('img') : collectElements(roots, 'img');
            const videos = isFullScan ? document.querySelectorAll('video') : collectElements(roots, 'video');
            const anchors = isFullScan ? document.querySelectorAll('a[href]') : collectElements(roots, 'a[href]');

            imgs.forEach((img) => {
                if (!(img instanceof HTMLImageElement)) return;
                const source = readImageSource(img);
                if (!source.displayURL) return;
                const dimensions = imageDimensions(img);
                const existing = state.recordByElement.get(img);
                if (existing) {
                    const changedSource = existing.src !== source.displayURL
                        || existing.webpCandidateURL !== source.webpCandidateURL
                        || (!source.webpCandidateURL && (existing.gifURL !== (source.gifURL || '') || existing.gridGifSource !== Boolean(source.gridGifSource)));
                    existing.element = img;
                    existing.src = source.displayURL;
                    existing.downloadURL = source.downloadURL || source.displayURL;
                    if (changedSource) {
                        discardStaticGifPreview(existing);
                        existing.gifURL = source.gifURL || '';
                        existing.isGif = Boolean(source.isGif);
                        existing.gridGifSource = Boolean(source.gridGifSource);
                        existing.webpCandidateURL = source.webpCandidateURL || '';
                        existing.webpProbeStatus = source.webpProbeStatus || 'none';
                        existing.width = dimensions.width;
                        existing.height = dimensions.height;
                    } else if (hasValidDimensions(dimensions)) {
                        existing.width = dimensions.width;
                        existing.height = dimensions.height;
                    }
                    existing.alt = img.getAttribute('alt') || existing.alt || '';
                    existing.title = img.getAttribute('title') || existing.title || '';
                    if (existing.isGif && viewportContains(img)) captureStaticGifPreview(existing, img);
                    if (existing.webpProbeStatus === 'pending') scheduleWebpProbe(existing);
                    return;
                }
                const record = {
                    type: 'image',
                    element: img,
                    src: source.displayURL,
                    downloadURL: source.downloadURL || source.displayURL,
                    gifURL: source.gifURL || '',
                    isGif: Boolean(source.isGif),
                    gridGifSource: Boolean(source.gridGifSource),
                    webpCandidateURL: source.webpCandidateURL || '',
                    webpProbeStatus: source.webpProbeStatus || 'none',
                    staticPreviewCanvas: null,
                    staticPreviewSource: '',
                    poster: '',
                    width: dimensions.width,
                    height: dimensions.height,
                    duration: 0,
                    order: state.nextRecordOrder++,
                    alt: img.getAttribute('alt') || img.getAttribute('title') || '',
                    title: img.getAttribute('title') || ''
                };
                state.records.push(record);
                state.recordByElement.set(img, record);
                if (record.isGif && viewportContains(img)) captureStaticGifPreview(record, img);
                if (record.webpProbeStatus === 'pending') scheduleWebpProbe(record);
            });

            videos.forEach((video) => {
                if (!(video instanceof HTMLVideoElement)) return;
                const source = readVideoSource(video);
                if (!source.sourceURL) return;
                const existing = state.recordByElement.get(video);
                if (existing) {
                    const changedSource = existing.src !== source.sourceURL;
                    existing.element = video;
                    existing.src = source.sourceURL;
                    existing.downloadURL = source.sourceURL;
                    existing.poster = source.poster || '';
                    if (changedSource) {
                        existing.width = source.width;
                        existing.height = source.height;
                        existing.duration = source.duration;
                    } else {
                        if (hasValidDimensions(source)) {
                            existing.width = source.width;
                            existing.height = source.height;
                        }
                        existing.duration = source.duration || existing.duration || 0;
                    }
                    existing.title = video.getAttribute('title') || existing.title || '';
                    return;
                }
                const record = {
                    type: 'video',
                    element: video,
                    src: source.sourceURL,
                    downloadURL: source.sourceURL,
                    gifURL: '',
                    isGif: false,
                    gridGifSource: false,
                    webpCandidateURL: '',
                    webpProbeStatus: 'none',
                    poster: source.poster,
                    width: source.width,
                    height: source.height,
                    duration: source.duration,
                    order: state.nextRecordOrder++,
                    alt: video.getAttribute('aria-label') || video.getAttribute('title') || '',
                    title: video.getAttribute('title') || ''
                };
                state.records.push(record);
                state.recordByElement.set(video, record);
            });

            anchors.forEach((anchor) => {
                if (!(anchor instanceof HTMLAnchorElement)) return;
                const anchorURL = toAbsoluteURL(anchor.getAttribute('href'));
                const existingAnchorRecord = state.recordByElement.get(anchor);
                const hasChildImage = Boolean(anchor.querySelector('img'));
                const isDirectGif = isGifURL(anchorURL) && !hasChildImage;
                const isDirectWebp = isWebpURL(anchorURL) && !hasChildImage;

                if (!isDirectGif && !isDirectWebp && existingAnchorRecord?.type === 'image' && existingAnchorRecord.element === anchor) {
                    const staleIndex = state.records.indexOf(existingAnchorRecord);
                    if (staleIndex >= 0) state.records.splice(staleIndex, 1);
                    state.recordByElement.delete(anchor);
                }
                if (isDirectGif || isDirectWebp) {
                    const existingDirect = state.recordByElement.get(anchor);
                    const changedDirect = !existingDirect || existingDirect.src !== anchorURL;
                    const directRecordData = {
                        type: 'image',
                        element: anchor,
                        src: anchorURL,
                        downloadURL: anchorURL,
                        gifURL: isDirectGif ? anchorURL : '',
                        isGif: isDirectGif,
                        gridGifSource: isDirectGif,
                        webpCandidateURL: isDirectWebp ? anchorURL : '',
                        webpProbeStatus: isDirectWebp ? 'pending' : 'none',
                        staticPreviewCanvas: null,
                        staticPreviewSource: '',
                        poster: '',
                        width: 0,
                        height: 0,
                        duration: 0,
                        alt: (anchor.getAttribute('aria-label') || anchor.getAttribute('title') || anchor.textContent || '').trim().slice(0, 180),
                        title: (anchor.getAttribute('title') || '').trim()
                    };
                    if (existingDirect) {
                        existingDirect.element = anchor;
                        if (changedDirect) {
                            discardStaticGifPreview(existingDirect);
                            Object.assign(existingDirect, directRecordData);
                        }
                        if (existingDirect.webpProbeStatus === 'pending') scheduleWebpProbe(existingDirect);
                    } else {
                        const directRecord = { ...directRecordData, order: state.nextRecordOrder++ };
                        state.records.push(directRecord);
                        state.recordByElement.set(anchor, directRecord);
                        if (directRecord.webpProbeStatus === 'pending') scheduleWebpProbe(directRecord);
                    }
                    return;
                }
                const sourceURL = toAbsoluteVideoURL(anchor.getAttribute('href'));
                if (!sourceURL || !isDirectVideoURL(sourceURL)) return;
                const existing = state.recordByElement.get(anchor);
                const posterImage = anchor.querySelector('img');
                const posterURL = posterImage
                    ? (toAbsoluteURL(posterImage.currentSrc || posterImage.getAttribute('data-src') || posterImage.getAttribute('src') || '') || (parseSrcset(posterImage.getAttribute('srcset') || '')[0]?.url || ''))
                    : '';
                // A poster is not authoritative evidence of the video's intrinsic dimensions.
                const dimensions = { width: 0, height: 0 };
                const recordData = {
                    src: sourceURL,
                    downloadURL: sourceURL,
                    gifURL: '',
                    isGif: false,
                    webpCandidateURL: '',
                    webpProbeStatus: 'none',
                    poster: posterURL,
                    width: dimensions.width,
                    height: dimensions.height,
                    duration: 0,
                    title: (anchor.getAttribute('aria-label') || anchor.getAttribute('title') || anchor.textContent || '').trim().slice(0, 180),
                    alt: posterImage ? (posterImage.getAttribute('alt') || '') : ''
                };
                if (existing) {
                    existing.element = anchor;
                    Object.assign(existing, recordData);
                    return;
                }
                const sameVideo = state.records.find((record) => record.type === 'video' && record.src === sourceURL);
                if (sameVideo) {
                    if (!sameVideo.poster && recordData.poster) sameVideo.poster = recordData.poster;
                    state.recordByElement.set(anchor, sameVideo);
                    return;
                }
                const record = { type: 'video', element: anchor, order: state.nextRecordOrder++, gridGifSource: false, ...recordData };
                state.records.push(record);
                state.recordByElement.set(anchor, record);
            });

            if (isFullScan) cleanupDetachedRecordElements();
            state.scanComplete = true;
            updateLauncher();
            if (state.isOpen) renderCurrentView();
            notifyPopupState();
        }

        function scheduleScan(elements = null) {
            if (!elements) {
                state.forceFullScan = true;
            } else {
                elements.forEach((element) => {
                    if (element && element.nodeType === 1) state.pendingElements.add(element);
                });
            }
            window.clearTimeout(state.scanTimer);
            state.scanTimer = window.setTimeout(() => {
                const fullScan = state.forceFullScan;
                const pending = Array.from(state.pendingElements);
                state.forceFullScan = false;
                state.pendingElements.clear();
                scanMedia(fullScan ? null : pending);
            }, 180);
        }

        function savePreferences() {
            if (typeof adapter.savePreferences !== 'function') return Promise.resolve(false);
            const snapshot = preferenceSnapshot(state);
            preferenceWriteQueue = preferenceWriteQueue
                .catch(() => {})
                .then(() => adapter.savePreferences(snapshot))
                .catch(() => false);
            return preferenceWriteQueue;
        }

        function schedulePreferenceSave(immediate = false) {
            window.clearTimeout(preferenceSaveTimer);
            if (immediate) {
                savePreferences();
                return;
            }
            preferenceSaveTimer = window.setTimeout(savePreferences, 250);
        }

        function updateDimensionAvailabilityNote(collection = collectionRecords()) {
            const note = $('dimensionAvailabilityNote');
            if (!note) return;
            const dimensionFilterActive = state.orientation !== 'all' || state.minWidth > 0 || state.minHeight > 0;
            const relevantRecords = collection.filter((record) => state.mediaType === 'all' || record.type === state.mediaType);
            const unknownCount = relevantRecords.reduce((count, record) => count + (hasValidDimensions(record) ? 0 : 1), 0);
            note.hidden = !dimensionFilterActive || unknownCount === 0;
            if (!note.hidden) {
                note.textContent = `Dimensions unavailable for ${unknownCount.toLocaleString()} ${unknownCount === 1 ? 'item' : 'items'}. These items cannot match orientation or minimum-size filters.`;
            }
        }

        function updateCollectionStats(filtered = filteredRecords()) {
            const collection = collectionRecords();
            const composition = collectionComposition(collection);
            $('statDiscovered').textContent = String(composition.total);
            $('statImages').textContent = String(composition.images);
            $('statVideos').textContent = String(composition.videos);
            $('statPortrait').textContent = String(composition.portrait);
            $('statLandscape').textContent = String(composition.landscape);
            $('statSquare').textContent = String(composition.square);
            $('statUnknownOrientation').textContent = String(composition.unknown);
            $('filterCount').textContent = `${filtered.length} of ${collection.length} media items shown`;
            updateDimensionAvailabilityNote(collection);
        }

        const launcherPresetPositions = {
            'top-left': { edge: 'top', offset: 0 },
            'top-centre': { edge: 'top', offset: 0.5 },
            'top-right': { edge: 'top', offset: 1 },
            'right-centre': { edge: 'right', offset: 0.5 },
            'bottom-right': { edge: 'bottom', offset: 1 },
            'bottom-centre': { edge: 'bottom', offset: 0.5 },
            'bottom-left': { edge: 'bottom', offset: 0 },
            'left-centre': { edge: 'left', offset: 0.5 }
        };

        function launcherSafeInsets() {
            const computed = window.getComputedStyle && safeAreaProbe ? window.getComputedStyle(safeAreaProbe) : null;
            const read = (property) => {
                const value = Number.parseFloat(computed?.[property] || '0');
                return Number.isFinite(value) && value > 0 ? value : 0;
            };
            return { top: read('paddingTop'), right: read('paddingRight'), bottom: read('paddingBottom'), left: read('paddingLeft') };
        }

        function launcherBounds() {
            const insets = launcherSafeInsets();
            const width = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
            const height = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
            const size = launcher.offsetWidth || 50;
            const marginX = 16;
            const marginTop = 16;
            const marginBottom = 18;
            const minX = Math.min(Math.max(0, width - size), marginX + insets.left);
            const maxX = Math.max(minX, width - size - marginX - insets.right);
            const minY = Math.min(Math.max(0, height - size), marginTop + insets.top);
            const maxY = Math.max(minY, height - size - marginBottom - insets.bottom);
            return { minX, maxX, minY, maxY, size, width, height };
        }

        function launcherPresetName(position = state.launcherPosition) {
            let nearest = 'custom';
            let distance = Infinity;
            Object.entries(launcherPresetPositions).forEach(([name, preset]) => {
                if (preset.edge !== position.edge) return;
                const currentDistance = Math.abs(preset.offset - position.offset);
                if (currentDistance < distance) { distance = currentDistance; nearest = name; }
            });
            return distance <= 0.035 ? nearest : 'custom';
        }

        function applyLauncherPosition(position = state.launcherPosition) {
            const normalized = normalizeLauncherPosition(position);
            const bounds = launcherBounds();
            let x = bounds.maxX;
            let y = bounds.maxY;
            if (normalized.edge === 'top' || normalized.edge === 'bottom') {
                x = bounds.minX + (bounds.maxX - bounds.minX) * normalized.offset;
                y = normalized.edge === 'top' ? bounds.minY : bounds.maxY;
            } else {
                x = normalized.edge === 'left' ? bounds.minX : bounds.maxX;
                y = bounds.minY + (bounds.maxY - bounds.minY) * normalized.offset;
            }
            launcher.style.left = `${Math.round(x)}px`;
            launcher.style.top = `${Math.round(y)}px`;
            launcher.style.right = 'auto';
            launcher.style.bottom = 'auto';
        }

        function updateLauncher() {
            launcher.hidden = !adapter.showFloatingLauncher || !state.launcherVisible || state.isOpen || state.records.length === 0;
        }

        function popupStateSnapshot() {
            const collection = collectionRecords();
            const images = collection.reduce((count, record) => count + (record.type === 'image' ? 1 : 0), 0);
            const videos = collection.length - images;
            return {
                active: state.isOpen,
                launcherEnabled: state.launcherVisible,
                launcherVisible: !launcher.hidden,
                launcherPosition: { ...state.launcherPosition },
                scanComplete: state.scanComplete,
                counts: { total: collection.length, images, videos }
            };
        }

        function notifyPopupState() {
            if (typeof adapter.notifyPopupState !== 'function') return;
            try { adapter.notifyPopupState(popupStateSnapshot()); } catch (_) { /* Popup state is supplementary to the page UI. */ }
        }

        function setLauncherVisible(visible) {
            state.launcherVisible = visible === true;
            updateLauncher();
            return savePreferences().then(() => {
                notifyPopupState();
                return popupStateSnapshot();
            });
        }

        function setLauncherPosition(position) {
            state.launcherPosition = normalizeLauncherPosition(position);
            applyLauncherPosition();
            return savePreferences().then(() => {
                notifyPopupState();
                return popupStateSnapshot();
            });
        }

        function finalizeLauncherDrag(event) {
            if (!launcherDrag || (event && event.pointerId !== launcherDrag.pointerId)) return;
            const drag = launcherDrag;
            launcherDrag = null;
            launcher.classList.remove('is-dragging');
            try { if (launcher.hasPointerCapture?.(drag.pointerId)) launcher.releasePointerCapture(drag.pointerId); } catch (_) { /* Pointer may already be released. */ }
            if (!drag.moved) return;
            const bounds = launcherBounds();
            const rect = launcher.getBoundingClientRect();
            const x = Math.max(bounds.minX, Math.min(bounds.maxX, rect.left));
            const y = Math.max(bounds.minY, Math.min(bounds.maxY, rect.top));
            const distances = [
                ['left', x - bounds.minX],
                ['right', bounds.maxX - x],
                ['top', y - bounds.minY],
                ['bottom', bounds.maxY - y]
            ].sort((a, b) => a[1] - b[1]);
            const edge = distances[0][0];
            const offset = edge === 'top' || edge === 'bottom'
                ? (bounds.maxX === bounds.minX ? 0.5 : (x - bounds.minX) / (bounds.maxX - bounds.minX))
                : (bounds.maxY === bounds.minY ? 0.5 : (y - bounds.minY) / (bounds.maxY - bounds.minY));
            state.launcherPosition = normalizeLauncherPosition({ edge, offset });
            applyLauncherPosition();
            suppressLauncherClick = true;
            window.setTimeout(() => { suppressLauncherClick = false; }, 250);
            schedulePreferenceSave(true);
            notifyPopupState();
        }

        function handleLauncherPointerDown(event) {
            if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
            if (state.isOpen || launcher.hidden) return;
            const rect = launcher.getBoundingClientRect();
            launcherDrag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                startLeft: rect.left,
                startTop: rect.top,
                moved: false
            };
            try { launcher.setPointerCapture(event.pointerId); } catch (_) { /* Window-level pointer events still provide a safe fallback. */ }
            event.stopPropagation();
        }

        function handleLauncherPointerMove(event) {
            if (!launcherDrag || event.pointerId !== launcherDrag.pointerId) return;
            const dx = event.clientX - launcherDrag.startX;
            const dy = event.clientY - launcherDrag.startY;
            if (!launcherDrag.moved && Math.hypot(dx, dy) >= 6) {
                launcherDrag.moved = true;
                launcher.classList.add('is-dragging');
            }
            if (!launcherDrag.moved) return;
            event.preventDefault();
            event.stopPropagation();
            const bounds = launcherBounds();
            const x = Math.max(bounds.minX, Math.min(bounds.maxX, launcherDrag.startLeft + dx));
            const y = Math.max(bounds.minY, Math.min(bounds.maxY, launcherDrag.startTop + dy));
            launcher.style.left = `${Math.round(x)}px`;
            launcher.style.top = `${Math.round(y)}px`;
            launcher.style.right = 'auto';
            launcher.style.bottom = 'auto';
        }

        function handleLauncherPointerUp(event) {
            if (!launcherDrag || event.pointerId !== launcherDrag.pointerId) return;
            if (launcherDrag.moved) {
                event.preventDefault();
                event.stopPropagation();
            }
            finalizeLauncherDrag(event);
        }

        function handleLauncherPointerCancel(event) {
            if (!launcherDrag || event.pointerId !== launcherDrag.pointerId) return;
            if (launcherDrag.moved) finalizeLauncherDrag(event);
            else {
                launcherDrag = null;
                launcher.classList.remove('is-dragging');
                applyLauncherPosition();
            }
        }

        function setOverflowLocked(locked) {
            const root = document.documentElement;
            const body = document.body;
            if (!root || !body) return;
            if (locked) {
                if (!state.previousOverflow) {
                    state.previousOverflow = {
                        root: root.style.getPropertyValue('overflow'),
                        rootPriority: root.style.getPropertyPriority('overflow'),
                        body: body.style.getPropertyValue('overflow'),
                        bodyPriority: body.style.getPropertyPriority('overflow')
                    };
                }
                root.style.setProperty('overflow', 'hidden', 'important');
                body.style.setProperty('overflow', 'hidden', 'important');
            } else if (state.previousOverflow) {
                const old = state.previousOverflow;
                if (old.root) root.style.setProperty('overflow', old.root, old.rootPriority);
                else root.style.removeProperty('overflow');
                if (old.body) body.style.setProperty('overflow', old.body, old.bodyPriority);
                else body.style.removeProperty('overflow');
                state.previousOverflow = null;
            }
        }

        function pushOverlayHistory() {
            try {
                const prior = history.state && typeof history.state === 'object' ? history.state : {};
                history.pushState({ ...prior, __viaGalleryId: HISTORY_ID, __viaGalleryLevel: 1 }, document.title, location.href);
                state.historyEntryActive = true;
                return true;
            } catch (_) {
                state.historyEntryActive = false;
                return false;
            }
        }

        function focusElement(element) {
            if (!element || !element.isConnected) return false;
            try {
                element.focus({ preventScroll: true });
                return true;
            } catch (_) {
                try { element.focus(); return true; } catch (_) { return false; }
            }
        }

        function focusableElements(container) {
            if (!container) return [];
            return Array.from(container.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], video[tabindex], [tabindex]:not([tabindex="-1"])'))
                .filter((element) => element.tabIndex >= 0 && !element.hidden && element.getAttribute('aria-hidden') !== 'true' && !element.closest('[inert], [aria-hidden="true"]') && element.getClientRects().length > 0);
        }

        function trapOverlayFocus(event) {
            if (event.key !== 'Tab') return false;
            if (state.isViewerOpen && !state.controlsVisible) {
                setViewerControls(true);
                event.preventDefault();
                focusElement(viewerBack);
                return true;
            }
            const activeLayer = state.isViewerOpen ? viewer : app;
            const focusables = focusableElements(activeLayer);
            if (!focusables.length) {
                event.preventDefault();
                focusElement(activeLayer);
                return true;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const activeIndex = focusables.indexOf(shadow.activeElement);
            if (event.shiftKey && activeIndex <= 0) {
                event.preventDefault();
                focusElement(last);
            } else if (!event.shiftKey && (activeIndex < 0 || activeIndex === focusables.length - 1)) {
                event.preventDefault();
                focusElement(first);
            }
            return true;
        }

        function openGallery(fromHistory = false) {
            if (state.isOpen || !ensureHostAttached()) return;
            state.restoreFocusElement = shadow.activeElement || document.activeElement;
            scanMedia();
            state.historyEntryActive = fromHistory === true ? true : pushOverlayHistory();
            state.isOpen = true;
            state.isViewerOpen = false;
            state.activeTab = 'grid';
            app.hidden = false;
            app.inert = false;
            app.setAttribute('aria-hidden', 'false');
            viewer.hidden = true;
            viewer.setAttribute('aria-hidden', 'true');
            setOverflowLocked(true);
            setActiveTab('grid');
            updateLauncher();
            $('galleryPanel').scrollTop = 0;
            focusElement(gridTab);
            notifyPopupState();
        }

        function closeGallery(fromPopState = false, afterPageRestore = null) {
            const shouldReturnToPage = !fromPopState && state.historyEntryActive;
            state.historyEntryActive = false;
            state.isOpen = false;
            state.isViewerOpen = false;
            setViewerInfoOpen(false);
            state.gesture = null;
            state.mousePan = null;
            state.suppressNextClick = false;
            viewerStage.classList.remove('is-zoomed', 'is-panning');
            window.clearTimeout(state.tapTimer);
            state.tapTimer = 0;
            app.hidden = true;
            app.inert = false;
            app.setAttribute('aria-hidden', 'true');
            viewer.hidden = true;
            viewer.setAttribute('aria-hidden', 'true');
            viewerStatus.textContent = '';
            stopViewerVideo();
            state.viewerLoadToken += 1;
            stopViewerImage();
            for (const [record, tile] of state.tiles) {
                state.tileObserver?.unobserve(tile);
                record.tileVisible = false;
            }
            state.tiles.clear();
            galleryGrid.replaceChildren();
            masonryColumns = [];
            state.masonryColumnCount = 0;
            clearGifPreviewCache();
            setOverflowLocked(false);
            resetZoom();
            updateLauncher();
            const restoreTarget = state.restoreFocusElement;
            state.restoreFocusElement = null;
            if (restoreTarget && restoreTarget !== launcher && focusElement(restoreTarget)) {
                // Restore the page element that originally opened Gallery.
            } else if (!launcher.hidden) {
                focusElement(launcher);
            }
            if (shouldReturnToPage) {
                let callbackCalled = false;
                let fallbackTimer = 0;
                const finishPageRestore = () => {
                    if (callbackCalled) return;
                    callbackCalled = true;
                    window.clearTimeout(fallbackTimer);
                    window.removeEventListener('popstate', finishPageRestore);
                    if (typeof afterPageRestore === 'function') afterPageRestore();
                };
                if (typeof afterPageRestore === 'function') {
                    window.addEventListener('popstate', finishPageRestore, { once: true });
                    fallbackTimer = window.setTimeout(finishPageRestore, 500);
                }
                try { history.back(); }
                catch (_) {
                    // Gallery is already closed if history navigation is unavailable.
                    if (typeof afterPageRestore === 'function') finishPageRestore();
                }
            } else if (typeof afterPageRestore === 'function') {
                afterPageRestore();
            }
            notifyPopupState();
        }

        function setActiveTab(tab) {
            state.activeTab = tab;
            const isGrid = tab === 'grid';
            gridTab.setAttribute('aria-selected', String(isGrid));
            detailsTab.setAttribute('aria-selected', String(!isGrid));
            gridTab.tabIndex = isGrid ? 0 : -1;
            detailsTab.tabIndex = isGrid ? -1 : 0;
            galleryPanel.hidden = !isGrid;
            detailsPanel.hidden = isGrid;
            if (!isGrid) renderDetails();
            if (state.isOpen && !state.isViewerOpen) renderGrid();
        }

        function addDetailRow(card, label, value, link) {
            if (!value) return;
            const row = document.createElement('div');
            row.className = 'detail-row';
            const labelNode = document.createElement('span');
            labelNode.className = 'detail-label';
            labelNode.textContent = label;
            const valueNode = document.createElement(link ? 'a' : 'span');
            valueNode.className = 'detail-value';
            valueNode.textContent = value;
            if (link) {
                valueNode.href = link;
                valueNode.target = '_blank';
                valueNode.rel = 'noopener noreferrer';
            }
            row.append(labelNode, valueNode);
            card.appendChild(row);
        }

        function metaContent(selectors) {
            for (const selector of selectors) {
                const node = document.head && document.head.querySelector(selector);
                const content = node && (node.getAttribute('content') || node.getAttribute('href'));
                if (content && content.trim()) return content.trim();
            }
            return '';
        }

        function renderDetails() {
            const card = $('metadataCard');
            card.replaceChildren();
            const canonical = document.querySelector('link[rel="canonical"]')?.href || location.href;
            const pageTitle = metaContent(['meta[property="og:title"]', 'meta[name="twitter:title"]']) || document.title;
            const description = metaContent(['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']);
            const siteName = metaContent(['meta[property="og:site_name"]']) || location.hostname;
            const author = metaContent(['meta[name="author"]', 'meta[property="article:author"]']);
            const published = metaContent(['meta[property="article:published_time"]', 'meta[property="og:published_time"]', 'meta[name="date"]', 'meta[name="pubdate"]']);
            const pageType = metaContent(['meta[property="og:type"]']);
            const keywords = metaContent(['meta[name="keywords"]']);
            addDetailRow(card, 'Title', pageTitle);
            addDetailRow(card, 'Website', siteName);
            addDetailRow(card, 'Page URL', location.href, location.href);
            if (canonical !== location.href) addDetailRow(card, 'Canonical URL', canonical, canonical);
            addDetailRow(card, 'Description', description);
            addDetailRow(card, 'Author', author);
            addDetailRow(card, 'Published', published);
            addDetailRow(card, 'Page type', pageType);
            addDetailRow(card, 'Keywords', keywords);
            if (!card.childElementCount) addDetailRow(card, 'Metadata', 'No descriptive metadata was found in this page’s HTML head.');

            const filtered = filteredRecords();
            updateCollectionStats(filtered);
            shadow.querySelectorAll('[data-media-type]').forEach((button) => {
                button.setAttribute('aria-pressed', String(button.dataset.mediaType === state.mediaType));
            });
            $('minWidth').value = String(state.minWidth);
            $('minHeight').value = String(state.minHeight);
            $('minWidthOutput').textContent = state.minWidth ? `${state.minWidth.toLocaleString()} px` : 'Any';
            $('minHeightOutput').textContent = state.minHeight ? `${state.minHeight.toLocaleString()} px` : 'Any';
            $('hideSmall').checked = state.hideSmall;
            $('excludeDuplicates').checked = state.excludeDuplicates;
            $('playGifsInGrid').checked = state.playGifsInGrid;
            $('masonryDensity').value = state.masonryDensity;
            themeModeSelect.value = state.themePreference;
            shadow.querySelectorAll('[data-orientation]').forEach((button) => {
                button.setAttribute('aria-pressed', String(button.dataset.orientation === state.orientation));
            });
        }

        function getMasonryColumnCount() {
            const styles = getComputedStyle(galleryGrid);
            const base = Number.parseInt(styles.getPropertyValue('--gallery-base-column-count'), 10)
                || Number.parseInt(styles.getPropertyValue('--gallery-column-count'), 10)
                || 3;
            const gap = Number.parseFloat(styles.columnGap) || 4;
            const availableWidth = galleryGrid.clientWidth || window.innerWidth || 0;
            const count = getMasonryColumnCountForDensity(base, state.masonryDensity, availableWidth, gap);
            galleryGrid.style.setProperty('--gallery-column-count', String(count));
            return count;
        }

        function setMasonryDensity(value) {
            state.masonryDensity = normalizePreferences({ masonryDensity: value }).masonryDensity;
            $('masonryDensity').value = state.masonryDensity;
            const scrollTop = $('galleryPanel').scrollTop;
            if (state.isOpen && state.activeTab === 'grid' && !state.isViewerOpen) renderGrid();
            $('galleryPanel').scrollTop = scrollTop;
            schedulePreferenceSave();
        }

        function viewerDimensions(record) {
            if (hasValidDimensions(record)) return { width: record.width, height: record.height };
            if (record?.type === 'image' && viewerImage.complete) return imageDimensions(viewerImage);
            if (record?.type === 'video') return videoDimensions(viewerVideo);
            return { width: 0, height: 0 };
        }

        function mediaURLDetails(record) {
            const raw = record?.isGif ? (record.gifURL || record.src) : (record?.src || '');
            if (!raw) return { host: '', filename: '', format: '' };
            if (/^data:/i.test(raw)) {
                const mime = raw.slice(5).split(/[;,]/, 1)[0] || '';
                const format = mime.includes('/') ? mime.split('/')[1].toLowerCase() : '';
                return { host: '', filename: '', format };
            }
            try {
                const parsed = new URL(raw, location.href);
                const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() || '';
                let filename = lastSegment;
                try { filename = decodeURIComponent(lastSegment); } catch (_) { /* Keep the encoded filename. */ }
                const extension = /\.([a-z0-9]{1,10})$/i.exec(lastSegment)?.[1] || '';
                return {
                    host: parsed.hostname || '',
                    filename: filename.slice(0, 180),
                    format: extension.toLowerCase()
                };
            } catch (_) {
                return { host: '', filename: '', format: '' };
            }
        }

        function appendViewerInfoRow(container, label, value) {
            if (value === null || value === undefined || value === '') return;
            const row = document.createElement('div');
            row.className = 'viewer-info-row';
            const labelNode = document.createElement('span');
            labelNode.className = 'viewer-info-label';
            labelNode.textContent = label;
            const valueNode = document.createElement('span');
            valueNode.className = 'viewer-info-value';
            valueNode.textContent = String(value);
            row.append(labelNode, valueNode);
            container.appendChild(row);
        }

        function renderViewerInfo(record = currentViewerRecord()) {
            const content = $('viewerInfoContent');
            content.replaceChildren();
            if (!record) return;
            const urlDetails = mediaURLDetails(record);
            const dimensions = viewerDimensions(record);
            appendViewerInfoRow(content, 'Type', record.type === 'video' ? 'Video' : 'Image');
            appendViewerInfoRow(content, 'Format', urlDetails.format || (record.isGif ? 'Animated image' : 'Unknown'));
            appendViewerInfoRow(content, 'Dimensions', hasValidDimensions(dimensions) ? `${dimensions.width.toLocaleString()} × ${dimensions.height.toLocaleString()} px` : 'Unavailable');
            if (record.type === 'video') {
                const duration = record.duration || (Number.isFinite(viewerVideo.duration) ? viewerVideo.duration : 0);
                appendViewerInfoRow(content, 'Duration', duration > 0 ? formatDuration(duration) : 'Unavailable');
            }
            appendViewerInfoRow(content, 'Alt text', record.alt || '');
            appendViewerInfoRow(content, 'Title', record.title || '');
            appendViewerInfoRow(content, 'Source host', urlDetails.host || 'Unavailable');
            appendViewerInfoRow(content, 'Filename', urlDetails.filename || 'Unavailable');
            if (!content.childElementCount) {
                const empty = document.createElement('p');
                empty.className = 'viewer-info-empty';
                empty.textContent = 'No additional information is available for this item.';
                content.appendChild(empty);
            }
        }

        function setViewerInfoOpen(open) {
            state.viewerInfoOpen = Boolean(open);
            viewerInfoPanel.hidden = !state.viewerInfoOpen;
            viewerInfoPanel.setAttribute('aria-hidden', String(!state.viewerInfoOpen));
            viewerInfoToggle.setAttribute('aria-expanded', String(state.viewerInfoOpen));
            viewerInfoToggle.setAttribute('aria-label', state.viewerInfoOpen ? 'Hide media information' : 'Show media information');
            if (state.viewerInfoOpen) renderViewerInfo();
        }

        function nativeSizeScale() {
            const record = currentViewerRecord();
            if (!record || record.type !== 'image' || !viewerImage.complete) return null;
            return calculateNativeSizeScale(
                viewerImage.naturalWidth,
                viewerImage.naturalHeight,
                viewerImage.clientWidth,
                viewerImage.clientHeight
            );
        }

        function updateNativeSizeControl() {
            const record = currentViewerRecord();
            const isImage = Boolean(record && record.type === 'image');
            viewerNativeSize.hidden = !isImage;
            const scale = isImage ? nativeSizeScale() : null;
            const alreadyNative = Boolean(scale && Math.abs(scale - 1) < 0.01 && !state.zoom.nativeSize);
            viewerNativeSize.disabled = !scale || alreadyNative;
            viewerNativeSize.tabIndex = state.controlsVisible && isImage && !viewerNativeSize.disabled ? 0 : -1;
            viewerNativeSize.textContent = state.zoom.nativeSize ? 'Fit' : '1:1';
            viewerNativeSize.setAttribute('aria-pressed', String(Boolean(state.zoom.nativeSize)));
            viewerNativeSize.title = !isImage
                ? 'Native size is available for images'
                : (!scale ? 'Native size is unavailable for this image' : (alreadyNative ? 'Image is already at native size' : (state.zoom.nativeSize ? 'Return to fitted view' : 'View at native size (1:1)')));
            viewerNativeSize.setAttribute('aria-label', state.zoom.nativeSize ? 'Return to fitted view' : (alreadyNative ? 'Image is already at native size' : 'View at native size'));
        }

        function toggleNativeSize() {
            if (state.zoom.nativeSize) {
                resetZoom();
                return;
            }
            const scale = nativeSizeScale();
            if (!scale) {
                showToast('Native size is unavailable for this image.');
                updateNativeSizeControl();
                return;
            }
            state.zoom = { scale, x: 0, y: 0, nativeSize: true, maxScale: Math.max(MAX_ZOOM_SCALE, scale) };
            applyZoom();
            announceViewerStatus('Image shown at native size (1:1)');
        }

        function canLocateCurrentMedia() {
            const element = currentViewerRecord()?.element;
            return Boolean(element && element.isConnected && typeof element.scrollIntoView === 'function');
        }

        function clearSourceHighlight() {
            window.clearTimeout(sourceHighlightTimer);
            sourceHighlightTimer = 0;
            if (sourceHighlightCleanup) {
                try { sourceHighlightCleanup(); } catch (_) { /* The original element may have been removed. */ }
                sourceHighlightCleanup = null;
            }
        }

        function highlightPageElement(element) {
            if (!element || !element.isConnected) return;
            clearSourceHighlight();
            const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
            if (!reduceMotion && typeof element.animate === 'function') {
                try {
                    const animation = element.animate([
                        { outline: '3px solid rgba(255, 194, 64, .98)', outlineOffset: '4px', boxShadow: '0 0 0 4px rgba(255, 194, 64, .2)' },
                        { outline: '3px solid rgba(255, 194, 64, 0)', outlineOffset: '4px', boxShadow: '0 0 0 4px rgba(255, 194, 64, 0)' }
                    ], { duration: 1500, easing: 'ease-out' });
                    sourceHighlightCleanup = () => animation.cancel();
                    sourceHighlightTimer = window.setTimeout(clearSourceHighlight, 1600);
                    return;
                } catch (_) { /* Use the temporary inline-style fallback. */ }
            }
            const original = {
                outline: element.style.getPropertyValue('outline'),
                outlinePriority: element.style.getPropertyPriority('outline'),
                outlineOffset: element.style.getPropertyValue('outline-offset'),
                outlineOffsetPriority: element.style.getPropertyPriority('outline-offset')
            };
            sourceHighlightCleanup = () => {
                if (!element.style) return;
                if (original.outline) element.style.setProperty('outline', original.outline, original.outlinePriority);
                else element.style.removeProperty('outline');
                if (original.outlineOffset) element.style.setProperty('outline-offset', original.outlineOffset, original.outlineOffsetPriority);
                else element.style.removeProperty('outline-offset');
            };
            element.style.setProperty('outline', '3px solid #ffc240', 'important');
            element.style.setProperty('outline-offset', '4px', 'important');
            sourceHighlightTimer = window.setTimeout(clearSourceHighlight, 1500);
        }

        function updateLocateControl() {
            const available = canLocateCurrentMedia();
            viewerLocate.disabled = !available;
            viewerLocate.tabIndex = state.controlsVisible && available ? 0 : -1;
            viewerLocate.title = available ? 'Find on page' : 'Original webpage element unavailable';
            viewerLocate.setAttribute('aria-label', available ? 'Find on page' : 'Original webpage element unavailable');
        }

        function locateCurrentMedia(event) {
            event?.preventDefault?.();
            event?.stopPropagation?.();
            const element = currentViewerRecord()?.element;
            if (!element || !element.isConnected || typeof element.scrollIntoView !== 'function') {
                viewerLocate.disabled = true;
                showToast('The original webpage element is no longer available.');
                return;
            }
            const revealAfterRestore = () => {
                const schedule = window.requestAnimationFrame || ((callback) => window.setTimeout(callback, 16));
                schedule(() => schedule(() => {
                    // Never fall back to the document or an ancestor when the exact
                    // discovered source has disappeared during host-page navigation.
                    if (!element.isConnected || typeof element.scrollIntoView !== 'function') return;
                    try { element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }); }
                    catch (_) { try { element.scrollIntoView(); } catch (_) { /* The page may be changing. */ } }
                    highlightPageElement(element);
                }));
            };
            clearSourceHighlight();
            closeGallery(false, revealAfterRestore);
        }

        function createMasonryColumn(index) {
            const column = document.createElement('div');
            column.className = 'gallery-column';
            column.setAttribute('role', 'group');
            column.setAttribute('aria-label', `Gallery column ${index + 1}`);
            return column;
        }

        function ensureMasonryColumns(count, records) {
            if (masonryColumns.length === count && masonryColumns.every((column, index) => column.parentNode === galleryGrid && galleryGrid.children[index] === column)) {
                return false;
            }

            const previousColumns = masonryColumns.slice();
            const nextColumns = previousColumns.slice(0, count);
            while (nextColumns.length < count) {
                const column = createMasonryColumn(nextColumns.length);
                galleryGrid.appendChild(column);
                nextColumns.push(column);
            }

            // Keep column containers connected while existing tiles move between them.
            nextColumns.forEach((column, index) => {
                if (column.parentNode !== galleryGrid) galleryGrid.appendChild(column);
                const currentAtPosition = galleryGrid.children[index] || null;
                if (currentAtPosition !== column) galleryGrid.insertBefore(column, currentAtPosition);
            });

            records.forEach((record, itemIndex) => {
                const tile = state.tiles.get(record);
                if (!tile) return;
                const targetColumn = nextColumns[itemIndex % count];
                if (tile.parentNode !== targetColumn) targetColumn.appendChild(tile);
            });

            previousColumns.slice(count).forEach((column) => column.remove());
            masonryColumns = nextColumns;
            state.masonryColumnCount = count;
            return true;
        }

        function ensureTileObserver() {
            if (state.tileObserver || typeof IntersectionObserver !== 'function') return;
            state.tileObserver = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    const record = state.tileRecordMap.get(entry.target);
                    if (!record) return;
                    record.tileVisible = entry.isIntersecting;
                    if (!entry.isIntersecting || !record.isGif) return;
                    if (gifsShouldAnimateInGrid()) {
                        startGridGifPlayback(record, entry.target);
                    } else if (isGifDisplaySource(record)) {
                        captureStaticGifPreview(record);
                        updateTile(entry.target, record, state.filteredRecords.indexOf(record));
                    }
                });
            }, { root: galleryPanel, rootMargin: '220px 0px', threshold: 0.01 });
        }

        function createTile(record) {
            const tile = document.createElement('button');
            tile.type = 'button';
            tile.className = 'tile';
            tile.addEventListener('click', () => {
                const index = state.filteredRecords.indexOf(record);
                if (index >= 0) openViewer(index);
            });
            state.tiles.set(record, tile);
            state.tileRecordMap.set(tile, record);
            return tile;
        }

        function startGridGifPlayback(record, tile) {
            if (!gifsShouldAnimateInGrid() || !record?.isGif) return;
            const image = tile?.querySelector('img');
            const source = record.gifURL || record.src;
            if (!image || !source || !tile.isConnected) return;

            image.loading = 'eager';
            if (image.getAttribute('src') !== source) image.src = source;
        }

        function updateTile(tile, record, index) {
            if (record.type === 'image' && record.isGif && !gifsShouldAnimateInGrid() && isGifDisplaySource(record) && record.tileVisible) {
                captureStaticGifPreview(record);
            }
            const signature = tileSignature(record);
            const labelType = record.type === 'video' ? 'video' : (record.isGif ? 'GIF' : 'image');
            tile.setAttribute('aria-label', `Open ${labelType} ${Math.max(0, index) + 1} of ${state.filteredRecords.length}${record.alt || record.title ? `: ${record.alt || record.title}` : ''}`);
            if (tile.dataset.renderSignature === signature) {
                if (record.isGif && gifsShouldAnimateInGrid() && record.tileVisible) startGridGifPlayback(record, tile);
                return;
            }

            tile.className = `tile${record.type === 'video' ? ' is-video' : ''}${record.isGif ? ' is-gif' : ''}`;
            tile.replaceChildren();

            if (record.type === 'video') {
                if (record.poster) {
                    const poster = document.createElement('img');
                    poster.alt = '';
                    poster.loading = 'lazy';
                    poster.decoding = 'async';
                    poster.draggable = false;
                    if (record.width && record.height) {
                        poster.width = record.width;
                        poster.height = record.height;
                    }
                    poster.addEventListener('error', () => {
                        if (!tile.isConnected || tile.dataset.renderSignature !== signature) return;
                        poster.remove();
                        tile.classList.add('poster-unavailable');
                        tile.prepend(createVideoPlaceholder(record));
                    }, { once: true });
                    tile.appendChild(poster);
                    poster.src = record.poster;
                } else {
                    tile.appendChild(createVideoPlaceholder(record));
                }
                const play = document.createElement('span');
                play.className = 'tile-play';
                play.innerHTML = playIconMarkup();
                tile.appendChild(play);
                const duration = formatDuration(record.duration);
                if (duration) {
                    const durationNode = document.createElement('span');
                    durationNode.className = 'tile-duration';
                    durationNode.textContent = duration;
                    tile.appendChild(durationNode);
                }
            } else {
                const useAnimatedGif = record.isGif && gifsShouldAnimateInGrid() && (record.gifURL || record.src);
                const needsStaticGifFrame = record.isGif && !gifsShouldAnimateInGrid() && isGifDisplaySource(record);
                if (needsStaticGifFrame) {
                    const canvas = record.staticPreviewCanvas || captureStaticGifPreview(record);
                    if (canvas) {
                        if (record.width && record.height) canvas.style.aspectRatio = `${record.width} / ${record.height}`;
                        tile.appendChild(canvas);
                    } else {
                        const placeholder = document.createElement('span');
                        placeholder.className = 'gif-placeholder';
                        if (record.width && record.height) placeholder.style.aspectRatio = `${record.width} / ${record.height}`;
                        tile.appendChild(placeholder);
                    }
                } else {
                    const image = document.createElement('img');
                    image.alt = record.alt || '';
                    image.loading = useAnimatedGif ? 'eager' : 'lazy';
                    image.decoding = 'async';
                    image.draggable = false;
                    if (record.width && record.height) {
                        image.width = record.width;
                        image.height = record.height;
                    }
                    image.addEventListener('error', () => {
                        if (!tile.isConnected || tile.dataset.renderSignature !== signature) return;
                        tile.classList.add('is-broken');
                    }, { once: true });
                    tile.appendChild(image);
                    if (!useAnimatedGif) image.src = record.src;
                }
                if (record.isGif) {
                    const gifBadge = document.createElement('span');
                    gifBadge.className = 'tile-duration';
                    gifBadge.textContent = 'gif';
                    tile.appendChild(gifBadge);
                }
            }
            tile.dataset.renderSignature = signature;
            if (record.isGif && gifsShouldAnimateInGrid() && record.tileVisible) startGridGifPlayback(record, tile);
        }

        function renderGrid() {
            const records = filteredRecords();
            state.filteredRecords = records;
            ensureTileObserver();
            const wanted = new Set(records);

            for (const [record, tile] of state.tiles) {
                if (!wanted.has(record)) {
                    state.tileObserver?.unobserve(tile);
                    tile.remove();
                    state.tiles.delete(record);
                    if (record.isGif) discardStaticGifPreview(record);
                }
            }

            const columnCount = getMasonryColumnCount();
            ensureMasonryColumns(columnCount, records);
            const columnRecords = distributeMasonryRecords(records, columnCount).map((items) => items.map(({ record, itemIndex }) => {
                let tile = state.tiles.get(record);
                if (!tile) tile = createTile(record);
                return { record, tile, itemIndex };
            }));

            columnRecords.forEach((items, columnIndex) => {
                const column = masonryColumns[columnIndex];
                items.forEach(({ record, tile, itemIndex }, positionInColumn) => {
                    const previousParent = tile.parentNode;
                    const currentAtPosition = column.children[positionInColumn] || null;
                    const moved = previousParent !== column || currentAtPosition !== tile;
                    if (moved) column.insertBefore(tile, currentAtPosition);
                    updateTile(tile, record, itemIndex);
                    state.tileObserver?.observe(tile);
                });
            });

            refreshFallbackGifPreviews();
            galleryEmpty.hidden = records.length > 0;
            galleryGrid.hidden = records.length === 0;
            if (!records.length) {
                if (state.records.length === 0) {
                    $('emptyTitle').textContent = 'No media discovered yet';
                    $('emptyMessage').textContent = 'Keep Gallery open while the page loads; newly discovered media will appear here.';
                } else {
                    $('emptyTitle').textContent = 'No media matches these filters';
                    $('emptyMessage').textContent = 'Adjust the filters in Details to show more of this page’s media.';
                }
            }
            updateCollectionStats(records);
        }

        function refreshFallbackGifPreviews() {
            if (state.tileObserver || !state.isOpen || state.activeTab !== 'grid' || state.isViewerOpen) return;
            const panelRect = galleryPanel.getBoundingClientRect();
            for (const [record, tile] of state.tiles) {
                const rect = tile.getBoundingClientRect();
                const nearViewport = rect.bottom >= panelRect.top - 220 && rect.top <= panelRect.bottom + 220;
                record.tileVisible = nearViewport;
                if (!nearViewport || !record.isGif) continue;
                if (gifsShouldAnimateInGrid()) startGridGifPlayback(record, tile);
                else if (isGifDisplaySource(record)) {
                    captureStaticGifPreview(record);
                    updateTile(tile, record, state.filteredRecords.indexOf(record));
                }
            }
        }

        function renderCurrentView() {
            if (!state.isOpen) return;
            if (state.activeTab === 'grid' && !state.isViewerOpen) renderGrid();
            if (state.activeTab === 'details') renderDetails();
            if (state.isViewerOpen) {
                const previousRecord = state.filteredRecords[state.viewerIndex];
                const updated = filteredRecords();
                state.filteredRecords = updated;
                if (!updated.length) {
                    closeViewer();
                } else {
                    const preservedIndex = previousRecord ? updated.indexOf(previousRecord) : -1;
                    const nextIndex = preservedIndex >= 0 ? preservedIndex : Math.min(state.viewerIndex, updated.length - 1);
                    const nextRecord = updated[nextIndex];
                    const expectedSource = nextRecord.type === 'video' ? nextRecord.src : (nextRecord.isGif && nextRecord.gifURL ? nextRecord.gifURL : nextRecord.src);
                    const displayedSource = nextRecord.type === 'video' ? viewerVideo.getAttribute('src') : viewerImage.getAttribute('src');
                    const selectionChanged = nextIndex !== state.viewerIndex || nextRecord !== previousRecord || displayedSource !== expectedSource;
                    state.viewerIndex = nextIndex;
                    viewerCounter.textContent = `${String(state.viewerIndex + 1).padStart(2, '0')} / ${String(updated.length).padStart(2, '0')}`;
                    updateViewerNavButtons();
                    updateLocateControl();
                    if (selectionChanged) showViewerMedia();
                }
            }
        }

        function currentViewerRecord() {
            return state.filteredRecords[state.viewerIndex] || null;
        }

        function stopViewerVideo() {
            try {
                viewerVideo.onloadedmetadata = null;
                viewerVideo.onerror = null;
                viewerVideo.pause();
                viewerVideo.removeAttribute('src');
                viewerVideo.load();
            } catch (_) { /* Some embedded WebViews may reject load() during teardown. */ }
        }

        function stopViewerImage() {
            viewerImage.onload = null;
            viewerImage.onerror = null;
            viewerImage.removeAttribute('src');
            viewerImage.classList.remove('is-loading');
        }

        function syncViewerZoomState() {
            const isZoomed = state.zoom.scale > MIN_ZOOM_SCALE;
            viewerStage.classList.toggle('is-zoomed', isZoomed);
            if (!isZoomed) viewerStage.classList.remove('is-panning');
        }

        function resetZoom() {
            state.zoom = { scale: MIN_ZOOM_SCALE, x: 0, y: 0, nativeSize: false, maxScale: MAX_ZOOM_SCALE };
            viewerImage.style.transform = 'translate3d(0,0,0) scale(1)';
            syncViewerZoomState();
            updateNativeSizeControl();
        }

        function applyZoom() {
            const scale = state.zoom.scale;
            if (scale <= MIN_ZOOM_SCALE) {
                state.zoom.x = 0;
                state.zoom.y = 0;
            } else {
                const maxX = Math.max(0, (viewerImage.clientWidth * scale - viewerStage.clientWidth) / 2);
                const maxY = Math.max(0, (viewerImage.clientHeight * scale - viewerStage.clientHeight) / 2);
                state.zoom.x = Math.max(-maxX, Math.min(maxX, state.zoom.x));
                state.zoom.y = Math.max(-maxY, Math.min(maxY, state.zoom.y));
            }
            viewerImage.style.transform = `translate3d(${state.zoom.x}px, ${state.zoom.y}px, 0) scale(${scale})`;
            syncViewerZoomState();
            updateNativeSizeControl();
        }

        function zoomAtPoint(targetScale, clientX = null, clientY = null, announce = false) {
            const allowedMaximum = Math.max(MAX_ZOOM_SCALE, Number(state.zoom.maxScale) || MAX_ZOOM_SCALE);
            const clamped = Math.max(MIN_ZOOM_SCALE, Math.min(allowedMaximum, Number(targetScale.toFixed(3))));
            const nextScale = clamped < 1.03 ? MIN_ZOOM_SCALE : clamped;
            const oldScale = state.zoom.scale;
            if (nextScale === oldScale) return;
            state.zoom.nativeSize = false;

            if (nextScale === MIN_ZOOM_SCALE) {
                resetZoom();
            } else if (typeof clientX === 'number' && typeof clientY === 'number') {
                const rect = viewerStage.getBoundingClientRect();
                const px = clientX - (rect.left + rect.width / 2);
                const py = clientY - (rect.top + rect.height / 2);
                const ratio = nextScale / oldScale;
                state.zoom.scale = nextScale;
                state.zoom.x = px - (px - state.zoom.x) * ratio;
                state.zoom.y = py - (py - state.zoom.y) * ratio;
                applyZoom();
            } else {
                const ratio = nextScale / oldScale;
                state.zoom.scale = nextScale;
                state.zoom.x *= ratio;
                state.zoom.y *= ratio;
                applyZoom();
            }
            if (announce) {
                announceViewerStatus(nextScale === MIN_ZOOM_SCALE ? 'Zoom reset to 100%' : `Zoom ${Math.round(nextScale * 100)}%`);
            }
        }

        function announceViewerStatus(customMessage = null) {
            if (!state.isViewerOpen) return;
            if (customMessage) {
                viewerStatus.textContent = customMessage;
                return;
            }
            const record = currentViewerRecord();
            if (!record) return;
            const total = state.filteredRecords.length;
            const position = state.viewerIndex + 1;
            const labelType = record.type === 'video' ? 'Video' : (record.isGif ? 'GIF' : 'Image');
            const caption = record.alt || record.title;
            viewerStatus.textContent = `${labelType} ${position} of ${total}${caption ? `: ${caption}` : ''}`;
        }

        function nativeVideoPlayerOwnsInteraction() {
            return nativeVideoOwnsInteraction(currentViewerRecord(), viewerVideo, document);
        }

        function updateViewerNavButtons() {
            const total = state.filteredRecords.length;
            const multiple = total > 1;
            const atStart = state.viewerIndex <= 0;
            const atEnd = state.viewerIndex >= total - 1;
            const nativeOwns = nativeVideoPlayerOwnsInteraction();
            const active = shadow.activeElement;
            const navigationAvailable = multiple && !nativeOwns;

            viewerPrev.hidden = !navigationAvailable;
            viewerNext.hidden = !navigationAvailable;
            viewerPrev.inert = nativeOwns;
            viewerNext.inert = nativeOwns;
            viewerPrev.setAttribute('aria-hidden', String(nativeOwns));
            viewerNext.setAttribute('aria-hidden', String(nativeOwns));
            viewerPrev.disabled = !navigationAvailable || atStart;
            viewerNext.disabled = !navigationAvailable || atEnd;
            viewerPrev.tabIndex = state.controlsVisible && navigationAvailable && !atStart ? 0 : -1;
            viewerNext.tabIndex = state.controlsVisible && navigationAvailable && !atEnd ? 0 : -1;

            if (nativeOwns && (active === viewerPrev || active === viewerNext)) {
                focusElement(viewerVideo);
            } else if (active === viewerPrev && viewerPrev.disabled) {
                if (!viewerNext.disabled && viewerNext.tabIndex === 0) focusElement(viewerNext);
                else if (state.controlsVisible) focusElement(viewerBack);
            } else if (active === viewerNext && viewerNext.disabled) {
                if (!viewerPrev.disabled && viewerPrev.tabIndex === 0) focusElement(viewerPrev);
                else if (state.controlsVisible) focusElement(viewerBack);
            }
        }

        function syncViewerInteractionOwnership() {
            const nativeOwns = nativeVideoPlayerOwnsInteraction();
            viewer.classList.toggle('is-native-player-owner', nativeOwns);
            viewerStage.dataset.interactionOwner = nativeOwns ? 'native-video' : 'viewer';
            updateViewerNavButtons();
        }

        function setViewerControls(visible) {
            const activeBefore = shadow.activeElement;
            state.controlsVisible = visible;
            viewerTop.classList.toggle('is-hidden', !visible);
            viewerTop.inert = !visible;
            viewerTop.setAttribute('aria-hidden', String(!visible));
            viewerPrev.classList.toggle('is-hidden', !visible);
            viewerNext.classList.toggle('is-hidden', !visible);
            viewerPrev.setAttribute('aria-hidden', String(!visible));
            viewerNext.setAttribute('aria-hidden', String(!visible));
            viewerBack.tabIndex = visible ? 0 : -1;
            viewerDownload.tabIndex = visible && !viewerDownload.hidden ? 0 : -1;
            viewerLocate.tabIndex = visible && !viewerLocate.disabled ? 0 : -1;
            viewerInfoToggle.tabIndex = visible ? 0 : -1;
            viewerNativeSize.tabIndex = visible && !viewerNativeSize.hidden && !viewerNativeSize.disabled ? 0 : -1;
            if (!visible) setViewerInfoOpen(false);
            updateViewerNavButtons();

            if (!visible && [viewerBack, viewerDownload, viewerLocate, viewerInfoToggle, viewerNativeSize, viewerInfoClose, viewerPrev, viewerNext].includes(activeBefore)) {
                focusElement(viewerStage);
            }
        }

        function openViewer(index) {
            if (state.isViewerOpen) return;
            const records = filteredRecords();
            if (!records.length) return;
            state.filteredRecords = records;
            state.viewerIndex = Math.max(0, Math.min(index, records.length - 1));
            state.viewerReturnFocusElement = shadow.activeElement || state.tiles.get(records[state.viewerIndex]);
            state.isViewerOpen = true;
            setViewerInfoOpen(false);
            state.gesture = null;
            state.mousePan = null;
            state.suppressNextClick = false;
            resetZoom();
            viewer.hidden = false;
            viewer.setAttribute('aria-hidden', 'false');
            app.hidden = true;
            app.inert = true;
            app.setAttribute('aria-hidden', 'true');
            renderGrid();
            setViewerControls(true);
            showViewerMedia();
            focusElement(viewerBack);
        }

        function closeViewer() {
            const lastRecord = currentViewerRecord();
            state.isViewerOpen = false;
            setViewerInfoOpen(false);
            state.gesture = null;
            state.mousePan = null;
            state.suppressNextClick = false;
            window.clearTimeout(state.tapTimer);
            state.tapTimer = 0;
            viewer.hidden = true;
            viewer.setAttribute('aria-hidden', 'true');
            viewerStatus.textContent = '';
            app.hidden = false;
            app.inert = false;
            app.setAttribute('aria-hidden', 'false');
            stopViewerVideo();
            state.viewerLoadToken += 1;
            stopViewerImage();
            viewerImage.hidden = false;
            viewerVideo.hidden = true;
            resetZoom();
            setActiveTab('grid');
            const activeTile = lastRecord ? state.tiles.get(lastRecord) : null;
            const restoreTarget = (activeTile && activeTile.isConnected) ? activeTile : state.viewerReturnFocusElement;
            state.viewerReturnFocusElement = null;
            if (restoreTarget && restoreTarget.isConnected) {
                try { restoreTarget.scrollIntoView({ block: 'nearest' }); } catch (_) { /* Ignore scrollIntoView errors. */ }
            }
            if (!focusElement(restoreTarget)) focusElement(gridTab);
        }

        function showViewerMedia() {
            const records = state.filteredRecords.length ? state.filteredRecords : filteredRecords();
            state.filteredRecords = records;
            if (!records.length) {
                closeViewer();
                return;
            }
            state.viewerIndex = Math.max(0, Math.min(state.viewerIndex, records.length - 1));
            const record = records[state.viewerIndex];
            // A gesture begun on the previous item must never mutate or navigate the next one.
            state.gesture = null;
            state.mousePan = null;
            state.suppressNextClick = false;
            window.clearTimeout(state.tapTimer);
            state.tapTimer = 0;
            viewerStage.classList.remove('is-panning');
            const isVideo = record.type === 'video';
            const viewerURL = record.isGif && record.gifURL ? record.gifURL : record.src;
            const loadToken = ++state.viewerLoadToken;
            viewerImage.hidden = isVideo;
            viewerVideo.hidden = !isVideo;
            viewerDownload.hidden = !(record.downloadURL || record.gifURL);
            viewerDownload.tabIndex = state.controlsVisible && !viewerDownload.hidden ? 0 : -1;
            updateLocateControl();
            viewerNativeSize.hidden = isVideo;
            updateNativeSizeControl();
            if (state.viewerInfoOpen) renderViewerInfo(record);
            const downloadKind = isVideo ? 'video' : (record.isGif ? 'GIF' : 'image');
            viewerDownload.setAttribute('aria-label', `Download ${downloadKind}`);
            viewerDownload.title = `Download ${downloadKind} (D)`;

            if (isVideo) {
                stopViewerImage();
                viewerVideo.hidden = false;
                stopViewerVideo();
                viewerVideo.poster = record.poster || '';
                viewerVideo.onloadedmetadata = () => {
                    if (loadToken !== state.viewerLoadToken || currentViewerRecord() !== record) return;
                    const dimensions = videoDimensions(viewerVideo);
                    if (hasValidDimensions(dimensions) && !hasValidDimensions(record)) {
                        record.width = dimensions.width;
                        record.height = dimensions.height;
                        updateDimensionAvailabilityNote();
                    }
                    if (!record.duration && Number.isFinite(viewerVideo.duration)) record.duration = viewerVideo.duration;
                    if (state.viewerInfoOpen) renderViewerInfo(record);
                };
                viewerVideo.onerror = () => {
                    if (loadToken === state.viewerLoadToken && currentViewerRecord() === record) {
                        showToast('This video could not be played as a direct file. It may use a streaming format or an unsupported codec.');
                    }
                };
                viewerVideo.src = record.src;
                viewerVideo.load();
                setViewerControls(true);
            } else {
                stopViewerVideo();
                stopViewerImage();
                viewerImage.hidden = false;
                viewerImage.classList.add('is-loading');
                viewerImage.alt = record.alt || '';
                viewerImage.onload = () => {
                    if (loadToken === state.viewerLoadToken && currentViewerRecord() === record) {
                        viewerImage.classList.remove('is-loading');
                        const dimensions = imageDimensions(viewerImage);
                        if (hasValidDimensions(dimensions) && !hasValidDimensions(record)) {
                            record.width = dimensions.width;
                            record.height = dimensions.height;
                            updateDimensionAvailabilityNote();
                        }
                        updateNativeSizeControl();
                        if (state.viewerInfoOpen) renderViewerInfo(record);
                    }
                };
                viewerImage.onerror = () => {
                    if (loadToken === state.viewerLoadToken && currentViewerRecord() === record) {
                        viewerImage.classList.remove('is-loading');
                        showToast('This image could not be loaded at its discovered URL.');
                    }
                };
                viewerImage.src = viewerURL;
            }
            viewerCounter.textContent = `${String(state.viewerIndex + 1).padStart(2, '0')} / ${String(records.length).padStart(2, '0')}`;
            updateViewerNavButtons();
            resetZoom();
            updateNativeSizeControl();
            announceViewerStatus();
            syncViewerInteractionOwnership();
        }

        function navigateViewer(direction) {
            const records = state.filteredRecords;
            if (!records.length) return;
            const next = state.viewerIndex + direction;
            if (next < 0 || next >= records.length) return;
            state.viewerIndex = next;
            showViewerMedia();
        }

        function jumpViewerTo(index) {
            const records = state.filteredRecords;
            if (!records.length) return;
            const clamped = Math.max(0, Math.min(index, records.length - 1));
            if (clamped === state.viewerIndex) return;
            state.viewerIndex = clamped;
            showViewerMedia();
        }

        let toastTimer = 0;
        function showToast(message) {
            toast.textContent = message;
            toast.hidden = false;
            window.clearTimeout(toastTimer);
            toastTimer = window.setTimeout(() => { toast.hidden = true; }, 2200);
        }

        function downloadCurrentMedia() {
            const record = currentViewerRecord();
            if (!record) return;
            const mediaType = record.type || 'image';
            const url = record.isGif ? (record.gifURL || record.downloadURL || record.src) : (record.downloadURL || record.src);
            if (!url) {
                showToast(`No downloadable ${mediaType} source was found.`);
                return;
            }
            const filename = safeFilename(url, state.viewerIndex, mediaType, Boolean(record.isGif));
            adapter.downloadMedia(url, filename, showToast);
        }

        function handleKeydown(event) {
            if (!state.isOpen) return;
            // In the active-playing or fullscreen video state, leave keyboard input
            // entirely to the browser's native player (including Escape and Tab).
            if (state.isViewerOpen && nativeVideoPlayerOwnsInteraction()) return;

            if (event.key === 'Tab') {
                trapOverlayFocus(event);
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                if (state.isViewerOpen && state.viewerInfoOpen) {
                    setViewerInfoOpen(false);
                    focusElement(viewerInfoToggle);
                } else if (state.isViewerOpen) closeViewer();
                else closeGallery();
                return;
            }
            if (!state.isViewerOpen && (event.target === gridTab || event.target === detailsTab) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                const nextTab = event.key === 'ArrowRight' ? 'details' : 'grid';
                setActiveTab(nextTab);
                focusElement(nextTab === 'grid' ? gridTab : detailsTab);
                event.preventDefault();
                return;
            }
            if (!state.isViewerOpen) return;

            const target = event.target;
            const record = currentViewerRecord();
            if (!record) return;
            const isImage = record.type === 'image';
            const isZoomedImage = isImage && state.zoom.scale > MIN_ZOOM_SCALE;
            const noModifiers = !event.ctrlKey && !event.metaKey && !event.altKey;

            // Left/Right always navigate the media collection when the viewer owns
            // input. Up/Down retain their established zoomed-image panning behaviour.
            if (isZoomedImage && noModifiers && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                event.preventDefault();
                if (event.key === 'ArrowUp') state.zoom.y += KEYBOARD_PAN_STEP;
                else state.zoom.y -= KEYBOARD_PAN_STEP;
                applyZoom();
                return;
            }

            if (noModifiers && (event.key === 'ArrowRight' || event.key === 'PageDown')) {
                event.preventDefault();
                navigateViewer(1);
                return;
            }
            if (noModifiers && (event.key === 'ArrowLeft' || event.key === 'PageUp')) {
                event.preventDefault();
                navigateViewer(-1);
                return;
            }
            if (noModifiers && event.key === 'Home') {
                event.preventDefault();
                jumpViewerTo(0);
                return;
            }
            if (noModifiers && event.key === 'End') {
                event.preventDefault();
                jumpViewerTo(state.filteredRecords.length - 1);
                return;
            }
            if (isImage && noModifiers) {
                if (event.key === '+' || event.key === '=') {
                    event.preventDefault();
                    zoomAtPoint(state.zoom.scale + ZOOM_STEP, null, null, true);
                    return;
                }
                if (event.key === '-' || event.key === '_') {
                    event.preventDefault();
                    zoomAtPoint(state.zoom.scale - ZOOM_STEP, null, null, true);
                    return;
                }
                if (event.key === '0') {
                    event.preventDefault();
                    zoomAtPoint(MIN_ZOOM_SCALE, null, null, true);
                    return;
                }
            }
            if (noModifiers && (event.key === 'd' || event.key === 'D')) {
                event.preventDefault();
                downloadCurrentMedia();
                return;
            }
            if (noModifiers && (event.key === 'h' || event.key === 'H')) {
                event.preventDefault();
                const nextVisible = !state.controlsVisible;
                setViewerControls(nextVisible);
                if (nextVisible) focusElement(viewerBack);
                announceViewerStatus(nextVisible ? 'Viewer controls shown' : 'Viewer controls hidden');
                return;
            }
            if (target === viewerStage && isImage && (event.key === ' ' || event.key === 'Enter')) {
                event.preventDefault();
                const nextVisible = !state.controlsVisible;
                setViewerControls(nextVisible);
                announceViewerStatus(nextVisible ? 'Viewer controls shown' : 'Viewer controls hidden');
            }
        }

        function distanceBetween(touches) {
            const dx = touches[0].clientX - touches[1].clientX;
            const dy = touches[0].clientY - touches[1].clientY;
            return Math.hypot(dx, dy);
        }

        function handleTouchStart(event) {
            if (!state.isViewerOpen) return;
            const activeRecord = currentViewerRecord();
            if (!activeRecord) return;
            if (activeRecord.type === 'video' && nativeVideoPlayerOwnsInteraction()) {
                state.gesture = null;
                return;
            }
            state.lastTouchAt = Date.now();

            if (activeRecord.type === 'video') {
                // Video gestures are navigation-only while paused and not fullscreen.
                // Never pinch/zoom a video, and leave the native control strip alone.
                if (event.touches.length !== 1) {
                    state.gesture = null;
                    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
                    return;
                }
                if (event.target === viewerVideo) {
                    const rect = viewerVideo.getBoundingClientRect();
                    const touch = event.touches[0];
                    const nativeControlsHeight = Math.min(104, Math.max(64, rect.height * 0.18));
                    if (touch.clientY >= rect.bottom - nativeControlsHeight) {
                        state.gesture = null;
                        return;
                    }
                }
                const touch = event.touches[0];
                state.gesture = {
                    type: 'swipe',
                    startX: touch.clientX,
                    startY: touch.clientY,
                    lastX: touch.clientX,
                    lastY: touch.clientY,
                    startTime: Date.now(),
                    moved: false,
                    isVideo: true
                };
                return;
            }

            if (event.touches.length === 2) {
                window.clearTimeout(state.tapTimer);
                const centerX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
                const centerY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
                state.gesture = {
                    type: 'pinch',
                    startDistance: distanceBetween(event.touches),
                    startScale: state.zoom.scale,
                    centerX,
                    centerY
                };
                event.preventDefault();
                return;
            }
            if (event.touches.length === 1) {
                state.gesture = {
                    type: state.zoom.scale > MIN_ZOOM_SCALE ? 'pan' : 'swipe',
                    startX: event.touches[0].clientX,
                    startY: event.touches[0].clientY,
                    lastX: event.touches[0].clientX,
                    lastY: event.touches[0].clientY,
                    startTime: Date.now(),
                    moved: false,
                    isVideo: false,
                    startZoomX: state.zoom.x,
                    startZoomY: state.zoom.y
                };
            }
        }

        function handleTouchMove(event) {
            if (!state.isViewerOpen || !state.gesture) return;
            const activeRecord = currentViewerRecord();
            if (!activeRecord) { state.gesture = null; return; }
            if (activeRecord.type === 'video' && nativeVideoPlayerOwnsInteraction()) {
                state.gesture = null;
                return;
            }
            if (activeRecord.type === 'video' && state.gesture.type !== 'swipe') {
                state.gesture = null;
                return;
            }
            if (activeRecord.type === 'image' && state.gesture.type === 'pinch' && event.touches.length >= 2) {
                event.preventDefault();
                const gesture = state.gesture;
                const ratio = distanceBetween(event.touches) / Math.max(1, gesture.startDistance);
                state.zoom.nativeSize = false;
                const maxScale = Math.max(MAX_ZOOM_SCALE, Number(state.zoom.maxScale) || MAX_ZOOM_SCALE);
                state.zoom.scale = Math.max(MIN_ZOOM_SCALE, Math.min(maxScale, gesture.startScale * ratio));
                if (state.zoom.scale === MIN_ZOOM_SCALE) state.zoom.x = state.zoom.y = 0;
                applyZoom();
                return;
            }
            if (state.gesture.type === 'pan' && event.touches.length === 1 && activeRecord.type === 'image') {
                event.preventDefault();
                const touch = event.touches[0];
                const gesture = state.gesture;
                const dx = touch.clientX - gesture.startX;
                const dy = touch.clientY - gesture.startY;
                gesture.moved = gesture.moved || Math.abs(dx) + Math.abs(dy) > 3;
                state.zoom.x = gesture.startZoomX + dx;
                state.zoom.y = gesture.startZoomY + dy;
                applyZoom();
                return;
            }
            if (state.gesture.type === 'swipe' && event.touches.length === 1) {
                const touch = event.touches[0];
                const dx = touch.clientX - state.gesture.startX;
                const dy = touch.clientY - state.gesture.startY;
                const absX = Math.abs(dx);
                const absY = Math.abs(dy);
                const videoSwipeThreshold = Math.max(46, Math.min(82, window.innerWidth * 0.13));
                const movedEnough = state.gesture.isVideo
                    ? Math.hypot(dx, dy) > videoSwipeThreshold && (absX > absY * 1.15 || absY > absX * 1.1)
                    : absX + absY > 8;
                if (movedEnough) {
                    state.gesture.moved = true;
                    window.clearTimeout(state.tapTimer);
                    state.tapTimer = 0;
                }
                state.gesture.lastX = touch.clientX;
                state.gesture.lastY = touch.clientY;
                if (state.gesture.moved) event.preventDefault();
            }
        }

        function handleTouchEnd(event) {
            if (!state.isViewerOpen || !state.gesture) return;
            const activeRecord = currentViewerRecord();
            if (!activeRecord) { state.gesture = null; return; }
            if (activeRecord.type === 'video' && nativeVideoPlayerOwnsInteraction()) {
                state.gesture = null;
                return;
            }
            const gesture = state.gesture;
            if (gesture.type === 'pinch') {
                if (event.touches.length === 1 && activeRecord.type === 'image') {
                    state.gesture = {
                        type: state.zoom.scale > MIN_ZOOM_SCALE ? 'pan' : 'swipe',
                        startX: event.touches[0].clientX,
                        startY: event.touches[0].clientY,
                        startZoomX: state.zoom.x,
                        startZoomY: state.zoom.y,
                        startTime: Date.now(),
                        moved: true,
                        isVideo: false
                    };
                } else if (event.touches.length === 0) {
                    state.gesture = null;
                }
                return;
            }
            if (event.touches.length > 0) return;
            state.gesture = null;
            if (gesture.type === 'pan') return;

            const endedAt = event.changedTouches && event.changedTouches[0];
            const endX = endedAt ? endedAt.clientX : (gesture.lastX ?? gesture.startX);
            const endY = endedAt ? endedAt.clientY : (gesture.lastY ?? gesture.startY);
            const dx = endX - gesture.startX;
            const dy = endY - gesture.startY;
            const elapsed = Date.now() - gesture.startTime;
            const threshold = Math.max(46, Math.min(82, window.innerWidth * 0.13));
            if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.15) {
                window.clearTimeout(state.tapTimer);
                state.tapTimer = 0;
                navigateViewer(dx < 0 ? 1 : -1);
                return;
            }
            if (Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx) * 1.1) {
                window.clearTimeout(state.tapTimer);
                state.tapTimer = 0;
                closeViewer();
                return;
            }
            if (activeRecord.type === 'image' && !gesture.moved && elapsed < 320 && pointIsOnImage(endX, endY)) handleImageTap();
        }

        function pointIsOnImage(x, y) {
            const rect = viewerImage.getBoundingClientRect();
            return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        }

        function handleImageTap(clientX = null, clientY = null) {
            const now = Date.now();
            if (state.tapTimer) {
                window.clearTimeout(state.tapTimer);
                state.tapTimer = 0;
                if (state.zoom.scale > MIN_ZOOM_SCALE) {
                    zoomAtPoint(MIN_ZOOM_SCALE, null, null, true);
                } else {
                    zoomAtPoint(DOUBLE_CLICK_ZOOM_SCALE, clientX, clientY, true);
                }
                return;
            }
            state.tapTimer = window.setTimeout(() => {
                state.tapTimer = 0;
                setViewerControls(!state.controlsVisible);
            }, 230);
            state.lastTouchAt = now;
        }

        function handleViewerWheel(event) {
            if (!state.isViewerOpen || nativeVideoPlayerOwnsInteraction()) return;
            const record = currentViewerRecord();
            if (!record) return;

            const inputKind = classifyViewerWheelInput(event);
            if (!inputKind) return; // Preserve ordinary mouse-wheel and unrelated browser input.
            event.preventDefault();

            // Paused inline video remains viewer-navigable, but it is never zoomed.
            // Consume only recognised touchpad gestures so they do not zoom the page.
            if (record.type !== 'image') return;

            const delta = Math.max(-120, Math.min(120, event.deltaY));
            const sensitivity = inputKind === 'pinch' ? 0.0028 : 0.006;
            const factor = Math.exp(-delta * sensitivity);
            zoomAtPoint(state.zoom.scale * factor, event.clientX, event.clientY, false);
        }

        function handleViewerMouseDown(event) {
            if (!state.isViewerOpen || event.button !== 0) return;
            const record = currentViewerRecord();
            if (!record || record.type !== 'image' || state.zoom.scale <= MIN_ZOOM_SCALE) return;
            if (!pointIsOnImage(event.clientX, event.clientY)) return;
            event.preventDefault();
            state.mousePan = {
                startX: event.clientX,
                startY: event.clientY,
                startZoomX: state.zoom.x,
                startZoomY: state.zoom.y,
                moved: false
            };
            viewerStage.classList.add('is-panning');
        }

        function handleWindowMouseMove(event) {
            if (!state.mousePan) return;
            const dx = event.clientX - state.mousePan.startX;
            const dy = event.clientY - state.mousePan.startY;
            if (!state.mousePan.moved && Math.hypot(dx, dy) > 3) {
                state.mousePan.moved = true;
                window.clearTimeout(state.tapTimer);
                state.tapTimer = 0;
            }
            state.zoom.x = state.mousePan.startZoomX + dx;
            state.zoom.y = state.mousePan.startZoomY + dy;
            applyZoom();
        }

        function handleWindowMouseUp() {
            if (!state.mousePan) return;
            if (state.mousePan.moved) state.suppressNextClick = true;
            state.mousePan = null;
            viewerStage.classList.remove('is-panning');
        }

        applyLauncherPosition();
        launcher.addEventListener('pointerdown', handleLauncherPointerDown);
        launcher.addEventListener('pointermove', handleLauncherPointerMove, { passive: false });
        launcher.addEventListener('pointerup', handleLauncherPointerUp);
        launcher.addEventListener('pointercancel', handleLauncherPointerCancel);
        launcher.addEventListener('lostpointercapture', handleLauncherPointerCancel);
        launcher.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (suppressLauncherClick) { suppressLauncherClick = false; return; }
            openGallery();
            notifyPopupState();
        });
        window.addEventListener('resize', () => {
            if (!launcherDrag || !launcherDrag.moved) applyLauncherPosition();
            else {
                const bounds = launcherBounds();
                const rect = launcher.getBoundingClientRect();
                launcher.style.left = `${Math.round(Math.max(bounds.minX, Math.min(bounds.maxX, rect.left)))}px`;
                launcher.style.top = `${Math.round(Math.max(bounds.minY, Math.min(bounds.maxY, rect.top)))}px`;
            }
        }, { passive: true });
        appClose.addEventListener('click', () => closeGallery());
        themeModeSelect.addEventListener('change', (event) => setThemePreference(event.target.value));
        gridTab.addEventListener('click', () => setActiveTab('grid'));
        detailsTab.addEventListener('click', () => setActiveTab('details'));
        viewerBack.addEventListener('click', closeViewer);
        viewerPrev.addEventListener('click', () => { if (!nativeVideoPlayerOwnsInteraction()) navigateViewer(-1); });
        viewerNext.addEventListener('click', () => { if (!nativeVideoPlayerOwnsInteraction()) navigateViewer(1); });
        viewerDownload.addEventListener('click', downloadCurrentMedia);
        viewerLocate.addEventListener('click', locateCurrentMedia);
        viewerInfoToggle.addEventListener('click', () => setViewerInfoOpen(!state.viewerInfoOpen));
        viewerInfoClose.addEventListener('click', () => { setViewerInfoOpen(false); focusElement(viewerInfoToggle); });
        viewerNativeSize.addEventListener('click', toggleNativeSize);

        const videoOwnershipEvents = [
            'play', 'playing', 'pause', 'ended', 'emptied', 'loadedmetadata',
            'webkitbeginfullscreen', 'webkitendfullscreen', 'webkitpresentationmodechanged'
        ];
        videoOwnershipEvents.forEach((eventName) => {
            viewerVideo.addEventListener(eventName, syncViewerInteractionOwnership);
        });
        document.addEventListener('fullscreenchange', syncViewerInteractionOwnership);
        document.addEventListener('webkitfullscreenchange', syncViewerInteractionOwnership);
        shadow.addEventListener('fullscreenchange', syncViewerInteractionOwnership);
        shadow.addEventListener('webkitfullscreenchange', syncViewerInteractionOwnership);

        viewerStage.addEventListener('touchstart', handleTouchStart, { passive: false });
        viewerStage.addEventListener('touchmove', handleTouchMove, { passive: false });
        viewerStage.addEventListener('touchend', handleTouchEnd, { passive: false });
        viewerStage.addEventListener('touchcancel', () => { state.gesture = null; }, { passive: true });
        viewerStage.addEventListener('wheel', handleViewerWheel, { passive: false });
        viewerStage.addEventListener('mousedown', handleViewerMouseDown);
        window.addEventListener('mousemove', handleWindowMouseMove, { passive: true });
        window.addEventListener('mouseup', handleWindowMouseUp, { passive: true });
        viewerStage.addEventListener('click', (event) => {
            const record = currentViewerRecord();
            if (!record || record.type !== 'image') return;
            if (Date.now() - state.lastTouchAt < 500) return;
            if (state.suppressNextClick) {
                state.suppressNextClick = false;
                return;
            }
            if (!pointIsOnImage(event.clientX, event.clientY)) return;
            if (event.detail >= 2) {
                window.clearTimeout(state.tapTimer);
                state.tapTimer = 0;
                if (state.zoom.scale > MIN_ZOOM_SCALE) {
                    zoomAtPoint(MIN_ZOOM_SCALE, null, null, true);
                } else {
                    zoomAtPoint(DOUBLE_CLICK_ZOOM_SCALE, event.clientX, event.clientY, true);
                }
                return;
            }
            window.clearTimeout(state.tapTimer);
            state.tapTimer = window.setTimeout(() => {
                state.tapTimer = 0;
                setViewerControls(!state.controlsVisible);
            }, 220);
        });
        galleryPanel.addEventListener('scroll', () => {
            if (state.tileObserver || state.fallbackGifRefreshScheduled || !state.isOpen || state.activeTab !== 'grid') return;
            state.fallbackGifRefreshScheduled = true;
            const schedule = window.requestAnimationFrame || ((callback) => window.setTimeout(callback, 16));
            schedule(() => {
                state.fallbackGifRefreshScheduled = false;
                refreshFallbackGifPreviews();
            });
        }, { passive: true });

        shadow.querySelectorAll('[data-media-type]').forEach((button) => {
            button.addEventListener('click', () => {
                state.mediaType = button.dataset.mediaType;
                shadow.querySelectorAll('[data-media-type]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
                renderGrid();
                renderDetails();
                schedulePreferenceSave();
            });
        });

        shadow.querySelectorAll('[data-orientation]').forEach((button) => {
            button.addEventListener('click', () => {
                state.orientation = button.dataset.orientation;
                shadow.querySelectorAll('[data-orientation]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
                renderGrid();
                renderDetails();
                schedulePreferenceSave();
            });
        });
        $('minWidth').addEventListener('input', (event) => {
            state.minWidth = Number(event.target.value);
            $('minWidthOutput').textContent = state.minWidth ? `${state.minWidth.toLocaleString()} px` : 'Any';
            renderGrid();
            schedulePreferenceSave();
        });
        $('minHeight').addEventListener('input', (event) => {
            state.minHeight = Number(event.target.value);
            $('minHeightOutput').textContent = state.minHeight ? `${state.minHeight.toLocaleString()} px` : 'Any';
            renderGrid();
            schedulePreferenceSave();
        });
        $('hideSmall').addEventListener('change', (event) => {
            state.hideSmall = event.target.checked;
            if (!state.hideSmall) scheduleDeferredWebpProbes();
            renderGrid();
            schedulePreferenceSave();
        });
        $('excludeDuplicates').addEventListener('change', (event) => {
            state.excludeDuplicates = event.target.checked;
            renderGrid();
            schedulePreferenceSave();
        });
        $('playGifsInGrid').addEventListener('change', (event) => {
            state.playGifsInGrid = event.target.checked;
            renderGrid();
            schedulePreferenceSave();
        });
        $('masonryDensity').addEventListener('change', (event) => setMasonryDensity(event.target.value));
        $('resetFilters').addEventListener('click', () => {
            state.mediaType = 'all';
            state.orientation = 'all';
            state.minWidth = 0;
            state.minHeight = 0;
            state.hideSmall = true;
            state.excludeDuplicates = true;
            renderDetails();
            renderGrid();
            schedulePreferenceSave(true);
        });

        document.addEventListener('keydown', handleKeydown, true);
        window.addEventListener('popstate', (event) => {
            const isGalleryEntry = event.state && event.state.__viaGalleryId === HISTORY_ID;

            if (isGalleryEntry) {
                state.historyEntryActive = true;
                if (!state.isOpen) openGallery(true);
                return;
            }

            if (state.isOpen && state.isViewerOpen) {
                closeViewer();
                pushOverlayHistory();
                return;
            }

            if (state.isOpen) {
                closeGallery(true);
            }
        });

        function collectObservedMedia(node, targetSet) {
            if (!node || node.nodeType !== 1) return;
            const tag = node.tagName;
            if (tag === 'SOURCE') {
                const parentVideo = node.closest('video');
                if (parentVideo) targetSet.add(parentVideo);
                const picture = node.closest('picture');
                const pictureImage = picture?.querySelector('img');
                if (pictureImage) targetSet.add(pictureImage);
            }
            if (tag === 'IMG' || tag === 'VIDEO' || tag === 'A') targetSet.add(node);
            if (tag === 'IMG') {
                const anchor = node.closest('a[href]');
                if (anchor) targetSet.add(anchor);
            }
            node.querySelectorAll?.('img, video, source, a[href]').forEach((element) => {
                if (element.tagName === 'SOURCE') {
                    const parentVideo = element.closest('video');
                    if (parentVideo) targetSet.add(parentVideo);
                } else if (element.tagName === 'IMG' || element.tagName === 'VIDEO' || element.tagName === 'A') {
                    targetSet.add(element);
                }
            });
        }

        state.observer = new MutationObserver((mutations) => {
            if (!host.isConnected && document.documentElement) ensureHostAttached();
            const relevantElements = new Set();
            const removedNodes = [];
            mutations.forEach((mutation) => {
                if (mutation.type === 'attributes') {
                    collectObservedMedia(mutation.target, relevantElements);
                } else {
                    mutation.removedNodes.forEach((node) => removedNodes.push(node));
                    mutation.addedNodes.forEach((node) => collectObservedMedia(node, relevantElements));
                }
            });
            if (removedNodes.length) cleanupDetachedRecordElements(removedNodes);
            if (relevantElements.size) scheduleScan(relevantElements);
        });
        state.observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: [
                'src', 'srcset', 'data-src', 'data-srcset', 'data-original',
                'data-lazy-src', 'data-actualsrc', 'data-url', 'poster', 'href', 'type', 'sizes', 'media'
            ]
        });

        adapter.registerEntryPoint({
            toggle() {
                if (state.isOpen) closeGallery();
                else openGallery();
                notifyPopupState();
                return popupStateSnapshot();
            },
            getState: popupStateSnapshot,
            setLauncherVisible,
            setLauncherPosition
        });

        document.addEventListener('load', (event) => {
            if (event.target instanceof HTMLImageElement || event.target instanceof HTMLVideoElement) {
                scheduleScan(new Set([event.target]));
            }
        }, true);
        document.addEventListener('loadedmetadata', (event) => {
            if (event.target instanceof HTMLVideoElement) scheduleScan(new Set([event.target]));
        }, true);

        scanMedia();
        window.setTimeout(scanMedia, 1200);

        window.addEventListener('pagehide', () => {
            window.clearTimeout(preferenceSaveTimer);
            clearSourceHighlight();
            savePreferences();
            if (themePreferenceChanged) saveSiteThemePreference();
            state.pageSuspended = true;
            webpProber.cancelPending();
            if (state.isOpen) setOverflowLocked(false);
            stopViewerVideo();
            state.viewerLoadToken += 1;
            stopViewerImage();
        });


        if (typeof ResizeObserver === 'function') {
            masonryResizeObserver = new ResizeObserver(() => {
                const nextCount = getMasonryColumnCount();
                if (nextCount !== state.masonryColumnCount && state.isOpen && state.activeTab === 'grid' && !state.isViewerOpen) {
                    renderGrid();
                }
            });
            masonryResizeObserver.observe(galleryGrid);
        } else {
            window.addEventListener('resize', () => {
                const nextCount = getMasonryColumnCount();
                if (nextCount !== state.masonryColumnCount && state.isOpen && state.activeTab === 'grid' && !state.isViewerOpen) renderGrid();
            }, { passive: true });
        }

        window.addEventListener('pageshow', () => {
            if (!state.pageSuspended) return;
            state.pageSuspended = false;
            state.records.forEach((record) => {
                if (record.type === 'image' && record.webpProbeStatus === 'pending') {
                    scheduleWebpProbe(record);
                }
            });
            if (!state.isOpen) return;
            setOverflowLocked(true);
            if (state.isViewerOpen) {
                const previousZoom = { ...state.zoom };
                const previousControls = state.controlsVisible;
                showViewerMedia();
                state.zoom = previousZoom;
                applyZoom();
                setViewerControls(previousControls);
            }
        });
    }

    // --- src/adapters/userscript.js ---
    async function readFirstBytesFromResponse(response, minBytes = WEBP_HEADER_MIN_BYTES, controller = null) {
        if (!response.body || typeof response.body.getReader !== 'function') {
            const buf = await response.arrayBuffer();
            return new Uint8Array(buf, 0, Math.min(buf.byteLength, 32));
        }
        const reader = response.body.getReader();
        const collected = new Uint8Array(32);
        let offset = 0;

        try {
            while (offset < minBytes) {
                const { done, value } = await reader.read();
                if (done || !value) break;
                const sliceLength = Math.min(value.byteLength, collected.length - offset);
                collected.set(value.subarray(0, sliceLength), offset);
                offset += sliceLength;
            }
        } finally {
            try { await reader.cancel(); } catch (_) { /* Ignore stream cancel errors. */ }
            try { controller?.abort(); } catch (_) { /* Ignore abort errors. */ }
        }
        return collected.subarray(0, offset);
    }

    function fetchBytesViaFetch(url, minBytes = WEBP_HEADER_MIN_BYTES, externalController = null) {
        if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let onExternalAbort = null;
        if (externalController && controller) {
            if (externalController.signal.aborted) {
                controller.abort();
                return Promise.reject(new Error('Aborted'));
            }
            onExternalAbort = () => controller.abort();
            externalController.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
        const timer = window.setTimeout(() => {
            try { controller?.abort(); } catch (_) { /* Ignore timeout abort errors. */ }
        }, WEBP_PROBE_TIMEOUT_MS);

        return fetch(url, {
            method: 'GET',
            headers: { Range: 'bytes=0-31' },
            credentials: 'omit',
            cache: 'force-cache',
            signal: controller ? controller.signal : undefined
        })
            .then((response) => {
                if (!response.ok && response.status !== 206) {
                    throw new Error(`HTTP ${response.status}`);
                }
                return readFirstBytesFromResponse(response, minBytes, controller);
            })
            .finally(() => {
                window.clearTimeout(timer);
                if (externalController && onExternalAbort) {
                    externalController.signal.removeEventListener('abort', onExternalAbort);
                }
            });
    }

    function fetchBytesViaGM(url, minBytes = WEBP_HEADER_MIN_BYTES, externalController = null) {
        if (typeof GM_xmlhttpRequest !== 'function') return Promise.resolve(null);
        return new Promise((resolve) => {
            let settled = false;
            let requestHandle = null;

            const finish = (bytes) => {
                if (settled) return;
                settled = true;
                if (externalController && onExternalAbort) {
                    externalController.signal.removeEventListener('abort', onExternalAbort);
                }
                resolve(bytes);
            };

            const onExternalAbort = () => {
                try { requestHandle?.abort?.(); } catch (_) { /* Ignore abort errors. */ }
                finish(null);
            };

            if (externalController) {
                if (externalController.signal.aborted) {
                    finish(null);
                    return;
                }
                externalController.signal.addEventListener('abort', onExternalAbort, { once: true });
            }

            try {
                requestHandle = GM_xmlhttpRequest({
                    method: 'GET',
                    url,
                    headers: { Range: 'bytes=0-31' },
                    responseType: 'arraybuffer',
                    timeout: WEBP_PROBE_TIMEOUT_MS,
                    onprogress: (event) => {
                        if (settled || !event || event.loaded < minBytes) return;
                        if (event.response instanceof ArrayBuffer && event.response.byteLength >= minBytes) {
                            const slice = new Uint8Array(event.response, 0, Math.min(event.response.byteLength, 32));
                            finish(slice);
                            try { requestHandle?.abort?.(); } catch (_) { /* Ignore abort errors. */ }
                        }
                    },
                    onload: (event) => {
                        if (settled) return;
                        const buf = event && event.response;
                        if (buf instanceof ArrayBuffer && buf.byteLength >= minBytes) {
                            finish(new Uint8Array(buf, 0, Math.min(buf.byteLength, 32)));
                        } else {
                            finish(null);
                        }
                    },
                    onerror: () => finish(null),
                    ontimeout: () => finish(null),
                    onabort: () => finish(null)
                });
            } catch (_) {
                finish(null);
            }
        });
    }

    function loadUserscriptPreferences() {
        try {
            if (typeof GM_getValue === 'function') return Promise.resolve(GM_getValue(PREFERENCE_STORAGE_KEY, null));
            if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') return Promise.resolve(GM.getValue(PREFERENCE_STORAGE_KEY, null));
        } catch (_) { /* Storage can be unavailable in some userscript managers. */ }
        return Promise.resolve(null);
    }

    function saveUserscriptPreferences(preferences) {
        try {
            if (typeof GM_setValue === 'function') return Promise.resolve(GM_setValue(PREFERENCE_STORAGE_KEY, preferences));
            if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') return Promise.resolve(GM.setValue(PREFERENCE_STORAGE_KEY, preferences));
        } catch (error) {
            return Promise.reject(error);
        }
        return Promise.resolve(false);
    }

    function loadUserscriptSiteTheme(origin) {
        const key = siteThemeStorageKey(origin);
        if (!key) return Promise.resolve(null);
        try {
            if (typeof GM_getValue === 'function') return Promise.resolve(GM_getValue(key, null));
            if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') return Promise.resolve(GM.getValue(key, null));
        } catch (_) { /* Site appearance remains on System when storage is unavailable. */ }
        return Promise.resolve(null);
    }

    function saveUserscriptSiteTheme(origin, theme) {
        const key = siteThemeStorageKey(origin);
        if (!key) return Promise.resolve(false);
        const value = normalizeThemePreference(theme);
        try {
            if (typeof GM_setValue === 'function') return Promise.resolve(GM_setValue(key, value));
            if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') return Promise.resolve(GM.setValue(key, value));
        } catch (error) {
            return Promise.reject(error);
        }
        return Promise.resolve(false);
    }

    function createUserscriptAdapter() {
        return {
            loadPreferences: loadUserscriptPreferences,
            savePreferences: saveUserscriptPreferences,
            loadSiteTheme: loadUserscriptSiteTheme,
            saveSiteTheme: saveUserscriptSiteTheme,
            target: 'userscript',
            showFloatingLauncher: true,
            registerEntryPoint(handlers) {
                if (typeof GM_registerMenuCommand === 'function') {
                    try {
                        GM_registerMenuCommand('Open Gallery Mode', () => handlers.toggle());
                    } catch (_) {
                        /* Floating launcher remains available. */
                    }
                }
            },
            downloadMedia(url, filename, showToast) {
                if (/^(blob:|data:image\/)/i.test(url)) {
                    fallbackDownloadOrOpen(url, filename);
                    showToast('Download requested.');
                    return Promise.resolve({ ok: true });
                }
                if (typeof GM_download === 'function') {
                    try {
                        GM_download({
                            url,
                            name: filename,
                            saveAs: false,
                            onload: () => showToast('Download complete.'),
                            onerror: () => showToast('Download failed. This media host may block direct downloads.'),
                            ontimeout: () => showToast('Media download timed out.')
                        });
                        showToast('Starting download…');
                        return Promise.resolve({ ok: true });
                    } catch (_) {
                        // The link fallback below is useful on managers with partial GM_download support.
                    }
                }
                showToast('Download unavailable here; opening the original media source.');
                fallbackDownloadOrOpen(url, filename);
                return Promise.resolve({ ok: false, fallbackOpened: true });
            },
            fetchHeaderBytes(url, minBytes = WEBP_HEADER_MIN_BYTES, controller = null) {
                return fetchBytesViaFetch(url, minBytes, controller)
                    .catch(() => fetchBytesViaGM(url, minBytes, controller))
                    .catch(() => null);
            }
        };
    }

    // --- src/entries/userscript.entry.js ---
    initViaGallery(createUserscriptAdapter());
})();
