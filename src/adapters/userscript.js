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


async function readLimitedGifResponse(response, maxBytes, controller = null) {
    if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : 'unknown'}`);
    const declaredLength = Number(response.headers?.get?.('content-length') || 0);
    if (declaredLength > maxBytes) {
        try { controller?.abort(); } catch (_) { /* Ignore cancellation errors. */ }
        throw new Error('GIF exceeds normalization size limit');
    }

    if (!response.body || typeof response.body.getReader !== 'function') {
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > maxBytes) throw new Error('GIF exceeds normalization size limit');
        return new Uint8Array(buffer);
    }

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                try { await reader.cancel(); } catch (_) { /* Ignore cancellation errors. */ }
                try { controller?.abort(); } catch (_) { /* Ignore abort errors. */ }
                throw new Error('GIF exceeds normalization size limit');
            }
            chunks.push(value);
        }
    } finally {
        try { reader.releaseLock(); } catch (_) { /* Ignore stream cleanup errors. */ }
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((chunk) => {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    });
    return bytes;
}


function fetchGifHeaderBytesViaFetch(url, maxBytes, externalController = null) {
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
    }, WEBP_PROBE_TIMEOUT_MS + 1000);

    return fetch(url, {
        method: 'GET',
        headers: { Range: `bytes=0-${Math.max(0, maxBytes - 1)}` },
        credentials: 'same-origin',
        cache: 'force-cache',
        signal: controller ? controller.signal : undefined
    }).then(async (response) => {
        if (!response.ok && response.status !== 206) throw new Error(`HTTP ${response.status}`);
        if (!response.body || typeof response.body.getReader !== 'function') {
            const buffer = await response.arrayBuffer();
            return new Uint8Array(buffer, 0, Math.min(buffer.byteLength, maxBytes));
        }
        const reader = response.body.getReader();
        const chunks = [];
        let total = 0;
        try {
            while (total < maxBytes) {
                const { done, value } = await reader.read();
                if (done || !value) break;
                const chunk = value.subarray(0, Math.min(value.byteLength, maxBytes - total));
                chunks.push(chunk);
                total += chunk.byteLength;
            }
        } finally {
            try { await reader.cancel(); } catch (_) { /* Ignore stream cancel errors. */ }
            try { reader.releaseLock(); } catch (_) { /* Ignore stream cleanup errors. */ }
        }
        const bytes = new Uint8Array(total);
        let offset = 0;
        chunks.forEach((chunk) => { bytes.set(chunk, offset); offset += chunk.byteLength; });
        return bytes;
    }).finally(() => {
        window.clearTimeout(timer);
        if (externalController && onExternalAbort) {
            externalController.signal.removeEventListener('abort', onExternalAbort);
        }
    });
}

function fetchGifHeaderBytesViaGM(url, maxBytes, externalController = null) {
    if (typeof GM_xmlhttpRequest !== 'function') return Promise.resolve(null);
    return new Promise((resolve) => {
        let settled = false;
        let requestHandle = null;
        const finish = (bytes) => {
            if (settled) return;
            settled = true;
            if (externalController?.signal && onExternalAbort) externalController.signal.removeEventListener('abort', onExternalAbort);
            resolve(bytes);
        };
        const onExternalAbort = () => {
            try { requestHandle?.abort?.(); } catch (_) { /* Ignore abort errors. */ }
            finish(null);
        };
        if (externalController?.signal) {
            if (externalController.signal.aborted) { finish(null); return; }
            externalController.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
        try {
            requestHandle = GM_xmlhttpRequest({
                method: 'GET',
                url,
                headers: { Range: `bytes=0-${Math.max(0, maxBytes - 1)}` },
                responseType: 'arraybuffer',
                timeout: 7000,
                onprogress: (event) => {
                    if (settled || !event || event.loaded < maxBytes || !(event.response instanceof ArrayBuffer)) return;
                    finish(new Uint8Array(event.response, 0, Math.min(event.response.byteLength, maxBytes)));
                    try { requestHandle?.abort?.(); } catch (_) { /* Ignore abort errors. */ }
                },
                onload: (event) => {
                    const buffer = event?.response;
                    finish(buffer instanceof ArrayBuffer ? new Uint8Array(buffer, 0, Math.min(buffer.byteLength, maxBytes)) : null);
                },
                onerror: () => finish(null),
                ontimeout: () => finish(null),
                onabort: () => finish(null)
            });
        } catch (_) { finish(null); }
    });
}

function fetchGifBytesViaFetch(url, maxBytes, externalController = null) {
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
    }, 25000);

    return fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'force-cache',
        signal: controller ? controller.signal : undefined
    })
        .then((response) => readLimitedGifResponse(response, maxBytes, controller))
        .finally(() => {
            window.clearTimeout(timer);
            if (externalController && onExternalAbort) {
                externalController.signal.removeEventListener('abort', onExternalAbort);
            }
        });
}

function fetchGifBytesViaGM(url, maxBytes, externalController = null) {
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

        if (externalController?.signal) {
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
                responseType: 'arraybuffer',
                timeout: 25000,
                onprogress: (event) => {
                    if (settled || !event || event.loaded <= maxBytes) return;
                    try { requestHandle?.abort?.(); } catch (_) { /* Ignore abort errors. */ }
                    finish(null);
                },
                onload: (event) => {
                    const buffer = event?.response;
                    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
                        finish(null);
                        return;
                    }
                    finish(new Uint8Array(buffer));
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

function createUserscriptAdapter() {
    return {
        target: 'userscript',
        showFloatingLauncher: true,
        registerEntryPoint(onToggle) {
            if (typeof GM_registerMenuCommand === 'function') {
                try {
                    GM_registerMenuCommand('Open Via Gallery', () => onToggle());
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
        },
        fetchGifHeaderBytes(url, maxBytes, controller = null) {
            return fetchGifHeaderBytesViaFetch(url, maxBytes, controller)
                .catch(() => {
                    if (controller?.signal?.aborted) return null;
                    return fetchGifHeaderBytesViaGM(url, maxBytes, controller);
                })
                .catch(() => null);
        },
        fetchGifBytes(url, maxBytes, controller = null) {
            if (/^(data:|blob:)/i.test(url)) {
                return fetchGifBytesViaFetch(url, maxBytes, controller).catch(() => null);
            }
            return fetchGifBytesViaFetch(url, maxBytes, controller)
                .catch(() => {
                    if (controller?.signal?.aborted) return null;
                    return fetchGifBytesViaGM(url, maxBytes, controller);
                })
                .catch(() => null);
        }
    };
}
