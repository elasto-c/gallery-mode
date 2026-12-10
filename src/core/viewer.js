function calculateNativeSizeScale(naturalWidth, naturalHeight, displayedWidth, displayedHeight) {
    const dimensions = intrinsicDimensionPair(naturalWidth, naturalHeight);
    const width = Number(displayedWidth);
    const height = Number(displayedHeight);
    if (!hasValidDimensions(dimensions) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return null;
    }
    const scale = Math.max(dimensions.width / width, dimensions.height / height);
    if (!Number.isFinite(scale) || scale < 1) return null;
    return Number(scale.toFixed(3));
}

function safeFilename(url, index, mediaType = 'image', isGif = false) {
    let name = '';
    try {
        const parsed = new URL(url);
        name = decodeURIComponent(parsed.pathname.split('/').pop() || '');
    } catch (_) { /* Use fallback below. */ }
    name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
    const isWebp = isWebpURL(url);
    const defaultExt = isWebp ? 'webp' : (isGif ? 'gif' : (mediaType === 'video' ? 'mp4' : 'jpg'));
    if (!name || name.length > 120 || !/\.[a-z0-9]{2,8}$/i.test(name)) {
        name = `${mediaType}-${String(index + 1).padStart(3, '0')}.${defaultExt}`;
    }
    if (isWebp && !/\.webp$/i.test(name)) {
        name = name.replace(/\.[a-z0-9]{2,8}$/i, '') + '.webp';
    } else if (isGif && !isWebp && !/\.gif$/i.test(name)) {
        name = name.replace(/\.[a-z0-9]{2,8}$/i, '') + '.gif';
    }
    return `${String(index + 1).padStart(3, '0')}-${name}`;
}

function fallbackDownloadOrOpen(url, filename) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener noreferrer';
    if (/^https?:\/\//i.test(url)) link.target = '_blank';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
}
