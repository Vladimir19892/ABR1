import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SafeArea, SystemBarsStyle, SystemBarsType } from '@capacitor-community/safe-area';

interface NativeCapacitorBridgeOptions {
  isAuthScreen: boolean;
  onNavigateBack: () => boolean;
}

export function useNativeCapacitorBridge({
  isAuthScreen,
  onNavigateBack,
}: NativeCapacitorBridgeOptions): void {
  const onNavigateBackRef = useRef(onNavigateBack);
  onNavigateBackRef.current = onNavigateBack;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void SafeArea.setSystemBarsStyle({
      style: isAuthScreen ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      type: SystemBarsType.StatusBar,
    }).catch(() => {});

    void SafeArea.setSystemBarsStyle({
      style: SystemBarsStyle.Light,
      type: SystemBarsType.NavigationBar,
    }).catch(() => {});
  }, [isAuthScreen]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    let removeListener: (() => Promise<void>) | null = null;

    void App.addListener('backButton', ({ canGoBack }) => {
      const openDialog = document.querySelector('[role="dialog"]');
      if (openDialog) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }

      if (onNavigateBackRef.current()) {
        return;
      }

      if (canGoBack) {
        window.history.back();
        return;
      }

      void App.minimizeApp().catch(() => {});
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      removeListener = () => handle.remove();
    });

    return () => {
      cancelled = true;
      if (removeListener) {
        void removeListener();
      }
    };
  }, []);
}
