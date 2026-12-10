const GIF_LOOP_CACHE_LIMIT = 24;
const GIF_LOOP_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const GIF_MAX_NORMALIZE_BYTES = 8 * 1024 * 1024;
const GIF_MAX_HEADER_BYTES = 64 * 1024;

function readGifLoopMetadata(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
    if (bytes.length < 13) return { status: 'incomplete' };

    const signature = String.fromCharCode(...bytes.subarray(0, 6));
    if (signature !== 'GIF87a' && signature !== 'GIF89a') return { status: 'invalid' };

    const packed = bytes[10];
    let offset = 13;
    if (packed & 0x80) {
        const tableBytes = 3 * (2 ** ((packed & 0x07) + 1));
        offset += tableBytes;
    }
    if (offset > bytes.length) return { status: 'incomplete' };

    let loopCountOffset = -1;
    let loopCount = null;
    let guard = 0;

    while (offset < bytes.length && guard++ < 100000) {
        const marker = bytes[offset++];
        if (marker === 0x3B) return { status: 'missing', firstImageOffset: -1 };

        if (marker === 0x21) {
            if (offset >= bytes.length) return { status: 'incomplete' };
            const label = bytes[offset++];
            let blockIndex = 0;
            let applicationId = '';

            while (offset < bytes.length) {
                const blockSize = bytes[offset++];
                if (blockSize === 0) break;
                if (offset + blockSize > bytes.length) return { status: 'incomplete' };

                const blockStart = offset;
                if (label === 0xFF && blockIndex === 0) {
                    applicationId = String.fromCharCode(...bytes.subarray(blockStart, blockStart + blockSize));
                } else if (
                    label === 0xFF && blockIndex > 0 &&
                    (applicationId === 'NETSCAPE2.0' || applicationId === 'ANIMEXTS1.0') &&
                    blockSize >= 3 && bytes[blockStart] === 0x01
                ) {
                    loopCountOffset = blockStart + 1;
                    loopCount = bytes[loopCountOffset] | (bytes[loopCountOffset + 1] << 8);
                }
                offset += blockSize;
                blockIndex += 1;
            }
            if (offset > bytes.length) return { status: 'incomplete' };
            continue;
        }

        if (marker === 0x2C) {
            const descriptorStart = offset - 1;
            if (offset + 9 > bytes.length) return { status: 'incomplete' };
            const imagePacked = bytes[offset + 8];
            offset += 9;
            if (imagePacked & 0x80) {
                const localTableBytes = 3 * (2 ** ((imagePacked & 0x07) + 1));
                offset += localTableBytes;
            }
            if (offset > bytes.length) return { status: 'incomplete' };
            if (loopCountOffset >= 0) {
                return { status: loopCount === 0 ? 'infinite' : 'finite', loopCount, loopCountOffset, firstImageOffset: descriptorStart };
            }
            return { status: 'missing', firstImageOffset: descriptorStart };
        }

        return { status: 'invalid' };
    }

    return { status: offset >= bytes.length ? 'incomplete' : 'invalid' };
}

function normalizeGifLoopingBytes(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
    const metadata = readGifLoopMetadata(bytes);
    if (metadata.status === 'infinite') {
        return { bytes, changed: false, status: 'infinite', loopCount: 0 };
    }
    if (metadata.status !== 'finite' && metadata.status !== 'missing') {
        return { bytes, changed: false, status: metadata.status, loopCount: null };
    }

    if (metadata.status === 'finite') {
        const normalized = bytes.slice();
        normalized[metadata.loopCountOffset] = 0;
        normalized[metadata.loopCountOffset + 1] = 0;
        return { bytes: normalized, changed: true, status: 'normalized', loopCount: 0 };
    }

    const insertion = metadata.firstImageOffset;
    if (!Number.isInteger(insertion) || insertion < 13 || insertion > bytes.length) {
        return { bytes, changed: false, status: 'invalid', loopCount: null };
    }

    const extension = new Uint8Array([
        0x21, 0xFF, 0x0B,
        0x4E, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2E, 0x30,
        0x03, 0x01, 0x00, 0x00, 0x00
    ]);
    const normalized = new Uint8Array(bytes.length + extension.length);
    normalized.set(bytes.subarray(0, insertion), 0);
    // Application loop extensions belong to GIF89a. Upgrade a legacy GIF87a
    // header when adding the extension so the resulting stream remains valid.
    if (normalized[3] === 0x38 && normalized[4] === 0x37 && normalized[5] === 0x61) {
        normalized[4] = 0x39;
    }
    normalized.set(extension, insertion);
    normalized.set(bytes.subarray(insertion), insertion + extension.length);
    return { bytes: normalized, changed: true, status: 'normalized', loopCount: 0 };
}

