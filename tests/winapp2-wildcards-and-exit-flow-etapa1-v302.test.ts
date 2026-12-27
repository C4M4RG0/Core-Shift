import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({
  handlers: new Map<string, (event: { preventDefault: () => void }) => void>(),
  showMessageBoxSync: vi.fn(() => 1),
  hide: vi.fn()
}));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  nativeTheme: { shouldUseDarkColors: true, themeSource: 'dark' },
  dialog: { showMessageBoxSync: electronMock.showMessageBoxSync },
  BrowserWindow: class {
    webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn() };
    once = vi.fn();
    hide = electronMock.hide;
    loadURL = vi.fn(async () => undefined);
    on(name: string, handler: (event: { preventDefault: () => void }) => void) {
      electronMock.handlers.set(name, handler);
    }
  }
}));

import { enumerateRuleRoot } from '@core/deep-clean/enumerator';
import { parseWinapp2Subset } from '@core/deep-clean/winapp2-parser';
import { CloseConfirmationCoordinator } from '@main/windows/close-guard';
import { ExitFlow } from '@main/windows/exit-flow';
import { createMainWindow } from '@main/windows/main-window';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Monta uma árvore em pasta temporária, aplica o catálogo e devolve os candidatos da varredura completa. */
async function scanWith(root: string, excludes: string[], files: string[]) {
  const base = mkdtempSync(join(tmpdir(), 'coreshift-v302-e1-'));
  tempDirs.push(base);
  const local = join(base, 'AppData', 'Local');
  for (const file of files) {
    const full = join(local, file);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, 'x');
  }
  const ini = [
    '[Teste*]',
    `FileKey1=%LocalAppData%\\${root}|*.*|RECURSE`,
    ...excludes.map((e, i) => `ExcludeKey${i + 1}=${e}`)
  ].join('\r\n');
  const parsed = parseWinapp2Subset(ini, 'test.ini', { USERPROFILE: base, LOCALAPPDATA: local });
  const rule = parsed.acceptedRules[0];
  const scan = rule ? await enumerateRuleRoot(join(local, root), rule, new AbortController().signal) : null;
  return { rejected: parsed.rejectedEntries, names: scan?.files.map((f) => f.relativePath).sort() ?? null };
}

describe('v3.0.2 Etapa 1 — curingas no caminho do ExcludeKey', () => {
  const profiles = ['App\\Profiles\\p1\\a.db', 'App\\Profiles\\p1\\b.tmp', 'App\\Profiles\\c.db'];

  it.each([
    ['igual à raiz', 'PATH|%LocalAppData%\\App\\Prof*|*.db', ['p1/b.tmp']],
    ['igual à raiz com ?', 'PATH|%LocalAppData%\\App\\Profile?|*.db', ['p1/b.tmp']],
    ['acima da raiz', 'PATH|%LocalAppData%\\A*|*.db', ['p1/b.tmp']],
    ['acima da raiz sem padrão', 'PATH|%LocalAppData%\\A*\\', []],
    ['abaixo da raiz', 'PATH|%LocalAppData%\\App\\Profiles\\p*|*.db', ['c.db', 'p1/b.tmp']],
    ['raiz e subpasta com curinga', 'PATH|%LocalAppData%\\App\\Prof*\\p*\\', ['c.db']],
    ['maiúsculas e minúsculas', 'PATH|%localappdata%\\APP\\PROF*|*.DB', ['p1/b.tmp']],
    ['*.* como nome de pasta', 'PATH|%LocalAppData%\\App\\*.*|*.db', ['p1/b.tmp']],
    ['*.* nas pastas do padrão', 'PATH|%LocalAppData%\\App|*.*\\*.db', ['p1/b.tmp']],
    ['FILE igual à raiz', 'FILE|%LocalAppData%\\App\\Prof*|c.db', ['p1/a.db', 'p1/b.tmp']],
    ['curinga nas pastas do padrão', 'FILE|%LocalAppData%\\App|Prof*\\c.db', ['p1/a.db', 'p1/b.tmp']],
    ['curinga nas pastas do padrão (PATH)', 'PATH|%LocalAppData%\\App|Prof*\\*.db', ['p1/b.tmp']]
  ])('%s: nenhum arquivo excluído vira candidato', async (_label, exclude, expected) => {
    const res = await scanWith('App\\Profiles', [exclude], profiles);
    expect(res.rejected).toEqual([]);
    expect(res.names).toEqual(expected);
  });

  it('mantém a proteção de Profiles\\*\\keep e o curinga vale para um único nível', async () => {
    const res = await scanWith(
      'App\\Profiles',
      ['PATH|%LocalAppData%\\App\\Profiles\\*\\keep\\'],
      ['App\\Profiles\\p1\\keep\\a.db', 'App\\Profiles\\p1\\x\\keep\\b.db', 'App\\Profiles\\p1\\c.tmp']
    );
    expect(res.names).toEqual(['p1/c.tmp', 'p1/x/keep/b.db']);
  });

  it('App\\* não alcança App2 e curinga de outra pasta não interfere', async () => {
    const res = await scanWith(
      'App2\\Cache',
      ['PATH|%LocalAppData%\\App\\*|*.db', 'PATH|%LocalAppData%\\Outro*\\Cache'],
      ['App2\\Cache\\a.db']
    );
    expect(res.names).toEqual(['a.db']);
  });

  it.each(['PATH|%LocalAppData%\\App\\**\\keep|*.db', 'PATH|*\\Profiles|*.db', 'PATH|App\\Profiles|*.db'])(
    'rejeita a seção com motivo quando a exclusão é ambígua: %s',
    async (exclude) => {
      const res = await scanWith('App\\Profiles', [exclude], profiles);
      expect(res.names).toBeNull();
      expect(res.rejected[0]?.reason).toMatch(/ExcludeKey/);
    }
  );
});

