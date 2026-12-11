import { useEffect, useState } from 'react';
import type { EffectItem, EmbedPlatform, UploadMediaType } from '../types';
import {
  getMediaBlobFromDb,
  saveMediaBlobToDb,
  type StoredMediaRecord,
} from './db';

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export type { StoredMediaRecord };

export async function saveMediaToIdb(key: string, file: File): Promise<void> {
  await saveMediaBlobToDb(key, file, file.name, file.type);
}

export async function getMediaRecordFromIdb(
  key: string
): Promise<StoredMediaRecord | null> {
  return getMediaBlobFromDb(key);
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

export interface CapturedVideoFrame {
  dataUrl: string;
  duration: number;
}

/**
 * Probes a video File or URL for its total duration.
 */
export function probeVideoDuration(source: File | string): Promise<number> {
  return new Promise((resolve) => {
    const isFile = typeof source !== 'string';
    const objectUrl = isFile ? URL.createObjectURL(source) : null;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl ?? (source as string);

    const finish = (dur: number) => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };

    video.onloadedmetadata = () => finish(video.duration);
    video.onerror = () => finish(0);
  });
}

/**
 * Captures a JPEG base64 frame from a video File or URL at `timeSeconds`.
 * If `timeSeconds` is undefined, defaults to the midpoint of the video.
 */
export function captureVideoFrameAt(
  source: File | string,
  timeSeconds?: number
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
          : 0;
      const target =
        timeSeconds !== undefined ? timeSeconds : duration > 0 ? duration / 2 : 0.5;
      const clampedTime =
        duration > 0
          ? Math.min(Math.max(0, target), Math.max(0, duration - 0.05))
          : Math.max(0, target);
      try {
        video.currentTime = clampedTime;
      } catch {
        fail();
      }
    });

    video.addEventListener('seeked', () => {
      if (settled) return;
      try {
        const width = video.videoWidth || 480;
        const height = video.videoHeight || 600;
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
): Promise<{ dataUrl: string }> {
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
        resolve({ dataUrl });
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

  // YouTube (youtube.com/watch, youtu.be, youtube.com/shorts, youtube.com/embed)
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
    } else if (pathname.startsWith('/embed/')) {
      videoId = pathname.split('/')[2] ?? null;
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
      };
    }
    return null;
  }

  // TikTok (tiktok.com/@user/video/ID or short links vm.tiktok.com / tiktok.com/t/...)
  if (
    host === 'tiktok.com' ||
    host === 'm.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com'
  ) {
    const match = pathname.match(/\/video\/(\d+)/);
    if (match?.[1]) {
      const id = match[1];
      return {
        kind: 'embed',
        platform: 'tiktok',
        label: 'TikTok',
        url: parsed.toString(),
        embedUrl: `https://www.tiktok.com/player/v1/${id}?loop=1&controls=1`,
        poster: '',
      };
    }
    if (
      pathname.startsWith('/t/') ||
      host === 'vm.tiktok.com' ||
      host === 'vt.tiktok.com'
    ) {
      return {
        kind: 'embed',
        platform: 'tiktok',
        label: 'TikTok',
        url: parsed.toString(),
        embedUrl: '',
        poster: '',
      };
    }
    return null;
  }

  // Instagram (instagram.com/p/CODE, /reel/CODE, /reels/CODE)
  if (host === 'instagram.com' || host === 'm.instagram.com') {
    const match = pathname.match(/^\/(p|reel|reels)\/([a-zA-Z0-9_-]+)/);
    if (match?.[1] && match?.[2]) {
      const rawKind = match[1];
      const kind = rawKind === 'reels' ? 'reel' : rawKind;
      const code = match[2];
      return {
        kind: 'embed',
        platform: 'instagram',
        label: kind === 'reel' ? 'Instagram Reel' : 'Instagram',
        url: parsed.toString(),
        embedUrl: `https://www.instagram.com/${kind}/${code}/embed`,
        poster: '',
      };
    }
    return null;
  }

  return null;
}

export interface SocialMediaExtract {
  thumbnailUrl: string | null;
  directVideoUrl: string | null;
}

function normalizeTikwmUrl(candidate?: unknown): string | null {
  if (typeof candidate !== 'string' || !candidate.trim()) return null;
  if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
    return candidate;
  }
  if (candidate.startsWith('/')) {
    return `https://www.tikwm.com${candidate}`;
  }
  return null;
}

