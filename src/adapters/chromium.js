let chromiumProbeCounter = 0;
let chromiumGifRequestCounter = 0;

function sendExtensionMessage(payload) {
    if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
        return Promise.reject(new Error('Extension runtime unavailable'));
    }
    return new Promise((resolve, reject) => {
        try {
            chrome.runtime.sendMessage(payload, (response) => {
                const lastError = chrome.runtime?.lastError;
                if (lastError) {
                    reject(new Error(lastError.message || 'Extension message failed'));
                    return;
                }
                resolve(response);
            });
        } catch (error) {
            reject(error);
        }
    });
}

function fetchBytesViaExtension(url, minBytes = WEBP_HEADER_MIN_BYTES, externalController = null) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        return Promise.resolve(null);
    }
    if (externalController?.signal?.aborted) {
        return Promise.resolve(null);
    }

    const requestId = `via-webp-${Date.now()}-${++chromiumProbeCounter}-${Math.random().toString(36).slice(2, 7)}`;
    const safeMinBytes = Math.max(1, Math.min(64, Math.floor(Number(minBytes) || WEBP_HEADER_MIN_BYTES)));

    return new Promise((resolve) => {
        let settled = false;
        let onExternalAbort = null;

        const finish = (bytes) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            if (externalController?.signal && onExternalAbort) {
                externalController.signal.removeEventListener('abort', onExternalAbort);
            }
            resolve(bytes);
        };

        if (externalController?.signal) {
            onExternalAbort = () => {
                sendExtensionMessage({ type: 'via-gallery:webp-cancel', requestId }).catch(() => {});
                finish(null);
            };
            externalController.signal.addEventListener('abort', onExternalAbort, { once: true });
        }

        const timer = window.setTimeout(() => {
            sendExtensionMessage({ type: 'via-gallery:webp-cancel', requestId }).catch(() => {});
            finish(null);
        }, WEBP_PROBE_TIMEOUT_MS + 1000);

        sendExtensionMessage({
            type: 'via-gallery:webp-header',
            requestId,
            url,
            minBytes: safeMinBytes
        })
            .then((response) => {
                if (!response || !response.ok || !Array.isArray(response.bytes) || response.bytes.length === 0) {
                    finish(null);
                    return;
                }
                finish(Uint8Array.from(response.bytes));
            })
            .catch(() => {
                finish(null);
            });
    });
}


function decodeBase64GifBytes(value) {
    if (typeof value !== 'string' || value.length === 0) return null;
    try {
        const binary = atob(value);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index);
        }
        return bytes;
    } catch (_) {
        return null;
    }
}


async function readLocalGifResponseBytes(response, maxBytes, prefixOnly = false) {
    if (!response || !response.ok) return null;
    const declaredLength = Number(response.headers?.get?.('content-length') || 0);
    if (!prefixOnly && declaredLength > maxBytes) return null;

    if (!response.body || typeof response.body.getReader !== 'function') {
        const buffer = await response.arrayBuffer();
        if (!prefixOnly && buffer.byteLength > maxBytes) return null;
        return new Uint8Array(buffer, 0, prefixOnly ? Math.min(buffer.byteLength, maxBytes) : buffer.byteLength);
    }

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    let exceeded = false;
    try {
        while (prefixOnly ? total < maxBytes : true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            if (!prefixOnly && total + value.byteLength > maxBytes) {
                exceeded = true;
                break;
            }
            const chunk = prefixOnly ? value.subarray(0, Math.min(value.byteLength, maxBytes - total)) : value;
            chunks.push(chunk);
            total += chunk.byteLength;
        }
    } finally {
        if (prefixOnly || exceeded) {
            try { await reader.cancel(); } catch (_) { /* Ignore stream cancellation errors. */ }
        }
        try { reader.releaseLock(); } catch (_) { /* Ignore stream cleanup errors. */ }
    }
    if (exceeded) return null;

    const bytes = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((chunk) => { bytes.set(chunk, offset); offset += chunk.byteLength; });
    return bytes;
}


