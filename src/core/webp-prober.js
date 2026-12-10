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
