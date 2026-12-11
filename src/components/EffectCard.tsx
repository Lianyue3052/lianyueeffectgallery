import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Scissors } from 'lucide-react';
import type { EffectItem } from '../types';
import {
  buildYouTubeEmbedUrl,
  fetchCleanSocialMedia,
  useResolvedMediaUrl,
} from '../lib/mediaUtils';

interface EffectCardProps {
  item: EffectItem;
  index: number;
  isModalOpen: boolean;
  onSelect: (item: EffectItem) => void;
  onEdit: (item: EffectItem) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, item: EffectItem) => void;
}

export function EffectCard({
  item,
  index,
  isModalOpen,
  onSelect,
  onEdit,
  onContextMenu,
}: EffectCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const cardRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [isInView, setIsInView] = useState(false);
  const [hasEnteredNearView, setHasEnteredNearView] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [posterError, setPosterError] = useState(false);
  const [youtubeFallback, setYoutubeFallback] = useState<string | null>(null);
  const [lazySocialStream, setLazySocialStream] = useState<string | null>(null);
  const [lazySocialPoster, setLazySocialPoster] = useState<string | null>(null);

  const primaryEffect = item.effects[0] ?? '';

  // Resolve poster URL (handles static paths, data URLs, YouTube thumbs, and IndexedDB keys)
  const resolvedPosterUrl = useResolvedMediaUrl(
    item.media.poster,
    hasEnteredNearView
  );
  const effectivePosterUrl =
    youtubeFallback ?? resolvedPosterUrl ?? lazySocialPoster;

  // Resolve upload/direct video or gif source lazily when near viewport
  const uploadSourceKey =
    item.media.kind === 'upload' ? item.media.key : undefined;
  const resolvedUploadSrc = useResolvedMediaUrl(
    uploadSourceKey,
    hasEnteredNearView
  );

  // Chromeless playable video URL (uploaded video, direct video link, or TikTok/Instagram MP4 stream)
  const playableVideoSrc =
    item.media.kind === 'upload' && item.media.type === 'video'
      ? resolvedUploadSrc
      : item.media.kind === 'embed' && item.media.platform !== 'youtube'
        ? item.media.directVideoUrl ?? lazySocialStream
        : null;

  const isPlayableGif =
    item.media.kind === 'upload' && item.media.type === 'gif';
  const isYoutube =
    item.media.kind === 'embed' && item.media.platform === 'youtube';

  useEffect(() => {
    setYoutubeFallback(null);
    setPosterError(false);
    setVideoReady(false);
    setLazySocialStream(null);
    setLazySocialPoster(null);
  }, [item.id, item.media.poster]);

  // Lazily resolve direct MP4 stream for seeded/legacy TikTok & Instagram cards lacking directVideoUrl
  useEffect(() => {
    if (
      !hasEnteredNearView ||
      item.media.kind !== 'embed' ||
      item.media.platform === 'youtube' ||
      item.media.directVideoUrl
    ) {
      return;
    }

    let cancelled = false;
    fetchCleanSocialMedia(item.media.platform, item.media.url).then(
      ({ thumbnailUrl, directVideoUrl }) => {
        if (cancelled) return;
        if (directVideoUrl) setLazySocialStream(directVideoUrl);
        if (thumbnailUrl && !item.media.poster) {
          setLazySocialPoster(thumbnailUrl);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [hasEnteredNearView, item.media]);

  // Observe near-viewport (for lazy loading) and active visibility (for autoplay/pause)
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;

    const preloadObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasEnteredNearView(true);
          preloadObserver.disconnect();
        }
      },
      { rootMargin: '240px 0px' }
    );

    const playObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsInView(entry.isIntersecting);
        }
      },
      { threshold: 0.15 }
    );

    preloadObserver.observe(el);
    playObserver.observe(el);

    return () => {
      preloadObserver.disconnect();
      playObserver.disconnect();
    };
  }, []);

  const shouldPlay = isInView && !isModalOpen;

  // Enforce Start / End trim loop and continuous viewport-aware playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playableVideoSrc) {
      return;
    }

    const start =
      item.media.startTime !== undefined && item.media.startTime >= 0
        ? item.media.startTime
        : 0;
    const end =
      item.media.endTime !== undefined && item.media.endTime > start
        ? item.media.endTime
        : undefined;

    const enforceTrim = () => {
      if (end !== undefined && video.currentTime >= end) {
        video.currentTime = start;
      } else if (video.currentTime < start) {
        video.currentTime = start;
      }
    };

    video.addEventListener('timeupdate', enforceTrim);

    if (shouldPlay) {
      if (
        (start > 0 && video.currentTime < start) ||
        (end !== undefined && video.currentTime >= end)
      ) {
        try {
          video.currentTime = start;
        } catch {
          // Wait for metadata before seeking
        }
      }
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Autoplay might be restricted before user gesture in some browsers
        });
      }
    } else {
      video.pause();
    }

    return () => {
      video.removeEventListener('timeupdate', enforceTrim);
    };
  }, [shouldPlay, item.media.startTime, item.media.endTime, playableVideoSrc]);

  const cardVariants = {
    hidden: shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: shouldReduceMotion ? 0.15 : 0.28,
        delay: shouldReduceMotion ? 0 : Math.min(index * 0.04, 0.32),
        ease: [0.16, 1, 0.3, 1] as const,
      },
    },
  };

  const handlePosterLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (
      item.media.kind === 'embed' &&
      item.media.platform === 'youtube' &&
      effectivePosterUrl?.includes('maxresdefault.jpg') &&
      img.naturalWidth <= 120
    ) {
      setYoutubeFallback(
        effectivePosterUrl.replace('maxresdefault.jpg', 'hqdefault.jpg')
      );
    }
  };

  const handlePosterError = () => {
    if (
      item.media.kind === 'embed' &&
      item.media.platform === 'youtube' &&
      effectivePosterUrl?.includes('maxresdefault.jpg')
    ) {
      setYoutubeFallback(
        effectivePosterUrl.replace('maxresdefault.jpg', 'hqdefault.jpg')
      );
      return;
    }
    setPosterError(true);
  };

  return (
    <motion.article
      ref={cardRef}
      layout={!shouldReduceMotion}
      variants={cardVariants}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.05 }}
      transition={{
        layout: { duration: 0.25, ease: [0.16, 1, 0.3, 1] },
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e, item);
      }}
      className="group"
    >
      <button
        type="button"
        onClick={() => onSelect(item)}
        aria-label={`Inspect ${item.title}${primaryEffect ? ` — ${primaryEffect}` : ''}`}
        className="block w-full text-left cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F2F2F2] focus-visible:outline-offset-4 rounded-[4px]"
      >
        <motion.div
          layoutId={`card-media-${item.id}`}
          whileHover={shouldReduceMotion ? undefined : { scale: 1.02 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative aspect-[4/5] w-full overflow-hidden rounded-[4px] border border-[#1C1C1C] bg-[#080808]"
        >
          {/* Base fallback / animated GIF / static image */}
          {isPlayableGif && hasEnteredNearView && resolvedUploadSrc ? (
            <img
              src={resolvedUploadSrc}
              alt={`${item.title}${primaryEffect ? ` (${primaryEffect})` : ''} loop`}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : effectivePosterUrl && !posterError ? (
            <img
              src={effectivePosterUrl}
              alt={`${item.title}${primaryEffect ? ` (${primaryEffect})` : ''} preview`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onLoad={handlePosterLoad}
              onError={handlePosterError}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full flex flex-col justify-between p-4 bg-[#0D0D0D] text-[#8A8A8A]">
              <span className="text-[12px]">{item.section}</span>
              <span className="text-[14px] font-medium text-[#F2F2F2]">
                {item.title}
              </span>
            </div>
          )}

          {/* Continuously autoplaying chromeless HTML5 video when visible in viewport */}
          {playableVideoSrc && hasEnteredNearView && (
            <video
              ref={videoRef}
              src={playableVideoSrc}
              poster={
                effectivePosterUrl && !posterError
                  ? effectivePosterUrl
                  : undefined
              }
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              aria-hidden="true"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                const start = item.media.startTime;
                if (start && start > 0 && start < (v.duration || Infinity)) {
                  v.currentTime = start;
                }
              }}
              onCanPlay={() => setVideoReady(true)}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
                videoReady || !effectivePosterUrl || posterError
                  ? 'opacity-100'
                  : 'opacity-0'
              }`}
            />
          )}

          {/* Chromeless scaled YouTube autoplaying loop when visible in viewport */}
          {isYoutube &&
            item.media.kind === 'embed' &&
            shouldPlay && (
              <iframe
                title={`${item.title} YouTube loop`}
                src={buildYouTubeEmbedUrl(
                  item.media.embedUrl,
                  item.media.startTime,
                  item.media.endTime,
                  true
                )}
                loading="lazy"
                allow="autoplay; encrypted-media; picture-in-picture"
                className="absolute inset-0 h-full w-full border-0 pointer-events-none scale-[1.35]"
              />
            )}
        </motion.div>
      </button>

      {/* Caption row below thumbnail: title left, scissors icon + Edit button right */}
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelect(item)}
          className="text-left text-[13px] text-[#E6E6E6] group-hover:text-[#FFFFFF] transition-colors duration-150 truncate cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F2F2F2] focus-visible:outline-offset-2 rounded-[2px]"
        >
          {item.title}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(item);
          }}
          aria-label={`Edit ${item.title}`}
          className="inline-flex items-center gap-1.5 text-[13px] text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors duration-150 shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F2F2F2] focus-visible:outline-offset-2 rounded-[2px]"
        >
          <Scissors
            size={14}
            strokeWidth={1.75}
            className="shrink-0"
            aria-hidden="true"
          />
          <span>Edit</span>
        </button>
      </div>
    </motion.article>
  );
}
