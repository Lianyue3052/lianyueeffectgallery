import { useCallback, useLayoutEffect, useState } from 'react';

export interface CaretCoordinates {
  left: number;
  top: number;
  lineHeight: number;
  inputRect: DOMRect;
}

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'letterSpacing',
  'wordSpacing',
  'textIndent',
  'textTransform',
  'textAlign',
  'lineHeight',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'tabSize',
] as const;

let sharedMirrorDiv: HTMLDivElement | null = null;

function getMirrorDiv(): HTMLDivElement {
  if (!sharedMirrorDiv) {
    sharedMirrorDiv = document.createElement('div');
    sharedMirrorDiv.setAttribute('aria-hidden', 'true');
    sharedMirrorDiv.style.position = 'fixed';
    sharedMirrorDiv.style.top = '-9999px';
    sharedMirrorDiv.style.left = '-9999px';
    sharedMirrorDiv.style.visibility = 'hidden';
    sharedMirrorDiv.style.pointerEvents = 'none';
    sharedMirrorDiv.style.overflow = 'hidden';
    document.body.appendChild(sharedMirrorDiv);
  }
  return sharedMirrorDiv;
}

export function measureElementCaret(
  element: HTMLInputElement | HTMLTextAreaElement
): CaretCoordinates | null {
  if (!element.isConnected) return null;

  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const computed = window.getComputedStyle(element);
  const mirror = getMirrorDiv();
  const isTextarea = element.tagName === 'TEXTAREA';

  for (const prop of MIRROR_STYLE_PROPS) {
    mirror.style[prop] = computed[prop];
  }

  mirror.style.borderStyle = 'solid';
  mirror.style.width = `${rect.width}px`;

  if (isTextarea) {
    mirror.style.height = 'auto';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = 'break-word';
    mirror.style.wordBreak = computed.wordBreak;
  } else {
    mirror.style.height = 'auto';
    mirror.style.whiteSpace = 'pre';
    mirror.style.overflowWrap = 'normal';
    mirror.style.wordBreak = 'normal';
  }

  const selectionIndex = element.selectionStart ?? element.value.length;
  const textBeforeCaret = element.value.slice(0, selectionIndex);

  mirror.textContent = textBeforeCaret;

  const markerSpan = document.createElement('span');
  markerSpan.textContent = element.value.slice(selectionIndex, selectionIndex + 1) || '\u200b';
  mirror.appendChild(markerSpan);

  const fontSize = parseFloat(computed.fontSize) || 13;
  const parsedLineHeight = parseFloat(computed.lineHeight);
  const lineHeight = Number.isFinite(parsedLineHeight)
    ? parsedLineHeight
    : markerSpan.offsetHeight || Math.round(fontSize * 1.35);

  const rawLeft = rect.left + markerSpan.offsetLeft - element.scrollLeft;
  const paddingLeft = parseFloat(computed.paddingLeft) || 0;
  const paddingRight = parseFloat(computed.paddingRight) || 0;
  const clampedLeft = Math.max(
    rect.left + paddingLeft,
    Math.min(rawLeft, rect.right - paddingRight)
  );

  let top: number;
  if (isTextarea) {
    const rawTop = rect.top + markerSpan.offsetTop - element.scrollTop;
    const paddingTop = parseFloat(computed.paddingTop) || 0;
    const paddingBottom = parseFloat(computed.paddingBottom) || 0;
    top = Math.max(
      rect.top + paddingTop,
      Math.min(rawTop, rect.bottom - paddingBottom - lineHeight)
    );
  } else {
    // Single-line <input> vertically centers its text line inside the input height
    top = rect.top + Math.max(0, (rect.height - lineHeight) / 2);
  }

  return {
    left: clampedLeft,
    top,
    lineHeight,
    inputRect: rect,
  };
}

/**
 * Tracks exact viewport pixel coordinates of the active caret inside an <input> or <textarea>.
 */
export function useCaretCoordinates(
  element: HTMLInputElement | HTMLTextAreaElement | null,
  measureTrigger: number
): CaretCoordinates | null {
  const [coords, setCoords] = useState<CaretCoordinates | null>(null);

  const update = useCallback(() => {
    if (!element) {
      setCoords(null);
      return;
    }
    setCoords(measureElementCaret(element));
  }, [element]);

  useLayoutEffect(() => {
    update();
  }, [update, measureTrigger]);

  useLayoutEffect(() => {
    if (!element) return;

    const handleScrollOrResize = () => {
      update();
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    element.addEventListener('scroll', handleScrollOrResize);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      element.removeEventListener('scroll', handleScrollOrResize);
    };
  }, [element, update]);

  return coords;
}
