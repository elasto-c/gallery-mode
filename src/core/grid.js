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