describe('v3.0.2 Etapa 1 — aviso único ao fechar', () => {
  let active: string[];
  let closeToTray: boolean;

  beforeEach(() => {
    active = ['Manutenção do sistema'];
    closeToTray = false;
    electronMock.handlers.clear();
    electronMock.hide.mockClear();
    electronMock.showMessageBoxSync.mockReset().mockReturnValue(1);
  });

  function openWindow(startMinimized: boolean) {
    const flow = new ExitFlow({ shouldCloseToTray: () => closeToTray, getActiveOperations: () => active });
    const win = createMainWindow({ preloadPath: 'preload.js', startMinimized, ...flow.windowOptions() });
    const fire = () => {
      const event = { preventDefault: vi.fn() };
      electronMock.handlers.get('close')!(event);
      return event.preventDefault.mock.calls.length > 0;
    };
    const beforeQuit = () => {
      const event = { preventDefault: vi.fn() };
      flow.handleBeforeQuit(event, win);
      return event.preventDefault.mock.calls.length > 0;
    };
    return { flow, win, fire, beforeQuit };
  }

  it.each([true, false])('pergunta uma vez pelo X, pela bandeja e no encerramento (iniciar minimizada: %s)', (min) => {
    const box = electronMock.showMessageBoxSync;

    const x = openWindow(min);
    expect(x.fire()).toBe(false);
    expect(x.beforeQuit()).toBe(false);
    expect(box).toHaveBeenCalledTimes(1);

    box.mockClear();
    const tray = openWindow(min);
    expect(tray.flow.confirmQuit(tray.win)).toBe(true);
    expect(tray.beforeQuit()).toBe(false);
    expect(tray.fire()).toBe(false);
    expect(box).toHaveBeenCalledTimes(1);

    box.mockClear();
    const quit = openWindow(min);
    expect(quit.beforeQuit()).toBe(false);
    expect(quit.fire()).toBe(false);
    expect(box).toHaveBeenCalledTimes(1);
  });

  it('cancelar mantém a janela aberta e a próxima tentativa volta a perguntar', () => {
    electronMock.showMessageBoxSync.mockReturnValue(0);
    const w = openWindow(false);
    expect(w.fire()).toBe(true);
    expect(w.beforeQuit()).toBe(true);
    expect(w.flow.confirmQuit(w.win)).toBe(false);
    expect(w.flow.isQuitting()).toBe(false);
    expect(electronMock.showMessageBoxSync).toHaveBeenCalledTimes(3);
  });

  it('com a bandeja ativa, o X só oculta a janela, sem perguntar', () => {
    closeToTray = true;
    const w = openWindow(false);
    expect(w.fire()).toBe(true);
    expect(electronMock.hide).toHaveBeenCalledTimes(1);
    expect(electronMock.showMessageBoxSync).not.toHaveBeenCalled();
  });

  it('confirmação não vale para sempre: expira, e reabrir a janela a descarta', () => {
    let now = 0;
    const box = vi.fn(() => 1);
    const coord = new CloseConfirmationCoordinator(() => now);
    expect(coord.confirmExitAttempt(null, () => active, box)).toBe(true);
    now = 60 * 60 * 1000;
    expect(coord.confirmExitAttempt(null, () => active, box)).toBe(true);
    expect(box).toHaveBeenCalledTimes(2);

    const w = openWindow(false);
    expect(w.flow.confirmQuit(w.win)).toBe(true);
    w.flow.abandonExit();
    expect(w.flow.isQuitting()).toBe(false);
    w.fire();
    expect(electronMock.showMessageBoxSync).toHaveBeenCalledTimes(2);
  });

  it('fechar sem operação ativa não vale como confirmação para uma operação iniciada depois', () => {
    active = [];
    const w = openWindow(false);
    expect(w.fire()).toBe(false);
    expect(electronMock.showMessageBoxSync).not.toHaveBeenCalled();
    active = ['Instalação de drivers'];
    w.beforeQuit();
    expect(electronMock.showMessageBoxSync).toHaveBeenCalledTimes(1);
  });

  it('main.ts cria a janela principal e a recriada pela mesma função', () => {
    const src = readFileSync('src/main/main.ts', 'utf8');
    expect(src.match(/\bcreateMainWindow\(/g)).toHaveLength(1);
    expect(src).toMatch(/\.\.\.flow\.windowOptions\(\)/);
  });
});
