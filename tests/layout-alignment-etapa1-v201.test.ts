import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

function collectRendererFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRendererFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const OUT_RENDERER_DIR = path.resolve(process.cwd(), 'out/renderer');
const EDGE_EXE_PATH = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const HAS_RENDERER_BUILD = fs.existsSync(path.join(OUT_RENDERER_DIR, 'index.html'));
const HAS_EDGE_BROWSER = fs.existsSync(EDGE_EXE_PATH);
const LAYOUT_SKIP_REASON = !HAS_RENDERER_BUILD
  ? 'out/renderer/index.html ausente (execute npm run build antes)'
  : !HAS_EDGE_BROWSER
    ? 'Microsoft Edge não encontrado no ambiente'
    : null;

function getNewestMtimeMs(dir: string): number {
  let newest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, getNewestMtimeMs(full));
    } else if (entry.isFile()) {
      newest = Math.max(newest, fs.statSync(full).mtimeMs);
    }
  }
  return newest;
}

describe('v2.0.1 Etapa 1 — Contêiner único de página, abas alinhadas e espaçamento vertical', () => {
  it('mantém max-w-[1440px] apenas em AppShell.tsx e zero margem negativa -mx- em src/renderer', () => {
    const rendererRoot = path.resolve(process.cwd(), 'src/renderer');
    const files = collectRendererFiles(rendererRoot);
    const maxWFiles: string[] = [];

    for (const full of files) {
      const rel = path.relative(process.cwd(), full).replace(/\\/g, '/');
      const src = fs.readFileSync(full, 'utf8');
      if (src.includes('max-w-[1440px]')) {
        maxWFiles.push(rel);
      }
      expect(src, `${rel} não deve usar margem negativa -mx-`).not.toMatch(/(?:^|[\s"'`])-mx-/);
    }

    expect(maxWFiles).toEqual(['src/renderer/layouts/AppShell.tsx']);
  });

  it('define tokens de espaçamento vertical e Tabs de seção com largura total, rolagem horizontal e scrollIntoView', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/styles/index.css'), 'utf8');
    expect(css).toContain('--space-header-to-tabs: 16px');
    expect(css).toContain('--space-tabs-to-content: 16px');
    expect(css).toContain('--space-panel-gap: 20px');

    const shell = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/layouts/AppShell.tsx'), 'utf8');
    expect(shell).toContain('px-[20px] min-[1100px]:px-[24px]');
    expect(shell).toContain('mx-auto w-full max-w-[1440px]');
    expect(shell).toContain('gap-[var(--space-header-to-tabs)]');

    const tabs = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/components/ui/Tabs.tsx'), 'utf8');
    expect(tabs).toContain('flex w-full items-center');
    expect(tabs).toContain('overflow-x-auto');
    expect(tabs).toContain('whitespace-nowrap');
    expect(tabs).toContain('scrollIntoView');
  });

  it.skipIf(LAYOUT_SKIP_REASON !== null)(
    `alinha getBoundingClientRect().left de título, abas e primeiro painel e mantém margens simétricas em 1000px e 1920px${LAYOUT_SKIP_REASON ? ` [pulado: ${LAYOUT_SKIP_REASON}]` : ''}`,
    async () => {
      const outRenderer = OUT_RENDERER_DIR;
      const edgePath = EDGE_EXE_PATH;
      const srcNewest = getNewestMtimeMs(path.resolve(process.cwd(), 'src/renderer'));
      const buildMtime = fs.statSync(path.join(outRenderer, 'index.html')).mtimeMs;
      // Garante que o bundle testado não está desatualizado em relação a src/renderer (tolerância de 2s)
      expect(
        buildMtime + 2000,
        'out/renderer está mais antigo que src/renderer — execute npm run build antes de rodar o teste de layout'
      ).toBeGreaterThanOrEqual(srcNewest);

      const MIME: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png'
      };

      interface RectMeasurement {
        route: string;
        viewportWidth: number;
        timedOut?: boolean;
        titleLeft: number | null;
        headerLeft: number | null;
        headerWidth: number | null;
        tabLeft: number | null;
        tabWidth: number | null;
        panelLeft: number | null;
        marginLeft: number | null;
        marginRight: number | null;
      }

      const measurements: RectMeasurement[] = [];

      const buildMock = (route: string) => `<script>
(function(){
  const now = Date.now();
  const currentSettings = {
    schemaVersion: 1, language: 'pt-BR', theme: 'dark', accent: '#6EA8FE',
    monitorIntervalMs: 1000, historyPoints: 120, sidebarCollapsed: false,
    closeToTray: true, startMinimized: false, reducedMotion: true, backgroundAlertsEnabled: false
  };
  window.coreshift = {
    app: {
      info: async () => ({ name: 'CoreShift', version: '2.0.1', electron: '45.6.1', chrome: '134', node: '24', isPackaged: false, databaseAvailable: true, databaseError: null, userDataPath: 'C:\\\\CoreShift', autostart: false, applyEnabled: true }),
      resourceUsage: async () => [], selfProfile: async () => null, resetSelfProfile: async () => null,
      setAutostart: async (e) => ({ autostart: e }), openExternal: async () => ({ opened: true }), openLogsFolder: async () => ({ opened: true }),
      onNavigate: (cb) => { if (${JSON.stringify(route)} !== 'overview') setTimeout(() => cb(${JSON.stringify(route)}), 80); return () => {}; }
    },
    system: {
      info: async () => ({
        collectedAt: now, collectionMs: 10, warnings: [],
        os: { caption: 'Microsoft Windows 11 Pro', version: '10.0.26100', build: 26100, ubr: 3194, displayVersion: '24H2', arch: 'x64', computerName: 'TEST-PC', isWindows11: true, isLtsc: false, editionId: 'Professional', userIsAdmin: false },
        cpu: { name: 'AMD Ryzen 5 4600G', model: 'AMD Ryzen 5 4600G', cores: 6, threads: 12, physicalCores: 6, logicalProcessors: 12, baseClockMHz: 3693, maxClockMHz: 3700, l2CacheKB: 3072, l3CacheKB: 8192 },
        memory: { totalBytes: 16 * 1024 ** 3, availableBytes: 8 * 1024 ** 3, usedBytes: 8 * 1024 ** 3, usedPct: 50, modules: [] },
        gpus: [{ name: 'NVIDIA GeForce RTX 4070', vendor: 'nvidia', driverVersion: '572.16', vramBytes: 12 * 1024 ** 3, status: 'OK' }],
        disks: [], volumes: [], displays: [],
        board: { boardManufacturer: 'ASUSTeK', boardProduct: 'TUF B550M', biosVersion: '3057', firmwareType: 'UEFI', chassis: 'Desktop', hasBattery: false }
      }),
      refresh: async () => ({}),
      cpuDetails: async () => ({ powerPlan: { name: 'Desempenho Máximo', guid: '111' } })
    },
    monitor: {
      history: async () => [{
        t: now - 1000,
        cpu: { usagePct: 25.5, perCorePct: [20, 25, 30, 15, 22, 18, 12, 14, 16, 19, 21, 23], freqMHz: 4210 },
        memory: { totalBytes: 16 * 1024 ** 3, usedBytes: 8 * 1024 ** 3, availableBytes: 8 * 1024 ** 3, committedBytes: null, commitLimitBytes: null, cachedBytes: null },
        disk: { readBps: 0, writeBps: 0, activePct: 0 }, net: { downBps: 0, upBps: 0 }, gpu: { usagePct: 10, dedicatedUsedBytes: null },
        processes: 100, threads: 1000, thermalZoneC: 45, uptimeSec: 3600
      }],
      onSample: () => () => {}
    },
    settings: { get: async () => ({ ...currentSettings }), update: async (p) => ({ ...currentSettings, ...p }), onChanged: () => () => {} },
    optimizations: { list: async () => [], profiles: async () => [], detect: async () => [], simulate: async () => null, apply: async () => null },
    management: { scanCleanup: async () => ({ scanId: 's1', scannedAt: now, totalReclaimableBytes: 0, categories: [] }) },
    reliability: { query: async () => ({ queriedAt: now, days: 14, page: 1, pageSize: 20, totalEvents: 0, totalGroups: 0, availableSources: [], summaryCounts: { appCrash: 0, unexpectedShutdown: 0, hardwareStorage: 0 }, sources: [], correlations: [], groups: [], events: [] }) },
    backup: { list: async () => [] }, logs: { list: async () => [] }, operations: { list: async () => [] }
  };
  const routesWithTabs = new Set(['hardware', 'diagnostics', 'cleanup']);
  const expectedTitleRx = {
    overview: /Visão geral/i,
    hardware: /Hardware/i,
    diagnostics: /Diagnóstico/i,
    optimizations: /Otimizações/i,
    cleanup: /Limpeza/i
  }[${JSON.stringify(route)}];

  const startedAt = Date.now();
  let fontsReady = !document.fonts || !document.fonts.ready;
  if (!fontsReady) {
    document.fonts.ready.then(() => { fontsReady = true; }).catch(() => { fontsReady = true; });
  }

  function recordMeasurement(timedOut) {
    const main = document.querySelector('main');
    const h1 = document.querySelector('main header h1');
    const header = document.querySelector('main header');
    const tablist = document.querySelector('main [role="tablist"]');
    const firstPanel = document.querySelector('main section');

    const h1Rect = h1 ? h1.getBoundingClientRect() : null;
    const headerRect = header ? header.getBoundingClientRect() : null;
    const tabRect = tablist ? tablist.getBoundingClientRect() : null;
    const panelRect = firstPanel ? firstPanel.getBoundingClientRect() : null;
    const mainRect = main ? main.getBoundingClientRect() : null;
    const contentRight = mainRect && main ? mainRect.left + main.clientWidth : null;

    const payload = {
      route: ${JSON.stringify(route)},
      viewportWidth: window.innerWidth,
      timedOut,
      titleLeft: h1Rect ? Math.round(h1Rect.left * 10) / 10 : null,
      headerLeft: headerRect ? Math.round(headerRect.left * 10) / 10 : null,
      headerWidth: headerRect ? Math.round(headerRect.width * 10) / 10 : null,
      tabLeft: tabRect ? Math.round(tabRect.left * 10) / 10 : null,
      tabWidth: tabRect ? Math.round(tabRect.width * 10) / 10 : null,
      panelLeft: panelRect ? Math.round(panelRect.left * 10) / 10 : null,
      marginLeft: mainRect && headerRect ? Math.round((headerRect.left - mainRect.left) * 10) / 10 : null,
      marginRight: contentRight !== null && headerRect ? Math.round((contentRight - headerRect.right) * 10) / 10 : null
    };
    let tag = document.getElementById('cs-layout-measure');
    if (!tag) {
      tag = document.createElement('script');
      tag.id = 'cs-layout-measure';
      tag.type = 'application/json';
      document.body.appendChild(tag);
    }
    tag.textContent = JSON.stringify(payload);
  }

  function pollReady() {
    const h1 = document.querySelector('main header h1');
    const tablist = document.querySelector('main [role="tablist"]');
    const firstPanel = document.querySelector('main section');

    const h1Rect = h1 ? h1.getBoundingClientRect() : null;
    const tabRect = tablist ? tablist.getBoundingClientRect() : null;
    const panelRect = firstPanel ? firstPanel.getBoundingClientRect() : null;

    const titleMatches = !expectedTitleRx || (h1 && expectedTitleRx.test(h1.textContent || ''));
    const h1Ready = Boolean(h1Rect && h1Rect.width > 0 && h1Rect.height > 0 && h1Rect.left > 0 && titleMatches);
    const panelReady = Boolean(panelRect && panelRect.width > 0 && panelRect.height > 0 && panelRect.left > 0);
    const tabRequired = routesWithTabs.has(${JSON.stringify(route)});
    const tabReady = !tabRequired || Boolean(tabRect && tabRect.width > 0 && tabRect.height > 0 && tabRect.left > 0);
    const timedOut = Date.now() - startedAt > 6500;

    if ((h1Ready && panelReady && tabReady && fontsReady) || timedOut) {
      recordMeasurement(timedOut);
      return;
    }
    setTimeout(pollReady, 50);
  }
  setTimeout(pollReady, 80);
})();
</script>`;

      const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/' || url.pathname === '/index.html') {
          const route = url.searchParams.get('route') || 'overview';
          const html = fs
            .readFileSync(path.join(outRenderer, 'index.html'), 'utf8')
            .replace('<head>', () => `<head>${buildMock(route)}`);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
          res.end(html);
          return;
        }
        const filePath = path.join(outRenderer, url.pathname.replace(/^\//, ''));
        if (!fs.existsSync(filePath)) {
          res.writeHead(404, { Connection: 'close' });
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', Connection: 'close' });
        fs.createReadStream(filePath).pipe(res);
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      const jobs: Array<[string, string]> = [
        ['overview', '1000,680'],
        ['overview', '1920,1080'],
        ['hardware', '1000,680'],
        ['hardware', '1920,1080'],
        ['diagnostics', '1000,680'],
        ['diagnostics', '1920,1080'],
        ['optimizations', '1920,1080'],
        ['cleanup', '1920,1080']
      ];

      const runRouteMeasurement = async (route: string, size: string): Promise<{ raw: string | null; stdout: string }> => {
        const { stdout } = await execFileAsync(
          edgePath,
          [
            '--headless=new',
            '--disable-gpu',
            // Necessário em ambientes Windows sandboxed/CI onde o Chromium não cria AppContainer aninhado
            '--no-sandbox',
            '--no-first-run',
            '--disable-extensions',
            `--window-size=${size}`,
            '--virtual-time-budget=8000',
            '--dump-dom',
            `http://127.0.0.1:${port}/index.html?route=${route}`
          ],
          { maxBuffer: 10 * 1024 * 1024, timeout: 60000 }
        );
        const match = stdout.match(
          /<script[^>]*id="cs-layout-measure"[^>]*>([\s\S]*?)<\/script>/i
        );
        return { raw: match?.[1] ?? null, stdout };
      };

      try {
        for (const [route, size] of jobs) {
          let result = await runRouteMeasurement(route, size);
          let parsed: RectMeasurement | null = result.raw ? (JSON.parse(result.raw) as RectMeasurement) : null;
          if (!parsed || parsed.timedOut) {
            console.info(
              `[layout-test] Repetindo medição 1 vez para rota "${route}" (${size}) — motivo: ${
                !parsed ? 'script #cs-layout-measure ausente' : 'timedOut=true na 1ª tentativa'
              }`
            );
            result = await runRouteMeasurement(route, size);
            parsed = result.raw ? (JSON.parse(result.raw) as RectMeasurement) : null;
          }
          expect(
            parsed,
            `Medição #cs-layout-measure ausente no DOM para rota "${route}" (${size}). Trecho do DOM:\n${result.stdout.slice(0, 800)}`
          ).toBeTruthy();
          measurements.push(parsed!);
        }
      } finally {
        server.close();
      }

      expect(measurements).toHaveLength(jobs.length);
      for (const m of measurements) {
        expect(m.titleLeft, `${m.route}@${m.viewportWidth} titleLeft`).not.toBeNull();
        expect(m.headerLeft, `${m.route}@${m.viewportWidth} headerLeft === titleLeft`).toBe(m.titleLeft);
        if (m.tabLeft !== null) {
          expect(m.tabLeft, `${m.route}@${m.viewportWidth} tabLeft === titleLeft`).toBe(m.titleLeft);
          expect(m.tabWidth, `${m.route}@${m.viewportWidth} tabWidth === headerWidth`).toBe(m.headerWidth);
        }
        if (m.panelLeft !== null) {
          expect(m.panelLeft, `${m.route}@${m.viewportWidth} panelLeft === titleLeft`).toBe(m.titleLeft);
        }
        expect(Math.abs((m.marginLeft ?? 0) - (m.marginRight ?? 0)), `${m.route}@${m.viewportWidth} margens simétricas`).toBeLessThanOrEqual(1);
      }
    },
    // Oito aberturas do Edge em sequência: o prazo cobre um PC ocupado, as medições continuam exatas
    300000
  );
});
