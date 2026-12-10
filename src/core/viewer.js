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
