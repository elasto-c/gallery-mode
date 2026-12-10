const HISTORY_ID = `via-gallery-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const MIN_TINY_EDGE = 96;
const MAX_SCAN_URL_LENGTH = 8192;
const MAX_GIF_PREVIEW_CACHE = 32;
const MIN_MASONRY_TILE_WIDTH = 64;
const MAX_CONCURRENT_WEBP_PROBES = 4;
const WEBP_PROBE_TIMEOUT_MS = 5000;
const WEBP_HEADER_MIN_BYTES = 21;

const MIN_ZOOM_SCALE = 1;
const MAX_ZOOM_SCALE = 4;
const DOUBLE_CLICK_ZOOM_SCALE = 2.5;
const ZOOM_STEP = 0.5;
const KEYBOARD_PAN_STEP = 64;

const GIF_URL_PATTERN = /\.gif(?:$|[?#])/i;
const GIF_DATA_PATTERN = /^data:image\/gif(?:;|,)/i;
const WEBP_URL_PATTERN = /\.webp(?:$|[?#])/i;
const WEBP_DATA_PATTERN = /^data:image\/webp(?:;|,)/i;

const DIRECT_VIDEO_EXTENSION = /\.(?:mp4|webm|ogv|m4v|mov|3gp|mkv)(?:$|[?#])/i;
const STREAMING_EXTENSION = /\.(?:m3u8|mpd)(?:$|[?#])/i;
