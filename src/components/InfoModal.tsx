import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FocusEvent,
  type FormEvent,
  type SyntheticEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Copy, Plus, Upload, X } from 'lucide-react';
import type {
  EffectItem,
  EffectMedia,
  SectionName,
  ToolEquipment,
  UploadMediaType,
} from '../types';
import {
  applyTextCaseMode,
  applyTextCaseModeOnBlur,
  buildYouTubeEmbedUrl,
  captureGifFirstFrame,
  captureVideoFrameAt,
  classifyUploadedFile,
  compressImageFileToDataUrl,
  fetchCleanSocialMedia,
  formatItemsForJsonExport,
  isAcceptedCoverFile,
  MAX_INLINE_UPLOAD_BYTES,
  MAX_THUMB_BYTES,
  parseMediaLink,
  probeVideoDuration,
  readFileAsDataUrl,
  toCommaTitleCase,
  toTitleCase,
  useResolvedMediaUrl,
} from '../lib/mediaUtils';
import { useCaretCoordinates } from '../hooks/useCaretCoordinates';
import {
  CaretTextFormatter,
  type TextCaseMode,
} from './CaretTextFormatter';
import { TrimFrameEditor } from './TrimFrameEditor';

interface InfoModalProps {
  mode: 'about' | 'submit';
  defaultSection: SectionName;
  editingItem?: EffectItem | null;
  allItems: EffectItem[];
  onSaveEffect: (item: EffectItem, isEditing: boolean) => Promise<void> | void;
  onDeleteEffect?: (id: string) => Promise<void> | void;
  onClose: () => void;
}