function createGifLoopNormalizer(adapter) {
    const cache = new Map();
    let sequence = 0;

    function touch(record, entry) {
        entry.lastUsed = ++sequence;
        cache.delete(record);
        cache.set(record, entry);
    }

    function entryIsInUse(record, entry) {
        if (record.tileVisible) return true;
        const tile = state.tiles?.get(record);
        const image = tile?.querySelector('img');
        if (!image || !entry.objectURL) return false;
        return image.getAttribute('src') === entry.url || image.src === entry.url;
    }

    function prune(activeRecord = null) {
        let cachedBytes = 0;
        for (const entry of cache.values()) cachedBytes += entry.byteLength || 0;
        if (cache.size <= GIF_LOOP_CACHE_LIMIT && cachedBytes <= GIF_LOOP_CACHE_MAX_BYTES) return;

        const candidates = Array.from(cache.entries())
            .filter(([record, entry]) => record !== activeRecord && !entry.pending && !entryIsInUse(record, entry))
            .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
        while ((cache.size > GIF_LOOP_CACHE_LIMIT || cachedBytes > GIF_LOOP_CACHE_MAX_BYTES) && candidates.length) {
            const [record, entry] = candidates.shift();
            cache.delete(record);
            cachedBytes -= entry.byteLength || 0;
            if (entry.objectURL) {
                try { URL.revokeObjectURL(entry.objectURL); } catch (_) { /* Ignore URL cleanup errors. */ }
            }
        }
    }

    function getSource(record, active = false) {
        const originalURL = record && (record.gifURL || record.src);
        if (!record || !isGifURL(originalURL)) return Promise.resolve(originalURL || '');

        const existing = cache.get(record);
        if (existing && existing.originalURL === originalURL) {
            touch(record, existing);
            return existing.promise || Promise.resolve(existing.url || originalURL);
        }
        if (existing?.controller) {
            try { existing.controller.abort(); } catch (_) { /* Ignore stale request cancellation. */ }
        }
        if (existing?.objectURL) {
            try { URL.revokeObjectURL(existing.objectURL); } catch (_) { /* Ignore URL cleanup errors. */ }
        }

        const entry = {
            originalURL,
            url: originalURL,
            objectURL: '',
            pending: true,
            controller: null,
            byteLength: 0,
            lastUsed: ++sequence,
            promise: null
        };
        cache.set(record, entry);

        entry.promise = (async () => {
            try {
                if (!adapter || typeof adapter.fetchGifBytes !== 'function' || typeof Blob !== 'function' || typeof URL.createObjectURL !== 'function') {
                    return originalURL;
                }
                const controller = typeof AbortController === 'function' ? new AbortController() : null;
                entry.controller = controller;
                if (typeof adapter.fetchGifHeaderBytes === 'function') {
                    const headerBytes = await adapter.fetchGifHeaderBytes(originalURL, GIF_MAX_HEADER_BYTES, controller);
                    if (headerBytes instanceof Uint8Array && readGifLoopMetadata(headerBytes).status === 'infinite') {
                        return originalURL;
                    }
                }
                const bytes = await adapter.fetchGifBytes(originalURL, GIF_MAX_NORMALIZE_BYTES, controller);
                if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > GIF_MAX_NORMALIZE_BYTES) {
                    return originalURL;
                }
                if (cache.get(record) !== entry) return originalURL;
                const normalized = normalizeGifLoopingBytes(bytes);
                if (!normalized.changed) return originalURL;

                const blob = new Blob([normalized.bytes], { type: 'image/gif' });
                const objectURL = URL.createObjectURL(blob);
                entry.objectURL = objectURL;
                entry.url = objectURL;
                entry.byteLength = normalized.bytes.byteLength;
                return objectURL;
            } catch (_) {
                return originalURL;
            } finally {
                entry.pending = false;
                entry.controller = null;
                if (cache.get(record) === entry) prune(active ? record : null);
            }
        })();

        return entry.promise;
    }

    function releaseAll() {
        for (const entry of cache.values()) {
            if (entry.controller) {
                try { entry.controller.abort(); } catch (_) { /* Ignore request cancellation. */ }
            }
            if (entry.objectURL) {
                try { URL.revokeObjectURL(entry.objectURL); } catch (_) { /* Ignore URL cleanup errors. */ }
            }
        }
        cache.clear();
    }

    return { getSource, releaseAll };
}
