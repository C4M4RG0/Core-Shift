import { lazy, Suspense, useEffect } from 'react';
import { AppShell } from '@renderer/layouts/AppShell';
import { NAV_ITEMS, type RouteId } from '@renderer/lib/navigation';
import { useAppStore } from '@renderer/stores/useAppStore';
import { ErrorBoundary } from '@renderer/components/ErrorBoundary';
import { OverviewPage } from '@renderer/pages/OverviewPage';
import { UnavailablePage } from '@renderer/pages/UnavailablePage';

const OptimizationsPage = lazy(() =>
  import('@renderer/pages/OptimizationsPage').then((m) => ({ default: m.OptimizationsPage }))
);
const GamingPage = lazy(() =>
  import('@renderer/pages/GamingPage').then((m) => ({ default: m.GamingPage }))
);
const CpuPage = lazy(() =>
  import('@renderer/pages/HardwarePages').then((m) => ({ default: m.CpuPage }))
);
const GpuPage = lazy(() =>
  import('@renderer/pages/HardwarePages').then((m) => ({ default: m.GpuPage }))
);
const MemoryPage = lazy(() =>
  import('@renderer/pages/HardwarePages').then((m) => ({ default: m.MemoryPage }))
);
const StoragePage = lazy(() =>
  import('@renderer/pages/HardwarePages').then((m) => ({ default: m.StoragePage }))
);
const NetworkPage = lazy(() =>
  import('@renderer/pages/NetworkPage').then((m) => ({ default: m.NetworkPage }))
);
const ProcessesPage = lazy(() =>
  import('@renderer/pages/ManagementPages').then((m) => ({ default: m.ProcessesPage }))
);
const ServicesPage = lazy(() =>
  import('@renderer/pages/ManagementPages').then((m) => ({ default: m.ServicesPage }))
);
const StartupPage = lazy(() =>
  import('@renderer/pages/ManagementPages').then((m) => ({ default: m.StartupPage }))
);
const AppsPage = lazy(() =>
  import('@renderer/pages/ManagementPages').then((m) => ({ default: m.AppsPage }))
);
const DriversPage = lazy(() =>
  import('@renderer/pages/DriversPage').then((m) => ({ default: m.DriversPage }))
);
const CleanupPage = lazy(() =>
  import('@renderer/pages/ManagementPages').then((m) => ({ default: m.CleanupPage }))
);
const PowerPage = lazy(() =>
  import('@renderer/pages/PowerPage').then((m) => ({ default: m.PowerPage }))
);
const ToolsPage = lazy(() =>
  import('@renderer/pages/ToolsPage').then((m) => ({ default: m.ToolsPage }))
);
const DiagnosticsPage = lazy(() =>
  import('@renderer/pages/DiagnosticsPage').then((m) => ({ default: m.DiagnosticsPage }))
);
const BenchmarksPage = lazy(() =>
  import('@renderer/pages/BenchmarksPage').then((m) => ({ default: m.BenchmarksPage }))
);
const HistoryPage = lazy(() =>
  import('@renderer/pages/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const SettingsPage = lazy(() =>
  import('@renderer/pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

function PageLoadingFallback() {
  return (
    <div className="max-w-[1440px] mx-auto py-12 text-center text-xs text-[var(--text-muted)]">
      Carregando módulo...
    </div>
  );
}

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
        return (
          <OptimizationsPage
            defaultCategories={['privacy', 'suggestions', 'search']}
            titleOverride="Central de Privacidade e Sugestões"
          />
        );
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
      case 'drivers':
        return <DriversPage />;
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

  return (
    <AppShell>
      <ErrorBoundary resetKey={route} onGoHome={() => setRoute('overview')}>
        <Suspense fallback={<PageLoadingFallback />}>{renderPage()}</Suspense>
      </ErrorBoundary>
    </AppShell>
  );
}
