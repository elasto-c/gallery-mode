let chromiumProbeCounter = 0;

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

function loadChromiumPreferences() {
    if (typeof chrome === 'undefined' || !chrome.storage?.local || typeof chrome.storage.local.get !== 'function') {
        return Promise.resolve(null);
    }
    return new Promise((resolve) => {
        try {
            chrome.storage.local.get(PREFERENCE_STORAGE_KEY, (result) => {
                const lastError = chrome.runtime?.lastError;
                resolve(lastError ? null : (result?.[PREFERENCE_STORAGE_KEY] ?? null));
            });
        } catch (_) {
            resolve(null);
        }
    });
}

function saveChromiumPreferences(preferences) {
    if (typeof chrome === 'undefined' || !chrome.storage?.local || typeof chrome.storage.local.set !== 'function') {
        return Promise.resolve(false);
    }
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.local.set({ [PREFERENCE_STORAGE_KEY]: preferences }, () => {
                const lastError = chrome.runtime?.lastError;
                if (lastError) reject(new Error(lastError.message || 'Preference storage failed'));
                else resolve(true);
            });
        } catch (error) {
            reject(error);
        }
    });
}

function loadChromiumSiteTheme(origin) {
    const key = siteThemeStorageKey(origin);
    if (!key || typeof chrome === 'undefined' || !chrome.storage?.local || typeof chrome.storage.local.get !== 'function') {
        return Promise.resolve(null);
    }
    return new Promise((resolve) => {
        try {
            chrome.storage.local.get(key, (result) => {
                const lastError = chrome.runtime?.lastError;
                resolve(lastError ? null : (result?.[key] ?? null));
            });
        } catch (_) {
            resolve(null);
        }
    });
}

function saveChromiumSiteTheme(origin, theme) {
    const key = siteThemeStorageKey(origin);
    if (!key || typeof chrome === 'undefined' || !chrome.storage?.local || typeof chrome.storage.local.set !== 'function') {
        return Promise.resolve(false);
    }
    return new Promise((resolve, reject) => {
        try {
            chrome.storage.local.set({ [key]: normalizeThemePreference(theme) }, () => {
                const lastError = chrome.runtime?.lastError;
                if (lastError) reject(new Error(lastError.message || 'Theme storage failed'));
                else resolve(true);
            });
        } catch (error) {
            reject(error);
        }
    });
}

function createChromiumAdapter() {
    return {
        loadPreferences: loadChromiumPreferences,
        savePreferences: saveChromiumPreferences,
        loadSiteTheme: loadChromiumSiteTheme,
        saveSiteTheme: saveChromiumSiteTheme,
        target: 'chromium',
        showFloatingLauncher: true,
        registerEntryPoint(handlers) {
            if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.onMessage) return;
            const actions = {
                'via-gallery:popup:get-state': () => handlers.getState(),
                'via-gallery:popup:toggle': () => handlers.toggle(),
                'via-gallery:popup:set-launcher-visible': (message) => handlers.setLauncherVisible(message.visible),
                'via-gallery:popup:set-launcher-position': (message) => handlers.setLauncherPosition(message.position)
            };
            chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
                if (!message || typeof actions[message.type] !== 'function') return false;
                if (!sender?.id || sender.id !== chrome.runtime?.id) return false;
                let result;
                try {
                    result = actions[message.type](message);
                } catch (error) {
                    sendResponse({ ok: false, error: error?.message || 'Gallery Mode action failed.' });
                    return false;
                }
                if (result && typeof result.then === 'function') {
                    result.then((snapshot) => sendResponse({ ok: true, state: snapshot }))
                        .catch((error) => sendResponse({ ok: false, error: error?.message || 'Gallery Mode action failed.' }));
                    return true;
                }
                sendResponse({ ok: true, state: result });
                return false;
            });
        },
        notifyPopupState(snapshot) {
            if (typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return;
            try {
                chrome.runtime.sendMessage({ type: 'via-gallery:popup-state', state: snapshot }, () => {
                    void chrome.runtime?.lastError;
                });
            } catch (_) { /* The popup may be closed or the extension context may be stopping. */ }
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
        }
    };
}
