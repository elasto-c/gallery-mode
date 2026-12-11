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
