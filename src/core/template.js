const GALLERY_SHADOW_TEMPLATE = `
  <style>
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
      color-scheme: light;
      --vg-app-bg: #f8f8f6;
      --vg-surface: #ffffff;
      --vg-surface-muted: #fafaf9;
      --vg-surface-subtle: #f3f4f2;
      --vg-text: #202124;
      --vg-text-strong: #171819;
      --vg-text-secondary: #55585a;
      --vg-text-muted: #85878a;
      --vg-text-subtle: #888a8c;
      --vg-border: rgba(25,25,25,.07);
      --vg-border-strong: rgba(25,25,25,.12);
      --vg-divider: #eeeeeb;
      --vg-control-border: #e7e7e3;
      --vg-selected-bg: #292b2d;
      --vg-selected-text: #ffffff;
      --vg-accent: #282a2c;
      --vg-focus: #171819;
      --vg-viewer-focus: #202124;
      --vg-link: #3c5f86;
      --vg-launcher-bg: rgba(24,25,27,.94);
      --vg-launcher-border: rgba(255,255,255,.18);
      --vg-launcher-text: #ffffff;
      --vg-media-bg: #e8e8e5;
      --vg-media-inner: #ececea;
      --vg-placeholder-start: #d8d9d6;
      --vg-placeholder-end: #aeb1ae;
      --vg-gif-start: #e4e5e2;
      --vg-gif-end: #cfd1ce;
      --vg-tabbar-bg: rgba(250,250,248,.97);
      --vg-app-shadow: 0 2px 8px rgba(0,0,0,.025);
      --vg-viewer-bg: #f0f0ed;
      --vg-viewer-text: #202124;
      --vg-viewer-top-gradient: linear-gradient(to bottom, rgba(0,0,0,.40) 0%, rgba(0,0,0,.18) 52%, rgba(0,0,0,0) 100%);
      --vg-viewer-pill-bg: rgba(255,255,255,.78);
      --vg-viewer-pill-border: rgba(25,25,25,.15);
      --vg-viewer-pill-text: #202124;
      --vg-viewer-info-bg: rgba(255,255,255,.96);
      --vg-viewer-info-border: rgba(25,25,25,.12);
      --vg-viewer-info-text: #202124;
      --vg-viewer-info-muted: #686f75;
      --vg-viewer-info-divider: rgba(25,25,25,.10);
      --vg-toast-bg: rgba(255,255,255,.96);
      --vg-toast-border: rgba(25,25,25,.14);
      --vg-toast-text: #202124;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-tap-highlight-color: transparent;
    }
    :host([data-theme="dark"]) {
      color-scheme: dark;
      --vg-app-bg: #141719;
      --vg-surface: #1d2226;
      --vg-surface-muted: #252b30;
      --vg-surface-subtle: #293137;
      --vg-text: #eef1f3;
      --vg-text-strong: #f7f8f9;
      --vg-text-secondary: #c6cbd0;
      --vg-text-muted: #9da5ac;
      --vg-text-subtle: #aab1b7;
      --vg-border: rgba(255,255,255,.11);
      --vg-border-strong: rgba(255,255,255,.17);
      --vg-divider: rgba(255,255,255,.10);
      --vg-control-border: #414a51;
      --vg-selected-bg: #e2e8ec;
      --vg-selected-text: #20262b;
      --vg-accent: #dce3e8;
      --vg-focus: #e7edf1;
      --vg-viewer-focus: #ffffff;
      --vg-link: #9bc8f3;
      --vg-launcher-bg: rgba(37,42,46,.97);
      --vg-launcher-border: rgba(255,255,255,.2);
      --vg-launcher-text: #f5f7f8;
      --vg-media-bg: #262d32;
      --vg-media-inner: #20262b;
      --vg-placeholder-start: #3c464d;
      --vg-placeholder-end: #252d33;
      --vg-gif-start: #374149;
      --vg-gif-end: #283138;
      --vg-tabbar-bg: rgba(27,32,36,.98);
      --vg-app-shadow: 0 2px 12px rgba(0,0,0,.22);
      --vg-viewer-bg: #08090a;
      --vg-viewer-text: #ffffff;
      --vg-viewer-top-gradient: linear-gradient(to bottom, rgba(0,0,0,.40) 0%, rgba(0,0,0,.18) 52%, rgba(0,0,0,0) 100%);
      --vg-viewer-pill-bg: rgba(34,35,37,.46);
      --vg-viewer-pill-border: rgba(255,255,255,.19);
      --vg-viewer-pill-text: #ffffff;
      --vg-viewer-info-bg: rgba(27,29,31,.94);
      --vg-viewer-info-border: rgba(255,255,255,.16);
      --vg-viewer-info-text: #ffffff;
      --vg-viewer-info-muted: rgba(255,255,255,.58);
      --vg-viewer-info-divider: rgba(255,255,255,.09);
      --vg-toast-bg: rgba(31,32,34,.92);
      --vg-toast-border: rgba(255,255,255,.12);
      --vg-toast-text: #ffffff;
    }
    *, *::before, *::after { box-sizing: border-box; }
    button, input { font: inherit; }
    button { -webkit-appearance: none; appearance: none; }
    [hidden] { display: none !important; }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .app :is(button, input, a, [tabindex]):focus-visible {
      outline: 2px solid var(--vg-focus);
      outline-offset: 2px;
    }
    .launcher:focus-visible,
    .app-close:focus-visible {
      outline: 2px solid #ffffff;
      outline-offset: 2px;
      box-shadow: 0 0 0 4px rgba(8,9,10,.78);
    }
    .viewer :is(button, video, [tabindex]):focus-visible {
      outline: 2px solid var(--vg-viewer-focus);
      outline-offset: 2px;
      box-shadow: 0 0 0 4px rgba(8,9,10,.45);
    }

    .launcher {
      position: fixed;
      right: max(16px, env(safe-area-inset-right));
      bottom: max(18px, env(safe-area-inset-bottom));
      width: 50px;
      height: 50px;
      border: 1px solid var(--vg-launcher-border);
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: var(--vg-launcher-text);
      background: var(--vg-launcher-bg);
      box-shadow: 0 5px 22px rgba(0,0,0,.25);
      pointer-events: auto;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      --vg-safe-top: env(safe-area-inset-top, 0px);
      --vg-safe-right: env(safe-area-inset-right, 0px);
      --vg-safe-bottom: env(safe-area-inset-bottom, 0px);
      --vg-safe-left: env(safe-area-inset-left, 0px);
    }
    .launcher.is-dragging { cursor: grabbing; transition: none !important; }
    .safe-area-probe { position: fixed; z-index: -1; width: 0; height: 0; visibility: hidden; pointer-events: none; padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
    .launcher svg { width: 23px; height: 23px; pointer-events: none; }
    .app-close { position: absolute; z-index: 6; right: max(16px, env(safe-area-inset-right)); bottom: max(18px, env(safe-area-inset-bottom)); cursor: pointer; touch-action: manipulation; user-select: auto; -webkit-user-select: auto; }
    .app-close svg { width: 20px; height: 20px; }

    .app {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: var(--vg-text);
      background: var(--vg-app-bg);
      pointer-events: auto;
      overscroll-behavior: none;
    }
    .tabbar {
      flex: 0 0 auto;
      display: grid;
      grid-template-columns: 1fr 1fr;
      padding-top: env(safe-area-inset-top);
      min-height: calc(58px + env(safe-area-inset-top));
      background: var(--vg-tabbar-bg);
      border-bottom: 1px solid var(--vg-border);
      box-shadow: var(--vg-app-shadow);
    }
    .tab {
      position: relative;
      min-width: 0;
      display: grid;
      place-items: center;
      border: 0;
      padding: 10px 0 11px;
      background: transparent;
      color: var(--vg-text-muted);
      cursor: pointer;
      touch-action: manipulation;
    }
    .tab svg { width: 23px; height: 23px; }
    .tab[aria-selected="true"] { color: var(--vg-text-strong); }
    .tab[aria-selected="true"]::after {
      content: "";
      position: absolute;
      bottom: 0;
      left: 25%;
      width: 50%;
      height: 2px;
      border-radius: 2px 2px 0 0;
      background: var(--vg-selected-bg);
    }
    .panel {
      scrollbar-color: var(--vg-control-border) transparent;
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
    }
    .panel::-webkit-scrollbar { width: 7px; }
    .panel::-webkit-scrollbar-thumb { background: var(--vg-control-border); border-radius: 7px; }
    .gallery-panel { padding: 5px 4px max(82px, calc(env(safe-area-inset-bottom) + 70px)); }
    .gallery-grid {
      --gallery-base-column-count: 3;
      --gallery-column-count: 3;
      display: grid;
      grid-template-columns: repeat(var(--gallery-column-count), minmax(0, 1fr));
      align-items: start;
      column-gap: 4px;
    }
    .gallery-column {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 4px;
      min-width: 0;
    }
    .tile {
      position: relative;
      display: block;
      align-self: start;
      width: 100%;
      margin: 0;
      padding: 0;
      overflow: hidden;
      border: 0;
      border-radius: 2px;
      background: var(--vg-media-bg);
      cursor: pointer;
      line-height: 0;
    }
    .tile img, .tile canvas {
      display: block;
      width: 100%;
      height: auto;
      min-height: 48px;
      object-fit: contain;
      background: var(--vg-media-inner);
    }
    .tile.is-broken { min-height: 72px; }
    .video-placeholder {
      display: grid;
      place-items: center;
      width: 100%;
      min-height: 96px;
      aspect-ratio: 16 / 9;
      background: linear-gradient(145deg, var(--vg-placeholder-start), var(--vg-placeholder-end));
      color: var(--vg-text-secondary);
    }
    .video-placeholder svg { width: 34px; height: 34px; }
    .gif-placeholder {
      display: block;
      width: 100%;
      min-height: 64px;
      background: linear-gradient(145deg, var(--vg-gif-start), var(--vg-gif-end));
    }
    .tile-play {
      position: absolute;
      top: 7px;
      right: 7px;
      width: 25px;
      height: 25px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(255,255,255,.26);
      border-radius: 50%;
      background: rgba(0,0,0,.48);
      color: #fff;
      box-shadow: 0 1px 6px rgba(0,0,0,.18);
    }
    .tile-play svg { width: 13px; height: 13px; }
    .tile-duration {
      position: absolute;
      right: 6px;
      bottom: 6px;
      padding: 4px 6px;
      border: 1px solid rgba(255,255,255,.18);
      border-radius: 5px;
      background: rgba(0,0,0,.68);
      color: #fff;
      font-size: 10px;
      font-weight: 650;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .tile.is-broken::after {
      content: "Image unavailable";
      display: block;
      padding: 22px 5px;
      color: var(--vg-text-muted);
      font-size: 10px;
      line-height: 1.3;
      text-align: center;
    }
    .empty {
      min-height: 50vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 32px 24px;
      color: var(--vg-text-muted);
      text-align: center;
    }
    .empty svg { width: 32px; height: 32px; opacity: .55; }
    .empty strong { color: var(--vg-text-strong); font-size: 15px; font-weight: 600; }
    .empty span { max-width: 270px; font-size: 13px; line-height: 1.5; }

    .details-panel {
      padding: 22px 18px max(82px, calc(env(safe-area-inset-bottom) + 70px));
      background: var(--vg-app-bg);
    }
    .section { margin: 0 0 26px; }
    .section-title {
      margin: 0 0 11px;
      color: var(--vg-text-muted);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: .09em;
      text-transform: uppercase;
    }
    .detail-card {
      overflow: hidden;
      border: 1px solid var(--vg-border);
      border-radius: 13px;
      background: var(--vg-surface);
    }
    .detail-row { padding: 12px 14px; border-bottom: 1px solid var(--vg-divider); }
    .detail-row:last-child { border-bottom: 0; }
    .detail-label {
      display: block;
      margin-bottom: 5px;
      color: var(--vg-text-subtle);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: .07em;
      text-transform: uppercase;
    }
    .detail-value {
      display: block;
      overflow-wrap: anywhere;
      color: var(--vg-text);
      font-size: 13px;
      line-height: 1.45;
    }
    a.detail-value { color: var(--vg-link); text-decoration: none; }
    a.detail-value:hover { text-decoration: underline; }
    .stat-grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 7px; }
    .stat {
      min-width: 0;
      padding: 13px 8px;
      border: 1px solid var(--vg-border);
      border-radius: 12px;
      background: var(--vg-surface);
    }
    .stat strong { display: block; color: var(--vg-text-strong); font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; }
    .stat span { display: block; margin-top: 4px; color: var(--vg-text-muted); font-size: 10px; line-height: 1.3; }
    .composition-card { margin-top: 8px; padding: 12px; border: 1px solid var(--vg-border); border-radius: 12px; background: var(--vg-surface); }
    .composition-heading { margin: 0 0 9px; color: var(--vg-text-secondary); font-size: 10px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; }
    .composition-grid { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 6px; }
    .composition-item { min-width: 0; padding: 8px 5px; border-radius: 8px; background: var(--vg-surface-subtle); text-align: center; }
    .composition-item strong { display: block; color: var(--vg-text-strong); font-size: 16px; font-weight: 650; font-variant-numeric: tabular-nums; }
    .composition-item span { display: block; margin-top: 3px; color: var(--vg-text-muted); font-size: 9px; line-height: 1.25; overflow-wrap: anywhere; }
    .composition-note { margin: 8px 0 0; color: var(--vg-text-muted); font-size: 10px; line-height: 1.4; }
    .filter-card { padding: 14px; border: 1px solid var(--vg-border); border-radius: 13px; background: var(--vg-surface); }
    .filter-label { display: block; margin: 0 0 9px; color: var(--vg-text-muted); font-size: 11px; font-weight: 650; }
    .chips { display: grid; grid-template-columns: repeat(4,1fr); gap: 6px; }
    .media-type-chips { grid-template-columns: repeat(3,1fr); }
    .density-control { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 12px; }
    .density-control label, .appearance-control label { color: var(--vg-text-secondary); font-size: 12px; }
    .appearance-control { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 12px; }
    .density-control select, .appearance-control select { min-width: 132px; min-height: 36px; padding: 6px 28px 6px 9px; border: 1px solid var(--vg-control-border); border-radius: 9px; background: var(--vg-surface-muted); color: var(--vg-text); font-size: 12px; }
    .dimension-availability { margin: 13px 0 0; padding: 9px 10px; border-radius: 8px; background: var(--vg-surface-subtle); color: var(--vg-text-secondary); font-size: 11px; line-height: 1.45; }
    .chip {
      min-height: 36px;
      padding: 7px 4px;
      border: 1px solid var(--vg-control-border);
      border-radius: 9px;
      background: var(--vg-surface-muted);
      color: var(--vg-text-secondary);
      font-size: 11px;
      cursor: pointer;
    }
    .chip[aria-pressed="true"] { border-color: var(--vg-selected-bg); background: var(--vg-selected-bg); color: var(--vg-selected-text); }
    .range-block { margin-top: 17px; }
    .range-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 5px; color: var(--vg-text-secondary); font-size: 12px; }
    .range-heading output { color: var(--vg-text); font-weight: 650; font-variant-numeric: tabular-nums; }
    input[type="range"] { display: block; width: 100%; height: 26px; margin: 0; accent-color: var(--vg-accent); }
    .check-row { display: flex; align-items: center; gap: 10px; padding: 10px 0 0; color: var(--vg-text-secondary); font-size: 12px; cursor: pointer; }
    .check-row input { width: 17px; height: 17px; margin: 0; accent-color: var(--vg-text); cursor: pointer; }
    .filter-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 14px; }
    .filter-count { color: var(--vg-text-muted); font-size: 11px; }
    .help-text { margin: 8px 0 0 27px; color: var(--vg-text-muted); font-size: 11px; line-height: 1.45; }
    .text-button { border: 0; padding: 7px 0; background: transparent; color: var(--vg-text-secondary); font-size: 12px; font-weight: 650; cursor: pointer; }

    .viewer {
      position: fixed;
      inset: 0;
      overflow: hidden;
      background: var(--vg-viewer-bg);
      color: var(--vg-viewer-text);
      pointer-events: auto;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .viewer-stage {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      touch-action: none;
    }
    .viewer-stage.is-zoomed { cursor: grab; }
    .viewer-stage.is-panning { cursor: grabbing; }
    /* Let the native video player receive touch actions while it owns interaction. */
    .viewer.is-native-player-owner,
    .viewer.is-native-player-owner .viewer-stage,
    .viewer.is-native-player-owner .viewer-video { touch-action: auto; }
    .viewer.is-native-player-owner .viewer-nav { pointer-events: none; }
    .viewer-image {
      display: block;
      max-width: 100%;
      max-height: 100%;
      width: auto;
      height: auto;
      object-fit: contain;
      transform-origin: center center;
      will-change: transform;
      pointer-events: none;
      -webkit-user-drag: none;
    }
    .viewer-image.is-loading { opacity: .001; }
    .viewer-video {
      display: block;
      max-width: 100%;
      max-height: 100%;
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: #000;
      touch-action: manipulation;
    }
    .viewer-video[hidden] { display: none !important; }
    .viewer-top {
      position: absolute;
      z-index: 3;
      top: 0;
      left: 0;
      right: 0;
      display: grid;
      grid-template-columns: auto 1fr auto;
      column-gap: 7px;
      align-items: start;
      padding: calc(env(safe-area-inset-top) + 13px) 15px 42px;
      background: var(--vg-viewer-top-gradient);
      opacity: 1;
      transition: opacity .18s ease;
      pointer-events: none;
    }
    .viewer-top.is-hidden { opacity: 0; visibility: hidden; pointer-events: none; }
    .glass-pill {
      width: 43px;
      height: 43px;
      display: grid;
      place-items: center;
      border: 1px solid var(--vg-viewer-pill-border);
      border-radius: 999px;
      background: var(--vg-viewer-pill-bg);
      color: var(--vg-viewer-pill-text);
      box-shadow: 0 2px 14px rgba(0,0,0,.16);
      -webkit-backdrop-filter: blur(18px) saturate(145%);
      backdrop-filter: blur(18px) saturate(145%);
      cursor: pointer;
      pointer-events: auto;
      touch-action: manipulation;
      transition: background .15s ease, border-color .15s ease, opacity .18s ease;
    }
    .glass-pill svg { width: 20px; height: 20px; }
    .glass-pill:disabled {
      opacity: .32;
      cursor: default;
      pointer-events: none;
    }
    .viewer-back { justify-self: start; }
    .viewer-counter {
      min-width: 76px;
      height: 39px;
      padding: 0 15px;
      display: grid;
      place-items: center;
      border: 1px solid var(--vg-viewer-pill-border);
      border-radius: 999px;
      background: var(--vg-viewer-pill-bg);
      color: var(--vg-viewer-pill-text);
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      letter-spacing: .035em;
      box-shadow: 0 2px 14px rgba(0,0,0,.14);
      -webkit-backdrop-filter: blur(18px) saturate(145%);
      backdrop-filter: blur(18px) saturate(145%);
    }
    .viewer-tools { display: flex; align-items: center; justify-self: end; gap: 7px; pointer-events: auto; }
    .viewer-tools .glass-pill { width: 40px; height: 40px; }
    .viewer-native-size { width: 43px !important; font-size: 11px; font-weight: 700; letter-spacing: -.03em; }
    .viewer-download { justify-self: end; }
    .viewer-info-panel {
      position: absolute; z-index: 4; top: calc(env(safe-area-inset-top) + 68px); right: max(14px, env(safe-area-inset-right));
      width: min(320px, calc(100vw - 28px)); max-height: min(58vh, 460px); overflow: auto;
      padding: 14px; border: 1px solid var(--vg-viewer-info-border); border-radius: 14px;
      background: var(--vg-viewer-info-bg); color: var(--vg-viewer-info-text); box-shadow: 0 8px 32px rgba(0,0,0,.35);
      -webkit-backdrop-filter: blur(20px) saturate(135%); backdrop-filter: blur(20px) saturate(135%);
      user-select: text; -webkit-user-select: text;
    }
    .viewer-info-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
    .viewer-info-head strong { font-size: 12px; font-weight: 650; }
    .viewer-info-close { width: 30px; height: 30px; border: 0; border-radius: 50%; background: var(--vg-surface-subtle); color: var(--vg-viewer-info-text); font-size: 19px; line-height: 1; cursor: pointer; }
    .viewer-info-row { display: grid; grid-template-columns: 84px minmax(0,1fr); gap: 10px; padding: 8px 0; border-top: 1px solid var(--vg-viewer-info-divider); }
    .viewer-info-label { color: var(--vg-viewer-info-muted); font-size: 10px; }
    .viewer-info-value { min-width: 0; overflow-wrap: anywhere; color: var(--vg-viewer-info-text); font-size: 11px; line-height: 1.4; }
    .viewer-info-empty { color: var(--vg-viewer-info-muted); font-size: 11px; line-height: 1.45; }
    .viewer-nav {
      position: absolute;
      z-index: 3;
      top: 50%;
      transform: translateY(-50%);
      display: none;
    }
    .viewer-nav.is-hidden { opacity: 0; visibility: hidden; pointer-events: none; }
    .viewer-prev { left: max(18px, env(safe-area-inset-left)); }
    .viewer-next { right: max(18px, env(safe-area-inset-right)); }
    @media (hover: hover) and (pointer: fine), (min-width: 680px) {
      .viewer-nav { display: grid; }
    }
    @media (hover: hover) {
      .launcher:hover, .app-close:hover { filter: brightness(.92); }
      .tab:hover { color: var(--vg-text-strong); }
      .tile:hover { opacity: .94; }
      .chip:not([aria-pressed="true"]):hover { border-color: var(--vg-border-strong); color: var(--vg-text-strong); }
      .text-button:hover { color: var(--vg-text-strong); }
      .glass-pill:not(:disabled):hover {
        background: var(--vg-viewer-pill-bg);
        border-color: var(--vg-viewer-pill-border);
      }
    }
    .toast {
      position: fixed;
      z-index: 5;
      left: 50%;
      bottom: max(24px, env(safe-area-inset-bottom));
      max-width: calc(100vw - 40px);
      transform: translateX(-50%);
      padding: 10px 14px;
      border: 1px solid var(--vg-toast-border);
      border-radius: 999px;
      background: var(--vg-toast-bg);
      color: var(--vg-toast-text);
      font-size: 12px;
      line-height: 1.35;
      text-align: center;
      box-shadow: 0 5px 24px rgba(0,0,0,.22);
      pointer-events: none;
    }
    @media (max-width: 380px) {
      .viewer-top { grid-template-columns: auto minmax(0,1fr) auto; column-gap: 7px; padding-left: 10px; padding-right: 10px; }
      .viewer-counter { min-width: 56px; padding-left: 8px; padding-right: 8px; font-size: 10px; }
      .viewer-tools { gap: 3px; }
      .viewer-tools .glass-pill { width: 34px; height: 34px; }
      .viewer-tools .viewer-native-size { width: 36px !important; }
    }
    @media (min-width: 680px) {
      .gallery-panel { padding-left: 10px; padding-right: 10px; }
      .gallery-grid { --gallery-base-column-count: 4; --gallery-column-count: 4; column-gap: 7px; }
      .gallery-column { gap: 7px; }
      .details-panel { padding-left: max(24px, calc((100vw - 700px)/2)); padding-right: max(24px, calc((100vw - 700px)/2)); }
      .viewer-top { padding-left: 22px; padding-right: 22px; }
      .viewer-image { max-width: min(100%, 1400px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .viewer-top, .glass-pill { transition: none; }
    }
  </style>

  <div class="safe-area-probe" id="safeAreaProbe" aria-hidden="true"></div>
  <button class="launcher" id="launcher" type="button" aria-label="Open Gallery Mode" title="Open Gallery Mode" hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/></svg>
  </button>

  <section class="app" id="app" role="dialog" aria-modal="true" aria-label="Gallery Mode" tabindex="-1" hidden>
    <nav class="tabbar" role="tablist" aria-label="Gallery Mode views">
      <button class="tab" id="gridTab" type="button" role="tab" aria-controls="galleryPanel" aria-label="Gallery" aria-selected="true" title="Gallery">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
      </button>
      <button class="tab" id="detailsTab" type="button" role="tab" aria-controls="detailsPanel" aria-label="Details and filters" aria-selected="false" title="Details">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>
      </button>
    </nav>

    <section class="panel gallery-panel" id="galleryPanel" role="tabpanel" aria-labelledby="gridTab" aria-label="Media gallery">
      <div class="gallery-grid" id="galleryGrid"></div>
      <div class="empty" id="galleryEmpty" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
        <strong id="emptyTitle">No media to show</strong>
        <span id="emptyMessage">There are no media items matching the current filters. Check the Details tab.</span>
      </div>
    </section>

    <section class="panel details-panel" id="detailsPanel" role="tabpanel" aria-labelledby="detailsTab" aria-label="Page details and filters" hidden>
      <div class="section">
        <h2 class="section-title">Webpage</h2>
        <div class="detail-card" id="metadataCard"></div>
      </div>
      <div class="section">
        <h2 class="section-title">Media collection</h2>
        <div class="stat-grid">
          <div class="stat"><strong id="statDiscovered">0</strong><span>Total items</span></div>
          <div class="stat"><strong id="statImages">0</strong><span>Images</span></div>
          <div class="stat"><strong id="statVideos">0</strong><span>Videos</span></div>
        </div>
        <div class="composition-card" id="compositionSummary" role="group" aria-labelledby="compositionHeading">
          <div class="composition-heading" id="compositionHeading">Image orientation</div>
          <div class="composition-grid">
            <div class="composition-item"><strong id="statPortrait">0</strong><span>Portrait</span></div>
            <div class="composition-item"><strong id="statLandscape">0</strong><span>Landscape</span></div>
            <div class="composition-item"><strong id="statSquare">0</strong><span>Square</span></div>
            <div class="composition-item"><strong id="statUnknownOrientation">0</strong><span>Unknown</span></div>
          </div>
          <p class="composition-note">Counts use the current collection (after duplicate exclusion, when enabled) and ignore other filters. Unknown means image dimensions are unavailable, not a separate image orientation.</p>
        </div>
      </div>
      <div class="section">
        <h2 class="section-title">Playback</h2>
        <div class="filter-card">
          <label class="check-row"><input id="playGifsInGrid" type="checkbox"><span>Play GIFs in grid</span></label>
          <p class="help-text">GIF and animated WebP previews stay still until enabled. In Lightroom, animation follows your browser’s settings.</p>
        </div>
      </div>
      <div class="section">
        <h2 class="section-title">Grid</h2>
        <div class="filter-card density-control">
          <label for="masonryDensity">Masonry density</label>
          <select id="masonryDensity" aria-label="Masonry density">
            <option value="large">Larger tiles</option>
            <option value="default">Default</option>
            <option value="dense">Denser grid</option>
          </select>
        </div>
      </div>
      <div class="section">
        <h2 class="section-title">Appearance</h2>
        <div class="filter-card appearance-control">
          <label for="themeMode">Theme</label>
          <select id="themeMode" aria-label="Appearance theme">
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
        <p class="help-text">Remembered separately for each site origin.</p>
      </div>
      <div class="section">
        <h2 class="section-title">Filters</h2>
        <div class="filter-card">
          <span class="filter-label">Media type</span>
          <div class="chips media-type-chips" id="mediaTypeChips">
            <button class="chip" type="button" data-media-type="all" aria-pressed="true">All</button>
            <button class="chip" type="button" data-media-type="image" aria-pressed="false">Images</button>
            <button class="chip" type="button" data-media-type="video" aria-pressed="false">Videos</button>
          </div>
          <span class="filter-label" style="margin-top:16px">Orientation</span>
          <div class="chips" id="orientationChips">
            <button class="chip" type="button" data-orientation="all" aria-pressed="true">All</button>
            <button class="chip" type="button" data-orientation="landscape" aria-pressed="false">Landscape</button>
            <button class="chip" type="button" data-orientation="portrait" aria-pressed="false">Portrait</button>
            <button class="chip" type="button" data-orientation="square" aria-pressed="false">Square</button>
          </div>
          <div class="range-block">
            <label class="range-heading" for="minWidth"><span>Minimum width</span><output id="minWidthOutput">Any</output></label>
            <input id="minWidth" type="range" min="0" max="3000" step="100" value="0">
          </div>
          <div class="range-block">
            <label class="range-heading" for="minHeight"><span>Minimum height</span><output id="minHeightOutput">Any</output></label>
            <input id="minHeight" type="range" min="0" max="3000" step="100" value="0">
          </div>
          <p class="dimension-availability" id="dimensionAvailabilityNote" role="status" hidden></p>
          <label class="check-row"><input id="hideSmall" type="checkbox" checked><span>Hide tiny media (under 96 × 96 px)</span></label>
          <label class="check-row"><input id="excludeDuplicates" type="checkbox" checked><span>Exclude duplicate media URLs</span></label>
          <div class="filter-foot">
            <span class="filter-count" id="filterCount">Showing all media</span>
            <button class="text-button" id="resetFilters" type="button">Reset filters</button>
          </div>
        </div>
      </div>
    </section>
    <button class="launcher app-close" id="appClose" type="button" aria-label="Close Gallery Mode" title="Close Gallery Mode">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>
  </section>

  <section class="viewer" id="viewer" role="dialog" aria-modal="true" aria-label="Media viewer" aria-hidden="true" tabindex="-1" hidden>
    <div class="viewer-stage" id="viewerStage" role="region" aria-label="Media stage" tabindex="0">
      <img class="viewer-image" id="viewerImage" alt="" draggable="false">
      <video class="viewer-video" id="viewerVideo" controls playsinline preload="metadata" tabindex="0" hidden></video>
    </div>
    <div class="sr-only" id="viewerStatus" role="status" aria-live="polite" aria-atomic="true"></div>
    <div class="viewer-top" id="viewerTop">
      <button class="glass-pill viewer-back" id="viewerBack" type="button" aria-label="Back to gallery" aria-keyshortcuts="Escape" title="Back to gallery (Esc)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
      </button>
      <div class="viewer-counter" id="viewerCounter" aria-hidden="true">01 / 01</div>
      <div class="viewer-tools" id="viewerTools">
        <button class="glass-pill" id="viewerLocate" type="button" aria-label="Find on page" title="Find on page" disabled>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="6.4"/><path d="M12 2.5v6.2M21.5 12h-6.2M12 21.5v-6.2M2.5 12h6.2"/></svg>
        </button>
        <button class="glass-pill" id="viewerInfoToggle" type="button" aria-label="Show media information" aria-controls="viewerInfoPanel" aria-expanded="false" title="Media information">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>
        </button>
        <button class="glass-pill viewer-native-size" id="viewerNativeSize" type="button" aria-label="View at native size" aria-pressed="false" title="View at native size (1:1)" hidden>1:1</button>
        <button class="glass-pill viewer-download" id="viewerDownload" type="button" aria-label="Download image" aria-keyshortcuts="d" title="Download image (D)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
        </button>
      </div>
    </div>
    <aside class="viewer-info-panel" id="viewerInfoPanel" role="region" aria-label="Media information" hidden>
      <div class="viewer-info-head"><strong>Media information</strong><button class="viewer-info-close" id="viewerInfoClose" type="button" aria-label="Close media information">×</button></div>
      <div id="viewerInfoContent"></div>
    </aside>
    <button class="glass-pill viewer-nav viewer-prev" id="viewerPrev" type="button" aria-label="Previous media" aria-keyshortcuts="ArrowLeft PageUp" title="Previous media (Left arrow)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
    </button>
    <button class="glass-pill viewer-nav viewer-next" id="viewerNext" type="button" aria-label="Next media" aria-keyshortcuts="ArrowRight PageDown" title="Next media (Right arrow)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
    </button>
  </section>
  <div class="toast" id="toast" role="status" aria-live="polite" hidden></div>
`;
