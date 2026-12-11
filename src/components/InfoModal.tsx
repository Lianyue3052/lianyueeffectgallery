import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Copy, Upload, X } from 'lucide-react';
import type {
  EffectItem,
  EffectMedia,
  MediaCrop,
  MediaTrim,
  SectionName,
  UploadMediaType,
} from '../types';
import {
  buildEmbedUrl,
  captureGifFirstFrame,
  captureVideoFrameAt,
  CARD_ASPECT_RATIO,
  classifyUploadedFile,
  DEFAULT_CROP,
  fetchOEmbedThumbnail,
  formatItemsForJsonExport,
  isAcceptedCoverFile,
  MAX_UPLOAD_BYTES,
  parseMediaLink,
  saveMediaToIdb,
  toLiveTitleCase,
  toTitleCase,
  useResolvedMediaUrl,
} from '../lib/mediaUtils';
import { CropFrameEditor } from './CropFrameEditor';

interface InfoModalProps {
  mode: 'about' | 'submit';
  defaultSection: SectionName;
  editingItem?: EffectItem | null;
  allItems: EffectItem[];
  onSaveEffect: (item: EffectItem, isEditing: boolean) => void;
  onDeleteEffect?: (id: string) => void;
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

  const [title, setTitle] = useState(() => editingItem?.title ?? '');
  const [section, setSection] = useState<string>(() =>
    toTitleCase(editingItem?.section ?? defaultSection)
  );
  const [effectsRaw, setEffectsRaw] = useState(
    () => editingItem?.effects.join(', ') ?? ''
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

  // Crop & trim state (shared across Upload and Link)
  const [crop, setCrop] = useState<MediaCrop>(
    () => editingItem?.media.crop ?? { ...DEFAULT_CROP }
  );
  const [trim, setTrim] = useState<MediaTrim>(
    () => editingItem?.media.trim ?? {}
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
  const [uploadAspectRatio, setUploadAspectRatio] = useState<number>(
    () => editingItem?.media.aspectRatio ?? CARD_ASPECT_RATIO
  );
  const [uploadPosterDataUrl, setUploadPosterDataUrl] = useState<string | null>(
    () =>
      editingItem?.media.kind === 'upload' ? editingItem.media.poster : null
  );
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [thumbTime, setThumbTime] = useState<number>(0.5);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Link state
  const [linkInput, setLinkInput] = useState(() => {
    if (editingItem?.media.kind === 'embed') return editingItem.media.url;
    if (editingItem?.media.kind === 'upload' && initialIsDirectLink) {
      return editingItem.media.key;
    }
    return '';
  });
  const [oEmbedPoster, setOEmbedPoster] = useState<string | null>(() =>
    editingItem?.media.kind === 'embed' &&
    editingItem.media.platform !== 'youtube' &&
    editingItem.media.poster &&
    !editingItem.media.poster.startsWith('idb:')
      ? editingItem.media.poster
      : null
  );
  const [oEmbedStatus, setOEmbedStatus] = useState<
    'idle' | 'loading' | 'fetched' | 'blocked'
  >('idle');
  const [resolvedYoutubePoster, setResolvedYoutubePoster] = useState<
    string | null
  >(null);

  // Direct link media metadata
  const [directPosterDataUrl, setDirectPosterDataUrl] = useState<string | null>(
    () =>
      editingItem?.media.kind === 'upload' && initialIsDirectLink
        ? editingItem.media.poster
        : null
  );
  const [directAspectRatio, setDirectAspectRatio] = useState<number>(
    () => editingItem?.media.aspectRatio ?? CARD_ASPECT_RATIO
  );
  const [directDuration, setDirectDuration] = useState<number>(0);
  const [directThumbTime, setDirectThumbTime] = useState<number>(0.5);

  // Optional cover override for TikTok / Instagram
  const [existingCoverPoster, setExistingCoverPoster] = useState<{
    poster: string;
    coverFileName?: string;
  } | null>(() => {
    if (
      editingItem?.media.kind === 'embed' &&
      editingItem.media.platform !== 'youtube' &&
      editingItem.media.poster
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
  const [coverError, setCoverError] = useState<string | null>(null);

  // Submit / Copy / Delete state
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const parsedLink = useMemo(() => parseMediaLink(linkInput), [linkInput]);
  const showUnrecognisedLink =
    mediaMode === 'link' && linkInput.trim().length > 0 && !parsedLink;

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
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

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

  // Measure duration/aspect of existing upload video in Edit Mode
  useEffect(() => {
    if (!existingUploadMedia || !resolvedExistingUploadUrl) return;
    if (existingUploadMedia.type === 'video') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.src = resolvedExistingUploadUrl;
      v.onloadedmetadata = () => {
        if (Number.isFinite(v.duration) && v.duration > 0) {
          setVideoDuration(v.duration);
        }
        if (v.videoWidth && v.videoHeight) {
          setUploadAspectRatio(v.videoWidth / v.videoHeight);
        }
      };
    } else {
      const img = new Image();
      img.src = resolvedExistingUploadUrl;
      img.onload = () => {
        if (img.naturalWidth && img.naturalHeight) {
          setUploadAspectRatio(img.naturalWidth / img.naturalHeight);
        }
      };
    }
  }, [existingUploadMedia, resolvedExistingUploadUrl]);

  // Auto-fetch oEmbed or extract direct media thumbnail when parsedLink changes
  useEffect(() => {
    if (mediaMode !== 'link' || !parsedLink) {
      setOEmbedStatus('idle');
      setOEmbedPoster(null);
      setResolvedYoutubePoster(null);
      return;
    }

    let cancelled = false;

    if (parsedLink.kind === 'embed') {
      if (parsedLink.platform === 'youtube') {
        setResolvedYoutubePoster(parsedLink.poster);
        setOEmbedStatus('idle');
        return;
      }

      if (parsedLink.supportsOEmbed) {
        setOEmbedStatus('loading');
        fetchOEmbedThumbnail(parsedLink.platform, parsedLink.url).then(
          (thumb) => {
            if (cancelled) return;
            if (thumb) {
              setOEmbedPoster(thumb);
              setOEmbedStatus('fetched');
            } else {
              setOEmbedPoster(null);
              setOEmbedStatus('blocked');
            }
          }
        );
      }
      return () => {
        cancelled = true;
      };
    }

    // Direct .mp4 / .webm / .gif link
    if (parsedLink.mediaType === 'video') {
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.src = parsedLink.url;
      probe.onloadedmetadata = () => {
        if (cancelled) return;
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          setDirectDuration(probe.duration);
        }
        if (probe.videoWidth && probe.videoHeight) {
          setDirectAspectRatio(probe.videoWidth / probe.videoHeight);
        }
      };

      captureVideoFrameAt(parsedLink.url, 0.5)
        .then((res) => {
          if (cancelled) return;
          setDirectPosterDataUrl(res.dataUrl);
          if (res.duration > 0) setDirectDuration(res.duration);
          if (res.aspectRatio > 0) setDirectAspectRatio(res.aspectRatio);
        })
        .catch(() => {
          // CORS may block canvas extraction; live video still plays cleanly
        });
    } else if (parsedLink.mediaType === 'gif') {
      const probe = new Image();
      probe.src = parsedLink.url;
      probe.onload = () => {
        if (!cancelled && probe.naturalWidth && probe.naturalHeight) {
          setDirectAspectRatio(probe.naturalWidth / probe.naturalHeight);
        }
      };

      captureGifFirstFrame(parsedLink.url)
        .then((res) => {
          if (cancelled) return;
          setDirectPosterDataUrl(res.dataUrl);
          if (res.aspectRatio > 0) setDirectAspectRatio(res.aspectRatio);
        })
        .catch(() => {
          if (!cancelled) setDirectPosterDataUrl(parsedLink.url);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [mediaMode, parsedLink]);

  const handleSelectUploadFile = async (file: File) => {
    setUploadError(null);
    setFormError(null);

    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('File exceeds the 50 MB limit.');
      return;
    }

    const kind = classifyUploadedFile(file);
    if (!kind) {
      setUploadError(
        'Unsupported file type. Use png, jpg, webp, gif, mp4, webm, or mov.'
      );
      return;
    }

    if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    const objectUrl = URL.createObjectURL(file);
    setExistingUploadMedia(null);
    setUploadFile(file);
    setUploadType(kind);
    setUploadPreviewUrl(objectUrl);
    setUploadPosterDataUrl(null);
    setVideoDuration(0);
    setThumbTime(0.5);
    setCrop({ ...DEFAULT_CROP });
    setTrim({});

    if (kind === 'video') {
      try {
        const res = await captureVideoFrameAt(file, 0.5);
        setUploadPosterDataUrl(res.dataUrl);
        setVideoDuration(res.duration);
        setUploadAspectRatio(res.aspectRatio);
      } catch {
        setUploadAspectRatio(CARD_ASPECT_RATIO);
      }
    } else if (kind === 'gif') {
      try {
        const res = await captureGifFirstFrame(file);
        setUploadPosterDataUrl(res.dataUrl);
        setUploadAspectRatio(res.aspectRatio);
      } catch {
        setUploadAspectRatio(CARD_ASPECT_RATIO);
      }
    } else {
      const img = new Image();
      img.src = objectUrl;
      img.onload = () => {
        if (img.naturalWidth && img.naturalHeight) {
          setUploadAspectRatio(img.naturalWidth / img.naturalHeight);
        }
      };
    }
  };

  const handleUploadThumbScrub = async (seconds: number) => {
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
    setDirectThumbTime(seconds);
    if (parsedLink?.kind !== 'direct') return;
    try {
      const res = await captureVideoFrameAt(parsedLink.url, seconds);
      setDirectPosterDataUrl(res.dataUrl);
    } catch {
      // Ignore CORS-blocked canvas capture
    }
  };

  const handleClearUpload = () => {
    if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    setExistingUploadMedia(null);
    setUploadFile(null);
    setUploadType(null);
    setUploadPreviewUrl(null);
    setUploadPosterDataUrl(null);
    setVideoDuration(0);
    setUploadAspectRatio(CARD_ASPECT_RATIO);
    setCrop({ ...DEFAULT_CROP });
    setTrim({});
    setUploadError(null);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
  };

  const handleSelectCoverFile = (file: File) => {
    setCoverError(null);
    setFormError(null);

    if (file.size > MAX_UPLOAD_BYTES) {
      setCoverError('Cover image exceeds the 50 MB limit.');
      return;
    }

    if (!isAcceptedCoverFile(file)) {
      setCoverError('Cover must be png, jpg, webp, or gif.');
      return;
    }

    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setExistingCoverPoster(null);
    setCoverFile(file);
    setCoverPreviewUrl(URL.createObjectURL(file));
  };

  const handleClearCover = () => {
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setExistingCoverPoster(null);
    setCoverFile(null);
    setCoverPreviewUrl(null);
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

  const cleanTrim = (t: MediaTrim): MediaTrim | undefined => {
    const hasStart = t.start !== undefined && Number.isFinite(t.start) && t.start > 0;
    const hasEnd = t.end !== undefined && Number.isFinite(t.end) && t.end > 0;
    if (!hasStart && !hasEnd) return undefined;
    return {
      ...(hasStart ? { start: t.start } : {}),
      ...(hasEnd ? { end: t.end } : {}),
    };
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    const formattedSection = toTitleCase(section) || toTitleCase(defaultSection);
    const parsedEffects = effectsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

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
    const normalizedTrim = cleanTrim(trim);

    try {
      const id = editingItem?.id ?? `edit-${Date.now()}`;

      if (mediaMode === 'upload') {
        if (!uploadFile && existingUploadMedia) {
          const updatedItem: EffectItem = {
            id,
            section: formattedSection,
            title: trimmedTitle,
            effects: parsedEffects,
            description: description.trim(),
            media: {
              ...existingUploadMedia,
              poster: uploadPosterDataUrl || existingUploadMedia.poster,
              aspectRatio: uploadAspectRatio,
              crop,
              trim: normalizedTrim,
            },
          };
          onSaveEffect(updatedItem, isEditing);
          onClose();
          return;
        }

        if (!uploadFile || !uploadType) {
          setFormError('Upload an image, GIF, or video file.');
          setIsSubmitting(false);
          return;
        }

        const key = `idb:${id}-${Date.now()}-${uploadFile.name}`;
        await saveMediaToIdb(key, uploadFile);

        let poster = key;
        if (uploadType === 'video' || uploadType === 'gif') {
          poster = uploadPosterDataUrl || key;
        }

        const savedItem: EffectItem = {
          id,
          section: formattedSection,
          title: trimmedTitle,
          effects: parsedEffects,
          description: description.trim(),
          media: {
            kind: 'upload',
            type: uploadType,
            key,
            poster,
            fileName: uploadFile.name,
            aspectRatio: uploadAspectRatio,
            crop,
            trim: normalizedTrim,
          },
        };

        onSaveEffect(savedItem, isEditing);
        onClose();
        return;
      }

      // Link mode
      if (!parsedLink) {
        setFormError(
          'Paste a valid YouTube, TikTok, Instagram, or direct .gif/.mp4/.webm link.'
        );
        setIsSubmitting(false);
        return;
      }

      if (parsedLink.kind === 'direct') {
        const savedItem: EffectItem = {
          id,
          section: formattedSection,
          title: trimmedTitle,
          effects: parsedEffects,
          description: description.trim(),
          media: {
            kind: 'upload',
            type: parsedLink.mediaType,
            key: parsedLink.url,
            poster: directPosterDataUrl || parsedLink.url,
            fileName: parsedLink.url.split('/').pop() || parsedLink.label,
            aspectRatio: directAspectRatio,
            crop,
            trim: normalizedTrim,
          },
        };

        onSaveEffect(savedItem, isEditing);
        onClose();
        return;
      }

      // Platform embed link (YouTube, TikTok, Instagram)
      let posterUrl = '';
      let coverFileName: string | undefined;

      if (parsedLink.platform === 'youtube') {
        posterUrl = resolvedYoutubePoster || parsedLink.poster;
      } else if (coverFile) {
        const coverKey = `idb:${id}-cover-${Date.now()}-${coverFile.name}`;
        await saveMediaToIdb(coverKey, coverFile);
        posterUrl = coverKey;
        coverFileName = coverFile.name;
      } else if (existingCoverPoster) {
        posterUrl = existingCoverPoster.poster;
        coverFileName = existingCoverPoster.coverFileName;
      } else if (oEmbedPoster) {
        posterUrl = oEmbedPoster;
      }

      const savedItem: EffectItem = {
        id,
        section: formattedSection,
        title: trimmedTitle,
        effects: parsedEffects,
        description: description.trim(),
        media: {
          kind: 'embed',
          platform: parsedLink.platform,
          url: parsedLink.url,
          embedUrl: parsedLink.embedUrl,
          poster: posterUrl,
          coverFileName,
          aspectRatio: parsedLink.aspectRatio,
          crop,
          trim: normalizedTrim,
        },
      };

      onSaveEffect(savedItem, isEditing);
      onClose();
    } catch {
      setFormError('Could not save media locally. Please try again.');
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

  const embedPreviewPoster =
    parsedLink?.kind === 'embed'
      ? parsedLink.platform === 'youtube'
        ? resolvedYoutubePoster || parsedLink.poster
        : activeCoverOverrideSrc || oEmbedPoster
      : null;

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
            {/* 1. Edit title (required) */}
            <div>
              <label htmlFor="submit-title" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Edit title <span className="text-[#5C5C5C]">*</span>
              </label>
              <input
                id="submit-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Anamorphic Whip Cut"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 2. Section (Title Case text input) */}
            <div>
              <label htmlFor="submit-section" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Section <span className="text-[#5C5C5C]">*</span>
              </label>
              <input
                id="submit-section"
                type="text"
                required
                value={section}
                onChange={(e) => setSection(toLiveTitleCase(e.target.value))}
                onBlur={() => setSection((prev) => toTitleCase(prev))}
                placeholder="e.g., Motion Graphics, Flow, Editing Styles"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 3. Effects used (comma separated, required) */}
            <div>
              <label htmlFor="submit-effects" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Effects used (comma separated) <span className="text-[#5C5C5C]">*</span>
              </label>
              <input
                id="submit-effects"
                type="text"
                required
                value={effectsRaw}
                onChange={(e) => setEffectsRaw(e.target.value)}
                placeholder="S_Shake, Twixtor, RSMB"
                className="w-full h-10 px-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>

            {/* 4. Description */}
            <div>
              <label htmlFor="submit-desc" className="block text-[12px] text-[#8A8A8A] mb-1.5">
                Description
              </label>
              <textarea
                id="submit-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief breakdown of timing, curves, and look."
                className="w-full p-3 rounded-[4px] border border-[#1C1C1C] bg-[#0B0B0B] text-[#F2F2F2] placeholder:text-[#5C5C5C] focus:border-[#3A3A3A] focus:outline-none resize-none"
              />
            </div>

            {/* 5. Media area with Upload | Link segmented control */}
            <div className="pt-1">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] text-[#8A8A8A]">Media &amp; Crop</span>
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
                        png, jpg, webp, gif, mp4, webm, mov · max 50 MB
                      </p>
                    </div>
                  ) : (
                    <CropFrameEditor
                      mediaKind={activeUploadPreviewType ?? 'image'}
                      previewSrc={activeUploadPreviewSrc}
                      aspectRatio={uploadAspectRatio}
                      crop={crop}
                      onCropChange={setCrop}
                      trim={trim}
                      onTrimChange={setTrim}
                      showTrimControls={activeUploadPreviewType === 'video'}
                      videoDuration={videoDuration}
                      thumbTime={thumbTime}
                      onThumbTimeChange={(sec) => void handleUploadThumbScrub(sec)}
                      capturedThumbPreview={uploadPosterDataUrl}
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
                          setCrop({ ...DEFAULT_CROP });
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

                  {/* Direct GIF / MP4 / WebM URL preview & crop */}
                  {parsedLink?.kind === 'direct' && (
                    <CropFrameEditor
                      mediaKind={parsedLink.mediaType}
                      previewSrc={parsedLink.url}
                      aspectRatio={directAspectRatio}
                      crop={crop}
                      onCropChange={setCrop}
                      trim={trim}
                      onTrimChange={setTrim}
                      showTrimControls={parsedLink.mediaType === 'video'}
                      videoDuration={directDuration}
                      thumbTime={directThumbTime}
                      onThumbTimeChange={(sec) => void handleDirectThumbScrub(sec)}
                      capturedThumbPreview={directPosterDataUrl}
                      footerLabel={parsedLink.label}
                    />
                  )}

                  {/* YouTube, TikTok, Instagram embed preview & crop */}
                  {parsedLink?.kind === 'embed' && (
                    <div className="space-y-2.5">
                      <CropFrameEditor
                        mediaKind="embed"
                        previewSrc={embedPreviewPoster}
                        fallbackPosterSrc={parsedLink.fallbackPoster ?? null}
                        embedUrl={buildEmbedUrl(
                          parsedLink.platform,
                          parsedLink.embedUrl,
                          trim,
                          false
                        )}
                        aspectRatio={parsedLink.aspectRatio}
                        crop={crop}
                        onCropChange={setCrop}
                        trim={trim}
                        onTrimChange={setTrim}
                        showTrimControls={parsedLink.platform === 'youtube'}
                        footerLabel={
                          parsedLink.platform === 'youtube'
                            ? 'Auto-thumbnail (YouTube)'
                            : activeCoverOverrideSrc
                              ? coverFile?.name ||
                                existingCoverPoster?.coverFileName ||
                                'Custom cover'
                              : oEmbedStatus === 'loading'
                                ? 'Fetching thumbnail...'
                                : oEmbedStatus === 'fetched'
                                  ? `Auto-thumbnail (${parsedLink.label})`
                                  : `Live ${parsedLink.label} embed`
                        }
                        onPosterResolved={(url) => setResolvedYoutubePoster(url)}
                      />

                      {/* Optional cover image override for TikTok / Instagram */}
                      {parsedLink.platform !== 'youtube' && (
                        <div>
                          <input
                            ref={coverInputRef}
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleSelectCoverFile(file);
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
                                ? 'Replace cover image'
                                : 'Override cover image (optional)'}
                            </button>
                            {activeCoverOverrideSrc && (
                              <button
                                type="button"
                                onClick={handleClearCover}
                                className="text-[#8A8A8A] hover:text-[#F2F2F2] transition-colors cursor-pointer"
                              >
                                Clear cover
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
                    onClick={() => {
                      if (!confirmingDelete) {
                        setConfirmingDelete(true);
                        return;
                      }
                      onDeleteEffect(editingItem.id);
                      onClose();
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
    </motion.div>
  );
}
