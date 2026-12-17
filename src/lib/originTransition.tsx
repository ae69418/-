import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface OriginSnapshot {
  xPct: number;
  yPct: number;
  dx: number;
  dy: number;
  capturedAt: number;
}

const DEFAULT_ORIGIN: OriginSnapshot = {
  xPct: 50,
  yPct: 45,
  dx: 0,
  dy: 20,
  capturedAt: 0,
};

let latestOrigin: OriginSnapshot = { ...DEFAULT_ORIGIN };
let listenerInstalled = false;
const scrollMemory = new Map<string, number>();

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function recordFromRect(rect: DOMRect | { left: number; top: number; width: number; height: number }): void {
  const vw = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const xPct = clamp((cx / vw) * 100, 10, 90);
  const yPct = clamp((cy / vh) * 100, 10, 90);
  const dx = clamp((cx - vw / 2) * 0.28, -90, 90);
  const dy = clamp((cy - vh / 2) * 0.28, -110, 110);
  latestOrigin = { xPct, yPct, dx, dy, capturedAt: Date.now() };
}

function getScrollContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.getElementById('app-scroll-root');
}

export function getAppScrollTop(): number {
  const root = getScrollContainer();
  if (root) return root.scrollTop;
  return typeof window !== 'undefined' ? window.scrollY : 0;
}

export function scrollAppToTop(top = 0): void {
  const root = getScrollContainer();
  if (root) {
    root.scrollTo({ top, behavior: 'auto' });
    return;
  }
  if (typeof window !== 'undefined') {
    window.scrollTo({ top, behavior: 'auto' });
  }
}

