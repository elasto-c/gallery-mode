'use strict';

const $ = (id) => document.getElementById(id);
const pageState = $('pageState');
const toggleButton = $('toggleGallery');
const launcherVisible = $('launcherVisible');
const launcherPosition = $('launcherPosition');
const mediaSummary = $('mediaSummary');
const message = $('message');

const PRESETS = {
    'top-left': { edge: 'top', offset: 0 },
    'top-centre': { edge: 'top', offset: 0.5 },
    'top-right': { edge: 'top', offset: 1 },
    'right-centre': { edge: 'right', offset: 0.5 },
    'bottom-right': { edge: 'bottom', offset: 1 },
    'bottom-centre': { edge: 'bottom', offset: 0.5 },
    'bottom-left': { edge: 'bottom', offset: 0 },
    'left-centre': { edge: 'left', offset: 0.5 }
};

let activeTabId = null;
let currentState = null;
let requestPending = false;

function showMessage(text) {
    message.textContent = text || '';
    message.hidden = !text;
}

function setControlsEnabled(enabled) {
    toggleButton.disabled = !enabled || requestPending;
    launcherVisible.disabled = !enabled || requestPending;
    launcherPosition.disabled = !enabled || requestPending;
}

function presetForPosition(position) {
    if (!position || typeof position !== 'object') return 'bottom-right';
    let best = 'custom';
    let smallest = Infinity;
    for (const [name, preset] of Object.entries(PRESETS)) {
        if (preset.edge !== position.edge) continue;
        const distance = Math.abs(preset.offset - Number(position.offset));
        if (distance < smallest) { smallest = distance; best = name; }
    }
    return smallest <= 0.035 ? best : 'custom';
}

function renderStatus(snapshot) {
    if (!snapshot) return;
    currentState = snapshot;
    pageState.textContent = snapshot.active ? 'Gallery Mode is open' : 'Gallery Mode is closed';
    toggleButton.textContent = snapshot.active ? 'Exit Gallery Mode' : 'Launch Gallery Mode';
    launcherVisible.checked = snapshot.launcherEnabled !== false;
    launcherPosition.value = presetForPosition(snapshot.launcherPosition);

    if (!snapshot.scanComplete) {
        mediaSummary.textContent = 'Scanning this page…';
    } else if (!snapshot.counts || snapshot.counts.total === 0) {
        mediaSummary.textContent = 'No supported media found on this page.';
    } else {
        const counts = snapshot.counts;
        mediaSummary.textContent = `${counts.total.toLocaleString()} items · ${counts.images.toLocaleString()} images · ${counts.videos.toLocaleString()} videos`;
    }
    setControlsEnabled(true);
}

function sendToActiveTab(payload) {
    return new Promise((resolve, reject) => {
        if (!Number.isInteger(activeTabId)) {
            reject(new Error('No active webpage is available.'));
            return;
        }
        try {
            chrome.tabs.sendMessage(activeTabId, payload, (response) => {
                const lastError = chrome.runtime?.lastError;
                if (lastError) {
                    reject(new Error(lastError.message || 'Gallery Mode is unavailable on this page.'));
                    return;
                }
                if (!response || response.ok !== true || !response.state) {
                    reject(new Error(response?.error || 'Gallery Mode is not ready on this page.'));
                    return;
                }
                resolve(response.state);
            });
        } catch (error) {
            reject(error);
        }
    });
}

async function runAction(payload, successMessage = '') {
    if (requestPending) return;
    requestPending = true;
    setControlsEnabled(false);
    showMessage('');
    try {
        const snapshot = await sendToActiveTab(payload);
        renderStatus(snapshot);
        if (successMessage) showMessage(successMessage);
    } catch (error) {
        showMessage(error.message || 'This action is unavailable on the current page.');
        setControlsEnabled(Boolean(currentState));
    } finally {
        requestPending = false;
        setControlsEnabled(Boolean(currentState));
    }
}

function unavailable(reason) {
    pageState.textContent = reason;
    toggleButton.textContent = 'Unavailable on this page';
    mediaSummary.textContent = 'Open a regular webpage to use Gallery Mode.';
    launcherVisible.checked = false;
    launcherPosition.value = 'bottom-right';
    setControlsEnabled(false);
    showMessage('Gallery Mode runs on HTTP and HTTPS webpages.');
}

toggleButton.addEventListener('click', () => runAction({ type: 'via-gallery:popup:toggle' }));
launcherVisible.addEventListener('change', () => {
    runAction({ type: 'via-gallery:popup:set-launcher-visible', visible: launcherVisible.checked });
});
launcherPosition.addEventListener('change', () => {
    const position = PRESETS[launcherPosition.value];
    if (position) runAction({ type: 'via-gallery:popup:set-launcher-position', position });
});

chrome.runtime.onMessage.addListener((incoming, sender) => {
    if (incoming?.type !== 'via-gallery:popup-state' || sender?.tab?.id !== activeTabId) return;
    renderStatus(incoming.state);
});

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    activeTabId = Number.isInteger(tab?.id) ? tab.id : null;
    const url = typeof tab?.url === 'string' ? tab.url : '';
    if (!activeTabId || (url && !/^https?:\/\//i.test(url))) {
        unavailable('Not available on this page');
        return;
    }
    sendToActiveTab({ type: 'via-gallery:popup:get-state' })
        .then(renderStatus)
        .catch(() => unavailable('Gallery Mode is not ready'));
});
