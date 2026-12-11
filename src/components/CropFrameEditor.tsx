import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import type { MediaCrop, MediaTrim } from '../types';
import {
  CARD_ASPECT_RATIO,
  clampCrop,
  DEFAULT_CROP,
  getCropStyles,
} from '../lib/mediaUtils';

interface CropFrameEditorProps {
  mediaKind: 'video' | 'gif' | 'image' | 'embed';
  previewSrc: string | null;
  fallbackPosterSrc?: string | null;
  embedUrl?: string;
  aspectRatio: number;
  crop: MediaCrop;
  onCropChange: (next: MediaCrop) => void;
  trim: MediaTrim;
  onTrimChange: (next: MediaTrim) => void;
  showTrimControls: boolean;
  // Video thumbnail scrubber
  videoDuration?: number;
  thumbTime?: number;
  onThumbTimeChange?: (seconds: number) => void;
  capturedThumbPreview?: string | null;
  // Label / remove action
  footerLabel?: string;
  onRemove?: () => void;
  // For YouTube maxres -> hqdefault fallback notification
  onPosterResolved?: (resolvedUrl: string) => void;
}

export function CropFrameEditor({
  mediaKind,
  previewSrc,
  fallbackPosterSrc,
  embedUrl,
  aspectRatio,
  crop,
  onCropChange,
  trim,
  onTrimChange,
  showTrimControls,
  videoDuration = 0,
  thumbTime = 0.5,
  onThumbTimeChange,
  capturedThumbPreview,
  footerLabel,
  onRemove,
  onPosterResolved,
}: CropFrameEditorProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [imgSrc, setImgSrc] = useState<string | null>(previewSrc);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  useEffect(() => {
    setImgSrc(previewSrc);
  }, [previewSrc]);

  // Enforce Start / End trim loop on preview HTML5 video
  useEffect(() => {
    const video = videoRef.current;
    if (!video || mediaKind !== 'video') return;

    const start = trim.start !== undefined && trim.start >= 0 ? trim.start : 0;
    const end = trim.end !== undefined && trim.end > start ? trim.end : undefined;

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

    if (video.readyState >= 1 && start > 0 && video.currentTime < start) {
      video.currentTime = start;
    }

    return () => {
      video.removeEventListener('loadedmetadata', handleLoaded);
      video.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [mediaKind, trim.start, trim.end, previewSrc]);

  const safeCrop = clampCrop(crop, aspectRatio, CARD_ASPECT_RATIO);
  const { wrapperStyle, mediaStyle } = getCropStyles(
    safeCrop,
    aspectRatio,
    CARD_ASPECT_RATIO
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      offsetX: safeCrop.offsetX,
      offsetY: safeCrop.offsetY,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current || !boxRef.current) return;
    const rect = boxRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dxPct = ((e.clientX - dragStartRef.current.x) / rect.width) * 100;
    const dyPct = ((e.clientY - dragStartRef.current.y) / rect.height) * 100;

    onCropChange(
      clampCrop(
        {
          zoom: safeCrop.zoom,
          offsetX: dragStartRef.current.offsetX + dxPct,
          offsetY: dragStartRef.current.offsetY + dyPct,
        },
        aspectRatio,
        CARD_ASPECT_RATIO
      )
    );
  };

  const handlePointerEnd = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleZoomChange = (nextZoom: number) => {
    onCropChange(
      clampCrop(
        {
          zoom: nextZoom,
          offsetX: safeCrop.offsetX,
          offsetY: safeCrop.offsetY,
        },
        aspectRatio,
        CARD_ASPECT_RATIO
      )
    );
  };

  const isCropModified =
    Math.abs(safeCrop.zoom - 1) > 0.01 ||
    Math.abs(safeCrop.offsetX) > 0.1 ||
    Math.abs(safeCrop.offsetY) > 0.1;

  return (
    <div className="rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] p-3 space-y-3">
      {/* Locked 4:5 interactive drag-to-pan preview */}
      <div
        ref={boxRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className="relative aspect-[4/5] w-full max-w-[230px] mx-auto overflow-hidden rounded-[4px] border border-[#1C1C1C] bg-black select-none touch-none cursor-grab active:cursor-grabbing"
      >
        <div className="absolute inset-0 pointer-events-none" style={wrapperStyle}>
          {mediaKind === 'video' && previewSrc && (
            <video
              ref={videoRef}
              src={previewSrc}
              muted
              loop
              autoPlay
              playsInline
              style={mediaStyle}
              className="object-cover"
            />
          )}

          {(mediaKind === 'gif' || mediaKind === 'image') && imgSrc && (
            <img
              src={imgSrc}
              alt="Crop preview"
              style={mediaStyle}
              className="object-cover"
            />
          )}

          {mediaKind === 'embed' && imgSrc && (
            <img
              src={imgSrc}
              alt="Embed cover preview"
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                const target = e.currentTarget;
                if (
                  fallbackPosterSrc &&
                  imgSrc !== fallbackPosterSrc &&
                  target.naturalWidth <= 120
                ) {
                  setImgSrc(fallbackPosterSrc);
                  onPosterResolved?.(fallbackPosterSrc);
                }
              }}
              onError={() => {
                if (fallbackPosterSrc && imgSrc !== fallbackPosterSrc) {
                  setImgSrc(fallbackPosterSrc);
                  onPosterResolved?.(fallbackPosterSrc);
                } else {
                  setImgSrc(null);
                }
              }}
              style={mediaStyle}
              className="object-cover"
            />
          )}

          {mediaKind === 'embed' && !imgSrc && embedUrl && (
            <iframe
              title="Embed crop preview"
              src={embedUrl}
              loading="lazy"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              style={mediaStyle}
              className="border-0 pointer-events-none"
            />
          )}
        </div>

        {/* Subtle rule-of-thirds crop guide while dragging */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
            isDragging ? 'opacity-45' : 'opacity-0'
          }`}
        >
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/40" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/40" />
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/40" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/40" />
        </div>

        <span className="pointer-events-none absolute bottom-2 left-2 rounded-[2px] bg-black/75 px-1.5 py-0.5 text-[10px] text-[#CCCCCC]">
          Drag to pan · {Math.round(safeCrop.zoom * 100)}%
        </span>
      </div>

      {/* Zoom slider (100% - 300%) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[12px]">
          <label htmlFor="crop-zoom-slider" className="text-[#8A8A8A]">
            Zoom
          </label>
          <div className="flex items-center gap-2.5">
            <span className="text-[#F2F2F2] tabular-nums">
              {Math.round(safeCrop.zoom * 100)}%
            </span>
            {isCropModified && (
              <button
                type="button"
                onClick={() => onCropChange({ ...DEFAULT_CROP })}
                className="inline-flex items-center gap-1 text-[11px] text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
        <input
          id="crop-zoom-slider"
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={safeCrop.zoom}
          onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
          className="w-full accent-[#F2F2F2] h-1 bg-[#1C1C1C] rounded-full cursor-pointer"
        />
      </div>

      {/* Video thumbnail scrubber slider */}
      {mediaKind === 'video' && videoDuration > 0 && onThumbTimeChange && (
        <div className="space-y-1.5 pt-1 border-t border-[#1C1C1C]">
          <div className="flex items-center justify-between text-[12px]">
            <label htmlFor="thumb-scrubber-slider" className="text-[#8A8A8A]">
              Thumbnail frame
            </label>
            <div className="flex items-center gap-2">
              {capturedThumbPreview && (
                <img
                  src={capturedThumbPreview}
                  alt="Auto thumbnail preview"
                  className="w-5 h-6 rounded-[2px] border border-[#1C1C1C] object-cover"
                />
              )}
              <span className="text-[#F2F2F2] tabular-nums">
                {thumbTime.toFixed(1)}s
              </span>
            </div>
          </div>
          <input
            id="thumb-scrubber-slider"
            type="range"
            min={0}
            max={Math.max(0.1, Number(videoDuration.toFixed(2)))}
            step={0.05}
            value={Math.min(thumbTime, videoDuration)}
            onChange={(e) => onThumbTimeChange(parseFloat(e.target.value))}
            className="w-full accent-[#F2F2F2] h-1 bg-[#1C1C1C] rounded-full cursor-pointer"
          />
        </div>
      )}

      {/* Optional Start Time & End Time trim inputs */}
      {showTrimControls && (
        <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-[#1C1C1C]">
          <div>
            <label htmlFor="trim-start" className="block text-[11px] text-[#8A8A8A] mb-1">
              Start time (s)
            </label>
            <input
              id="trim-start"
              type="number"
              min={0}
              step={0.1}
              value={trim.start ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                onTrimChange({
                  ...trim,
                  start: raw === '' ? undefined : Math.max(0, parseFloat(raw)),
                });
              }}
              placeholder="0.0"
              className="w-full h-8 px-2.5 rounded-[4px] border border-[#1C1C1C] bg-[#070707] text-[12px] text-[#F2F2F2] placeholder:text-[#5C5C5C] tabular-nums focus:border-[#3A3A3A] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="trim-end" className="block text-[11px] text-[#8A8A8A] mb-1">
              End time (s)
            </label>
            <input
              id="trim-end"
              type="number"
              min={0}
              step={0.1}
              value={trim.end ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                onTrimChange({
                  ...trim,
                  end: raw === '' ? undefined : Math.max(0, parseFloat(raw)),
                });
              }}
              placeholder="Auto"
              className="w-full h-8 px-2.5 rounded-[4px] border border-[#1C1C1C] bg-[#070707] text-[12px] text-[#F2F2F2] placeholder:text-[#5C5C5C] tabular-nums focus:border-[#3A3A3A] focus:outline-none"
            />
          </div>
        </div>
      )}

      {(footerLabel || onRemove) && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1C1C1C] text-[12px]">
          <span className="text-[#8A8A8A] truncate">{footerLabel}</span>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="text-[#F2F2F2] hover:opacity-80 transition-opacity shrink-0 cursor-pointer"
            >
              Remove
            </button>
          )}
        </div>
      )}
    </div>
  );
}
