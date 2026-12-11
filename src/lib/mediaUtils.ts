import { useEffect, useState, type CSSProperties } from 'react';
import { get, set } from 'idb-keyval';
import type {
  EffectItem,
  EmbedPlatform,
  MediaCrop,
  MediaTrim,
  UploadMediaType,
} from '../types';

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export const CARD_ASPECT_RATIO = 4 / 5; // 0.8

export const DEFAULT_CROP: MediaCrop = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
};

export interface StoredMediaRecord {
  blob: Blob;
  fileName: string;
  mimeType: string;
}

export async function saveMediaToIdb(key: string, file: File): Promise<void> {
  const record: StoredMediaRecord = {
    blob: file,
    fileName: file.name,
    mimeType: file.type,
  };
  await set(key, record);
}

export async function getMediaRecordFromIdb(
  key: string
): Promise<StoredMediaRecord | null> {
  const value = await get<StoredMediaRecord | Blob>(key);
  if (!value) return null;
  if (value instanceof Blob) {
    return {
      blob: value,
      fileName: key,
      mimeType: value.type,
    };
  }
  return value;
}

export function isIdbKey(value?: string): boolean {
  return Boolean(value && value.startsWith('idb:'));
}

/**
 * Resolves either a static path ("/media/..."), external URL, data URL,
 * or IndexedDB key ("idb:...") into a displayable URL, revoking created
 * object URLs on cleanup.
 */
export function useResolvedMediaUrl(
  source?: string,
  enabled = true
): string | null {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!source || isIdbKey(source)) return null;
    return source;
  });

  useEffect(() => {
    if (!enabled || !source) {
      setResolvedUrl(null);
      return;
    }

    if (!isIdbKey(source)) {
      setResolvedUrl(source);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    getMediaRecordFromIdb(source)
      .then((record) => {
        if (cancelled || !record) return;
        createdObjectUrl = URL.createObjectURL(record.blob);
        setResolvedUrl(createdObjectUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedUrl(null);
      });

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [source, enabled]);

  return resolvedUrl;
}

export function classifyUploadedFile(file: File): UploadMediaType | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = file.type.toLowerCase();

  if (ext === 'gif' || mime === 'image/gif') {
    return 'gif';
  }
  if (
    ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ||
    ['image/png', 'image/jpeg', 'image/webp'].includes(mime)
  ) {
    return 'image';
  }
  if (
    ['mp4', 'webm', 'mov'].includes(ext) ||
    ['video/mp4', 'video/webm', 'video/quicktime'].includes(mime)
  ) {
    return 'video';
  }
  return null;
}

export function isAcceptedCoverFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = file.type.toLowerCase();
  return (
    ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) ||
    ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)
  );
}

/**
 * Computes cover dimensions (%) inside a container of containerRatio
 * so the media fills 100% of both axes at zoom=1 with no black bars.
 */
export function getCoverBoxPercent(
  mediaRatio = CARD_ASPECT_RATIO,
  containerRatio = CARD_ASPECT_RATIO
): { widthPct: number; heightPct: number } {
  const safeMedia =
    Number.isFinite(mediaRatio) && mediaRatio > 0.1 ? mediaRatio : containerRatio;

  if (safeMedia >= containerRatio) {
    return {
      widthPct: (safeMedia / containerRatio) * 100,
      heightPct: 100,
    };
  }
  return {
    widthPct: 100,
    heightPct: (containerRatio / safeMedia) * 100,
  };
}

/**
 * Clamps pan offsets (%) so the scaled media always covers the container edges.
 */
export function clampCrop(
  crop: MediaCrop,
  mediaRatio = CARD_ASPECT_RATIO,
  containerRatio = CARD_ASPECT_RATIO
): MediaCrop {
  const zoom = Math.min(3, Math.max(1, Number.isFinite(crop.zoom) ? crop.zoom : 1));
  const { widthPct, heightPct } = getCoverBoxPercent(mediaRatio, containerRatio);
  const maxX = Math.max(0, (widthPct * zoom - 100) / 2);
  const maxY = Math.max(0, (heightPct * zoom - 100) / 2);

  return {
    zoom,
    offsetX: Math.min(maxX, Math.max(-maxX, crop.offsetX || 0)),
    offsetY: Math.min(maxY, Math.max(-maxY, crop.offsetY || 0)),
  };
}

export function getCropStyles(
  crop?: MediaCrop,
  mediaRatio = CARD_ASPECT_RATIO,
  containerRatio = CARD_ASPECT_RATIO
): { wrapperStyle: CSSProperties; mediaStyle: CSSProperties } {
  const safeCrop = clampCrop(crop ?? DEFAULT_CROP, mediaRatio, containerRatio);
  const { widthPct, heightPct } = getCoverBoxPercent(mediaRatio, containerRatio);

  return {
    wrapperStyle: {
      transform: `translate(${safeCrop.offsetX}%, ${safeCrop.offsetY}%) scale(${safeCrop.zoom})`,
      transformOrigin: '50% 50%',
    },
    mediaStyle: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: `${widthPct}%`,
      height: `${heightPct}%`,
      maxWidth: 'none',
      maxHeight: 'none',
      transform: 'translate(-50%, -50%)',
    },
  };
}

