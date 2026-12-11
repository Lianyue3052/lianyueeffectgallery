import { useEffect, useRef, useState } from 'react';

interface TrimFrameEditorProps {
  mediaKind: 'video' | 'gif' | 'image' | 'embed-thumb' | 'youtube';
  previewSrc: string | null;
  youtubeEmbedUrl?: string | null;
  fallbackPosterSrc?: string | null;
  platformLabel?: string;
  isLoadingStream?: boolean;
  startTime?: number;
  endTime?: number;
  onTrimChange: (startTime: number | undefined, endTime: number | undefined) => void;
  showTrimControls: boolean;
  // Video duration & thumbnail scrubber within [startTime, endTime]
  videoDuration?: number;
  thumbTime?: number;
  onThumbTimeChange?: (seconds: number) => void;
  capturedThumbPreview?: string | null;
  canScrubFrames?: boolean;
  // Footer & actions
  footerLabel?: string;
  onRemove?: () => void;
  onPosterResolved?: (resolvedUrl: string) => void;
}

export function TrimFrameEditor({
  mediaKind,
  previewSrc,
  youtubeEmbedUrl,
  fallbackPosterSrc,
  platformLabel,
  isLoadingStream = false,
  startTime,
  endTime,
  onTrimChange,
  showTrimControls,
  videoDuration = 0,
  thumbTime = 0,
  onThumbTimeChange,
  capturedThumbPreview,
  canScrubFrames = false,
  footerLabel,
  onRemove,
  onPosterResolved,
}: TrimFrameEditorProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [imgSrc, setImgSrc] = useState<string | null>(previewSrc);
  const [debouncedYoutubeUrl, setDebouncedYoutubeUrl] = useState<string | null>(
    youtubeEmbedUrl ?? null
  );

  useEffect(() => {
    setImgSrc(previewSrc);
  }, [previewSrc]);

  // Debounce YouTube embed URL updates slightly so slider dragging stays smooth
  useEffect(() => {
    if (mediaKind !== 'youtube' || !youtubeEmbedUrl) {
      setDebouncedYoutubeUrl(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedYoutubeUrl(youtubeEmbedUrl);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [mediaKind, youtubeEmbedUrl]);

  const timelineMax =
    videoDuration > 0
      ? Number(videoDuration.toFixed(2))
      : Math.max(30, Math.ceil(endTime ?? 30));

  const effectiveStart =
    startTime !== undefined && Number.isFinite(startTime)
      ? Math.max(0, Math.min(startTime, timelineMax))
      : 0;
  const effectiveEnd =
    endTime !== undefined && Number.isFinite(endTime)
      ? Math.max(effectiveStart, Math.min(endTime, timelineMax))
      : timelineMax;

  // Enforce Start / End trim loop on preview HTML5 video
  useEffect(() => {
    const video = videoRef.current;
    if (!video || mediaKind !== 'video') return;

    const start = startTime !== undefined && startTime >= 0 ? startTime : 0;
    const end =
      endTime !== undefined && endTime > start ? endTime : undefined;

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

    if (video.readyState >= 1) {
      if (
        video.currentTime < start ||
        (end !== undefined && video.currentTime >= end)
      ) {
        video.currentTime = start;
      }
    }

    return () => {
      video.removeEventListener('loadedmetadata', handleLoaded);
      video.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [mediaKind, startTime, endTime, previewSrc]);

  const startPct = timelineMax > 0 ? (effectiveStart / timelineMax) * 100 : 0;
  const endPct = timelineMax > 0 ? (effectiveEnd / timelineMax) * 100 : 100;

  const minGap = Math.min(0.2, timelineMax * 0.05);

  const handleSliderStart = (val: number) => {
    const clamped = Math.min(val, Math.max(0, effectiveEnd - minGap));
    const rounded = Number(clamped.toFixed(2));
    onTrimChange(rounded <= 0 ? undefined : rounded, endTime);
  };

  const handleSliderEnd = (val: number) => {
    const clamped = Math.max(
      val,
      Math.min(timelineMax, effectiveStart + minGap)
    );
    const rounded = Number(clamped.toFixed(2));
    onTrimChange(
      startTime,
      rounded >= timelineMax && videoDuration > 0 ? undefined : rounded
    );
  };

  return (
    <div className="rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] p-3 space-y-3">
      {/* Locked 4:5 centered preview */}
      <div className="relative aspect-[4/5] w-full max-w-[230px] mx-auto overflow-hidden rounded-[4px] border border-[#1C1C1C] bg-black">
        {isLoadingStream ? (
          <div className="h-full w-full flex flex-col items-center justify-center p-4 text-center bg-[#0D0D0D]">
            <span className="text-[12px] text-[#8A8A8A]">
              Resolving {platformLabel || 'video'} stream...
            </span>
          </div>
        ) : mediaKind === 'youtube' && debouncedYoutubeUrl ? (
          <iframe
            title="YouTube trimmed preview"
            src={debouncedYoutubeUrl}
            allow="autoplay; encrypted-media; picture-in-picture"
            className="h-full w-full border-0 pointer-events-none scale-[1.35]"
          />
        ) : mediaKind === 'video' && previewSrc ? (
          <video
            ref={videoRef}
            src={previewSrc}
            muted
            loop
            autoPlay
            playsInline
            className="h-full w-full object-cover"
          />
        ) : imgSrc ? (
          <img
            src={imgSrc}
            alt="Media preview"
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
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center p-4 text-center bg-[#0D0D0D]">
            <span className="text-[12px] text-[#8A8A8A]">
              {platformLabel ? `${platformLabel} stream unavailable` : 'Preview'}
            </span>
            <span className="mt-1 text-[11px] text-[#5C5C5C]">
              Upload a video or custom frame below
            </span>
          </div>
        )}
      </div>

      {/* Dual-range timeline slider + Start (s) & End (s) inputs */}
      {showTrimControls && (
        <div className="space-y-2.5 pt-1 border-t border-[#1C1C1C]">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[#8A8A8A]">Trim loop</span>
            <span className="text-[#F2F2F2] tabular-nums">
              {effectiveStart.toFixed(1)}s – {effectiveEnd.toFixed(1)}s
            </span>
          </div>

          <div className="relative h-5 flex items-center">
            <div className="w-full h-1 rounded-full bg-[#1C1C1C] relative overflow-hidden">
              <div
                className="absolute top-0 bottom-0 bg-[#F2F2F2]"
                style={{
                  left: `${startPct}%`,
                  width: `${Math.max(0, endPct - startPct)}%`,
                }}
              />
            </div>

            <input
              type="range"
              aria-label="Start time slider"
              min={0}
              max={timelineMax}
              step={0.05}
              value={effectiveStart}
              onChange={(e) => handleSliderStart(parseFloat(e.target.value))}
              className="dual-range-input absolute inset-0 w-full h-5 m-0 z-10"
            />
            <input
              type="range"
              aria-label="End time slider"
              min={0}
              max={timelineMax}
              step={0.05}
              value={effectiveEnd}
              onChange={(e) => handleSliderEnd(parseFloat(e.target.value))}
              className="dual-range-input absolute inset-0 w-full h-5 m-0 z-20"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="trim-start" className="block text-[11px] text-[#8A8A8A] mb-1">
                Start (s)
              </label>
              <input
                id="trim-start"
                type="number"
                min={0}
                max={timelineMax}
                step={0.1}
                value={startTime ?? ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    onTrimChange(undefined, endTime);
                    return;
                  }
                  const num = Math.max(0, parseFloat(raw));
                  if (!Number.isNaN(num)) {
                    onTrimChange(Math.min(num, effectiveEnd), endTime);
                  }
                }}
                placeholder="0.0"
                className="w-full h-8 px-2.5 rounded-[4px] border border-[#1C1C1C] bg-[#070707] text-[12px] text-[#F2F2F2] placeholder:text-[#5C5C5C] tabular-nums focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="trim-end" className="block text-[11px] text-[#8A8A8A] mb-1">
                End (s)
              </label>
              <input
                id="trim-end"
                type="number"
                min={0}
                step={0.1}
                value={endTime ?? ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '') {
                    onTrimChange(startTime, undefined);
                    return;
                  }
                  const num = Math.max(effectiveStart, parseFloat(raw));
                  if (!Number.isNaN(num)) {
                    onTrimChange(startTime, num);
                  }
                }}
                placeholder={videoDuration > 0 ? videoDuration.toFixed(1) : 'Auto'}
                className="w-full h-8 px-2.5 rounded-[4px] border border-[#1C1C1C] bg-[#070707] text-[12px] text-[#F2F2F2] placeholder:text-[#5C5C5C] tabular-nums focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* Video thumbnail frame scrubber strictly within [effectiveStart, effectiveEnd] */}
      {canScrubFrames &&
        mediaKind === 'video' &&
        videoDuration > 0 &&
        onThumbTimeChange && (
          <div className="space-y-1.5 pt-2 border-t border-[#1C1C1C]">
            <div className="flex items-center justify-between text-[12px]">
              <label htmlFor="thumb-scrubber-slider" className="text-[#8A8A8A]">
                Thumbnail frame
              </label>
              <div className="flex items-center gap-2">
                {capturedThumbPreview && (
                  <img
                    src={capturedThumbPreview}
                    alt="Captured thumbnail frame"
                    className="w-5 h-6 rounded-[2px] border border-[#1C1C1C] object-cover"
                  />
                )}
                <span className="text-[#F2F2F2] tabular-nums">
                  {Math.min(Math.max(thumbTime, effectiveStart), effectiveEnd).toFixed(1)}s
                </span>
              </div>
            </div>
            <input
              id="thumb-scrubber-slider"
              type="range"
              min={effectiveStart}
              max={Math.max(effectiveStart + 0.05, effectiveEnd)}
              step={0.05}
              value={Math.min(Math.max(thumbTime, effectiveStart), effectiveEnd)}
              onChange={(e) => onThumbTimeChange(parseFloat(e.target.value))}
              className="w-full accent-[#F2F2F2] h-1 bg-[#1C1C1C] rounded-full cursor-pointer"
            />
          </div>
        )}

      {(footerLabel || onRemove) && (
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#1C1C1C] text-[12px]">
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