function fetchGifHeaderBytesViaExtension(url, maxBytes, externalController = null) {
    if (/^(data:|blob:)/i.test(url)) {
        return fetch(url).then((response) => readLocalGifResponseBytes(response, maxBytes, true)).catch(() => null);
    }
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || externalController?.signal?.aborted) return Promise.resolve(null);
    const requestId = `via-gif-head-${Date.now()}-${++chromiumGifRequestCounter}-${Math.random().toString(36).slice(2, 7)}`;
    const safeMaxBytes = Math.max(1024, Math.min(64 * 1024, Math.floor(Number(maxBytes) || 64 * 1024)));

    return new Promise((resolve) => {
        let settled = false;
        let onExternalAbort = null;
        let timer = 0;
        const finish = (bytes) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            if (externalController?.signal && onExternalAbort) externalController.signal.removeEventListener('abort', onExternalAbort);
            resolve(bytes);
        };
        if (externalController?.signal) {
            onExternalAbort = () => {
                sendExtensionMessage({ type: 'via-gallery:gif-cancel', requestId }).catch(() => {});
                finish(null);
            };
            externalController.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
        timer = window.setTimeout(() => {
            sendExtensionMessage({ type: 'via-gallery:gif-cancel', requestId }).catch(() => {});
            finish(null);
        }, 10000);
        sendExtensionMessage({ type: 'via-gallery:gif-header', requestId, url, maxBytes: safeMaxBytes })
            .then((response) => finish(response?.ok ? decodeBase64GifBytes(response.base64) : null))
            .catch(() => finish(null));
    });
}

function fetchGifBytesViaExtension(url, maxBytes, externalController = null) {
    if (/^(data:|blob:)/i.test(url)) {
        return fetch(url).then((response) => readLocalGifResponseBytes(response, maxBytes, false)).catch(() => null);
    }
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || externalController?.signal?.aborted) {
        return Promise.resolve(null);
    }

    const requestId = `via-gif-${Date.now()}-${++chromiumGifRequestCounter}-${Math.random().toString(36).slice(2, 7)}`;
    const safeMaxBytes = Math.max(1024, Math.min(8 * 1024 * 1024, Math.floor(Number(maxBytes) || 8 * 1024 * 1024)));

    return new Promise((resolve) => {
        let settled = false;
        let onExternalAbort = null;
        let timer = 0;
        const finish = (bytes) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            if (externalController?.signal && onExternalAbort) {
                externalController.signal.removeEventListener('abort', onExternalAbort);
            }
            resolve(bytes);
        };

        if (externalController?.signal) {
            onExternalAbort = () => {
                sendExtensionMessage({ type: 'via-gallery:gif-cancel', requestId }).catch(() => {});
                finish(null);
            };
            externalController.signal.addEventListener('abort', onExternalAbort, { once: true });
        }

        timer = window.setTimeout(() => {
            sendExtensionMessage({ type: 'via-gallery:gif-cancel', requestId }).catch(() => {});
            finish(null);
        }, 30000);

        sendExtensionMessage({
            type: 'via-gallery:gif-bytes',
            requestId,
            url,
            maxBytes: safeMaxBytes
        })
            .then((response) => {
                if (!response || !response.ok) {
                    finish(null);
                    return;
                }
                finish(decodeBase64GifBytes(response.base64));
            })
            .catch(() => finish(null));
    });
}

function createChromiumAdapter() {
    return {
        target: 'chromium',
        showFloatingLauncher: true,
        registerEntryPoint(onToggle) {
            if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.onMessage) return;
            chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
                if (!message || message.type !== 'via-gallery:toggle') return;
                if (sender?.id && chrome.runtime?.id && sender.id !== chrome.runtime.id) return;
                onToggle();
                if (typeof sendResponse === 'function') {
                    sendResponse({ ok: true });
                }
            });
        },
        downloadMedia(url, filename, showToast) {
            if (/^(blob:|data:)/i.test(url)) {
                fallbackDownloadOrOpen(url, filename);
                showToast('Download requested.');
                return Promise.resolve({ ok: true });
            }
            if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') {
                showToast('Download unavailable here; opening the original media source.');
                fallbackDownloadOrOpen(url, filename);
                return Promise.resolve({ ok: false, fallbackOpened: true });
            }

            showToast('Starting download…');
            return sendExtensionMessage({
                type: 'via-gallery:download',
                url,
                filename
            })
                .then((response) => {
                    if (response && response.ok) {
                        showToast('Download started.');
                        return { ok: true, downloadId: response.downloadId };
                    }
                    showToast('Direct download failed; opening the original media source.');
                    fallbackDownloadOrOpen(url, filename);
                    return { ok: false, fallbackOpened: true };
                })
                .catch(() => {
                    showToast('Download unavailable here; opening the original media source.');
                    fallbackDownloadOrOpen(url, filename);
                    return { ok: false, fallbackOpened: true };
                });
        },
        fetchHeaderBytes(url, minBytes = WEBP_HEADER_MIN_BYTES, controller = null) {
            return fetchBytesViaExtension(url, minBytes, controller);
        },
        fetchGifHeaderBytes(url, maxBytes, controller = null) {
            return fetchGifHeaderBytesViaExtension(url, maxBytes, controller);
        },
        fetchGifBytes(url, maxBytes, controller = null) {
            return fetchGifBytesViaExtension(url, maxBytes, controller);
        }
    };
}
