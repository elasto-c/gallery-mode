const PREFERENCE_STORAGE_KEY = 'via-gallery.preferences.v1';
const SITE_THEME_STORAGE_PREFIX = 'via-gallery.theme.v1:';

function normalizeThemePreference(value) {
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

function siteThemeStorageKey(origin) {
    if (typeof origin !== 'string' || !origin) return null;
    try {
        const url = new URL(origin);
        if (!['http:', 'https:'].includes(url.protocol) || url.origin === 'null' || url.origin !== origin) return null;
        return `${SITE_THEME_STORAGE_PREFIX}${url.origin}`;
    } catch (_) {
        return null;
    }
}
function normalizeLauncherPosition(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const edges = new Set(['top', 'right', 'bottom', 'left']);
    const edge = edges.has(source.edge) ? source.edge : 'bottom';
    const number = Number(source.offset);
    const offset = Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 1;
    return { edge, offset: Math.round(offset * 1000) / 1000 };
}

const DEFAULT_PREFERENCES = Object.freeze({
    playGifsInGrid: false,
    hideSmall: true,
    excludeDuplicates: true,
    masonryDensity: 'default',
    mediaType: 'all',
    orientation: 'all',
    minWidth: 0,
    minHeight: 0,
    launcherVisible: true,
    launcherPosition: Object.freeze({ edge: 'bottom', offset: 1 })
});

function normalizePreferences(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const validMediaTypes = new Set(['all', 'image', 'video']);
    const validOrientations = new Set(['all', 'portrait', 'landscape', 'square']);
    const validDensities = new Set(['large', 'default', 'dense']);
    const normalizeRange = (input) => {
        const number = Number(input);
        if (!Number.isFinite(number)) return 0;
        return Math.max(0, Math.min(3000, Math.round(number / 100) * 100));
    };

    return {
        playGifsInGrid: typeof source.playGifsInGrid === 'boolean' ? source.playGifsInGrid : DEFAULT_PREFERENCES.playGifsInGrid,
        hideSmall: typeof source.hideSmall === 'boolean' ? source.hideSmall : DEFAULT_PREFERENCES.hideSmall,
        excludeDuplicates: typeof source.excludeDuplicates === 'boolean' ? source.excludeDuplicates : DEFAULT_PREFERENCES.excludeDuplicates,
        masonryDensity: validDensities.has(source.masonryDensity) ? source.masonryDensity : DEFAULT_PREFERENCES.masonryDensity,
        mediaType: validMediaTypes.has(source.mediaType) ? source.mediaType : DEFAULT_PREFERENCES.mediaType,
        orientation: validOrientations.has(source.orientation) ? source.orientation : DEFAULT_PREFERENCES.orientation,
        minWidth: normalizeRange(source.minWidth),
        minHeight: normalizeRange(source.minHeight),
        launcherVisible: typeof source.launcherVisible === 'boolean' ? source.launcherVisible : DEFAULT_PREFERENCES.launcherVisible,
        launcherPosition: normalizeLauncherPosition(source.launcherPosition)
    };
}

function preferenceSnapshot(currentState) {
    return normalizePreferences(currentState);
}

const state = {
    records: [],
    recordByElement: new WeakMap(),
    nextRecordOrder: 0,
    pendingElements: new Set(),
    forceFullScan: false,
    tiles: new Map(),
    tileRecordMap: new WeakMap(),
    tileObserver: null,
    gifPreviewCache: new Map(),
    masonryColumnCount: 0,
    masonryDensity: DEFAULT_PREFERENCES.masonryDensity,
    themePreference: 'system',
    activeTab: 'grid',
    viewerIndex: 0,
    filteredRecords: [],
    orientation: DEFAULT_PREFERENCES.orientation,
    mediaType: DEFAULT_PREFERENCES.mediaType,
    minWidth: DEFAULT_PREFERENCES.minWidth,
    minHeight: DEFAULT_PREFERENCES.minHeight,
    hideSmall: DEFAULT_PREFERENCES.hideSmall,
    excludeDuplicates: DEFAULT_PREFERENCES.excludeDuplicates,
    playGifsInGrid: DEFAULT_PREFERENCES.playGifsInGrid,
    isOpen: false,
    isViewerOpen: false,
    controlsVisible: true,
    viewerInfoOpen: false,
    scanTimer: 0,
    observer: null,
    previousOverflow: null,
    historyEntryActive: false,
    lastTouchAt: 0,
    tapTimer: 0,
    gesture: null,
    mousePan: null,
    suppressNextClick: false,
    zoom: { scale: 1, x: 0, y: 0, nativeSize: false, maxScale: 4 },
    restoreFocusElement: null,
    viewerReturnFocusElement: null,
    viewerLoadToken: 0,
    pageSuspended: false,
    fallbackGifRefreshScheduled: false,
    launcherVisible: DEFAULT_PREFERENCES.launcherVisible,
    launcherPosition: { ...DEFAULT_PREFERENCES.launcherPosition },
    scanComplete: false
};
