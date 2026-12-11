import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { CaretCoordinates } from '../hooks/useCaretCoordinates';

export type TextCaseMode = 'upper' | 'title' | 'lower';

interface CaretTextFormatterProps {
  isOpen: boolean;
  isIdle: boolean;
  caret: CaretCoordinates | null;
  activeMode: TextCaseMode | null;
  onSelectMode: (mode: TextCaseMode) => void;
}

const FORMAT_OPTIONS: Array<{ mode: TextCaseMode; label: string }> = [
  { mode: 'upper', label: 'CAPS' },
  { mode: 'title', label: 'Title Case' },
  { mode: 'lower', label: 'lowercase' },
];

export function CaretTextFormatter({
  isOpen,
  isIdle,
  caret,
  activeMode,
  onSelectMode,
}: CaretTextFormatterProps) {
  const shouldReduceMotion = useReducedMotion();
  const pillRef = useRef<HTMLDivElement>(null);
  const [pillSize, setPillSize] = useState<{ width: number; height: number }>({
    width: 196,
    height: 30,
  });

  useLayoutEffect(() => {
    if (!isOpen || !pillRef.current) return;
    const rect = pillRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setPillSize((prev) =>
        Math.abs(prev.width - rect.width) > 1 ||
        Math.abs(prev.height - rect.height) > 1
          ? { width: rect.width, height: rect.height }
          : prev
      );
    }
  }, [isOpen, activeMode]);

  if (typeof document === 'undefined') return null;

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const gap = 9;
  const margin = 10;

  let targetX = 0;
  let targetY = 0;
  let flippedBelow = false;

  if (caret) {
    const centeredX = caret.left - pillSize.width / 2;
    targetX = Math.max(
      margin,
      Math.min(centeredX, viewportW - pillSize.width - margin)
    );

    const aboveY = caret.top - pillSize.height - gap;
    if (aboveY < margin) {
      targetY = caret.top + caret.lineHeight + gap;
      flippedBelow = true;
    } else {
      targetY = aboveY;
    }
  }

  const visible = isOpen && Boolean(caret) && !isIdle;
  const idleDrift = flippedBelow ? -4 : 4;

  return createPortal(
    <AnimatePresence>
      {isOpen && caret && (
        <motion.div
          ref={pillRef}
          role="toolbar"
          aria-label="Text case formatter"
          initial={{
            opacity: 0,
            x: targetX,
            y: targetY + idleDrift,
          }}
          animate={{
            opacity: visible ? 1 : 0,
            x: targetX,
            y: visible ? targetY : targetY + idleDrift,
          }}
          exit={{
            opacity: 0,
            y: targetY + idleDrift,
            transition: { duration: shouldReduceMotion ? 0.05 : 0.14 },
          }}
          transition={
            shouldReduceMotion
              ? { duration: 0.05 }
              : {
                  x: { type: 'spring', stiffness: 520, damping: 38 },
                  y: { type: 'spring', stiffness: 520, damping: 38 },
                  opacity: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
                }
          }
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            zIndex: 100,
            pointerEvents: visible ? 'auto' : 'none',
          }}
          className="flex items-center gap-0.5 rounded-[6px] border border-[#262626] bg-[#111111] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.75)] select-none"
        >
          {FORMAT_OPTIONS.map(({ mode, label }) => {
            const isActive = activeMode === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={isActive}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSelectMode(mode)}
                className={`px-2 py-1 rounded-[4px] text-[11px] font-medium leading-none tracking-[0.01em] transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#262626] text-[#F2F2F2]'
                    : 'text-[#8A8A8A] hover:text-[#F2F2F2] hover:bg-[#1A1A1A]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
