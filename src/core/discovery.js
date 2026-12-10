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
