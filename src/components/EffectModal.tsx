import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Copy, ExternalLink, Scissors, X } from 'lucide-react';
import type { EffectItem } from '../types';
import {
  buildEmbedUrl,
  CARD_ASPECT_RATIO,
  getCropStyles,
  getPlatformLabel,
  useResolvedMediaUrl,
} from '../lib/mediaUtils';

interface EffectModalProps {
  item: EffectItem;
  onClose: () => void;
}

export function EffectModal({ item, onClose }: EffectModalProps) {
  const shouldReduceMotion = useReducedMotion();
  const [copied, setCopied] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [measuredRatio, setMeasuredRatio] = useState<number>(
    item.media.aspectRatio ?? CARD_ASPECT_RATIO
  );

  const primaryEffect = item.effects[0] ?? '';

  const resolvedPosterUrl = useResolvedMediaUrl(item.media.poster, true);
  const resolvedUploadSrc = useResolvedMediaUrl(
    item.media.kind === 'upload' ? item.media.key : undefined,
    item.media.kind === 'upload'
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Enforce Start / End trim loop on HTML5 video playback inside lightbox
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

    const handleLoaded = () => {
      if (start > 0 && start < (video.duration || Infinity)) {
        video.currentTime = start;
      }
    };

    const handleTimeUpdate = () => {
      if (end !== undefined && video.currentTime >= end) {
        video.currentTime = start;
      } else if (video.currentTime < start) {
        video.currentTime = start;
      }
    };

    video.addEventListener('loadedmetadata', handleLoaded);
    video.addEventListener('timeupdate', handleTimeUpdate);

    return () => {
      video.removeEventListener('loadedmetadata', handleLoaded);
      video.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [item.media, resolvedUploadSrc]);

  const handleCopyEffects = async () => {
    const text = item.effects.join(', ');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const isEmbed = item.media.kind === 'embed';
  const hasCustomCrop = Boolean(
    item.media.crop &&
      (Math.abs(item.media.crop.zoom - 1) > 0.01 ||
        Math.abs(item.media.crop.offsetX) > 0.1 ||
        Math.abs(item.media.crop.offsetY) > 0.1)
  );

  // Match the card's 4:5 cropped framing when cropped/uploaded or YouTube landscape,
  // and 9:16 for uncropped vertical embeds
  const useFourFiveFrame =
    !isEmbed || hasCustomCrop || (item.media.kind === 'embed' && item.media.platform === 'youtube');
  const containerRatio = useFourFiveFrame ? CARD_ASPECT_RATIO : 9 / 16;
  const mediaRatio = item.media.aspectRatio ?? measuredRatio;
  const { wrapperStyle, mediaStyle } = getCropStyles(
    item.media.crop,
    mediaRatio,
    containerRatio
  );

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="effect-modal-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: shouldReduceMotion ? 0.1 : 0.18 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 sm:p-8"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[820px] max-h-[90vh] overflow-y-auto rounded-[4px] border border-[#1C1C1C] bg-[#070707] grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px]"
      >
        {/* Media stage sharing layoutId with the grid card */}
        <div className="flex flex-col bg-black">
          <motion.div
            layoutId={`card-media-${item.id}`}
            transition={
              shouldReduceMotion
                ? { duration: 0.01 }
                : { type: 'spring', stiffness: 320, damping: 32 }
            }
            className={`relative w-full overflow-hidden bg-black ${
              useFourFiveFrame
                ? 'aspect-[4/5] max-h-[80vh]'
                : 'aspect-[9/16] max-h-[80vh] mx-auto'
            }`}
          >
            <div className="absolute inset-0" style={wrapperStyle}>
              {item.media.kind === 'upload' && item.media.type === 'video' && (
                <video
                  ref={videoRef}
                  src={resolvedUploadSrc ?? undefined}
                  poster={resolvedPosterUrl ?? undefined}
                  autoPlay
                  muted
                  loop
                  playsInline
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (!item.media.aspectRatio && v.videoWidth && v.videoHeight) {
                      setMeasuredRatio(v.videoWidth / v.videoHeight);
                    }
                  }}
                  style={mediaStyle}
                  className="object-cover"
                />
              )}

              {item.media.kind === 'upload' && item.media.type === 'gif' && (
                <img
                  src={resolvedUploadSrc ?? resolvedPosterUrl ?? undefined}
                  alt={`${item.title} — ${primaryEffect} animation`}
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (!item.media.aspectRatio && img.naturalWidth && img.naturalHeight) {
                      setMeasuredRatio(img.naturalWidth / img.naturalHeight);
                    }
                  }}
                  style={mediaStyle}
                  className="object-cover"
                />
              )}

              {item.media.kind === 'upload' && item.media.type === 'image' && (
                <img
                  src={resolvedUploadSrc ?? resolvedPosterUrl ?? undefined}
                  alt={`${item.title} — ${primaryEffect}`}
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (!item.media.aspectRatio && img.naturalWidth && img.naturalHeight) {
                      setMeasuredRatio(img.naturalWidth / img.naturalHeight);
                    }
                  }}
                  style={mediaStyle}
                  className="object-cover"
                />
              )}

              {item.media.kind === 'embed' && (
                <iframe
                  title={`${item.title} ${getPlatformLabel(item.media.platform)} embed`}
                  src={buildEmbedUrl(
                    item.media.platform,
                    item.media.embedUrl,
                    item.media.trim,
                    true
                  )}
                  loading="lazy"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  style={mediaStyle}
                  className="border-0"
                />
              )}
            </div>
          </motion.div>

          {item.media.kind === 'embed' && (
            <div className="px-4 py-2.5 border-t border-[#1C1C1C] bg-[#070707] flex justify-center">
              <a
                href={item.media.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[12px] text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors"
              >
                <span>View on {getPlatformLabel(item.media.platform)}</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>

        {/* Quiet editorial details pane */}
        <motion.div
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, delay: shouldReduceMotion ? 0 : 0.06 }}
          className="flex flex-col justify-between p-6 sm:p-7 border-t md:border-t-0 md:border-l border-[#1C1C1C]"
        >
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="effect-modal-title"
                  className="text-[18px] font-medium leading-snug text-[#F2F2F2]"
                >
                  {item.title}
                </h2>
                <p className="mt-1 text-[13px] text-[#8A8A8A]">
                  {item.section}
                  {primaryEffect ? ` · ${primaryEffect}` : ''}
                </p>
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 -mr-1.5 -mt-1 text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer rounded-[4px]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {item.description && (
              <div className="mt-6">
                <p className="text-[12px] text-[#8A8A8A]">Description</p>
                <p className="mt-1.5 text-[14px] leading-[1.6] text-[#F2F2F2]">
                  {item.description}
                </p>
              </div>
            )}

            <div className="mt-6">
              <p className="text-[12px] text-[#8A8A8A]">Effects used</p>
              <ul className="mt-1.5 space-y-1.5 text-[14px] text-[#F2F2F2]">
                {item.effects.map((effect) => (
                  <li key={effect} className="flex items-center gap-2 leading-[1.5]">
                    <Scissors
                      size={14}
                      strokeWidth={1.75}
                      className="text-[#8A8A8A] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{effect}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-[#1C1C1C]">
            <button
              type="button"
              onClick={handleCopyEffects}
              className="w-full h-10 px-4 rounded-[4px] border border-[#1C1C1C] bg-[#0F0F0F] hover:bg-[#161616] hover:border-[#2E2E2E] text-[13px] font-medium text-[#F2F2F2] transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copied effect names</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy effect names</span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
}
