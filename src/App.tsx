import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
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
  deleteCardFromDb,
  exportDatabaseToJson,
  importDatabaseFromJson,
  initAndLoadCards,
  sanitizeCardItem,
  saveCardToDb,
} from './lib/db';
import { toTitleCase } from './lib/mediaUtils';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { CategoryRow } from './components/CategoryRow';
import { EffectCard } from './components/EffectCard';
import { EffectModal } from './components/EffectModal';
import { InfoModal } from './components/InfoModal';
import { ContextMenu, type ContextMenuTarget } from './components/ContextMenu';

export default function App() {
  const shouldReduceMotion = useReducedMotion();
  const gridRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<EffectItem[]>([]);
  const [isDbLoaded, setIsDbLoaded] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionName>(SECTIONS[0]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEffect, setSelectedEffect] = useState<EffectItem | null>(null);
  const [infoModal, setInfoModal] = useState<'about' | 'submit' | null>(null);
  const [editingItem, setEditingItem] = useState<EffectItem | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);
  const [dbStatusMessage, setDbStatusMessage] = useState<string | null>(null);

  const isAnyModalOpen = Boolean(selectedEffect || infoModal);

  // Hydrate gallery cards from EffectsGalleryDB (seeding starter cards only on first launch)
  useEffect(() => {
    let cancelled = false;

    initAndLoadCards(EFFECTS_DATA)
      .then((hydrated) => {
        if (cancelled) return;
        setItems(hydrated);
        if (hydrated[0]?.section) {
          setActiveSection(hydrated[0].section);
        }
        setIsDbLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setItems(EFFECTS_DATA.map((item) => sanitizeCardItem(item)));
        setIsDbLoaded(true);
      });

    return () => {
      cancelled = true;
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
    void saveCardToDb(savedItem, isEditing);
  };

  const handleDeleteEffect = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setSelectedEffect((prev) => (prev?.id === id ? null : prev));
    setEditingItem((prev) => (prev?.id === id ? null : prev));
    void deleteCardFromDb(id);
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

  const showTimedDbStatus = useCallback((message: string) => {
    setDbStatusMessage(message);
    window.setTimeout(() => {
      setDbStatusMessage((current) => (current === message ? null : current));
    }, 2400);
  }, []);

  const handleExportDatabase = async () => {
    try {
      const json = await exportDatabaseToJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `effects-gallery-db-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      showTimedDbStatus('Exported');
    } catch {
      showTimedDbStatus('Export failed');
    }
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const importedCards = await importDatabaseFromJson(text);
      setItems(importedCards);
      if (importedCards[0]?.section) {
        setActiveSection(importedCards[0].section);
      }
      setSearchQuery('');
      showTimedDbStatus(`Imported ${importedCards.length} cards`);
    } catch {
      showTimedDbStatus('Invalid backup file');
    }
  };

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
        className="min-h-screen bg-black text-[#F2F2F2] flex flex-col"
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
              {!isDbLoaded ? (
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
                          No edits saved yet.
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

        {/* Minimal footer with Export DB / Import DB backup control */}
        <footer className="w-full max-w-[1440px] mx-auto px-6 md:px-12 lg:px-16 pb-10 pr-24 sm:pr-16">
          <div className="pt-6 border-t border-[#1C1C1C] flex flex-wrap items-center justify-between gap-4 text-[12px] text-[#8A8A8A]">
            <span>Edit Gallery</span>

            <div className="flex items-center gap-4">
              {dbStatusMessage && (
                <span className="text-[#F2F2F2]">{dbStatusMessage}</span>
              )}
              <button
                type="button"
                onClick={() => void handleExportDatabase()}
                className="hover:text-[#F2F2F2] transition-colors cursor-pointer"
              >
                Export DB
              </button>
              <span aria-hidden="true" className="text-[#2E2E2E]">
                /
              </span>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="hover:text-[#F2F2F2] transition-colors cursor-pointer"
              >
                Import DB
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFileChange(e)}
                className="sr-only"
              />
            </div>
          </div>
        </footer>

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
