import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Scissors } from 'lucide-react';
import type { EffectItem } from '../types';
import {
  buildEmbedUrl,
  CARD_ASPECT_RATIO,
  getCropStyles,
  getPlatformLabel,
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

  const [isHovered, setIsHovered] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [hasEnteredNearView, setHasEnteredNearView] = useState(false);
  const [isTouchViewport, setIsTouchViewport] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [posterError, setPosterError] = useState(false);
  const [measuredRatio, setMeasuredRatio] = useState<number>(
    item.media.aspectRatio ?? CARD_ASPECT_RATIO
  );
  const [youtubeFallback, setYoutubeFallback] = useState<string | null>(null);

  const primaryEffect = item.effects[0] ?? '';

  // Resolve poster URL (handles static paths, data URLs, YouTube thumbs, and IndexedDB keys)
  const resolvedPosterUrl = useResolvedMediaUrl(
    item.media.poster,
    hasEnteredNearView
  );
  const effectivePosterUrl = youtubeFallback ?? resolvedPosterUrl;

  // Resolve upload/direct video or gif source lazily when near viewport
  const uploadSourceKey =
    item.media.kind === 'upload' ? item.media.key : undefined;
  const resolvedUploadSrc = useResolvedMediaUrl(
    uploadSourceKey,
    hasEnteredNearView
  );

  useEffect(() => {
    setYoutubeFallback(null);
    setPosterError(false);
    setMeasuredRatio(item.media.aspectRatio ?? CARD_ASPECT_RATIO);
  }, [item.id, item.media.poster, item.media.aspectRatio]);

  // Detect coarse pointer / non-hover devices so mobile auto-plays visible clips
  useEffect(() => {
    const mq = window.matchMedia('(hover: none), (pointer: coarse)');
    const update = () => setIsTouchViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Observe near-viewport (for lazy loading) and active visibility (for playback)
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
      { rootMargin: '180px 0px' }
    );

    const playObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsInView(entry.isIntersecting);
        }
      },
      { threshold: 0.35 }
    );

    preloadObserver.observe(el);
    playObserver.observe(el);

    return () => {
      preloadObserver.disconnect();
      playObserver.disconnect();
    };
  }, []);

  const shouldPlay =
    item.media.kind === 'upload' &&
    (item.media.type === 'video' || item.media.type === 'gif') &&
    !isModalOpen &&
    !shouldReduceMotion &&
    isInView &&
    (isTouchViewport ? true : isHovered);

  // Enforce Start / End trim loop and playback on hover/in-view
  useEffect(() => {
    const video = videoRef.current;
    if (
      !video ||
      item.media.kind !== 'upload' ||
      item.media.type !== 'video' ||
      !resolvedUploadSrc
    ) {
      return;
    }

    const trim = item.media.trim;
    const start = trim?.start !== undefined && trim.start >= 0 ? trim.start : 0;
    const end = trim?.end !== undefined && trim.end > start ? trim.end : undefined;

    const handleTimeUpdate = () => {
      if (end !== undefined && video.currentTime >= end) {
        video.currentTime = start;
      } else if (video.currentTime < start) {
        video.currentTime = start;
      }
    };

    video.addEventListener('timeupdate', handleTimeUpdate);

    if (shouldPlay) {
      if (start > 0 && video.currentTime < start) {
        try {
          video.currentTime = start;
        } catch {
          // Wait for metadata before seeking
        }
      }
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Autoplay might be restricted before user gesture
        });
      }
    } else {
      video.pause();
    }

    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [shouldPlay, item.media, resolvedUploadSrc]);

  const mediaAspectRatio = item.media.aspectRatio ?? measuredRatio;
  const { wrapperStyle, mediaStyle } = getCropStyles(
    item.media.crop,
    mediaAspectRatio,
    CARD_ASPECT_RATIO
  );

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
    // YouTube maxresdefault returns a 120px placeholder when unavailable
    if (
      item.media.kind === 'embed' &&
      item.media.platform === 'youtube' &&
      effectivePosterUrl?.includes('maxresdefault.jpg') &&
      img.naturalWidth <= 120
    ) {
      setYoutubeFallback(
        effectivePosterUrl.replace('maxresdefault.jpg', 'hqdefault.jpg')
      );
      return;
    }
    if (!item.media.aspectRatio && img.naturalWidth && img.naturalHeight) {
      setMeasuredRatio(img.naturalWidth / img.naturalHeight);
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

  const showLiveEmbedInCard =
    item.media.kind === 'embed' &&
    hasEnteredNearView &&
    (!effectivePosterUrl || posterError);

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
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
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
          <div className="absolute inset-0" style={wrapperStyle}>
            {/* Cropped poster thumbnail */}
            {effectivePosterUrl && !posterError ? (
              <img
                src={effectivePosterUrl}
                alt={`${item.title}${primaryEffect ? ` (${primaryEffect})` : ''} preview`}
                loading="lazy"
                referrerPolicy="no-referrer"
                onLoad={handlePosterLoad}
                onError={handlePosterError}
                style={mediaStyle}
                className="object-cover"
              />
            ) : showLiveEmbedInCard && item.media.kind === 'embed' ? (
              <iframe
                title={`${item.title} ${getPlatformLabel(item.media.platform)} preview`}
                src={buildEmbedUrl(
                  item.media.platform,
                  item.media.embedUrl,
                  item.media.trim,
                  false
                )}
                loading="lazy"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                style={mediaStyle}
                className="border-0 pointer-events-none"
              />
            ) : (
              <div className="h-full w-full flex flex-col justify-between p-4 bg-[#0D0D0D] text-[#8A8A8A]">
                <span className="text-[12px]">{item.section}</span>
                <span className="text-[14px] font-medium text-[#F2F2F2]">
                  {item.title}
                </span>
              </div>
            )}

            {/* Lazy-loaded cropped looping video on hover / in-view */}
            {item.media.kind === 'upload' &&
              item.media.type === 'video' &&
              hasEnteredNearView &&
              resolvedUploadSrc && (
                <video
                  ref={videoRef}
                  src={resolvedUploadSrc}
                  poster={effectivePosterUrl ?? undefined}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (!item.media.aspectRatio && v.videoWidth && v.videoHeight) {
                      setMeasuredRatio(v.videoWidth / v.videoHeight);
                    }
                    const start = item.media.trim?.start;
                    if (start && start > 0 && start < (v.duration || Infinity)) {
                      v.currentTime = start;
                    }
                  }}
                  onCanPlay={() => setVideoReady(true)}
                  style={mediaStyle}
                  className={`object-cover transition-opacity duration-200 ${
                    shouldPlay && videoReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}

            {/* Lazy-loaded cropped animated GIF on hover / in-view */}
            {item.media.kind === 'upload' &&
              item.media.type === 'gif' &&
              hasEnteredNearView &&
              shouldPlay &&
              resolvedUploadSrc && (
                <img
                  src={resolvedUploadSrc}
                  alt={`${item.title} animated preview`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  style={mediaStyle}
                  className="object-cover"
                />
              )}
          </div>

          {/* Platform label on hover for embeds */}
          {item.media.kind === 'embed' && (
            <span
              className={`pointer-events-none absolute bottom-2.5 right-2.5 rounded-[4px] border border-[#1C1C1C] bg-black/85 px-2 py-0.5 text-[11px] text-[#F2F2F2] transition-opacity duration-150 ${
                isHovered ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {getPlatformLabel(item.media.platform)}
            </span>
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