/**
 * Resolves clean watermark-free direct .mp4 streams and cover thumbnails:
 * - TikTok: tikwm.com API (`data.play`) with oEmbed/Microlink fallback
 * - Instagram: Microlink (`video=true`) -> `data.video.url`
 */
export async function fetchCleanSocialMedia(
  platform: EmbedPlatform,
  url: string
): Promise<SocialMediaExtract> {
  if (platform === 'youtube') {
    return { thumbnailUrl: null, directVideoUrl: null };
  }

  const encoded = encodeURIComponent(url);
  let thumbnailUrl: string | null = null;
  let directVideoUrl: string | null = null;

  const fetchJson = async (endpoint: string) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  };

  if (platform === 'tiktok') {
    const [tikwmData, oembedData] = await Promise.all([
      fetchJson(`https://www.tikwm.com/api/?url=${encoded}`),
      fetchJson(`https://www.tiktok.com/oembed?url=${encoded}`),
    ]);

    directVideoUrl = normalizeTikwmUrl(tikwmData?.data?.play);
    thumbnailUrl =
      normalizeTikwmUrl(tikwmData?.data?.cover) ??
      normalizeTikwmUrl(tikwmData?.data?.origin_cover);

    if (!thumbnailUrl && typeof oembedData?.thumbnail_url === 'string' && oembedData.thumbnail_url) {
      thumbnailUrl = oembedData.thumbnail_url;
    }

    // Fallback to Microlink if tikwm didn't return a playable MP4
    if (!directVideoUrl) {
      const microlinkData = await fetchJson(
        `https://api.microlink.io?url=${encoded}&video=true`
      );
      if (microlinkData?.status === 'success') {
        if (typeof microlinkData?.data?.video?.url === 'string') {
          directVideoUrl = microlinkData.data.video.url;
        }
        if (!thumbnailUrl && typeof microlinkData?.data?.image?.url === 'string') {
          thumbnailUrl = microlinkData.data.image.url;
        }
      }
    }

    return { thumbnailUrl, directVideoUrl };
  }

  // Instagram -> Microlink (`data.video.url`)
  const microlinkData = await fetchJson(
    `https://api.microlink.io?url=${encoded}&video=true`
  );
  if (microlinkData?.status === 'success') {
    if (typeof microlinkData?.data?.video?.url === 'string') {
      directVideoUrl = microlinkData.data.video.url;
    }
    if (typeof microlinkData?.data?.image?.url === 'string') {
      thumbnailUrl = microlinkData.data.image.url;
    }
  }

  return { thumbnailUrl, directVideoUrl };
}

/**
 * Builds YouTube chromeless autoplaying loop embed URL with whole-second start/end trim parameters.
 */
export function buildYouTubeEmbedUrl(
  baseUrl: string,
  startTime?: number,
  endTime?: number,
  autoplay = true
): string {
  try {
    const url = new URL(baseUrl);
    const videoId = url.pathname.split('/').filter(Boolean).pop() ?? '';

    url.searchParams.set('autoplay', autoplay ? '1' : '0');
    url.searchParams.set('mute', '1');
    url.searchParams.set('controls', '0');
    url.searchParams.set('loop', '1');
    if (videoId) {
      url.searchParams.set('playlist', videoId);
    }
    url.searchParams.set('modestbranding', '1');
    url.searchParams.set('rel', '0');
    url.searchParams.set('iv_load_policy', '3');
    url.searchParams.set('playsinline', '1');
    url.searchParams.set('disablekb', '1');

    if (startTime !== undefined && Number.isFinite(startTime) && startTime >= 0) {
      const startSec = Math.floor(startTime);
      if (startSec > 0) {
        url.searchParams.set('start', String(startSec));
      } else {
        url.searchParams.delete('start');
      }
    } else {
      url.searchParams.delete('start');
    }

    if (endTime !== undefined && Number.isFinite(endTime) && endTime > 0) {
      url.searchParams.set('end', String(Math.floor(endTime)));
    } else {
      url.searchParams.delete('end');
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
          ...(item.media.startTime !== undefined
            ? { startTime: item.media.startTime }
            : {}),
          ...(item.media.endTime !== undefined
            ? { endTime: item.media.endTime }
            : {}),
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
        ...(item.media.directVideoUrl
          ? { directVideoUrl: item.media.directVideoUrl }
          : {}),
        ...(item.media.startTime !== undefined
          ? { startTime: item.media.startTime }
          : {}),
        ...(item.media.endTime !== undefined
          ? { endTime: item.media.endTime }
          : {}),
      },
    };
  });

  return JSON.stringify(sanitized, null, 2);
}
