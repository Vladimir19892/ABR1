import { useEffect, useState } from 'react';

interface SafeAreaMetricsSnapshot {
  safeTop: string;
  safeBottom: string;
  safeLeft: string;
  safeRight: string;
  resolvedTop: string;
  resolvedBottom: string;
  innerWidth: number;
  innerHeight: number;
  clientHeight: number;
  visualHeight: number | null;
  devicePixelRatio: number;
  displayMode: string;
  kbOpen: boolean;
}

function detectDisplayMode(): string {
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return 'ios-standalone';
  if (window.matchMedia?.('(display-mode: standalone)').matches) return 'standalone';
  if (window.matchMedia?.('(display-mode: fullscreen)').matches) return 'fullscreen';
  if (window.matchMedia?.('(display-mode: minimal-ui)').matches) return 'minimal-ui';
  const ua = navigator.userAgent || '';
  if (/; wv\)/i.test(ua)) return 'android-webview';
  return 'browser';
}

function readSafeAreaProbe(): SafeAreaMetricsSnapshot {
  const probe = document.createElement('div');
  probe.className = 'abr1-safe-probe';
  document.body.appendChild(probe);

  const probeStyle = getComputedStyle(probe);
  const snapshot: SafeAreaMetricsSnapshot = {
    safeTop: probeStyle.paddingTop,
    safeBottom: probeStyle.paddingBottom,
    safeLeft: probeStyle.paddingLeft,
    safeRight: probeStyle.paddingRight,
    resolvedTop: probeStyle.marginTop || '0px',
    resolvedBottom: probeStyle.marginBottom || '0px',
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    clientHeight: document.documentElement.clientHeight,
    visualHeight: window.visualViewport ? Math.round(window.visualViewport.height) : null,
    devicePixelRatio: Number((window.devicePixelRatio || 1).toFixed(2)),
    displayMode: detectDisplayMode(),
    kbOpen: document.documentElement.dataset.abr1KbOpen === 'true',
  };

  probe.remove();
  return snapshot;
}

export function SafeAreaDiagnosticsOverlay() {
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (!import.meta.env.DEV) return false;
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('safeAreaDebug') === '1') return true;
      return window.localStorage.getItem('abr1_safe_debug') === '1';
    } catch {
      return false;
    }
  });
  const [metrics, setMetrics] = useState<SafeAreaMetricsSnapshot | null>(null);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        setEnabled((prev) => {
          const next = !prev;
          try {
            window.localStorage.setItem('abr1_safe_debug', next ? '1' : '0');
          } catch {
            // ignore
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV || !enabled) return;
    const update = () => setMetrics(readSafeAreaProbe());
    update();
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update, { passive: true });
    window.visualViewport?.addEventListener('resize', update, { passive: true });
    const timer = window.setInterval(update, 600);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.clearInterval(timer);
    };
  }, [enabled]);

  if (!import.meta.env.DEV || !enabled || !metrics) {
    return null;
  }

  return (
    <aside
      data-testid="abr1-safe-diagnostics"
      dir="ltr"
      className="fixed z-50 top-2 end-2 max-w-[270px] rounded-xl bg-primary/95 text-white border border-white/20 shadow-xl p-2.5 text-[10px] font-mono leading-snug pointer-events-auto abr1-safe-diag-panel"
    >
      <div className="flex items-center justify-between gap-2 pb-1 mb-1 border-b border-white/20 font-semibold">
        <span>DEV Safe Area</span>
        <button
          type="button"
          onClick={() => {
            try {
              window.localStorage.setItem('abr1_safe_debug', '0');
            } catch {
              // ignore
            }
            setEnabled(false);
          }}
          className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 cursor-pointer"
          aria-label="Close Safe Area diagnostics"
        >
          ×
        </button>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 tabular-nums">
        <span>env top/bot:</span>
        <span>{metrics.safeTop} / {metrics.safeBottom}</span>
        <span>env l/r:</span>
        <span>{metrics.safeLeft} / {metrics.safeRight}</span>
        <span>resolved t/b:</span>
        <span>{metrics.resolvedTop} / {metrics.resolvedBottom}</span>
        <span>viewport:</span>
        <span>{metrics.innerWidth}×{metrics.innerHeight}</span>
        <span>innerH/clientH:</span>
        <span>{metrics.innerHeight} / {metrics.clientHeight}</span>
        <span>visualH:</span>
        <span>{metrics.visualHeight ?? 'n/a'}</span>
        <span>dpr / mode:</span>
        <span>{metrics.devicePixelRatio} / {metrics.displayMode}</span>
        <span>keyboard:</span>
        <span>{metrics.kbOpen ? 'open' : 'closed'}</span>
      </div>
    </aside>
  );
}
