import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);

const OUT_RENDERER = path.resolve(process.cwd(), 'out/renderer');
const EDGE_PATH = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const CAN_RUN_BROWSER =
  fs.existsSync(path.join(OUT_RENDERER, 'index.html')) && fs.existsSync(EDGE_PATH);

describe('v2.0.3 Etapa 1 — Expansão inline de Ver itens e Comparar atual na linha do snapshot', () => {
  it('auditoria estrutural: HistoryPage usa expansão inline única, SegmentedControl, aria-expanded/aria-controls, loading e proteção contra corrida', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/pages/HistoryPage.tsx'),
      'utf8'
    );
    expect(src).toContain('SegmentedControl');
    expect(src).toContain('aria-expanded=');
    expect(src).toContain('aria-controls=');
    expect(src).toContain('Lendo o Registro…');
    expect(src).toContain('Tentar de novo');
    expect(src).toContain('scrollIntoView');
    expect(src).toContain('requestSeqRef');
    expect(src).toContain('activeSnapshotRef');
  });

  it.skipIf(!CAN_RUN_BROWSER)(
    'com 17 snapshots: abre/fecha itens no 3º snapshot, alterna para Comparação, fecha anterior ao abrir outro e exibe erro com Tentar de novo',
    async () => {
      const MIME: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png'
      };

      interface TestReport {
        snapshotRowsCount: number;
        openInThirdRow: boolean;
        thirdButtonExpandedTrue: boolean;
        thirdHasAriaControls: boolean;
        closedAfterSecondClick: boolean;
        switchedToCompareSameSnap: boolean;
        compareShowsTable: boolean;
        openedSeventhClosedThird: boolean;
        onlyOneOpenPanel: boolean;
        errorShownInsidePanel: boolean;
        retryButtonPresent: boolean;
        recoveredAfterRetry: boolean;
      }

      let report: TestReport | null = null;

      const now = Date.now();
      const snapshots = Array.from({ length: 17 }, (_, idx) => ({
        id: `snap-${String(idx + 1).padStart(2, '0')}`,
        label: `Backup automático #${idx + 1}`,
        createdAt: now - idx * 3600_000,
        sourceProfile: null,
        optimizationCount: 1,
        revertedCount: 0,
        sha256: `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b8${String(idx).padStart(2, '0')}`,
        integrityOk: true
      }));

      const injected = `<script>
(function(){
  const now = ${now};
  const snapshots = ${JSON.stringify(snapshots)};
  let failCompareOnce = true;
  const currentSettings = {
    schemaVersion: 1, language: 'pt-BR', theme: 'dark', accent: '#6EA8FE',
    monitorIntervalMs: 1000, historyPoints: 120, sidebarCollapsed: false,
    closeToTray: true, startMinimized: false, reducedMotion: true, backgroundAlertsEnabled: false
  };
  const noop = async () => ({});
  window.coreshift = {
    app: {
      info: async () => ({ name: 'CoreShift', version: '2.0.3', electron: '45.6.1', chrome: '134', node: '24', isPackaged: false, databaseAvailable: true, databaseError: null, userDataPath: 'C:\\\\CoreShift', autostart: false, applyEnabled: true }),
      resourceUsage: async () => [], selfProfile: async () => null, resetSelfProfile: async () => null,
      setAutostart: async (e) => ({ autostart: e }), openExternal: async () => ({ opened: true }), openLogsFolder: async () => ({ opened: true }),
      onNavigate: (cb) => { setTimeout(() => cb('history'), 40); return () => {}; }
    },
    system: {
      info: async () => ({
        collectedAt: now, collectionMs: 10, warnings: [],
        os: { caption: 'Microsoft Windows 11 Pro', version: '10.0.26300', build: 26300, ubr: 3194, displayVersion: '24H2', arch: 'x64', computerName: 'TEST-PC', isWindows11: true, isLtsc: false, editionId: 'Professional', userIsAdmin: true },
        cpu: { name: 'AMD Ryzen 5 5600', model: 'AMD Ryzen 5 5600', cores: 6, threads: 12, physicalCores: 6, logicalProcessors: 12, baseClockMHz: 3500, maxClockMHz: 4400, l2CacheKB: 3072, l3CacheKB: 32768 },
        memory: { totalBytes: 32 * 1024 ** 3, availableBytes: 20 * 1024 ** 3, usedBytes: 12 * 1024 ** 3, usedPct: 37.5, modules: [] },
        gpus: [{ name: 'NVIDIA GeForce RTX 4060', vendor: 'nvidia', driverVersion: '566.14', vramBytes: 8 * 1024 ** 3, status: 'OK' }],
        disks: [], volumes: [], displays: [],
        board: { boardManufacturer: 'ASRock', boardProduct: 'B550M', biosVersion: '3.40', firmwareType: 'UEFI', chassis: 'Desktop', hasBattery: false }
      }),
      refresh: async () => ({}),
      cpuDetails: async () => ({ powerPlan: { name: 'Equilibrado', guid: '111' } })
    },
    monitor: { history: async () => [], onSample: () => () => {} },
    settings: { get: async () => ({ ...currentSettings }), update: async (p) => ({ ...currentSettings, ...p }), onChanged: () => () => {} },
    optimizations: { list: async () => [], profiles: async () => [], detect: async () => [], simulate: async () => null, apply: async () => null },
    backup: {
      list: async () => snapshots,
      get: async (id) => ({
        ...snapshots.find(s => s.id === id),
        payload: {
          schemaVersion: 1,
          entries: [{
            optimizationId: 'windows.explorer.classic-context-menu',
            optimizationName: 'Item do ' + id,
            revertedAt: null,
            changes: [{
              change: { hive: 'HKCU', key: 'Software\\\\Test', name: '', valueType: 'REG_SZ', target: '' },
              before: { exists: false, type: null, value: null },
              afterExpected: '',
              revertStrategy: 'delete-value'
            }]
          }]
        }
      }),
      compare: async (id) => {
        if (id === 'snap-07' && failCompareOnce) {
          failCompareOnce = false;
          throw new Error('Falha simulada ao ler Registro via IPC');
        }
        return {
          snapshotId: id,
          checkedAt: Date.now(),
          items: [{
            optimizationId: 'windows.explorer.classic-context-menu',
            optimizationName: 'Item do ' + id,
            keyPath: 'HKCU\\\\Software\\\\Test\\\\',
            beforeValue: '(não existe)',
            appliedValue: '',
            currentValue: '',
            status: 'matches-applied'
          }],
          counts: { matchesApplied: 1, matchesOriginal: 0, externallyModified: 0, readError: 0 }
        };
      },
      revert: noop, exportJson: noop, importJson: noop
    },
    logs: { list: async () => [], operations: async () => [] }
  };

  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  async function runScenario() {
    for (let i = 0; i < 40; i++) {
      if (document.querySelectorAll('[data-snapshot-id]').length >= 10) break;
      await wait(50);
    }
    const moreBtn = Array.from(document.querySelectorAll('button')).find(b => /Mostrar mais/i.test(b.textContent || ''));
    if (moreBtn) {
      moreBtn.click();
      await wait(80);
    }
    const rows = Array.from(document.querySelectorAll('[data-snapshot-id]'));
    const row3 = rows[2];
    const row7 = rows[6];
    const btn3Items = Array.from(row3.querySelectorAll('button')).find(b => /Ver itens/i.test(b.textContent || ''));

    // 1. Clica "Ver itens" no 3º snapshot -> abre logo abaixo dele
    btn3Items.click();
    await wait(120);
    const panel3 = row3.querySelector('[data-testid="snapshot-expanded-panel"]');
    const openInThirdRow = Boolean(panel3 && panel3.textContent && panel3.textContent.includes('Item do snap-03'));
    const thirdButtonExpandedTrue = btn3Items.getAttribute('aria-expanded') === 'true';
    const thirdHasAriaControls = btn3Items.getAttribute('aria-controls') === 'snapshot-panel-snap-03';

    // 2. Clica de novo -> fecha
    btn3Items.click();
    await wait(80);
    const closedAfterSecondClick = document.querySelectorAll('[data-testid="snapshot-expanded-panel"]').length === 0;

    // 3. Abre 3º novamente e troca para "Comparação com o estado atual" no SegmentedControl
    btn3Items.click();
    await wait(120);
    const segCompare = Array.from(row3.querySelectorAll('[role="radio"]')).find(b => /Compara/i.test(b.textContent || ''));
    segCompare.click();
    await wait(120);
    const panel3Cmp = row3.querySelector('[data-testid="snapshot-expanded-panel"]');
    const switchedToCompareSameSnap = Boolean(panel3Cmp && segCompare.getAttribute('aria-checked') === 'true');
    const compareShowsTable = Boolean(panel3Cmp && panel3Cmp.querySelector('table'));

    // 4. Abre 7º snapshot em Comparar atual (via menu Mais ações) -> fecha o 3º e dispara erro do IPC com "Tentar de novo"
    const btn7More = Array.from(row7.querySelectorAll('button')).find(b => /Mais ações/i.test(b.textContent || ''));
    btn7More.click();
    await wait(60);
    const menuCompare = Array.from(row7.querySelectorAll('[role="menuitem"]')).find(b => /Comparar atual/i.test(b.textContent || ''));
    menuCompare.click();
    await wait(120);
    const allOpen = document.querySelectorAll('[data-testid="snapshot-expanded-panel"]');
    const onlyOneOpenPanel = allOpen.length === 1;
    const openedSeventhClosedThird = !row3.querySelector('[data-testid="snapshot-expanded-panel"]') && Boolean(row7.querySelector('[data-testid="snapshot-expanded-panel"]'));
    const panel7 = row7.querySelector('[data-testid="snapshot-expanded-panel"]');
    const errorShownInsidePanel = Boolean(panel7 && panel7.textContent && panel7.textContent.includes('Falha simulada ao ler Registro via IPC'));
    const retryBtn = panel7 ? Array.from(panel7.querySelectorAll('button')).find(b => /Tentar de novo/i.test(b.textContent || '')) : null;
    const retryButtonPresent = Boolean(retryBtn);

    // 5. Clica "Tentar de novo" -> recupera e mostra tabela
    if (retryBtn) retryBtn.click();
    await wait(120);
    const recoveredAfterRetry = Boolean(row7.querySelector('[data-testid="snapshot-expanded-panel"] table'));

    await fetch('/__report', {
      method: 'POST',
      body: JSON.stringify({
        snapshotRowsCount: rows.length,
        openInThirdRow,
        thirdButtonExpandedTrue,
        thirdHasAriaControls,
        closedAfterSecondClick,
        switchedToCompareSameSnap,
        compareShowsTable,
        openedSeventhClosedThird,
        onlyOneOpenPanel,
        errorShownInsidePanel,
        retryButtonPresent,
        recoveredAfterRetry
      })
    });
  }
  setTimeout(runScenario, 150);
})();
</script>`;

      const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/__report' && req.method === 'POST') {
          let body = '';
          req.on('data', (c) => {
            body += c;
          });
          req.on('end', () => {
            report = JSON.parse(body) as TestReport;
            res.writeHead(200);
            res.end('ok');
          });
          return;
        }
        const filePath = path.join(OUT_RENDERER, url.pathname === '/' ? 'index.html' : url.pathname);
        if (!fs.existsSync(filePath)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath);
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        if (ext === '.html') {
          res.end(fs.readFileSync(filePath, 'utf8').replace('<head>', `<head>${injected}`));
        } else {
          fs.createReadStream(filePath).pipe(res);
        }
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      try {
        await execFileAsync(
          EDGE_PATH,
          [
            '--headless=new',
            '--disable-gpu',
            '--no-sandbox',
            '--no-first-run',
            '--disable-extensions',
            '--window-size=1280,820',
            '--virtual-time-budget=4000',
            '--dump-dom',
            `http://127.0.0.1:${port}/index.html`
          ],
          { maxBuffer: 10 * 1024 * 1024, timeout: 90000 }
        );
      } finally {
        server.close();
      }

      expect(report).not.toBeNull();
      expect(report).toEqual({
        snapshotRowsCount: 17,
        openInThirdRow: true,
        thirdButtonExpandedTrue: true,
        thirdHasAriaControls: true,
        closedAfterSecondClick: true,
        switchedToCompareSameSnap: true,
        compareShowsTable: true,
        openedSeventhClosedThird: true,
        onlyOneOpenPanel: true,
        errorShownInsidePanel: true,
        retryButtonPresent: true,
        recoveredAfterRetry: true
      });
    },
    // Prazo folgado para PC ocupado: o teste prova a tela, não a velocidade do Edge
    120000
  );
});
