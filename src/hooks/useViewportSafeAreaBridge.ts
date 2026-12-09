import { useEffect } from 'react';

const NON_KEYBOARD_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'hidden',
  'image',
]);

function isEditableElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return !el.disabled && !('readOnly' in el && el.readOnly);
  }
  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.readOnly) return false;
    return !NON_KEYBOARD_INPUT_TYPES.has((el.type || 'text').toLowerCase());
  }
  return false;
}

export function useViewportSafeAreaBridge(): void {
  useEffect(() => {
    const root = document.documentElement;
    let lastWidth = window.innerWidth;
    let baselineHeight = Math.max(window.innerHeight, root.clientHeight);
    let lastVisibleHeight = window.visualViewport?.height ?? window.innerHeight;
    let scrollTimer: number | null = null;
    let focusOutTimer: number | null = null;

    const ensureFocusedInputVisible = (target: EventTarget | null, delayMs = 120) => {
      if (!isEditableElement(target instanceof Element ? target : null)) return;
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      scrollTimer = window.setTimeout(() => {
        scrollTimer = null;
        if (document.activeElement !== target || !(target instanceof HTMLElement)) return;
        const vvHeight = window.visualViewport?.height ?? window.innerHeight;
        const rect = target.getBoundingClientRect();
        const safeTop = parseFloat(getComputedStyle(root).getPropertyValue('--abr1-safe-top')) || 0;
        const inModal = Boolean(target.closest('.abr1-modal-panel'));
        const stickyHeader = inModal ? null : document.querySelector('header.abr1-header-bar');
        const headerRect = stickyHeader instanceof HTMLElement ? stickyHeader.getBoundingClientRect() : null;
        const headerClearance =
          headerRect && headerRect.height > 0 && headerRect.bottom > 0
            ? headerRect.bottom + 12
            : safeTop + 12;
        if (rect.top < headerClearance || rect.bottom > vvHeight - 24) {
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }, delayMs);
    };

    const syncViewportState = () => {
      const currentWidth = window.innerWidth;
      if (Math.abs(currentWidth - lastWidth) > 40) {
        lastWidth = currentWidth;
        baselineHeight = Math.max(window.innerHeight, root.clientHeight);
      }

      const vv = window.visualViewport;
      const scale = vv?.scale ?? 1;
      const visibleHeight = vv && scale <= 1.05 ? vv.height : window.innerHeight;
      const prevVisible = lastVisibleHeight;
      lastVisibleHeight = visibleHeight;

      if (visibleHeight > 0 && scale <= 1.05) {
        root.style.setProperty('--abr1-visual-vh', `${Math.round(visibleHeight)}px`);
      } else {
        root.style.removeProperty('--abr1-visual-vh');
      }

      const activeEditable = isEditableElement(document.activeElement);
      const shrinkFromInner = vv ? window.innerHeight - vv.height : 0;
      const shrinkFromBaseline = vv ? baselineHeight - vv.height : 0;

      if (!activeEditable && scale <= 1.05 && (!vv || vv.height >= window.innerHeight - 20)) {
        baselineHeight = Math.max(baselineHeight, window.innerHeight, root.clientHeight);
      }

      const keyboardOpen =
        activeEditable &&
        scale <= 1.05 &&
        (shrinkFromInner >= 110 || shrinkFromBaseline >= 130);

      if (keyboardOpen) {
        root.dataset.abr1KbOpen = 'true';
        if (visibleHeight < prevVisible - 24) {
          ensureFocusedInputVisible(document.activeElement, 30);
        }
      } else {
        delete root.dataset.abr1KbOpen;
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
      syncViewportState();
      ensureFocusedInputVisible(e.target, 120);
    };

    const onFocusOut = () => {
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
      }
      focusOutTimer = window.setTimeout(() => {
        focusOutTimer = null;
        syncViewportState();
      }, 180);
    };

    syncViewportState();

    window.addEventListener('resize', syncViewportState, { passive: true });
    window.addEventListener('orientationchange', syncViewportState, { passive: true });
    window.addEventListener('focusin', onFocusIn, { passive: true });
    window.addEventListener('focusout', onFocusOut, { passive: true });
    window.visualViewport?.addEventListener('resize', syncViewportState, { passive: true });
    window.visualViewport?.addEventListener('scroll', syncViewportState, { passive: true });

    return () => {
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      if (focusOutTimer !== null) {
        window.clearTimeout(focusOutTimer);
      }
      window.removeEventListener('resize', syncViewportState);
      window.removeEventListener('orientationchange', syncViewportState);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
      window.visualViewport?.removeEventListener('resize', syncViewportState);
      window.visualViewport?.removeEventListener('scroll', syncViewportState);
      root.style.removeProperty('--abr1-visual-vh');
      delete root.dataset.abr1KbOpen;
    };
  }, []);
}
