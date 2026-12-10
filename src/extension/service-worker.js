'use strict';

const WEBP_HEADER_MIN_BYTES = 21;
const WEBP_PROBE_TIMEOUT_MS = 5000;
const MAX_URL_LENGTH = 8192;
const MAX_FILENAME_LENGTH = 180;

const inFlightWebpProbes = new Map();
const inFlightGifFetches = new Map();
const GIF_FETCH_TIMEOUT_MS = 25000;
const GIF_MAX_BYTES = 8 * 1024 * 1024;

function isTrustedContentSender(sender) {
    if (!sender || !sender.tab) return false;
    if (sender.id && chrome.runtime?.id && sender.id !== chrome.runtime.id) return false;
    return true;
}

function parseHttpUrl(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_LENGTH) {
        return null;
    }
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.href;
    } catch (_) {
        return null;
    }
}

function sanitizeDownloadFilename(value) {
    if (typeof value !== 'string') return 'via-gallery-media';
    const baseName = value.split(/[\\/]/).pop() || '';
    const cleaned = baseName
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .replace(/^\.+/, '')
        .trim();
    if (!cleaned) return 'via-gallery-media';
    return cleaned.slice(0, MAX_FILENAME_LENGTH);
}

async function readFirstBytesFromResponse(response, minBytes, controller) {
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
        try { controller.abort(); } catch (_) { /* Ignore abort errors. */ }
    }

    return collected.subarray(0, offset);
}

async function inspectWebpHeaderBytes(requestId, rawUrl, rawMinBytes) {
    const url = parseHttpUrl(rawUrl);
    if (!url) return { ok: false, error: 'Invalid URL' };

    const minBytes = Math.max(1, Math.min(64, Math.floor(Number(rawMinBytes) || WEBP_HEADER_MIN_BYTES)));
    const controller = new AbortController();
    inFlightWebpProbes.set(requestId, controller);

    const timer = setTimeout(() => {
        try { controller.abort(); } catch (_) { /* Ignore timeout abort errors. */ }
    }, WEBP_PROBE_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            method: 'GET',
            headers: { Range: 'bytes=0-31' },
            credentials: 'omit',
            cache: 'force-cache',
            signal: controller.signal
        });

        if (!response.ok && response.status !== 206) {
            return { ok: false, error: `HTTP ${response.status}` };
        }

        const bytes = await readFirstBytesFromResponse(response, minBytes, controller);
        return {
            ok: true,
            bytes: Array.from(bytes)
        };
    } catch (_) {
        return { ok: false, error: 'Fetch failed' };
    } finally {
        clearTimeout(timer);
        if (inFlightWebpProbes.get(requestId) === controller) {
            inFlightWebpProbes.delete(requestId);
        }
    }
}


