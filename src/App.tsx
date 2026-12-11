import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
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
import {
  deleteEffectInSupabase,
  EFFECTS_TABLE,
  fetchEffectsFromSupabase,
  insertEffectInSupabase,
  isSupabaseConfigured,
  rowToEffectItem,
  supabase,
  updateEffectInSupabase,
  type SupabaseEffectRow,
} from './lib/supabase';
import { toTitleCase } from './lib/mediaUtils';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { CategoryRow } from './components/CategoryRow';
import { EffectCard } from './components/EffectCard';
import { EffectModal } from './components/EffectModal';
import { InfoModal } from './components/InfoModal';
import { ContextMenu, type ContextMenuTarget } from './components/ContextMenu';

function getStarterItems(): EffectItem[] {
  return (EFFECTS_DATA as EffectItem[]).map((item) => ({
    ...item,
    section: toTitleCase(item.section || SECTIONS[0]),
  }));
}

export default function App() {
  const shouldReduceMotion = useReducedMotion();
  const gridRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lenisRef = useRef<Lenis | null>(null);

  const [items, setItems] = useState<EffectItem[]>(() =>
    isSupabaseConfigured ? [] : getStarterItems()
  );
  const [isInitialLoaded, setIsInitialLoaded] = useState(!isSupabaseConfigured);
  const [activeSection, setActiveSection] = useState<SectionName>(SECTIONS[0]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEffect, setSelectedEffect] = useState<EffectItem | null>(null);
  const [infoModal, setInfoModal] = useState<'about' | 'submit' | null>(null);
  const [editingItem, setEditingItem] = useState<EffectItem | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);

  const isAnyModalOpen = Boolean(selectedEffect || infoModal);

  // Fetch initial cards from Supabase `effects` table & subscribe to Realtime postgres_changes
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setItems(getStarterItems());
      setIsInitialLoaded(true);
      return;
    }

    let cancelled = false;

    fetchEffectsFromSupabase()
      .then((rows) => {
        if (cancelled) return;
        setItems(rows);
        if (rows[0]?.section) {
          setActiveSection(rows[0].section);
        }
        setIsInitialLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Graceful fallback to starter cards if Supabase table is unreachable
        setItems(getStarterItems());
        setIsInitialLoaded(true);
      });

    const channel = supabase
      .channel('public:effects')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: EFFECTS_TABLE },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const incoming = rowToEffectItem(payload.new as SupabaseEffectRow);
            setItems((prev) => [
              incoming,
              ...prev.filter((item) => item.id !== incoming.id),
            ]);
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const updated = rowToEffectItem(payload.new as SupabaseEffectRow);
            setItems((prev) =>
              prev.map((item) => (item.id === updated.id ? updated : item))
            );
            setSelectedEffect((prev) =>
              prev?.id === updated.id ? updated : prev
            );
            setEditingItem((prev) =>
              prev?.id === updated.id ? updated : prev
            );
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const deletedId = (payload.old as { id?: string }).id;
            if (!deletedId) return;
            setItems((prev) => prev.filter((item) => item.id !== deletedId));
            setSelectedEffect((prev) =>
              prev?.id === deletedId ? null : prev
            );
            setEditingItem((prev) => (prev?.id === deletedId ? null : prev));
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase?.removeChannel(channel);
    };
  }, []);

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

    return ordered.length > 0 ? ordered : SECTIONS;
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

  const handleSaveEffect = async (
    savedItem: EffectItem,
    isEditing: boolean
  ) => {
    if (isSupabaseConfigured) {
      if (isEditing) {
        const updated = await updateEffectInSupabase(savedItem);
        setItems((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        setActiveSection(updated.section);
      } else {
        const inserted = await insertEffectInSupabase(savedItem);
        setItems((prev) => [
          inserted,
          ...prev.filter((item) => item.id !== inserted.id),
        ]);
        setActiveSection(inserted.section);
      }
      setSearchQuery('');
      return;
    }

    // Local fallback when Supabase env vars are not set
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

  const handleDeleteEffect = useCallback(async (id: string) => {
    if (isSupabaseConfigured) {
      await deleteEffectInSupabase(id);
    }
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
              {!isInitialLoaded ? (
                <div className="py-24" />
              ) : (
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
                    ) : items.length === 0 ? (
                      <div className="py-24 text-center border-t border-[#1C1C1C]">
                        <p className="text-[14px] text-[#8A8A8A]">
                          No edits submitted yet.
                        </p>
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
              )}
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
              onDeleteCard={(id) => {
                void handleDeleteEffect(id);
              }}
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