export interface CapturedVideoFrame {
  dataUrl: string;
  duration: number;
  aspectRatio: number;
}

/**
 * Captures a JPEG base64 frame from a video File or URL at `timeSeconds`.
 * Falls back cleanly if remote CORS blocks canvas pixel extraction.
 */
export function captureVideoFrameAt(
  source: File | string,
  timeSeconds = 0.5
): Promise<CapturedVideoFrame> {
  return new Promise((resolve, reject) => {
    const isFile = typeof source !== 'string';
    const objectUrl = isFile ? URL.createObjectURL(source) : null;
    const video = document.createElement('video');
    if (!isFile) {
      video.crossOrigin = 'anonymous';
    }
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl ?? (source as string);

    let settled = false;
    const cleanup = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    const fail = (reason = 'Could not capture video frame') => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(reason));
    };

    video.addEventListener('error', () => fail('Video failed to load'));

    video.addEventListener('loadeddata', () => {
      const duration =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : 1;
      const clampedTime = Math.min(
        Math.max(0, timeSeconds),
        Math.max(0, duration - 0.05)
      );
      try {
        video.currentTime =
          duration < 0.5 && timeSeconds === 0.5
            ? Math.min(0.25, duration * 0.5)
            : clampedTime;
      } catch {
        fail();
      }
    });

    video.addEventListener('seeked', () => {
      if (settled) return;
      try {
        const width = video.videoWidth || 480;
        const height = video.videoHeight || 600;
        const aspectRatio = width / height;
        const maxDim = 720;
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          fail();
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        settled = true;
        cleanup();
        resolve({
          dataUrl,
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          aspectRatio,
        });
      } catch {
        fail('CORS blocked canvas capture');
      }
    });
  });
}

/**
 * Renders the first frame of a GIF File or URL onto a canvas as a static base64 thumbnail.
 */
export function captureGifFirstFrame(
  source: File | string
): Promise<{ dataUrl: string; aspectRatio: number }> {
  return new Promise((resolve, reject) => {
    const isFile = typeof source !== 'string';
    const objectUrl = isFile ? URL.createObjectURL(source) : null;
    const img = new Image();
    if (!isFile) {
      img.crossOrigin = 'anonymous';
    }
    img.src = objectUrl ?? (source as string);

    const cleanup = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };

    img.onload = () => {
      try {
        const width = img.naturalWidth || 480;
        const height = img.naturalHeight || 600;
        const aspectRatio = width / height;
        const maxDim = 720;
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        cleanup();
        resolve({ dataUrl, aspectRatio });
      } catch {
        cleanup();
        reject(new Error('CORS blocked GIF frame capture'));
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('Could not load GIF'));
    };
  });
}

export type ParsedMediaLink =
  | {
      kind: 'embed';
      platform: EmbedPlatform;
      label: string;
      url: string;
      embedUrl: string;
      poster: string;
      fallbackPoster?: string;
      aspectRatio: number;
      supportsOEmbed: boolean;
    }
  | {
      kind: 'direct';
      mediaType: 'gif' | 'video';
      label: string;
      url: string;
    };

