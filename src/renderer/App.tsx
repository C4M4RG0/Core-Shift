import { lazy, Suspense, useEffect } from 'react';
import { DEFAULT_ACCENT, migrateAccentColor } from '@shared/constants/app';
import { AppShell } from '@renderer/layouts/AppShell';
import {
  isValidRouteId,
  NAV_BY_ID,
  resolveHardwareTab,
  type RouteId
} from '@renderer/lib/navigation';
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
const HardwareHubPage = lazy(() =>
  import('@renderer/pages/HardwareHubPage').then((m) => ({ default: m.HardwareHubPage }))
);
const NetworkPage = lazy(() =>
  import('@renderer/pages/NetworkPage').then((m) => ({ default: m.NetworkPage }))
);
const ProcessesPage = lazy(() =>
  import('@renderer/pages/ManagementPages').then((m) => ({ default: m.ProcessesPage }))
);
const ServicesPage = lazy(() =>
  import('@renderer/pages/ServicesPage').then((m) => ({ default: m.ServicesPage }))
);
const StartupPage = lazy(() =>
  import('@renderer/pages/StartupPage').then((m) => ({ default: m.StartupPage }))
);
const AppsPage = lazy(() =>
  import('@renderer/pages/AppsPage').then((m) => ({ default: m.AppsPage }))
);
const DriversPage = lazy(() =>
  import('@renderer/pages/DriversPage').then((m) => ({ default: m.DriversPage }))
);
const CleanupPage = lazy(() =>
  import('@renderer/pages/CleanupPage').then((m) => ({ default: m.CleanupPage }))
);
const DuplicatesPage = lazy(() =>
  import('@renderer/pages/DuplicatesPage').then((m) => ({ default: m.DuplicatesPage }))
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
    <div className="py-12 text-center text-xs text-[var(--text-muted)]">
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
      if (isValidRouteId(r)) {
        setRoute(r);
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
    const accent = migrateAccentColor(settings.accent);
    if (resolvedTheme === 'light' && accent.toLowerCase() === DEFAULT_ACCENT.toLowerCase()) {
      root.style.removeProperty('--accent');
    } else if (resolvedTheme === 'light') {
      root.style.setProperty('--accent', `color-mix(in srgb, ${accent} 68%, var(--text-primary))`);
    } else {
      root.style.setProperty('--accent', accent);
    }
  }, [settings.theme, settings.accent, settings.reducedMotion]);

  const activeNav = NAV_BY_ID[route] ?? NAV_BY_ID.overview;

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
      case 'hardware':
      case 'cpu':
      case 'gpu':
      case 'memory':
      case 'storage':
        return (
          <HardwareHubPage
            activeTab={resolveHardwareTab(route)}
            onSelectTab={(tab) => setRoute(tab)}
          />
        );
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
      case 'duplicates':
        return <DuplicatesPage />;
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