export function InfoModal({
  mode,
  defaultSection,
  editingItem = null,
  allItems,
  onSaveEffect,
  onDeleteEffect,
  onClose,
}: InfoModalProps) {
  const shouldReduceMotion = useReducedMotion();
  const isEditing = mode === 'submit' && Boolean(editingItem);

  const [title, setTitle] = useState(() =>
    editingItem?.title ? toTitleCase(editingItem.title) : ''
  );
  const [editorCreator, setEditorCreator] = useState(
    () => editingItem?.editorCreator ?? ''
  );
  const [section, setSection] = useState<string>(() =>
    toTitleCase(editingItem?.section ?? defaultSection)
  );
  const [effectsRaw, setEffectsRaw] = useState(() =>
    editingItem?.effects ? toCommaTitleCase(editingItem.effects.join(', ')) : ''
  );
  const [toolsEquipment, setToolsEquipment] = useState<ToolEquipment[]>(() =>
    editingItem?.toolsEquipment
      ? editingItem.toolsEquipment.map((row) => ({
          tool: toTitleCase(row.tool),
          details: toTitleCase(row.details),
        }))
      : []
  );
  const [description, setDescription] = useState(
    () => editingItem?.description ?? ''
  );

  // Determine initial mediaMode for Edit Mode
  const initialIsDirectLink = Boolean(
    editingItem?.media.kind === 'upload' &&
      /^https?:\/\//i.test(editingItem.media.key)
  );
  const [mediaMode, setMediaMode] = useState<'upload' | 'link'>(() =>
    editingItem?.media.kind === 'embed' || initialIsDirectLink
      ? 'link'
      : 'upload'
  );

  // Shared duration trim state (startTime / endTime in seconds)
  const [startTime, setStartTime] = useState<number | undefined>(
    () => editingItem?.media.startTime
  );
  const [endTime, setEndTime] = useState<number | undefined>(
    () => editingItem?.media.endTime
  );

  // Existing upload media (preserved in Edit Mode unless removed/replaced)
  const [existingUploadMedia, setExistingUploadMedia] = useState<
    Extract<EffectMedia, { kind: 'upload' }> | null
  >(() =>
    editingItem?.media.kind === 'upload' && !initialIsDirectLink
      ? editingItem.media
      : null
  );
  const resolvedExistingUploadUrl = useResolvedMediaUrl(
    existingUploadMedia?.key,
    Boolean(existingUploadMedia)
  );

  // New upload state
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingUpload, setIsDraggingUpload] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadType, setUploadType] = useState<UploadMediaType | null>(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
  const [uploadPosterDataUrl, setUploadPosterDataUrl] = useState<string | null>(
    () =>
      editingItem?.media.kind === 'upload' && !initialIsDirectLink
        ? editingItem.media.poster
        : null
  );
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [thumbTime, setThumbTime] = useState<number>(0);
  const hasManualUploadThumbRef = useRef<boolean>(
    Boolean(
      editingItem?.media.kind === 'upload' &&
        !initialIsDirectLink &&
        editingItem.media.poster
    )
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Link state
  const [linkInput, setLinkInput] = useState(() => {
    if (editingItem?.media.kind === 'embed') return editingItem.media.url;
    if (editingItem?.media.kind === 'upload' && initialIsDirectLink) {
      return editingItem.media.key;
    }
    return '';
  });
  const [socialPoster, setSocialPoster] = useState<string | null>(() =>
    editingItem?.media.kind === 'embed' &&
    editingItem.media.platform !== 'youtube' &&
    editingItem.media.poster &&
    !editingItem.media.poster.startsWith('idb:') &&
    !editingItem.media.poster.startsWith('data:')
      ? editingItem.media.poster
      : null
  );
  const [socialDirectVideoUrl, setSocialDirectVideoUrl] = useState<
    string | null
  >(() =>
    editingItem?.media.kind === 'embed' && editingItem.media.directVideoUrl
      ? editingItem.media.directVideoUrl
      : null
  );
  const [socialStatus, setSocialStatus] = useState<
    'idle' | 'loading' | 'fetched' | 'unavailable'
  >('idle');
  const [resolvedYoutubePoster, setResolvedYoutubePoster] = useState<
    string | null
  >(() =>
    editingItem?.media.kind === 'embed' &&
    editingItem.media.platform === 'youtube' &&
    !editingItem.media.poster.startsWith('idb:') &&
    !editingItem.media.poster.startsWith('data:')
      ? editingItem.media.poster
      : null
  );

  // Direct video / Microlink directVideoUrl metadata & frame capture
  const [directPosterDataUrl, setDirectPosterDataUrl] = useState<string | null>(
    () =>
      editingItem?.media.kind === 'upload' && initialIsDirectLink
        ? editingItem.media.poster
        : null
  );
  const [directDuration, setDirectDuration] = useState<number>(0);
  const [directThumbTime, setDirectThumbTime] = useState<number>(0);
  const [directCanScrub, setDirectCanScrub] = useState<boolean>(false);
  const hasManualDirectThumbRef = useRef<boolean>(
    Boolean(
      editingItem?.media.kind === 'upload' &&
        initialIsDirectLink &&
        editingItem.media.poster
    )
  );

  // Optional custom frame upload for social/embed links (or CORS-blocked direct video)
  const [existingCoverPoster, setExistingCoverPoster] = useState<{
    poster: string;
    coverFileName?: string;
  } | null>(() => {
    if (
      editingItem?.media.kind === 'embed' &&
      editingItem.media.poster &&
      (editingItem.media.poster.startsWith('idb:') ||
        editingItem.media.poster.startsWith('data:') ||
        editingItem.media.coverFileName)
    ) {
      return {
        poster: editingItem.media.poster,
        coverFileName: editingItem.media.coverFileName,
      };
    }
    return null;
  });
  const resolvedExistingCoverUrl = useResolvedMediaUrl(
    existingCoverPoster?.poster,
    Boolean(existingCoverPoster)
  );

  const coverInputRef = useRef<HTMLInputElement>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);

  // Submit / Copy / Delete state
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const parsedLink = useMemo(() => parseMediaLink(linkInput), [linkInput]);
  const showUnrecognisedLink =
    mediaMode === 'link' && linkInput.trim().length > 0 && !parsedLink;

  // Caret-tracking text formatter state
  const [fieldModes, setFieldModes] = useState<
    Record<string, TextCaseMode | null>
  >({});
  const [activeField, setActiveField] = useState<{
    key: string;
    element: HTMLInputElement | HTMLTextAreaElement;
  } | null>(null);
  const [isCaretIdle, setIsCaretIdle] = useState(false);
  const [measureTick, setMeasureTick] = useState(0);
  const idleTimerRef = useRef<number | null>(null);

  const getDefaultFieldMode = (key: string): TextCaseMode | null =>
    key === 'creator' || key === 'description' ? null : 'title';

  const getFieldMode = useCallback(
    (key: string): TextCaseMode | null =>
      Object.prototype.hasOwnProperty.call(fieldModes, key)
        ? fieldModes[key]
        : getDefaultFieldMode(key),
    [fieldModes]
  );

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const wakeFormatter = useCallback(() => {
    setIsCaretIdle(false);
    clearIdleTimer();
    idleTimerRef.current = window.setTimeout(() => {
      setIsCaretIdle(true);
      idleTimerRef.current = null;
    }, 2000);
  }, [clearIdleTimer]);

  const scheduleMeasure = useCallback(() => {
    window.requestAnimationFrame(() => {
      setMeasureTick((t) => t + 1);
    });
  }, []);

  const caret = useCaretCoordinates(
    mode === 'submit' ? activeField?.element ?? null : null,
    measureTick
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
    return () => {
      clearIdleTimer();
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, clearIdleTimer]);

  useEffect(() => {
    return () => {
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    };
  }, [uploadPreviewUrl]);

  useEffect(() => {
    return () => {
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    };
  }, [coverPreviewUrl]);

  // Probe duration for existing upload video in Edit Mode
  useEffect(() => {
    if (!existingUploadMedia || !resolvedExistingUploadUrl) return;
    if (existingUploadMedia.type !== 'video') return;

    let cancelled = false;
    probeVideoDuration(resolvedExistingUploadUrl).then((dur) => {
      if (cancelled || dur <= 0) return;
      setVideoDuration(dur);
      const effStart = startTime !== undefined ? Math.max(0, startTime) : 0;
      const effEnd = endTime !== undefined ? Math.min(dur, endTime) : dur;
      setThumbTime((effStart + effEnd) / 2);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingUploadMedia, resolvedExistingUploadUrl]);

  // Re-capture midpoint thumbnail automatically for uploaded video when startTime/endTime changes
  useEffect(() => {
    if (mediaMode !== 'upload') return;
    const activeType = uploadType ?? existingUploadMedia?.type;
    const source = uploadFile ?? resolvedExistingUploadUrl;
    if (activeType !== 'video' || !source || videoDuration <= 0) return;

    const effStart =
      startTime !== undefined ? Math.max(0, Math.min(startTime, videoDuration)) : 0;
    const effEnd =
      endTime !== undefined
        ? Math.max(effStart, Math.min(endTime, videoDuration))
        : videoDuration;
    const midpoint = Number(((effStart + effEnd) / 2).toFixed(2));

    if (hasManualUploadThumbRef.current) {
      // Keep manual thumb if it stays within trimmed window
      if (thumbTime >= effStart && thumbTime <= effEnd) {
        return;
      }
    }

    const timer = window.setTimeout(() => {
      setThumbTime(midpoint);
      captureVideoFrameAt(source, midpoint)
        .then((res) => {
          setUploadPosterDataUrl(res.dataUrl);
        })
        .catch(() => {
          // Ignore transient capture failure
        });
    }, 140);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaMode, startTime, endTime, videoDuration, uploadFile, resolvedExistingUploadUrl]);

  // Auto-fetch clean social media or probe direct link media when parsedLink changes
  useEffect(() => {
    if (mediaMode !== 'link' || !parsedLink) {
      setSocialStatus('idle');
      setSocialPoster(null);
      setSocialDirectVideoUrl(null);
      setResolvedYoutubePoster(null);
      setDirectDuration(0);
      setDirectCanScrub(false);
      return;
    }

    let cancelled = false;

    if (parsedLink.kind === 'embed') {
      if (parsedLink.platform === 'youtube') {
        setResolvedYoutubePoster(parsedLink.poster);
        setSocialStatus('idle');
        setSocialDirectVideoUrl(null);
        setDirectDuration(0);
        setDirectCanScrub(false);
        return;
      }

      // Skip refetch if editing existing item with same URL that already has data
      const matchesInitial =
        editingItem?.media.kind === 'embed' &&
        editingItem.media.url === parsedLink.url &&
        Boolean(socialPoster || socialDirectVideoUrl);

      if (!matchesInitial) {
        setSocialStatus('loading');
        fetchCleanSocialMedia(parsedLink.platform, parsedLink.url).then(
          async ({ thumbnailUrl, directVideoUrl }) => {
            if (cancelled) return;
            setSocialPoster(thumbnailUrl);
            setSocialDirectVideoUrl(directVideoUrl);

            if (directVideoUrl) {
              setSocialStatus('fetched');
              const dur = await probeVideoDuration(directVideoUrl);
              if (cancelled) return;
              if (dur > 0) {
                setDirectDuration(dur);
                const effStart = startTime ?? 0;
                const effEnd = endTime ?? dur;
                const mid = (effStart + effEnd) / 2;
                setDirectThumbTime(mid);
                captureVideoFrameAt(directVideoUrl, mid)
                  .then((res) => {
                    if (cancelled) return;
                    setDirectPosterDataUrl(res.dataUrl);
                    setDirectCanScrub(true);
                  })
                  .catch(() => {
                    if (!cancelled) setDirectCanScrub(false);
                  });
              }
            } else {
              setSocialStatus(thumbnailUrl ? 'fetched' : 'unavailable');
            }
          }
        );
      } else if (socialDirectVideoUrl) {
        probeVideoDuration(socialDirectVideoUrl).then((dur) => {
          if (cancelled || dur <= 0) return;
          setDirectDuration(dur);
          const effStart = startTime ?? 0;
          const effEnd = endTime ?? dur;
          setDirectThumbTime((effStart + effEnd) / 2);
        });
      }

      return () => {
        cancelled = true;
      };
    }

    // Direct .mp4 / .webm / .gif URL
    if (parsedLink.mediaType === 'video') {
      probeVideoDuration(parsedLink.url).then((dur) => {
        if (cancelled) return;
        if (dur > 0) {
          setDirectDuration(dur);
          const effStart = startTime ?? 0;
          const effEnd = endTime ?? dur;
          const mid = (effStart + effEnd) / 2;
          setDirectThumbTime(mid);

          if (!hasManualDirectThumbRef.current) {
            captureVideoFrameAt(parsedLink.url, mid)
              .then((res) => {
                if (cancelled) return;
                setDirectPosterDataUrl(res.dataUrl);
                setDirectCanScrub(true);
              })
              .catch(() => {
                if (!cancelled) setDirectCanScrub(false);
              });
          }
        }
      });
    } else if (parsedLink.mediaType === 'gif') {
      setDirectDuration(0);
      setDirectCanScrub(false);
      captureGifFirstFrame(parsedLink.url)
        .then((res) => {
          if (!cancelled) setDirectPosterDataUrl(res.dataUrl);
        })
        .catch(() => {
          if (!cancelled) setDirectPosterDataUrl(parsedLink.url);
        });
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaMode, parsedLink]);

  // Re-capture midpoint thumbnail for direct / Microlink video when startTime/endTime change
  const activeDirectVideoSource =
    parsedLink?.kind === 'direct' && parsedLink.mediaType === 'video'
      ? parsedLink.url
      : parsedLink?.kind === 'embed' && socialDirectVideoUrl
        ? socialDirectVideoUrl
        : null;

  useEffect(() => {
    if (
      mediaMode !== 'link' ||
      !activeDirectVideoSource ||
      !directCanScrub ||
      directDuration <= 0
    ) {
      return;
    }

    const effStart =
      startTime !== undefined ? Math.max(0, Math.min(startTime, directDuration)) : 0;
    const effEnd =
      endTime !== undefined
        ? Math.max(effStart, Math.min(endTime, directDuration))
        : directDuration;
    const midpoint = Number(((effStart + effEnd) / 2).toFixed(2));

    if (hasManualDirectThumbRef.current) {
      if (directThumbTime >= effStart && directThumbTime <= effEnd) {
        return;
      }
    }

    const timer = window.setTimeout(() => {
      setDirectThumbTime(midpoint);
      captureVideoFrameAt(activeDirectVideoSource, midpoint)
        .then((res) => {
          setDirectPosterDataUrl(res.dataUrl);
        })
        .catch(() => {
          // Ignore CORS errors
        });
    }, 140);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mediaMode,
    activeDirectVideoSource,
    directCanScrub,
    directDuration,
    startTime,
    endTime,
  ]);

  const handleSelectUploadFile = async (file: File) => {
    setUploadError(null);
    setFormError(null);

    const kind = classifyUploadedFile(file);
    if (!kind) {
      setUploadError(
        'Unsupported file type. Use png, jpg, webp, gif, mp4, webm, or mov.'
      );
      return;
    }

    if (kind === 'video' && file.size > MAX_INLINE_UPLOAD_BYTES) {
      setUploadError(
        'Videos over 700KB cannot be saved directly. Paste a TikTok, Instagram, YouTube, or direct .mp4 / .gif link in the Link tab instead.'
      );
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      return;
    }

    if (kind === 'gif' && file.size > MAX_INLINE_UPLOAD_BYTES) {
      setUploadError(
        'GIFs over 700KB exceed database limits. Compress it under 700KB or paste a direct .gif link in the Link tab instead.'
      );
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      return;
    }

    if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    const objectUrl = URL.createObjectURL(file);
    setExistingUploadMedia(null);
    setUploadFile(file);
    setUploadType(kind);
    setUploadPreviewUrl(objectUrl);
    setUploadDataUrl(null);
    setUploadPosterDataUrl(null);
    setVideoDuration(0);
    setThumbTime(0);
    setStartTime(undefined);
    setEndTime(undefined);
    hasManualUploadThumbRef.current = false;

    if (kind === 'image') {
      try {
        const compressed = await compressImageFileToDataUrl(
          file,
          MAX_INLINE_UPLOAD_BYTES,
          1080
        );
        setUploadDataUrl(compressed);
        setUploadPosterDataUrl(compressed);
      } catch (err) {
        setUploadError(
          err instanceof Error
            ? err.message
            : 'Could not compress image under 700KB.'
        );
      }
    } else if (kind === 'gif') {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        setUploadDataUrl(dataUrl);
      } catch (err) {
        setUploadError(
          err instanceof Error
            ? err.message
            : 'GIF exceeds inline database limits. Paste a .gif link instead.'
        );
      }
      try {
        const res = await captureGifFirstFrame(file);
        setUploadPosterDataUrl(res.dataUrl);
      } catch {
        // Optional poster fallback
      }
    } else if (kind === 'video') {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        setUploadDataUrl(dataUrl);
      } catch (err) {
        setUploadError(
          err instanceof Error
            ? err.message
            : 'Video exceeds inline database limits. Paste a video link in the Link tab instead.'
        );
        return;
      }

      try {
        const dur = await probeVideoDuration(file);
        const midpoint = dur > 0 ? dur / 2 : 0.5;
        setVideoDuration(dur);
        setThumbTime(midpoint);
        const res = await captureVideoFrameAt(file, midpoint);
        setUploadPosterDataUrl(res.dataUrl);
        if (res.duration > 0 && dur <= 0) {
          setVideoDuration(res.duration);
        }
      } catch {
        // Fallback smoothly if frame capture fails
      }
    }
  };

  const handleUploadThumbScrub = async (seconds: number) => {
    hasManualUploadThumbRef.current = true;
    setThumbTime(seconds);
    const source = uploadFile ?? resolvedExistingUploadUrl;
    if (!source) return;
    try {
      const res = await captureVideoFrameAt(source, seconds);
      setUploadPosterDataUrl(res.dataUrl);
    } catch {
      // Ignore transient seek errors while dragging quickly
    }
  };

  const handleDirectThumbScrub = async (seconds: number) => {
    hasManualDirectThumbRef.current = true;
    setDirectThumbTime(seconds);
    if (!activeDirectVideoSource) return;
    try {
      const res = await captureVideoFrameAt(activeDirectVideoSource, seconds);
      setDirectPosterDataUrl(res.dataUrl);
    } catch {
      // Ignore CORS errors
    }
  };

  const handleClearUpload = () => {
    if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    setExistingUploadMedia(null);
    setUploadFile(null);
    setUploadType(null);
    setUploadPreviewUrl(null);
    setUploadDataUrl(null);
    setUploadPosterDataUrl(null);
    setVideoDuration(0);
    setThumbTime(0);
    setStartTime(undefined);
    setEndTime(undefined);
    hasManualUploadThumbRef.current = false;
    setUploadError(null);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
  };

  const handleSelectCoverFile = async (file: File) => {
    setCoverError(null);
    setFormError(null);

    if (!isAcceptedCoverFile(file)) {
      setCoverError('Cover must be png, jpg, webp, or gif.');
      return;
    }

    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setExistingCoverPoster(null);
    setCoverFile(file);
    setCoverPreviewUrl(URL.createObjectURL(file));
    setCoverDataUrl(null);

    try {
      const compressedThumb = await compressImageFileToDataUrl(
        file,
        MAX_THUMB_BYTES,
        540
      );
      setCoverDataUrl(compressedThumb);
    } catch (err) {
      setCoverError(
        err instanceof Error
          ? err.message
          : 'Could not compress cover thumbnail under 120KB.'
      );
    }
  };

  const handleClearCover = () => {
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setExistingCoverPoster(null);
    setCoverFile(null);
    setCoverPreviewUrl(null);
    setCoverDataUrl(null);
    setCoverError(null);
    if (coverInputRef.current) coverInputRef.current.value = '';
  };

  const handleDropUpload = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingUpload(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleSelectUploadFile(file);
  };

  const activeUploadPreviewSrc = uploadPreviewUrl ?? resolvedExistingUploadUrl;
  const activeUploadPreviewType = uploadType ?? existingUploadMedia?.type ?? null;
  const activeUploadFileName =
    uploadFile?.name ??
    existingUploadMedia?.fileName ??
    existingUploadMedia?.key.split('/').pop() ??
    '';

  const activeCoverOverrideSrc = coverPreviewUrl ?? resolvedExistingCoverUrl;

  const normalizeStart =
    startTime !== undefined && Number.isFinite(startTime) && startTime > 0
      ? Number(startTime.toFixed(2))
      : undefined;
  const normalizeEnd =
    endTime !== undefined && Number.isFinite(endTime) && endTime > 0
      ? Number(endTime.toFixed(2))
      : undefined;

  const handleAddToolRow = () => {
    setToolsEquipment((prev) => [...prev, { tool: '', details: '' }]);
  };

  const handleUpdateToolRow = useCallback(
    (index: number, field: keyof ToolEquipment, value: string) => {
      setToolsEquipment((prev) =>
        prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
      );
    },
    []
  );

  const handleRemoveToolRow = (index: number) => {
    if (activeField?.key.startsWith('tool-')) {
      clearIdleTimer();
      setActiveField(null);
    }
    setFieldModes((prev) => {
      const next: Record<string, TextCaseMode | null> = {};
      for (const [key, val] of Object.entries(prev)) {
        const match = key.match(/^tool-(\d+)-(tool|details)$/);
        if (!match) {
          next[key] = val;
          continue;
        }
        const rowIdx = Number(match[1]);
        const subField = match[2];
        if (rowIdx < index) {
          next[key] = val;
        } else if (rowIdx > index) {
          next[`tool-${rowIdx - 1}-${subField}`] = val;
        }
      }
      return next;
    });
    setToolsEquipment((prev) => prev.filter((_, idx) => idx !== index));
  };

  const getFieldAccessor = (
    key: string
  ): { value: string; setValue: (next: string) => void } | null => {
    if (key === 'title') return { value: title, setValue: setTitle };
    if (key === 'creator') {
      return { value: editorCreator, setValue: setEditorCreator };
    }
    if (key === 'section') return { value: section, setValue: setSection };
    if (key === 'effects') return { value: effectsRaw, setValue: setEffectsRaw };
    if (key === 'description') {
      return { value: description, setValue: setDescription };
    }
    const toolMatch = key.match(/^tool-(\d+)-(tool|details)$/);
    if (toolMatch) {
      const idx = Number(toolMatch[1]);
      const subField = toolMatch[2] as keyof ToolEquipment;
      const row = toolsEquipment[idx];
      if (!row) return null;
      return {
        value: row[subField],
        setValue: (next) => handleUpdateToolRow(idx, subField, next),
      };
    }
    return null;
  };

  const bindFormatterField = (
    fieldKey: string,
    setValue: (next: string) => void,
    commaSeparated = false
  ) => ({
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setActiveField({ key: fieldKey, element: e.currentTarget });
      wakeFormatter();
      scheduleMeasure();
    },
    onBlur: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      const modeForField = getFieldMode(fieldKey);
      const formatted = applyTextCaseModeOnBlur(
        el.value,
        modeForField,
        commaSeparated
      );
      if (formatted !== el.value) {
        setValue(formatted);
      }
      clearIdleTimer();
      setActiveField((prev) => (prev?.element === el ? null : prev));
    },
    onMouseDown: () => {
      wakeFormatter();
      scheduleMeasure();
    },
    onClick: () => {
      wakeFormatter();
      scheduleMeasure();
    },
    onKeyDown: () => {
      wakeFormatter();
      scheduleMeasure();
    },
    onKeyUp: () => {
      wakeFormatter();
      scheduleMeasure();
    },
    onSelect: (e: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (document.activeElement === e.currentTarget) {
        wakeFormatter();
        scheduleMeasure();
      }
    },
    onChange: (
      e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
    ) => {
      const el = e.currentTarget;
      const rawValue = el.value;
      const selStart = el.selectionStart;
      const selEnd = el.selectionEnd;
      const modeForField = getFieldMode(fieldKey);
      const nextValue = applyTextCaseMode(rawValue, modeForField);
      setValue(nextValue);
      wakeFormatter();
      window.requestAnimationFrame(() => {
        if (
          document.activeElement === el &&
          selStart !== null &&
          selEnd !== null
        ) {
          const clampedStart = Math.min(selStart, nextValue.length);
          const clampedEnd = Math.min(selEnd, nextValue.length);
          el.setSelectionRange(clampedStart, clampedEnd);
        }
        setMeasureTick((t) => t + 1);
      });
    },
  });

  const handleSelectFormatterMode = (clickedMode: TextCaseMode) => {
    if (!activeField) return;
    const { key, element } = activeField;
    const accessor = getFieldAccessor(key);
    if (!accessor) return;

    const currentMode = getFieldMode(key);
    wakeFormatter();

    if (currentMode === clickedMode) {
      setFieldModes((prev) => ({ ...prev, [key]: null }));
      scheduleMeasure();
      return;
    }

    setFieldModes((prev) => ({ ...prev, [key]: clickedMode }));

    const currentValue = accessor.value;
    const selStart = element.selectionStart ?? currentValue.length;
    const selEnd = element.selectionEnd ?? currentValue.length;

    let nextValue: string;
    let nextSelStart = selStart;
    let nextSelEnd = selEnd;

    if (selStart < selEnd) {
      const selectedSlice = currentValue.slice(selStart, selEnd);
      const transformedSlice = applyTextCaseMode(selectedSlice, clickedMode);
      nextValue =
        currentValue.slice(0, selStart) +
        transformedSlice +
        currentValue.slice(selEnd);
      nextSelStart = selStart;
      nextSelEnd = selStart + transformedSlice.length;
    } else {
      nextValue = applyTextCaseMode(currentValue, clickedMode);
      nextSelStart = Math.min(selStart, nextValue.length);
      nextSelEnd = Math.min(selEnd, nextValue.length);
    }

    if (nextValue !== currentValue) {
      accessor.setValue(nextValue);
    }

    window.requestAnimationFrame(() => {
      if (document.activeElement === element) {
        element.setSelectionRange(nextSelStart, nextSelEnd);
      }
      setMeasureTick((t) => t + 1);
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const trimmedTitle = applyTextCaseModeOnBlur(
      title,
      getFieldMode('title')
    ).trim();
    const trimmedCreator = applyTextCaseModeOnBlur(
      editorCreator,
      getFieldMode('creator')
    ).trim();
    const formattedSection =
      applyTextCaseModeOnBlur(section, getFieldMode('section')).trim() ||
      toTitleCase(defaultSection);
    const formattedEffectsStr = applyTextCaseModeOnBlur(
      effectsRaw,
      getFieldMode('effects'),
      true
    );
    const parsedEffects = formattedEffectsStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanedTools = toolsEquipment
      .map((row, idx) => ({
        tool: applyTextCaseModeOnBlur(
          row.tool,
          getFieldMode(`tool-${idx}-tool`)
        ).trim(),
        details: applyTextCaseModeOnBlur(
          row.details,
          getFieldMode(`tool-${idx}-details`)
        ).trim(),
      }))
      .filter((row) => row.tool || row.details);
    const formattedDescription = applyTextCaseModeOnBlur(
      description,
      getFieldMode('description')
    ).trim();

    if (!trimmedTitle) {
      setFormError('Edit title is required.');
      return;
    }
    if (!formattedSection) {
      setFormError('Section is required.');
      return;
    }
    if (parsedEffects.length === 0) {
      setFormError('Enter at least one effect name.');
      return;
    }

    setIsSubmitting(true);

    try {
      const id =
        editingItem?.id ??
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `edit-${Date.now()}`);

      const sharedMetadata = {
        section: formattedSection,
        title: trimmedTitle,
        editorCreator: trimmedCreator || undefined,
        effects: parsedEffects,
        toolsEquipment: cleanedTools.length > 0 ? cleanedTools : undefined,
        description: formattedDescription,
      };

      if (mediaMode === 'upload') {
        if (!uploadFile && existingUploadMedia) {
          const updatedItem: EffectItem = {
            id,
            ...sharedMetadata,
            media: {
              ...existingUploadMedia,
              poster: uploadPosterDataUrl || existingUploadMedia.poster,
              startTime: normalizeStart,
              endTime: normalizeEnd,
            },
          };
          await onSaveEffect(updatedItem, isEditing);
          onClose();
          return;
        }

        if (!uploadFile || !uploadType) {
          setFormError('Upload an image, GIF, or small clip under 700KB.');
          return;
        }

        if (
          (uploadType === 'video' || uploadType === 'gif') &&
          uploadFile.size > MAX_INLINE_UPLOAD_BYTES
        ) {
          setFormError(
            'Files over 700KB cannot be saved directly. Paste a TikTok, Instagram, YouTube, or direct .mp4 / .gif link in the Link tab instead.'
          );
          return;
        }

        let mediaUrl = uploadDataUrl;
        if (!mediaUrl) {
          mediaUrl =
            uploadType === 'image'
              ? await compressImageFileToDataUrl(
                  uploadFile,
                  MAX_INLINE_UPLOAD_BYTES,
                  1080
                )
              : await readFileAsDataUrl(uploadFile);
        }

        const poster =
          uploadType === 'video' || uploadType === 'gif'
            ? uploadPosterDataUrl || ''
            : mediaUrl;

        const savedItem: EffectItem = {
          id,
          ...sharedMetadata,
          media: {
            kind: 'upload',
            type: uploadType,
            key: mediaUrl,
            poster,
            fileName: uploadFile.name,
            startTime: normalizeStart,
            endTime: normalizeEnd,
          },
        };

        await onSaveEffect(savedItem, isEditing);
        onClose();
        return;
      }

      // Link mode
      if (!parsedLink) {
        setFormError(
          'Paste a valid YouTube, TikTok, Instagram, or direct .gif/.mp4/.webm link.'
        );
        return;
      }

      if (parsedLink.kind === 'direct') {
        let posterValue =
          directPosterDataUrl ||
          (parsedLink.mediaType === 'gif' ? parsedLink.url : '');
        if (coverFile) {
          posterValue =
            coverDataUrl ||
            (await compressImageFileToDataUrl(coverFile, MAX_THUMB_BYTES, 540));
        }

        const savedItem: EffectItem = {
          id,
          ...sharedMetadata,
          media: {
            kind: 'upload',
            type: parsedLink.mediaType,
            key: parsedLink.url,
            poster: posterValue,
            fileName: parsedLink.url.split('/').pop() || parsedLink.label,
            startTime: normalizeStart,
            endTime: normalizeEnd,
          },
        };

        await onSaveEffect(savedItem, isEditing);
        onClose();
        return;
      }

      // Platform embed link (YouTube, TikTok, Instagram)
      let posterUrl = '';
      let coverFileName: string | undefined;

      if (coverFile) {
        posterUrl =
          coverDataUrl ||
          (await compressImageFileToDataUrl(coverFile, MAX_THUMB_BYTES, 540));
        coverFileName = coverFile.name;
      } else if (existingCoverPoster) {
        posterUrl = existingCoverPoster.poster;
        coverFileName = existingCoverPoster.coverFileName;
      } else if (parsedLink.platform === 'youtube') {
        posterUrl = resolvedYoutubePoster || parsedLink.poster;
      } else if (directCanScrub && directPosterDataUrl) {
        posterUrl = directPosterDataUrl;
      } else if (socialPoster) {
        posterUrl = socialPoster;
      }

      const savedItem: EffectItem = {
        id,
        ...sharedMetadata,
        media: {
          kind: 'embed',
          platform: parsedLink.platform,
          url: parsedLink.url,
          embedUrl: parsedLink.embedUrl,
          poster: posterUrl,
          ...(socialDirectVideoUrl ? { directVideoUrl: socialDirectVideoUrl } : {}),
          coverFileName,
          startTime: normalizeStart,
          endTime: normalizeEnd,
        },
      };

      await onSaveEffect(savedItem, isEditing);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save effect. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyJson = async () => {
    const json = formatItemsForJsonExport(allItems);
    try {
      await navigator.clipboard.writeText(json);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = json;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    }
  };

  // Determine how the Link preview renders inside TrimFrameEditor
  const embedHasPlayableVideo =
    parsedLink?.kind === 'embed' &&
    parsedLink.platform !== 'youtube' &&
    Boolean(socialDirectVideoUrl) &&
    !activeCoverOverrideSrc;

  const embedPreviewThumb =
    parsedLink?.kind === 'embed'
      ? activeCoverOverrideSrc ||
        (parsedLink.platform === 'youtube'
          ? resolvedYoutubePoster || parsedLink.poster
          : directCanScrub && directPosterDataUrl
            ? directPosterDataUrl
            : socialPoster)
      : null;

  const embedFooterLabel = (() => {
    if (parsedLink?.kind !== 'embed') return '';
    if (activeCoverOverrideSrc) {
      return coverFile?.name || existingCoverPoster?.coverFileName || 'Custom frame';
    }
    if (parsedLink.platform === 'youtube') {
      return 'Clean thumbnail (YouTube)';
    }
    if (socialStatus === 'loading') {
      return `Fetching ${parsedLink.label} media...`;
    }
    if (socialDirectVideoUrl) {
      return `Direct stream (${parsedLink.label})`;
    }
    if (socialPoster) {
      return `Clean cover (${parsedLink.label})`;
    }
    return `${parsedLink.label} cover unavailable`;
  })();

  const showCustomFrameUploader =
    parsedLink?.kind === 'embed' ||
    (parsedLink?.kind === 'direct' &&
      parsedLink.mediaType === 'video' &&
      !directCanScrub);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="info-modal-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: shouldReduceMotion ? 0.1 : 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 sm:p-8"
    >
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] max-h-[90vh] overflow-y-auto rounded-[4px] border border-[#1C1C1C] bg-[#070707] p-6 sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="info-modal-title" className="text-[16px] font-medium text-[#F2F2F2]">
            {mode === 'about'
              ? 'About'
              : isEditing
                ? 'Edit effect'
                : 'Submit an edit'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 -mr-1 -mt-1 text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {mode === 'about' ? (
          <div className="mt-5 space-y-4 text-[14px] leading-[1.6] text-[#8A8A8A]">
            <p className="text-[#F2F2F2]">
              A quiet, visual index of video editing effects—catalogued by technique, plugin, and pacing.
            </p>
            <p>
              Hover any card on desktop or scroll on mobile to preview the motion loop. Select any frame to inspect the full effect stack and copy names straight into your project notes.
            </p>
            <div className="pt-3 border-t border-[#1C1C1C] space-y-1.5 text-[13px]">
              <div className="flex justify-between">
                <span>Focus search</span>
                <span className="text-[#F2F2F2]">/</span>
              </div>
              <div className="flex justify-between">
                <span>Close modal</span>
                <span className="text-[#F2F2F2]">Esc</span>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4 text-[13px]">
            {/* 1. Edit title */}
            <div>
              <label htmlFor="submit-title" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Edit title <span className="text-[#5C5C5C]">*</span>
              </label>
              <input
                id="submit-title"
                type="text"
                required
                value={title}
                {...bindFormatterField('title', setTitle)}
                placeholder="Anamorphic Whip Cut"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 2. Editor / Creator (defaults to exact casing until toggled) */}
            <div>
              <label htmlFor="submit-creator" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Editor / Creator
              </label>
              <input
                id="submit-creator"
                type="text"
                value={editorCreator}
                {...bindFormatterField('creator', setEditorCreator)}
                placeholder="e.g., @kiuzr or Creator Name"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 3. Section */}
            <div>
              <label htmlFor="submit-section" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Section <span className="text-[#5C5C5C]">*</span>
              </label>
              <input
                id="submit-section"
                type="text"
                required
                value={section}
                {...bindFormatterField('section', setSection)}
                placeholder="e.g., Motion Graphics, Flow, Editing Styles"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 4. Effects used (comma separated, required) */}
            <div>
              <label htmlFor="submit-effects" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Effects used (comma separated) <span className="text-[#5C5C5C]">*</span>
              </label>
              <input
                id="submit-effects"
                type="text"
                required
                value={effectsRaw}
                {...bindFormatterField('effects', setEffectsRaw, true)}
                placeholder="S_Shake, Twixtor, RSMB"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 5. Tools / Equipment used builder (no dropdowns) */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[12px] text-[#8A8A8A]">
                  Tools / Equipment used
                </span>
                <button
                  type="button"
                  onClick={handleAddToolRow}
                  className="inline-flex items-center gap-1 text-[12px] text-[#F2F2F2] hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add tool / equipment</span>
                </button>
              </div>

              {toolsEquipment.length > 0 && (
                <div className="space-y-2">
                  {toolsEquipment.map((row, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-2 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] p-2"
                    >
                      <input
                        type="text"
                        aria-label={`Tool / Equipment ${index + 1}`}
                        value={row.tool}
                        {...bindFormatterField(`tool-${index}-tool`, (next) =>
                          handleUpdateToolRow(index, 'tool', next)
                        )}
                        placeholder="e.g., After Effects, Camera, Blender"
                        className="w-[42%] min-w-0 h-8 px-2.5 rounded-[4px] border border-[#1C1C1C] bg-[#070707] text-[12px] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
                      />
                      <input
                        type="text"
                        aria-label={`Specific details ${index + 1}`}
                        value={row.details}
                        {...bindFormatterField(`tool-${index}-details`, (next) =>
                          handleUpdateToolRow(index, 'details', next)
                        )}
                        placeholder="e.g., Sapphire Plugin, Sony FX3 24mm, RSMB"
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-[4px] border border-[#1C1C1C] bg-[#070707] text-[12px] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveToolRow(index)}
                        aria-label={`Remove tool row ${index + 1}`}
                        className="w-7 h-8 flex items-center justify-center text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 6. Description (defaults to exact casing until toggled) */}
            <div>
              <label htmlFor="submit-desc" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Description
              </label>
              <textarea
                id="submit-desc"
                rows={2}
                value={description}
                {...bindFormatterField('description', setDescription)}
                placeholder="Brief breakdown of timing, curves, and look."
                className="w-full p-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none resize-none"
              />
            </div>

            {/* 5. Media & Trim area with Upload | Link segmented control */}
            <div className="pt-1">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] text-[#8A8A8A]">Media &amp; Trim</span>
                <div
                  role="tablist"
                  aria-label="Media source"
                  className="inline-flex items-center rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mediaMode === 'upload'}
                    onClick={() => {
                      setMediaMode('upload');
                      setFormError(null);
                    }}
                    className={`px-2.5 py-1 text-[12px] rounded-[2px] transition-colors cursor-pointer ${
                      mediaMode === 'upload'
                        ? 'bg-[#1C1C1C] text-[#F2F2F2]'
                        : 'text-[#8A8A8A] hover:text-[#F2F2F2]'
                    }`}
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mediaMode === 'link'}
                    onClick={() => {
                      setMediaMode('link');
                      setFormError(null);
                    }}
                    className={`px-2.5 py-1 text-[12px] rounded-[2px] transition-colors cursor-pointer ${
                      mediaMode === 'link'
                        ? 'bg-[#1C1C1C] text-[#F2F2F2]'
                        : 'text-[#8A8A8A] hover:text-[#F2F2F2]'
                    }`}
                  >
                    Link
                  </button>
                </div>
              </div>

              {mediaMode === 'upload' ? (
                <div>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleSelectUploadFile(file);
                    }}
                    className="sr-only"
                  />

                  {!activeUploadPreviewSrc && !existingUploadMedia ? (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => uploadInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          uploadInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingUpload(true);
                      }}
                      onDragLeave={() => setIsDraggingUpload(false)}
                      onDrop={handleDropUpload}
                      className={`rounded-[4px] border border-dashed px-4 py-6 text-center cursor-pointer transition-colors ${
                        isDraggingUpload
                          ? 'border-[#F2F2F2] bg-[#121212]'
                          : 'border-[#1C1C1C] bg-[#0B0B0B] hover:border-[#3A3A3A]'
                      }`}
                    >
                      <Upload className="w-4 h-4 mx-auto text-[#8A8A8A]" aria-hidden="true" />
                      <p className="mt-2 text-[13px] text-[#F2F2F2]">
                        Drop a file or click to browse
                      </p>
                      <p className="mt-1 text-[11px] text-[#8A8A8A]">
                        images/GIFs saved inline · videos max 700 KB (use Link tab for clips)
                      </p>
                    </div>
                  ) : (
                    <TrimFrameEditor
                      mediaKind={activeUploadPreviewType ?? 'image'}
                      previewSrc={activeUploadPreviewSrc}
                      startTime={startTime}
                      endTime={endTime}
                      onTrimChange={(nextStart, nextEnd) => {
                        setStartTime(nextStart);
                        setEndTime(nextEnd);
                      }}
                      showTrimControls={activeUploadPreviewType === 'video'}
                      videoDuration={videoDuration}
                      thumbTime={thumbTime}
                      onThumbTimeChange={(sec) => void handleUploadThumbScrub(sec)}
                      capturedThumbPreview={uploadPosterDataUrl}
                      canScrubFrames={activeUploadPreviewType === 'video'}
                      footerLabel={activeUploadFileName}
                      onRemove={handleClearUpload}
                    />
                  )}

                  {uploadError && (
                    <p role="alert" className="mt-2 text-[12px] text-[#E57373]">
                      {uploadError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={linkInput}
                        onChange={(e) => {
                          setLinkInput(e.target.value);
                          setFormError(null);
                          setStartTime(undefined);
                          setEndTime(undefined);
                          setSocialPoster(null);
                          setSocialDirectVideoUrl(null);
                          setDirectPosterDataUrl(null);
                          setDirectDuration(0);
                          setDirectCanScrub(false);
                          hasManualDirectThumbRef.current = false;
                        }}
                        placeholder="YouTube, TikTok, Instagram, or .gif / .mp4 URL"
                        aria-label="Paste a YouTube, TikTok, Instagram, or direct media link"
                        className="flex-1 h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
                      />
                      {parsedLink && (
                        <span className="text-[12px] text-[#8A8A8A] shrink-0">
                          {parsedLink.label}
                        </span>
                      )}
                    </div>

                    {showUnrecognisedLink && (
                      <p role="alert" className="mt-1.5 text-[12px] text-[#E57373]">
                        Link not recognised
                      </p>
                    )}
                  </div>

                  {/* Direct GIF / MP4 / WebM URL preview & trim */}
                  {parsedLink?.kind === 'direct' && (
                    <TrimFrameEditor
                      mediaKind={parsedLink.mediaType}
                      previewSrc={
                        parsedLink.mediaType === 'video'
                          ? parsedLink.url
                          : activeCoverOverrideSrc || parsedLink.url
                      }
                      startTime={startTime}
                      endTime={endTime}
                      onTrimChange={(nextStart, nextEnd) => {
                        setStartTime(nextStart);
                        setEndTime(nextEnd);
                      }}
                      showTrimControls={parsedLink.mediaType === 'video'}
                      videoDuration={directDuration}
                      thumbTime={directThumbTime}
                      onThumbTimeChange={(sec) => void handleDirectThumbScrub(sec)}
                      capturedThumbPreview={directPosterDataUrl}
                      canScrubFrames={directCanScrub}
                      footerLabel={parsedLink.label}
                    />
                  )}

                  {/* YouTube, TikTok, Instagram clean media preview & trim */}
                  {parsedLink?.kind === 'embed' && (
                    <TrimFrameEditor
                      mediaKind={
                        parsedLink.platform === 'youtube' && !activeCoverOverrideSrc
                          ? 'youtube'
                          : embedHasPlayableVideo
                            ? 'video'
                            : 'embed-thumb'
                      }
                      previewSrc={
                        embedHasPlayableVideo
                          ? socialDirectVideoUrl
                          : embedPreviewThumb
                      }
                      youtubeEmbedUrl={
                        parsedLink.platform === 'youtube'
                          ? buildYouTubeEmbedUrl(
                              parsedLink.embedUrl,
                              startTime,
                              endTime,
                              true
                            )
                          : null
                      }
                      fallbackPosterSrc={parsedLink.fallbackPoster ?? null}
                      platformLabel={parsedLink.label}
                      isLoadingStream={
                        parsedLink.platform !== 'youtube' &&
                        socialStatus === 'loading'
                      }
                      startTime={startTime}
                      endTime={endTime}
                      onTrimChange={(nextStart, nextEnd) => {
                        setStartTime(nextStart);
                        setEndTime(nextEnd);
                      }}
                      showTrimControls={
                        parsedLink.platform === 'youtube' ||
                        Boolean(socialDirectVideoUrl)
                      }
                      videoDuration={directDuration}
                      thumbTime={directThumbTime}
                      onThumbTimeChange={(sec) => void handleDirectThumbScrub(sec)}
                      capturedThumbPreview={directPosterDataUrl}
                      canScrubFrames={embedHasPlayableVideo && directCanScrub}
                      footerLabel={embedFooterLabel}
                      onPosterResolved={(url) => setResolvedYoutubePoster(url)}
                    />
                  )}

                  {/* Clean custom frame upload fallback for social/CORS-blocked links */}
                  {showCustomFrameUploader && (
                    <div>
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleSelectCoverFile(file);
                        }}
                        className="sr-only"
                      />
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <button
                          type="button"
                          onClick={() => coverInputRef.current?.click()}
                          className="text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer"
                        >
                          {activeCoverOverrideSrc
                            ? 'Replace custom frame'
                            : 'Upload custom frame'}
                        </button>
                        {activeCoverOverrideSrc && (
                          <button
                            type="button"
                            onClick={handleClearCover}
                            className="text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer"
                          >
                            Clear frame
                          </button>
                        )}
                      </div>
                      {coverError && (
                        <p role="alert" className="mt-1 text-[12px] text-[#E57373]">
                          {coverError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {formError && (
              <p role="alert" className="text-[12px] text-[#E57373]">
                {formError}
              </p>
            )}

            {/* Buttons: Add to gallery / Save changes (primary) & Copy JSON (secondary) */}
            <div className="pt-2 space-y-2.5">
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 h-10 px-4 rounded-[4px] bg-[#F2F2F2] text-black font-medium hover:bg-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Saving...'
                    : isEditing
                      ? 'Save changes'
                      : 'Add to gallery'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="h-10 px-3.5 rounded-[4px] border border-[#1C1C1C] bg-[#0F0F0F] text-[#F2F2F2] hover:border-[#2E2E2E] transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedJson ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-[#8A8A8A]">
                Uploaded files cannot be embedded in JSON and are exported as file names only.
              </p>

              {isEditing && editingItem && onDeleteEffect && (
                <div className="pt-2 border-t border-[#1C1C1C] flex justify-end">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirmingDelete) {
                        setConfirmingDelete(true);
                        return;
                      }
                      setIsSubmitting(true);
                      try {
                        await onDeleteEffect(editingItem.id);
                        onClose();
                      } catch (err) {
                        setFormError(
                          err instanceof Error
                            ? err.message
                            : 'Could not delete effect.'
                        );
                      } finally {
                        setIsSubmitting(false);
                      }
                    }}
                    className={`h-8 px-3 rounded-[4px] text-[12px] transition-colors cursor-pointer ${
                      confirmingDelete
                        ? 'bg-[#2A1414] text-[#F28B82]'
                        : 'text-[#E57373] hover:text-[#F28B82]'
                    }`}
                  >
                    {confirmingDelete ? 'Confirm delete?' : 'Delete'}
                  </button>
                </div>
              )}
            </div>
          </form>
        )}
      </motion.div>

      <CaretTextFormatter
        isOpen={mode === 'submit' && Boolean(activeField)}
        isIdle={isCaretIdle}
        caret={caret}
        activeMode={activeField ? getFieldMode(activeField.key) : null}
        onSelectMode={handleSelectFormatterMode}
      />
    </motion.div>
  );
}
