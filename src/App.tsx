import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  AnimatePresence,
  LayoutGroup,
  MotionConfig,
  motion,
  useReducedMotion,
} from 'motion/react';
import { Plus } from 'lucide-react';
import Lenis from 'lenis';
import { EFFECTS_DATA, SECTIONS } from './data.js';
import type { EffectItem, SectionName } from './types';
import { toTitleCase } from './lib/mediaUtils';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { CategoryRow } from './components/CategoryRow';
import { EffectCard } from './components/EffectCard';
import { EffectModal } from './components/EffectModal';
import { InfoModal } from './components/InfoModal';
import { ContextMenu, type ContextMenuTarget } from './components/ContextMenu';

const STORAGE_KEY_V2 = 'edit-gallery-items-v2';
const LEGACY_STORAGE_KEY_V1 = 'edit-gallery-user-items-v1';

function sanitizeItem(raw: Partial<EffectItem> & { id: string }): EffectItem {
  const rawMedia = raw.media as Record<string, unknown> | undefined;
  let media = raw.media!;

  if (rawMedia) {
    const legacyTrim = rawMedia.trim as
      | { start?: number; end?: number }
      | undefined;
    const startTime =
      typeof rawMedia.startTime === 'number'
        ? rawMedia.startTime
        : typeof legacyTrim?.start === 'number'
          ? legacyTrim.start
          : undefined;
    const endTime =
      typeof rawMedia.endTime === 'number'
        ? rawMedia.endTime
        : typeof legacyTrim?.end === 'number'
          ? legacyTrim.end
          : undefined;

    if (rawMedia.kind === 'upload') {
      media = {
        kind: 'upload',
        type: rawMedia.type as 'image' | 'gif' | 'video',
        key: String(rawMedia.key ?? ''),
        poster: String(rawMedia.poster ?? ''),
        ...(rawMedia.fileName ? { fileName: String(rawMedia.fileName) } : {}),
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    } else if (rawMedia.kind === 'embed') {
      media = {
        kind: 'embed',
        platform: rawMedia.platform as 'youtube' | 'tiktok' | 'instagram',
        url: String(rawMedia.url ?? ''),
        embedUrl: String(rawMedia.embedUrl ?? ''),
        poster: String(rawMedia.poster ?? ''),
        ...(rawMedia.directVideoUrl
          ? { directVideoUrl: String(rawMedia.directVideoUrl) }
          : {}),
        ...(rawMedia.coverFileName
          ? { coverFileName: String(rawMedia.coverFileName) }
          : {}),
        ...(startTime !== undefined ? { startTime } : {}),
        ...(endTime !== undefined ? { endTime } : {}),
      };
    }
  }

  return {
    id: raw.id,
    section: toTitleCase(raw.section || SECTIONS[0]),
    title: raw.title || 'Untitled',
    effects: Array.isArray(raw.effects) ? raw.effects : [],
    description: raw.description || '',
    media,
  };
}

function loadInitialItems(): EffectItem[] {
  try {
    const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(sanitizeItem);
      }
    }

    const rawV1 = window.localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1);
      if (Array.isArray(parsedV1) && parsedV1.length > 0) {
        return [...parsedV1, ...EFFECTS_DATA].map(sanitizeItem);
      }
    }
  } catch {
    // Fallback to default seeded items
  }

  return EFFECTS_DATA.map(sanitizeItem);
}