export function parseMediaLink(rawUrl: string): ParsedMediaLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const pathname = parsed.pathname;

  // Direct media (.gif, .mp4, .webm)
  const lowerPath = pathname.toLowerCase();
  if (lowerPath.endsWith('.gif')) {
    return {
      kind: 'direct',
      mediaType: 'gif',
      label: 'Direct GIF',
      url: parsed.toString(),
    };
  }
  if (lowerPath.endsWith('.mp4') || lowerPath.endsWith('.webm')) {
    return {
      kind: 'direct',
      mediaType: 'video',
      label: 'Direct Video',
      url: parsed.toString(),
    };
  }

  // YouTube (youtube.com/watch, youtu.be, youtube.com/shorts)
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be'
  ) {
    let videoId: string | null = null;
    let isShort = false;
    if (host === 'youtu.be') {
      videoId = pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (pathname.startsWith('/watch')) {
      videoId = parsed.searchParams.get('v');
    } else if (pathname.startsWith('/shorts/')) {
      videoId = pathname.split('/')[2] ?? null;
      isShort = true;
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        kind: 'embed',
        platform: 'youtube',
        label: isShort ? 'YouTube Shorts' : 'YouTube',
        url: parsed.toString(),
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
        poster: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
        fallbackPoster: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        aspectRatio: isShort ? 9 / 16 : 16 / 9,
        supportsOEmbed: false,
      };
    }
    return null;
  }

  // TikTok (tiktok.com/@user/video/ID)
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const match = pathname.match(/^\/@[^/]+\/video\/(\d+)/);
    if (match?.[1]) {
      const id = match[1];
      return {
        kind: 'embed',
        platform: 'tiktok',
        label: 'TikTok',
        url: parsed.toString(),
        embedUrl: `https://www.tiktok.com/player/v1/${id}?loop=1&controls=1`,
        poster: '',
        aspectRatio: 9 / 16,
        supportsOEmbed: true,
      };
    }
    return null;
  }

  // Instagram (instagram.com/p/CODE or instagram.com/reel/CODE)
  if (host === 'instagram.com' || host === 'm.instagram.com') {
    const match = pathname.match(/^\/(p|reel)\/([a-zA-Z0-9_-]+)/);
    if (match?.[1] && match?.[2]) {
      const kind = match[1];
      const code = match[2];
      return {
        kind: 'embed',
        platform: 'instagram',
        label: kind === 'reel' ? 'Instagram Reel' : 'Instagram',
        url: parsed.toString(),
        embedUrl: `https://www.instagram.com/${kind}/${code}/embed`,
        poster: '',
        aspectRatio: kind === 'reel' ? 9 / 16 : 4 / 5,
        supportsOEmbed: true,
      };
    }
    return null;
  }

  return null;
}

export async function fetchOEmbedThumbnail(
  platform: EmbedPlatform,
  url: string
): Promise<string | null> {
  if (platform === 'youtube') return null;

  const endpoint =
    platform === 'tiktok'
      ? `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`
      : `https://api.instagram.com/oembed/?url=${encodeURIComponent(url)}`;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(endpoint, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { thumbnail_url?: string };
    return typeof data.thumbnail_url === 'string' && data.thumbnail_url
      ? data.thumbnail_url
      : null;
  } catch {
    return null;
  }
}

export function buildEmbedUrl(
  platform: EmbedPlatform,
  baseUrl: string,
  trim?: MediaTrim,
  autoplay = false
): string {
  if (platform !== 'youtube') return baseUrl;

  try {
    const url = new URL(baseUrl);
    if (trim?.start !== undefined && trim.start > 0) {
      url.searchParams.set('start', String(Math.floor(trim.start)));
    }
    if (trim?.end !== undefined && trim.end > 0) {
      url.searchParams.set('end', String(Math.floor(trim.end)));
    }
    if (autoplay) {
      url.searchParams.set('autoplay', '1');
      url.searchParams.set('mute', '1');
      const vid = url.pathname.split('/').pop();
      if (vid) {
        url.searchParams.set('loop', '1');
        url.searchParams.set('playlist', vid);
      }
    }
    return url.toString();
  } catch {
    return baseUrl;
  }
}

export function getPlatformLabel(platform: EmbedPlatform): string {
  if (platform === 'youtube') return 'YouTube';
  if (platform === 'tiktok') return 'TikTok';
  return 'Instagram';
}

export function toTitleCase(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function toLiveTitleCase(input: string): string {
  return input.replace(/(^|\s+)(\S)/g, (_, space: string, ch: string) => {
    return space + ch.toUpperCase();
  });
}

export function formatItemsForJsonExport(items: EffectItem[]): string {
  const sanitized = items.map((item) => {
    if (item.media.kind === 'upload') {
      const isDirectExternal = /^https?:\/\//i.test(item.media.key);
      const fileName = isDirectExternal
        ? item.media.key
        : item.media.fileName ||
          item.media.key.split('/').pop() ||
          item.media.key;
      return {
        id: item.id,
        section: item.section,
        title: item.title,
        effects: item.effects,
        description: item.description,
        media: {
          kind: 'upload',
          type: item.media.type,
          key: fileName,
          poster:
            isIdbKey(item.media.poster) ||
            item.media.poster.startsWith('data:')
              ? fileName
              : item.media.poster,
          ...(item.media.crop ? { crop: item.media.crop } : {}),
          ...(item.media.trim ? { trim: item.media.trim } : {}),
        },
      };
    }

    const posterValue =
      isIdbKey(item.media.poster) || item.media.poster.startsWith('data:')
        ? item.media.coverFileName || item.media.poster.replace(/^idb:/, '')
        : item.media.poster;

    return {
      id: item.id,
      section: item.section,
      title: item.title,
      effects: item.effects,
      description: item.description,
      media: {
        kind: 'embed',
        platform: item.media.platform,
        url: item.media.url,
        embedUrl: item.media.embedUrl,
        poster: posterValue,
        ...(item.media.crop ? { crop: item.media.crop } : {}),
        ...(item.media.trim ? { trim: item.media.trim } : {}),
      },
    };
  });

  return JSON.stringify(sanitized, null, 2);
}
