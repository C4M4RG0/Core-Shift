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

describe('v2.0.3 Etapa 3 — ConfirmDialog acessível e confirmação obrigatória antes de restaurar', () => {
  it('garante que backup.revert só é invocado em um único ponto (executeConfirmedRevert) via ConfirmDialog', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/pages/HistoryPage.tsx'),
      'utf8'
    );
    const revertCalls = src.match(/backup\.revert\s*\(/g) ?? [];
    expect(revertCalls.length).toBe(1);
    expect(src).toContain('<ConfirmDialog');
    expect(src).toContain('onConfirm={() => void executeConfirmedRevert()}');
    expect(src).toContain('Tudo revertido');
    expect(src).toContain('Integridade inválida: restauração bloqueada');

    const dialogSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/components/ui/ConfirmDialog.tsx'),
      'utf8'
    );
    expect(dialogSrc).toContain('role="alertdialog"');
    expect(dialogSrc).toContain('aria-modal="true"');
    expect(dialogSrc).toContain("e.key === 'Escape'");
    expect(dialogSrc).toContain("e.key === 'Tab'");
  });

  it.skipIf(!CAN_RUN_BROWSER)(
    'bloqueia backup.revert sem diálogo, foca Cancelar, prende Tab, fecha com Esc, exibe aviso de alteração externa e mostra resultado na linha com Reiniciar Explorer',
    async () => {
      const MIME: Record<string, string> = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png'
      };

      interface DialogTestReport {
        revertCallsBeforeConfirm: number;
        batchDialogOpened: boolean;
        batchTitleOk: boolean;
        batchConfirmLabelOk: boolean;
        initialFocusIsCancel: boolean;
        tabStaysInsideDialog: boolean;
        shiftTabStaysInsideDialog: boolean;
        externalWarningVisible: boolean;
        escClosedDialog: boolean;
        revertCallsAfterEsc: number;
        itemDialogOpened: boolean;
        revertCallsAfterConfirm: number;
        confirmedPayloadTrue: boolean;
        rowResultShown: boolean;
        restartExplorerShownInRow: boolean;
      }

      let report: DialogTestReport | null = null;
      const now = Date.now();
      const snap = {
        id: 'snap-e3-01',
        label: 'Backup automático antes de aplicar 2 otimizações',
        createdAt: now - 1000_000,
        sourceProfile: null,
        optimizationCount: 2,
        revertedCount: 0,
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        integrityOk: true
      };
      const record = {
        ...snap,
        payload: {
          schemaVersion: 1,
          createdAt: snap.createdAt,
          label: snap.label,
          sourceProfile: null,
          entries: [
            {
              optimizationId: 'windows.explorer.classic-context-menu',
              optimizationName: 'Restaurar menu de contexto clássico no Windows 11',
              revertedAt: null,
              changes: [
                {
                  change: { kind: 'registry', hive: 'HKCU', key: 'Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32', name: '', valueType: 'REG_SZ', target: '' },
                  before: { exists: false, type: null, value: null },
                  afterExpected: '',
                  revertStrategy: 'delete-value'
                }
              ]
            },
            {
              optimizationId: 'windows.explorer.show-extensions',
              optimizationName: 'Exibir extensões de nomes de arquivos',
              revertedAt: null,
              changes: [
                {
                  change: { kind: 'registry', hive: 'HKCU', key: 'Software\\Test\\Advanced', name: 'HideFileExt', valueType: 'REG_DWORD', target: 0 },
                  before: { exists: true, type: 'REG_DWORD', value: 1 },
                  afterExpected: 0,
                  revertStrategy: 'restore-value'
                }
              ]
            }
          ]
        }
      };
      const comparison = {
        snapshotId: snap.id,
        checkedAt: now,
        items: [
          {
            optimizationId: 'windows.explorer.classic-context-menu',
            optimizationName: 'Restaurar menu de contexto clássico no Windows 11',
            keyPath: 'HKCU\\Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32\\(Padrão)',
            beforeValue: 'Não existe',
            appliedValue: '(vazio)',
            currentValue: '(vazio)',
            status: 'matches-applied',
            revertedAt: null
          },
          {
            optimizationId: 'windows.explorer.show-extensions',
            optimizationName: 'Exibir extensões de nomes de arquivos',
            keyPath: 'HKCU\\Software\\Test\\Advanced\\HideFileExt',
            beforeValue: '1 (0x1)',
            appliedValue: '0 (0x0)',
            currentValue: '2 (0x2)',
            status: 'externally-modified',
            revertedAt: null
          }
        ],
        counts: { matchesApplied: 1, matchesOriginal: 0, revertedMatchesOriginal: 0, revertedReapplied: 0, externallyModified: 1, readError: 0 }
      };
      const opts = [
        { id: 'windows.explorer.classic-context-menu', name: 'Menu clássico', risk: 'safe', category: 'visual', description: '', purpose: '', benefits: [], sideEffects: [], evidence: [], compatibility: {}, requiresAdmin: false, restart: 'explorer', dependencies: [], conflicts: [], reversible: true, changes: [] },
        { id: 'windows.explorer.show-extensions', name: 'Extensões', risk: 'safe', category: 'visual', description: '', purpose: '', benefits: [], sideEffects: [], evidence: [], compatibility: {}, requiresAdmin: false, restart: 'none', dependencies: [], conflicts: [], reversible: true, changes: [] }
      ];

      const injected = `<script>
(function(){
  const now = ${now};
  const revertCalls = [];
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
    optimizations: {
      list: async () => ${JSON.stringify(opts)},
      profiles: async () => [],
      detect: async () => ${JSON.stringify(opts.map((o) => ({ id: o.id, state: 'applied', observations: [], compatibility: [], detectedAt: now })))},
      simulate: async () => null, apply: async () => null
    },
    backup: {
      list: async () => [${JSON.stringify(snap)}],
      get: async () => (${JSON.stringify(record)}),
      compare: async () => (${JSON.stringify(comparison)}),
      revert: async (args) => {
        revertCalls.push(args);
        return {
          snapshotId: args.snapshotId,
          executedAt: Date.now(),
          items: [{ optimizationId: 'windows.explorer.classic-context-menu', optimizationName: 'Menu clássico', status: 'reverted', verified: true }],
          summary: { reverted: 1, skipped: 0, failed: 0 }
        };
      },
      exportJson: noop, importJson: noop
    },
    tools: { restartExplorer: async () => ({ restarted: true, message: 'Explorer reiniciado.' }) },
    logs: { list: async () => [], operations: async () => [] },
    operations: { list: async () => [] }
  };

  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  async function runScenario() {
    for (let i = 0; i < 40; i++) {
      if (document.querySelector('[data-snapshot-id]')) break;
      await wait(50);
    }

    // 1. Clica "Restaurar lote" -> abre ConfirmDialog SEM chamar backup.revert
    const batchBtn = Array.from(document.querySelectorAll('button')).find(b => /Restaurar lote/i.test(b.textContent || ''));
    batchBtn.click();
    await wait(160);

    const dialog = document.querySelector('[role="alertdialog"]');
    const batchDialogOpened = Boolean(dialog);
    const batchTitleOk = Boolean(dialog && /Confirmar restauração do lote/i.test(dialog.textContent || ''));
    const batchConfirmLabelOk = Boolean(dialog && /Restaurar 2 otimizações/i.test(dialog.textContent || ''));
    const revertCallsBeforeConfirm = revertCalls.length;
    const initialFocusIsCancel = Boolean(document.activeElement && /Cancelar/i.test(document.activeElement.textContent || ''));
    const externalWarningVisible = Boolean(document.querySelector('[data-testid="external-overwrite-warning"]'));

    // 2. Testa focus trap com Tab e Shift+Tab
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await wait(20);
    const tabStaysInsideDialog = Boolean(dialog && dialog.contains(document.activeElement));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    await wait(20);
    const shiftTabStaysInsideDialog = Boolean(dialog && dialog.contains(document.activeElement));

    // 3. Pressiona Esc -> fecha diálogo sem chamar backup.revert
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(80);
    const escClosedDialog = !document.querySelector('[role="alertdialog"]');
    const revertCallsAfterEsc = revertCalls.length;

    // 4. Abre "Ver itens" e clica "Reverter item" -> abre diálogo de item -> confirma
    const verItensBtn = Array.from(document.querySelectorAll('button')).find(b => /Ver itens/i.test(b.textContent || ''));
    verItensBtn.click();
    await wait(120);
    const revItemBtn = Array.from(document.querySelectorAll('[data-testid="snapshot-items-view"] button')).find(b => /Reverter item/i.test(b.textContent || ''));
    revItemBtn.click();
    await wait(160);
    const itemDialog = document.querySelector('[role="alertdialog"]');
    const itemDialogOpened = Boolean(itemDialog && /Confirmar reversão de item/i.test(itemDialog.textContent || ''));

    const confirmBtn = itemDialog ? Array.from(itemDialog.querySelectorAll('button')).find(b => /Reverter item/i.test(b.textContent || '')) : null;
    if (confirmBtn) confirmBtn.click();
    await wait(180);

    const revertCallsAfterConfirm = revertCalls.length;
    const confirmedPayloadTrue = Boolean(revertCalls[0] && revertCalls[0].confirmed === true);
    const rowResultEl = document.querySelector('[data-testid="snapshot-revert-result"]');
    const rowResultShown = Boolean(rowResultEl && /Reversão concluída/i.test(rowResultEl.textContent || ''));
    const restartExplorerShownInRow = Boolean(rowResultEl && /Reiniciar Windows Explorer/i.test(rowResultEl.textContent || ''));

    await fetch('/__report', {
      method: 'POST',
      body: JSON.stringify({
        revertCallsBeforeConfirm,
        batchDialogOpened,
        batchTitleOk,
        batchConfirmLabelOk,
        initialFocusIsCancel,
        tabStaysInsideDialog,
        shiftTabStaysInsideDialog,
        externalWarningVisible,
        escClosedDialog,
        revertCallsAfterEsc,
        itemDialogOpened,
        revertCallsAfterConfirm,
        confirmedPayloadTrue,
        rowResultShown,
        restartExplorerShownInRow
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
            report = JSON.parse(body) as DialogTestReport;
            res.writeHead(200, { Connection: 'close' });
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
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', Connection: 'close' });
        if (ext === '.html') {
          res.end(fs.readFileSync(filePath, 'utf8').replace('<head>', () => `<head>${injected}`));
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
            '--virtual-time-budget=4500',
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
        revertCallsBeforeConfirm: 0,
        batchDialogOpened: true,
        batchTitleOk: true,
        batchConfirmLabelOk: true,
        initialFocusIsCancel: true,
        tabStaysInsideDialog: true,
        shiftTabStaysInsideDialog: true,
        externalWarningVisible: true,
        escClosedDialog: true,
        revertCallsAfterEsc: 0,
        itemDialogOpened: true,
        revertCallsAfterConfirm: 1,
        confirmedPayloadTrue: true,
        rowResultShown: true,
        restartExplorerShownInRow: true
      });
    },
    // Prazo folgado para PC ocupado: o teste prova a tela, não a velocidade do Edge
    120000
  );
});