export default function App() {
  const shouldReduceMotion = useReducedMotion();
  const gridRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lenisRef = useRef<Lenis | null>(null);

  const [items, setItems] = useState<EffectItem[]>(() => loadInitialItems());
  const [activeSection, setActiveSection] = useState<SectionName>(
    () => items[0]?.section ?? SECTIONS[0]
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEffect, setSelectedEffect] = useState<EffectItem | null>(null);
  const [infoModal, setInfoModal] = useState<'about' | 'submit' | null>(null);
  const [editingItem, setEditingItem] = useState<EffectItem | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);

  const isAnyModalOpen = Boolean(selectedEffect || infoModal);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [items]);

  // Lenis buttery inertia scrolling
  useEffect(() => {
    if (shouldReduceMotion) {
      lenisRef.current = null;
      return;
    }

    const lenis = new Lenis({
      lerp: 0.085,
      duration: 1.1,
      smoothWheel: true,
      wheelMultiplier: 1,
      prevent: (node) => Boolean(node.closest('[role="dialog"]')),
    });
    lenisRef.current = lenis;

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(raf);
    };
    rafId = window.requestAnimationFrame(raf);

    return () => {
      window.cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [shouldReduceMotion]);

  // Pause Lenis background scrolling whenever a modal or lightbox is open
  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (isAnyModalOpen) {
      lenis.stop();
    } else {
      lenis.start();
    }
  }, [isAnyModalOpen]);

  // Dynamically sync filter tabs with all unique Section names in the gallery
  const sections = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();

    for (const defaultSec of SECTIONS) {
      const normalized = toTitleCase(defaultSec);
      if (items.some((item) => toTitleCase(item.section) === normalized)) {
        seen.add(normalized);
        ordered.push(normalized);
      }
    }

    for (const item of items) {
      const normalized = toTitleCase(item.section);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        ordered.push(normalized);
      }
    }

    return ordered;
  }, [items]);

  // Keep activeSection valid if deleting or editing empties a section
  useEffect(() => {
    if (sections.length > 0 && !sections.includes(activeSection)) {
      setActiveSection(sections[0]);
    }
  }, [sections, activeSection]);

  const sectionItems = useMemo(
    () => items.filter((item) => item.section === activeSection),
    [items, activeSection]
  );

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return sectionItems;

    return sectionItems.filter(
      (item) =>
        item.title.toLowerCase().includes(query) ||
        item.effects.some((eff) => eff.toLowerCase().includes(query))
    );
  }, [sectionItems, searchQuery]);

  const handleSelectSection = (section: SectionName) => {
    if (section === activeSection) return;
    setActiveSection(section);
  };

  const handleScrollTop = useCallback(() => {
    if (lenisRef.current && !shouldReduceMotion) {
      lenisRef.current.scrollTo(0);
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [shouldReduceMotion]);

  const handleSearchSubmit = () => {
    if (!gridRef.current) return;
    if (lenisRef.current && !shouldReduceMotion) {
      lenisRef.current.scrollTo(gridRef.current);
    } else {
      gridRef.current.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  };

  const handleSaveEffect = (savedItem: EffectItem, isEditing: boolean) => {
    if (isEditing) {
      setItems((prev) =>
        prev.map((item) => (item.id === savedItem.id ? savedItem : item))
      );
    } else {
      setItems((prev) => [savedItem, ...prev]);
    }
    setActiveSection(savedItem.section);
    setSearchQuery('');
  };

  const handleDeleteEffect = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setSelectedEffect((prev) => (prev?.id === id ? null : prev));
    setEditingItem((prev) => (prev?.id === id ? null : prev));
  }, []);

  const handleOpenCreateModal = useCallback(() => {
    setEditingItem(null);
    setInfoModal('submit');
  }, []);

  const handleStartEdit = useCallback((item: EffectItem) => {
    setEditingItem(item);
    setInfoModal('submit');
  }, []);

  const handleCloseInfoModal = useCallback(() => {
    setInfoModal(null);
    setEditingItem(null);
  }, []);

  const handleCopyCardEffects = useCallback(async (item: EffectItem) => {
    const text = item.effects.join(', ');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
  }, []);

  const handleFocusSearch = useCallback(() => {
    if (lenisRef.current && !shouldReduceMotion) {
      lenisRef.current.scrollTo(0);
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, shouldReduceMotion ? 0 : 120);
  }, [shouldReduceMotion]);

  const handlePageContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (isAnyModalOpen) return;
    const target = event.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable
    ) {
      return;
    }

    event.preventDefault();
    setContextMenu({
      kind: 'page',
      x: event.clientX,
      y: event.clientY,
    });
  };

  const handleCardContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>, item: EffectItem) => {
      if (isAnyModalOpen) return;
      setContextMenu({
        kind: 'card',
        x: event.clientX,
        y: event.clientY,
        item,
      });
    },
    [isAnyModalOpen]
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        onContextMenu={handlePageContextMenu}
        className="min-h-screen bg-black text-[#F2F2F2] flex flex-col pb-[88px]"
      >
        <Header
          onScrollTop={handleScrollTop}
          onOpenAbout={() => {
            setEditingItem(null);
            setInfoModal('about');
          }}
        />

        <main className="flex-1">
          <Hero
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSearchSubmit={handleSearchSubmit}
            isModalOpen={isAnyModalOpen}
            searchInputRef={searchInputRef}
          />

          <CategoryRow
            sections={sections}
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
          />

          <LayoutGroup>
            <section
              ref={gridRef}
              aria-label={`${activeSection} gallery`}
              className="w-full max-w-[1440px] mx-auto px-6 md:px-12 lg:px-16 pb-20"
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeSection}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: shouldReduceMotion ? 0.1 : 0.16 }}
                >
                  {filteredItems.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-8">
                      {filteredItems.map((item, idx) => (
                        <EffectCard
                          key={item.id}
                          item={item}
                          index={idx}
                          isModalOpen={isAnyModalOpen}
                          onSelect={setSelectedEffect}
                          onEdit={handleStartEdit}
                          onContextMenu={handleCardContextMenu}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="py-24 text-center border-t border-[#1C1C1C]">
                      <p className="text-[14px] text-[#8A8A8A]">
                        No effects match “{searchQuery}”.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="mt-4 text-[13px] text-[#F2F2F2] hover:opacity-80 transition-opacity cursor-pointer"
                      >
                        Reset search
                      </button>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </section>

            <AnimatePresence>
              {selectedEffect && (
                <EffectModal
                  key={selectedEffect.id}
                  item={selectedEffect}
                  onClose={() => setSelectedEffect(null)}
                />
              )}
            </AnimatePresence>
          </LayoutGroup>
        </main>

        {/* Fixed circular Submit button at bottom right */}
        <motion.button
          type="button"
          onClick={handleOpenCreateModal}
          onMouseEnter={() => setIsSubmitHovered(true)}
          onMouseLeave={() => setIsSubmitHovered(false)}
          aria-label="Submit an edit"
          whileHover={shouldReduceMotion ? undefined : { scale: 1.06 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-6 right-6 z-40 w-[52px] h-[52px] rounded-full bg-white text-black flex items-center justify-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
        >
          <motion.span
            animate={
              shouldReduceMotion
                ? undefined
                : { rotate: isSubmitHovered ? 90 : 0 }
            }
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center justify-center"
          >
            <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
          </motion.span>
        </motion.button>

        <AnimatePresence>
          {infoModal && (
            <InfoModal
              key={`${infoModal}-${editingItem?.id ?? 'new'}`}
              mode={infoModal}
              defaultSection={activeSection}
              editingItem={editingItem}
              allItems={items}
              onSaveEffect={handleSaveEffect}
              onDeleteEffect={handleDeleteEffect}
              onClose={handleCloseInfoModal}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {contextMenu && (
            <ContextMenu
              target={contextMenu}
              onClose={() => setContextMenu(null)}
              onEditCard={handleStartEdit}
              onCopyCardEffects={handleCopyCardEffects}
              onPreviewCard={setSelectedEffect}
              onDeleteCard={handleDeleteEffect}
              onSubmitEdit={handleOpenCreateModal}
              onFocusSearch={handleFocusSearch}
              onBackToTop={handleScrollTop}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
