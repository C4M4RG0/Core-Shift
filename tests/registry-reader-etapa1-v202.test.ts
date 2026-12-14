import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeOemConsoleBuffer } from '@core/security/console-encoding';
import { parseRegQueryOutput, valuesMatch, type RegistryReader } from '@core/optimization-engine/registry-reader';
import type { RegistryWriter, RegistryWriteResult } from '@core/optimization-engine/registry-writer';
import { OptimizationEngine } from '@core/optimization-engine/engine';
import { BackupService } from '@core/backup/backup-service';
import { CoreDatabase } from '@core/storage/database';
import { OPTIMIZATION_CATALOG } from '@optimizations/catalog';
import type { RegistryData, RegistryHive, RegistryReadResult, SystemContext } from '@shared/types/optimization';

/**
 * Monta um Buffer com os bytes reais emitidos pelo reg.exe em CP850 (pt-BR),
 * onde 'ã' = 0xC6.
 */
function buildCp850RegBuffer(keyPath: string, valueBytes: Buffer): Buffer {
  // "    (padr\xC6o)    REG_SZ    "
  const prefix = Buffer.concat([
    Buffer.from(`\r\n${keyPath}\r\n    (padr`, 'ascii'),
    Buffer.from([0xc6]), // ã em CP850
    Buffer.from('o)    REG_SZ    ', 'ascii')
  ]);
  return Buffer.concat([prefix, valueBytes, Buffer.from('\r\n\r\n', 'ascii')]);
}

function makeWin11Context(): SystemContext {
  return {
    isWindows11: true,
    build: 26100,
    editionId: 'Professional',
    chassis: 'desktop',
    gpuVendors: ['NVIDIA'],
    userIsAdmin: false
  };
}

