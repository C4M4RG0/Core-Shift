import { useEffect } from 'react';
import { AppShell } from '@renderer/layouts/AppShell';
import { NAV_ITEMS, type RouteId } from '@renderer/lib/navigation';
import { useAppStore } from '@renderer/stores/useAppStore';
import { OverviewPage } from '@renderer/pages/OverviewPage';
import { OptimizationsPage } from '@renderer/pages/OptimizationsPage';
import { CpuPage, GpuPage, MemoryPage, StoragePage } from '@renderer/pages/HardwarePages';
import { HistoryPage } from '@renderer/pages/HistoryPage';
import { SettingsPage } from '@renderer/pages/SettingsPage';
import { DiagnosticsPage } from '@renderer/pages/DiagnosticsPage';
import { PowerPage } from '@renderer/pages/PowerPage';
import { GamingPage } from '@renderer/pages/GamingPage';
import { NetworkPage } from '@renderer/pages/NetworkPage';
import { ToolsPage } from '@renderer/pages/ToolsPage';
import { BenchmarksPage } from '@renderer/pages/BenchmarksPage';
import {
  AppsPage,
  CleanupPage,
  ProcessesPage,
  ServicesPage,
  StartupPage
} from '@renderer/pages/ManagementPages';
import { UnavailablePage } from '@renderer/pages/UnavailablePage';

export function App() {
  const route = useAppStore((s) => s.route);
  const setRoute = useAppStore((s) => s.setRoute);
  const settings = useAppStore((s) => s.settings);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const pushSample = useAppStore((s) => s.pushSample);

  useEffect(() => {
    void bootstrap();
    const unsubSample = window.coreshift.monitor.onSample(pushSample);
    const unsubNav = window.coreshift.app.onNavigate((r) => {
      if (NAV_ITEMS.some((i) => i.id === r)) {
        setRoute(r as RouteId);
      }
    });
    return () => {
      unsubSample();
      unsubNav();
    };
  }, [bootstrap, pushSample, setRoute]);

  useEffect(() => {
    const resolvedTheme =
      settings.theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : settings.theme;
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.reducedMotion = String(settings.reducedMotion);
    root.style.setProperty('--accent', settings.accent);
  }, [settings.theme, settings.accent, settings.reducedMotion]);

  const activeNav = NAV_ITEMS.find((i) => i.id === route) ?? NAV_ITEMS[0]!;

  const renderPage = () => {
    if (!activeNav.available) return <UnavailablePage item={activeNav} />;
    switch (route) {
      case 'overview':
        return <OverviewPage />;
      case 'optimizations':
        return <OptimizationsPage />;
      case 'gaming':
        return <GamingPage />;
      case 'privacy':
        return <OptimizationsPage defaultCategories={['privacy', 'suggestions', 'search']} titleOverride="Central de Privacidade e Sugestões" />;
      case 'cpu':
        return <CpuPage />;
      case 'gpu':
        return <GpuPage />;
      case 'memory':
        return <MemoryPage />;
      case 'storage':
        return <StoragePage />;
      case 'network':
        return <NetworkPage />;
      case 'processes':
        return <ProcessesPage />;
      case 'services':
        return <ServicesPage />;
      case 'startup':
        return <StartupPage />;
      case 'apps':
        return <AppsPage debloatMode={false} />;
      case 'debloat':
        return <AppsPage debloatMode={true} />;
      case 'cleanup':
        return <CleanupPage />;
      case 'history':
        return <HistoryPage />;
      case 'diagnostics':
        return <DiagnosticsPage />;
      case 'power':
        return <PowerPage />;
      case 'tools':
        return <ToolsPage />;
      case 'benchmarks':
        return <BenchmarksPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <UnavailablePage item={activeNav} />;
    }
  };

  return <AppShell>{renderPage()}</AppShell>;
}