async function readGifResponseBytes(response, maxBytes, controller) {
    if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : 'unknown'}`);
    const declaredLength = Number(response.headers?.get?.('content-length') || 0);
    if (declaredLength > maxBytes) {
        try { controller.abort(); } catch (_) { /* Ignore cancellation errors. */ }
        throw new Error('GIF exceeds size limit');
    }

    if (!response.body || typeof response.body.getReader !== 'function') {
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > maxBytes) throw new Error('GIF exceeds size limit');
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
                try { controller.abort(); } catch (_) { /* Ignore abort errors. */ }
                throw new Error('GIF exceeds size limit');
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

function encodeBase64Bytes(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
        binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
}


async function readGifHeaderResponseBytes(response, maxBytes, controller) {
    if (!response || (!response.ok && response.status !== 206)) throw new Error(`HTTP ${response ? response.status : 'unknown'}`);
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
}

async function fetchGifHeaderBytes(requestId, rawUrl, rawMaxBytes) {
    const url = parseHttpUrl(rawUrl);
    if (!url) return { ok: false, error: 'Invalid URL' };
    const maxBytes = Math.max(1024, Math.min(64 * 1024, Math.floor(Number(rawMaxBytes) || 64 * 1024)));
    const controller = new AbortController();
    inFlightGifFetches.set(requestId, controller);
    const timer = setTimeout(() => {
        try { controller.abort(); } catch (_) { /* Ignore timeout errors. */ }
    }, 9000);
    try {
        const response = await fetch(url, {
            method: 'GET',
            headers: { Range: `bytes=0-${maxBytes - 1}` },
            credentials: 'omit',
            cache: 'force-cache',
            signal: controller.signal
        });
        const bytes = await readGifHeaderResponseBytes(response, maxBytes, controller);
        return bytes.length ? { ok: true, base64: encodeBase64Bytes(bytes) } : { ok: false, error: 'Empty GIF header' };
    } catch (_) {
        return { ok: false, error: 'GIF header could not be inspected' };
    } finally {
        clearTimeout(timer);
        if (inFlightGifFetches.get(requestId) === controller) inFlightGifFetches.delete(requestId);
    }
}

async function fetchGifBytes(requestId, rawUrl, rawMaxBytes) {
    const url = parseHttpUrl(rawUrl);
    if (!url) return { ok: false, error: 'Invalid URL' };
    const maxBytes = Math.max(1024, Math.min(GIF_MAX_BYTES, Math.floor(Number(rawMaxBytes) || GIF_MAX_BYTES)));
    const controller = new AbortController();
    inFlightGifFetches.set(requestId, controller);
    const timer = setTimeout(() => {
        try { controller.abort(); } catch (_) { /* Ignore timeout errors. */ }
    }, GIF_FETCH_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            method: 'GET',
            credentials: 'omit',
            cache: 'force-cache',
            signal: controller.signal
        });
        const bytes = await readGifResponseBytes(response, maxBytes, controller);
        if (!bytes.length) return { ok: false, error: 'Empty GIF response' };
        return { ok: true, base64: encodeBase64Bytes(bytes) };
    } catch (_) {
        return { ok: false, error: 'GIF could not be inspected' };
    } finally {
        clearTimeout(timer);
        if (inFlightGifFetches.get(requestId) === controller) {
            inFlightGifFetches.delete(requestId);
        }
    }
}

function startExtensionDownload(rawUrl, rawFilename) {
    const url = parseHttpUrl(rawUrl);
    if (!url) {
        return Promise.resolve({ ok: false, error: 'Invalid URL' });
    }
    const filename = sanitizeDownloadFilename(rawFilename);

    return new Promise((resolve) => {
        try {
            chrome.downloads.download(
                {
                    url,
                    filename,
                    saveAs: false
                },
                (downloadId) => {
                    const lastError = chrome.runtime?.lastError;
                    if (lastError || typeof downloadId !== 'number') {
                        resolve({
                            ok: false,
                            error: lastError?.message || 'Download could not be started'
                        });
                        return;
                    }
                    resolve({ ok: true, downloadId });
                }
            );
        } catch (error) {
            resolve({
                ok: false,
                error: error && error.message ? error.message : 'Download failed'
            });
        }
    });
}

chrome.action.onClicked.addListener((tab) => {
    if (!tab || typeof tab.id !== 'number' || tab.id < 0) return;
    const tabUrl = typeof tab.url === 'string' ? tab.url : '';
    if (tabUrl && !/^https?:\/\//i.test(tabUrl)) return;

    try {
        chrome.tabs.sendMessage(tab.id, { type: 'via-gallery:toggle' }, () => {
            void chrome.runtime?.lastError;
        });
    } catch (_) {
        /* Restricted pages or tabs without the content script fail gracefully. */
    }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;
    if (!isTrustedContentSender(sender)) return false;

    if (message.type === 'via-gallery:gif-cancel') {
        if (typeof message.requestId === 'string' && message.requestId.length > 0 && message.requestId.length <= 128) {
            const controller = inFlightGifFetches.get(message.requestId);
            if (controller) {
                inFlightGifFetches.delete(message.requestId);
                try { controller.abort(); } catch (_) { /* Ignore abort errors. */ }
            }
        }
        sendResponse({ ok: true });
        return false;
    }

    if (message.type === 'via-gallery:gif-header') {
        if (typeof message.requestId !== 'string' || message.requestId.length === 0 || message.requestId.length > 128) {
            sendResponse({ ok: false, error: 'Invalid requestId' });
            return false;
        }
        fetchGifHeaderBytes(message.requestId, message.url, message.maxBytes)
            .then((result) => sendResponse(result))
            .catch(() => sendResponse({ ok: false, error: 'GIF header inspection failed' }));
        return true;
    }

    if (message.type === 'via-gallery:gif-bytes') {
        if (typeof message.requestId !== 'string' || message.requestId.length === 0 || message.requestId.length > 128) {
            sendResponse({ ok: false, error: 'Invalid requestId' });
            return false;
        }
        fetchGifBytes(message.requestId, message.url, message.maxBytes)
            .then((result) => sendResponse(result))
            .catch(() => sendResponse({ ok: false, error: 'GIF inspection failed' }));
        return true;
    }

    if (message.type === 'via-gallery:webp-cancel') {
        if (typeof message.requestId === 'string' && message.requestId.length > 0 && message.requestId.length <= 128) {
            const controller = inFlightWebpProbes.get(message.requestId);
            if (controller) {
                inFlightWebpProbes.delete(message.requestId);
                try { controller.abort(); } catch (_) { /* Ignore abort errors. */ }
            }
        }
        sendResponse({ ok: true });
        return false;
    }

    if (message.type === 'via-gallery:webp-header') {
        if (typeof message.requestId !== 'string' || message.requestId.length === 0 || message.requestId.length > 128) {
            sendResponse({ ok: false, error: 'Invalid requestId' });
            return false;
        }
        inspectWebpHeaderBytes(message.requestId, message.url, message.minBytes)
            .then((result) => sendResponse(result))
            .catch(() => sendResponse({ ok: false, error: 'Inspection failed' }));
        return true;
    }

    if (message.type === 'via-gallery:download') {
        startExtensionDownload(message.url, message.filename)
            .then((result) => sendResponse(result))
            .catch(() => sendResponse({ ok: false, error: 'Download failed' }));
        return true;
    }

    return false;
});