function spawnButtonRipple(btn: HTMLElement, clientX?: number, clientY?: number): void {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  if (!btn.classList.contains('btn') || (btn as HTMLButtonElement).disabled) return;
  const rect = btn.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const size = Math.max(rect.width, rect.height);
  const cx = typeof clientX === 'number' && clientX > 0 ? clientX - rect.left : rect.width / 2;
  const cy = typeof clientY === 'number' && clientY > 0 ? clientY - rect.top : rect.height / 2;
  const wave = document.createElement('span');
  wave.className = 'btn-ripple-wave';
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${cx - size / 2}px`;
  wave.style.top = `${cy - size / 2}px`;
  btn.appendChild(wave);
  window.setTimeout(() => {
    wave.remove();
  }, 480);
}

export function initOriginTracker(): void {
  if (listenerInstalled || typeof document === 'undefined') return;
  listenerInstalled = true;

  const handlePointer = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const interactive = target.closest(
      '[data-origin-card], button, [role="button"], a',
    ) as HTMLElement | null;
    if (interactive) {
      recordFromRect(interactive.getBoundingClientRect());
      if ('clientX' in e && 'clientY' in e) {
        const pe = e as PointerEvent;
        spawnButtonRipple(interactive, pe.clientX, pe.clientY);
      } else {
        spawnButtonRipple(interactive);
      }
    } else if ('clientX' in e && 'clientY' in e) {
      const pe = e as PointerEvent;
      recordFromRect({ left: pe.clientX - 16, top: pe.clientY - 16, width: 32, height: 32 });
    }
  };

  document.addEventListener('pointerdown', handlePointer, { capture: true, passive: true });
}

export function captureOriginFromEvent(e?: { currentTarget?: HTMLElement | null; clientX?: number; clientY?: number }): void {
  if (e?.currentTarget && typeof e.currentTarget.getBoundingClientRect === 'function') {
    recordFromRect(e.currentTarget.getBoundingClientRect());
    return;
  }
  if (typeof e?.clientX === 'number' && typeof e?.clientY === 'number') {
    recordFromRect({ left: e.clientX - 20, top: e.clientY - 20, width: 40, height: 40 });
  }
}

export function getRecentOrigin(): OriginSnapshot {
  if (Date.now() - latestOrigin.capturedAt > 4000) {
    return { ...DEFAULT_ORIGIN, capturedAt: Date.now() };
  }
  return latestOrigin;
}

export function saveScrollPosition(key: string): void {
  if (typeof window === 'undefined') return;
  scrollMemory.set(key, getAppScrollTop());
}

export function restoreScrollPosition(key: string): void {
  if (typeof window === 'undefined') return;
  const saved = scrollMemory.get(key);
  if (typeof saved === 'number') {
    scrollMemory.delete(key);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scrollAppToTop(saved);
      });
    });
  }
}

export function getOriginStyleVars(origin: OriginSnapshot): React.CSSProperties {
  return {
    '--origin-x': `${origin.xPct.toFixed(1)}%`,
    '--origin-y': `${origin.yPct.toFixed(1)}%`,
    '--origin-dx': `${origin.dx.toFixed(1)}px`,
    '--origin-dy': `${origin.dy.toFixed(1)}px`,
  } as React.CSSProperties;
}

/**
 * Wraps drill-down / detail pages (Section page, Student file, Tuition detail, Teacher sub-screens)
 * so opening expands smoothly from the tapped card origin and pressing Back reverses smoothly & restores scroll.
 */
export function OriginExpandPanel({
  transitionKey,
  scrollRestoreKey,
  closing = false,
  className = '',
  children,
}: {
  transitionKey: string;
  scrollRestoreKey?: string;
  closing?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const originRef = useRef<OriginSnapshot>(getRecentOrigin());

  useLayoutEffect(() => {
    originRef.current = getRecentOrigin();
    if (typeof window !== 'undefined' && scrollRestoreKey) {
      if (!scrollMemory.has(scrollRestoreKey)) {
        scrollMemory.set(scrollRestoreKey, getAppScrollTop());
      }
      scrollAppToTop(0);
    }
  }, [transitionKey, scrollRestoreKey]);

  const style = getOriginStyleVars(originRef.current);

  return (
    <div
      key={transitionKey}
      style={style}
      className={`${closing ? 'origin-collapse' : 'origin-expand'} ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Helper hook for parent views that transition smoothly back from a detail screen and restore scroll.
 */
export function useOriginBackTransition(scrollKey: string) {
  const [closing, setClosing] = useState(false);

  const openWithScrollSave = useCallback(
    (e?: { currentTarget?: HTMLElement | null }, action?: () => void) => {
      if (e) captureOriginFromEvent(e);
      saveScrollPosition(scrollKey);
      setClosing(false);
      action?.();
    },
    [scrollKey],
  );

  const closeWithReverse = useCallback(
    (onUnmountDetail: () => void) => {
      if (closing) return;
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        onUnmountDetail();
        restoreScrollPosition(scrollKey);
        return;
      }
      setClosing(true);
      window.setTimeout(() => {
        setClosing(false);
        onUnmountDetail();
        restoreScrollPosition(scrollKey);
      }, 210);
    },
    [closing, scrollKey],
  );

  return { closing, openWithScrollSave, closeWithReverse };
}

/**
 * Smooth open/collapse state for BottomSheet, ConfirmModal, ReportCardPdfModal, Lightbox.
 */
export function useOriginDialog(open: boolean, onClose: () => void) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const originRef = useRef<OriginSnapshot>(getRecentOrigin());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    initOriginTracker();
  }, []);

  useEffect(() => {
    if (open) {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      originRef.current = getRecentOrigin();
      setClosing(false);
      setRendered(true);
    } else if (rendered) {
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        setRendered(false);
        setClosing(false);
        return;
      }
      setClosing(true);
      timerRef.current = window.setTimeout(() => {
        setRendered(false);
        setClosing(false);
        timerRef.current = null;
      }, 200);
    }
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [open, rendered]);

  const requestClose = useCallback(() => {
    if (closing) return;
    onClose();
  }, [closing, onClose]);

  return {
    rendered,
    closing,
    style: getOriginStyleVars(originRef.current),
    requestClose,
  };
}
