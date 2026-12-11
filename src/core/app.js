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