describe('v2.0.2 Etapa 1 — Leitor de Registro independente do idioma e bytes reais CP850/CP437/UTF-8', () => {
  const clsidPath =
    'HKEY_CURRENT_USER\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32';

  it('interpreta fixtures reais em Buffer CP850 (valor padrão vazio, com texto e não definido)', () => {
    // 1. (padrão) REG_SZ vazio (caso exato do menu de contexto clássico)
    const emptyCp850 = buildCp850RegBuffer(clsidPath, Buffer.alloc(0));
    const decodedEmpty = decodeOemConsoleBuffer(emptyCp850, 850);
    expect(decodedEmpty).toContain('(padrão)');
    expect(decodedEmpty).not.toContain('\uFFFD');
    const parsedEmpty = parseRegQueryOutput(decodedEmpty, '');
    expect(parsedEmpty).toEqual({ exists: true, type: 'REG_SZ', value: '' });
    expect(valuesMatch(parsedEmpty, '')).toBe(true);

    // 2. (padrão) REG_SZ com texto
    const textCp850 = buildCp850RegBuffer(clsidPath, Buffer.from('txtfilelegacy', 'ascii'));
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(textCp850, 850), '')).toEqual({
      exists: true,
      type: 'REG_SZ',
      value: 'txtfilelegacy'
    });

    // 3. Valor padrão não definido: "(valor n\xC6o definido)" em CP850 -> exists: false
    const unsetValCp850 = Buffer.concat([
      Buffer.from('(valor n', 'ascii'),
      Buffer.from([0xc6]), // ã em CP850
      Buffer.from('o definido)', 'ascii')
    ]);
    const unsetCp850 = buildCp850RegBuffer('HKEY_CURRENT_USER\\Environment', unsetValCp850);
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(unsetCp850, 850), '')).toEqual({
      exists: false,
      type: null,
      value: null
    });

    // 4. Saída vazia (equivalente a chave inexistente / exitCode 1)
    expect(parseRegQueryOutput('', '')).toEqual({ exists: false, type: null, value: null });
  });

  it('interpreta fixtures em inglês (CP437), alemão (independente de tradução) e UTF-8 (65001)', () => {
    // Inglês (CP437): vazio, texto e (value not set)
    const enEmpty = Buffer.from(`\r\n${clsidPath}\r\n    (Default)    REG_SZ    \r\n\r\n`, 'ascii');
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(enEmpty, 437), '')).toEqual({
      exists: true,
      type: 'REG_SZ',
      value: ''
    });

    const enText = Buffer.from(`\r\n${clsidPath}\r\n    (Default)    REG_SZ    txtfilelegacy\r\n\r\n`, 'ascii');
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(enText, 437), '')).toEqual({
      exists: true,
      type: 'REG_SZ',
      value: 'txtfilelegacy'
    });

    const enUnset = Buffer.from(
      `\r\nHKEY_CURRENT_USER\\Environment\r\n    (Default)    REG_SZ    (value not set)\r\n\r\n`,
      'ascii'
    );
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(enUnset, 437), '')).toEqual({
      exists: false,
      type: null,
      value: null
    });

    // Alemão (prova que não depende de lista de traduções)
    const deEmpty = Buffer.from(`\r\n${clsidPath}\r\n    (Standard)    REG_SZ    \r\n\r\n`, 'utf8');
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(deEmpty, 65001), '')).toEqual({
      exists: true,
      type: 'REG_SZ',
      value: ''
    });

    const deUnset = Buffer.from(
      `\r\nHKEY_CURRENT_USER\\Environment\r\n    (Standard)    REG_SZ    (Wert nicht festgelegt)\r\n\r\n`,
      'utf8'
    );
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(deUnset, 65001), '')).toEqual({
      exists: false,
      type: null,
      value: null
    });

    // UTF-8 (página 65001) com "(padrão)" em UTF-8
    const utf8Empty = Buffer.from(`\r\n${clsidPath}\r\n    (padrão)    REG_SZ    \r\n\r\n`, 'utf8');
    expect(parseRegQueryOutput(decodeOemConsoleBuffer(utf8Empty, 65001), '')).toEqual({
      exists: true,
      type: 'REG_SZ',
      value: ''
    });
  });

  it('usa encoding: "oem" em registry-reader.ts, registry-writer.ts e startup-manager.ts sem rótulo traduzido', () => {
    const readerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/core/optimization-engine/registry-reader.ts'),
      'utf8'
    );
    expect(readerSrc).toContain("encoding: 'oem'");
    expect(readerSrc).not.toMatch(/Default\|Padr/);

    const writerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/core/optimization-engine/registry-writer.ts'),
      'utf8'
    );
    const writerRegCalls = writerSrc.match(/runBinary\('reg'/g) ?? [];
    const writerOemCalls = writerSrc.match(/encoding:\s*'oem'/g) ?? [];
    expect(writerOemCalls.length).toBeGreaterThanOrEqual(writerRegCalls.length);

    const startupSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/core/windows-mgmt/startup-manager.ts'),
      'utf8'
    );
    expect(startupSrc).toContain("encoding: 'oem'");
  });

  it('aplica e verifica "Restaurar menu de contexto clássico" usando saída real CP850 sem reversão', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-reg-e1-'));
    const db = new CoreDatabase(path.join(tmpDir, 'test.sqlite'));
    const backup = new BackupService(db);

    const store = new Map<string, Buffer>();
    const makeKey = (hive: RegistryHive, key: string, name: string) => `${hive}\\${key}::${name}`;

    const reader: RegistryReader = {
      async read(hive, key, valueName): Promise<RegistryReadResult> {
        const buf = store.get(makeKey(hive, key, valueName));
        if (!buf) return { exists: false, type: null, value: null };
        const stdout = decodeOemConsoleBuffer(buf, 850);
        return parseRegQueryOutput(stdout, valueName);
      }
    };

    const writer: RegistryWriter = {
      async write(hive, key, valueName, _type, value: RegistryData): Promise<RegistryWriteResult> {
        if (valueName === '') {
          store.set(makeKey(hive, key, ''), buildCp850RegBuffer(`${hive}\\${key}`, Buffer.from(String(value), 'ascii')));
        }
        return { ok: true };
      },
      async deleteValue(hive, key, valueName): Promise<RegistryWriteResult> {
        store.delete(makeKey(hive, key, valueName));
        return { ok: true };
      },
      async deleteKey(hive, key): Promise<RegistryWriteResult> {
        for (const k of Array.from(store.keys())) {
          if (k.startsWith(`${hive}\\${key}`)) store.delete(k);
        }
        return { ok: true };
      }
    };

    const engine = new OptimizationEngine(OPTIMIZATION_CATALOG, reader, { allowApply: true, writer });
    const sys = makeWin11Context();
    const optId = 'windows.explorer.classic-context-menu';

    try {
      // Estado inicial: não aplicada
      const before = await engine.detect(optId, sys);
      expect(before.state).toBe('not-applied');

      // Aplicar e verificar pós-aplicação (valor padrão vazio em CP850) -> 1 aplicada, 0 revertida
      const applyReport = await engine.apply([optId], sys, backup, {
        label: 'Teste menu clássico CP850'
      });
      expect(applyReport.summary.applied).toBe(1);
      expect(applyReport.summary.rolledBack).toBe(0);
      expect(applyReport.summary.failed).toBe(0);

      const afterApply = await engine.detect(optId, sys);
      expect(afterApply.state).toBe('applied');

      // Reverter pelo snapshot -> volta para não aplicada
      const revertReport = await engine.revertSnapshot(applyReport.snapshotId!, backup);
      expect(revertReport.summary.reverted).toBe(1);
      expect(revertReport.summary.failed).toBe(0);

      const afterRevert = await engine.detect(optId, sys);
      expect(afterRevert.state).toBe('not-applied');
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
