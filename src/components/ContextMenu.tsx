import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { EffectItem } from '../types';

export type ContextMenuTarget =
  | { kind: 'page'; x: number; y: number }
  | { kind: 'card'; x: number; y: number; item: EffectItem };

interface ContextMenuProps {
  target: ContextMenuTarget;
  onClose: () => void;
  onEditCard: (item: EffectItem) => void;
  onCopyCardEffects: (item: EffectItem) => void;
  onPreviewCard: (item: EffectItem) => void;
  onDeleteCard: (id: string) => void;
  onSubmitEdit: () => void;
  onFocusSearch: () => void;
  onBackToTop: () => void;
}

export function ContextMenu({
  target,
  onClose,
  onEditCard,
  onCopyCardEffects,
  onPreviewCard,
  onDeleteCard,
  onSubmitEdit,
  onFocusSearch,
  onBackToTop,
}: ContextMenuProps) {
  const shouldReduceMotion = useReducedMotion();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>({
    left: target.x,
    top: target.y,
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Reset confirmation whenever target changes
  useEffect(() => {
    setConfirmingDelete(false);
  }, [target]);

  // Clamp menu inside viewport edges after render
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;

    const padding = 8;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = target.x;
    let top = target.y;

    if (left + rect.width + padding > vw) {
      left = Math.max(padding, vw - rect.width - padding);
    } else if (left < padding) {
      left = padding;
    }

    if (top + rect.height + padding > vh) {
      top = Math.max(padding, vh - rect.height - padding);
    } else if (top < padding) {
      top = padding;
    }

    setPosition({ left, top });
  }, [target.x, target.y, confirmingDelete]);

  // Close on outside click, Escape, or scroll
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    const handleScroll = () => {
      onClose();
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('wheel', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('wheel', handleScroll);
    };
  }, [onClose]);

  const itemClass =
    'w-full text-left px-3 py-1.5 text-[13px] text-[#E6E6E6] hover:bg-[#1C1C1C] hover:text-[#FFFFFF] rounded-[3px] transition-colors cursor-pointer whitespace-nowrap';

  return (
    <motion.div
      ref={menuRef}
      role="menu"
      aria-label="Context menu"
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
      style={{
        position: 'fixed',
        left: position.left,
        top: position.top,
        transformOrigin: 'top left',
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="z-[60] min-w-[184px] rounded-[4px] border border-[#262626] bg-[#111111] p-1 shadow-[0_12px_32px_rgba(0,0,0,0.75)]"
    >
      {target.kind === 'card' ? (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onEditCard(target.item);
              onClose();
            }}
            className={itemClass}
          >
            Edit effect
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCopyCardEffects(target.item);
              onClose();
            }}
            className={itemClass}
          >
            Copy effects
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onPreviewCard(target.item);
              onClose();
            }}
            className={itemClass}
          >
            Preview
          </button>

          <div className="my-1 h-px bg-[#262626]" role="separator" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (!confirmingDelete) {
                setConfirmingDelete(true);
                return;
              }
              onDeleteCard(target.item.id);
              onClose();
            }}
            className={`w-full text-left px-3 py-1.5 text-[13px] rounded-[3px] transition-colors cursor-pointer whitespace-nowrap ${
              confirmingDelete
                ? 'bg-[#2A1414] text-[#F28B82]'
                : 'text-[#E57373] hover:bg-[#1E1414] hover:text-[#F28B82]'
            }`}
          >
            {confirmingDelete ? 'Confirm delete?' : 'Delete'}
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onSubmitEdit();
              onClose();
            }}
            className={itemClass}
          >
            Submit an edit
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onFocusSearch();
              onClose();
            }}
            className={itemClass}
          >
            Focus search
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onBackToTop();
              onClose();
            }}
            className={itemClass}
          >
            Back to top
          </button>
        </>
      )}
    </motion.div>
  );
}
