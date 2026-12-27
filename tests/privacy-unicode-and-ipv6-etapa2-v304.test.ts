import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { StorageAnalyzerService } from '@core/deep-clean/storage-analyzer';
import type { InventoryService } from '@core/diagnostics/inventory';
import type { ReliabilityService } from '@core/diagnostics/reliability';
import { redactText, SupportBundleService } from '@core/diagnostics/support-bundle';
import { sanitizeDriverLogText } from '@core/drivers-center/scan-log';
import type { HardwareCollector } from '@core/hardware/collector';
import { CoreDatabase } from '@core/storage/database';
import type { AppInfo } from '@shared/types/app';
import type { DeepCleanRule } from '@shared/types/deep-clean';

// Somente nomes, computadores e endereços fictícios ou de faixas de documentação
const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});
const NFD = (s: string) => s.normalize('NFD');
const userOut = (text: string, username: string) => redactText(text, { username }).text;

describe('v3.0.4 Etapa 2 — nomes com acento ou em outro alfabeto', () => {
  it.each(['José', 'Zé', 'Ângela', '山田', 'Иван', 'محمد', 'João Conceição', 'Ana', 'user1'])('oculta "%s" em texto, caminho, JSON e log', (name) => {
    for (const text of [
      `Falha para ${name} ao salvar`,
      `${name}`,
      `D:\\Jogos\\${name}\\a.exe`,
      JSON.stringify({ p: `D:\\Jogos\\${name}\\a.exe`, u: name }),
      `D:\\${name}_backup.zip`,
      ...(/\d$/.test(name) ? [] : [`D:\\${name}2024.zip`]),
      `(${name}), "${name}"; ${name}.`
    ]) {
      for (const variant of [text, text.normalize('NFD')]) {
        const out = userOut(variant, name).normalize('NFC');
        expect(out, variant).not.toContain(name);
        expect(out).toContain('[USUARIO-OCULTO]');
      }
    }
  });

  it('considera maiúsculas, minúsculas e as duas formas do acento, nos dois sentidos', () => {
    for (const [text, user] of [['JOSÉ', 'josé'], [NFD('josé'), 'JOSÉ'], ['José', NFD('José')]] as const) {
      expect(userOut(`x ${text} y`, user)).toBe('x [USUARIO-OCULTO] y');
    }
  });

  it('nome em escrita sem espaços é ocultado mesmo colado a outras letras', () => {
    expect(userOut('山田さんのPC', '山田')).toBe('[USUARIO-OCULTO]さんのPC');
    expect(userOut('Joséさん', 'José')).toBe('[USUARIO-OCULTO]さん');
  });

  it.each<[string, string]>([
    ['Ana', 'análise Banana Anabela ANALOGIA'],
    ['José', 'Joséfina'],
    ['Jose', NFD('José')],
    ['12', 'versão 2012 e 120'],
    ['é', 'é uma falha'],
    ['山', '山 pasta']
  ])('usuário "%s" não altera "%s"', (user, text) => {
    expect(userOut(text, user)).toBe(text);
  });

  it('oculta o nome do computador, inclusive quando o Windows o encurta para 15 caracteres', () => {
    expect(redactText('PC-JOSÉ falhou', { computerName: 'PC-JOSÉ' }).text).toBe('[DISPOSITIVO-OCULTO] falhou');
    expect(
      redactText('ESTACAO-DO-JOSÉ e ESTACAO-DO-JOSÉ-SALA', { computerName: 'ESTACAO-DO-JOSÉ', hostname: 'ESTACAO-DO-JOSÉ-SALA' }).text
    ).toBe('[DISPOSITIVO-OCULTO] e [DISPOSITIVO-OCULTO]');
  });
});

describe('v3.0.4 Etapa 2 — endereços IPv6', () => {
  it.each([
    '::1', 'fe80::1', '2001:db8::1', 'fd12:3456:789a::5', '2001:db8:1:2:3:4:5:6', 'fe80::1%12', 'fe80::1%eth0', '::ffff:192.0.2.1', '2001:DB8::ABCD'
  ])('oculta %s', (ip) => {
    for (const [text, expected] of [
      [`host ${ip} falhou`, 'host [IP-OCULTO] falhou'],
      [`Resposta de ${ip}: tempo<1ms`, 'Resposta de [IP-OCULTO]: tempo<1ms'],
      [`http://[${ip}]:8080/`, 'http://[[IP-OCULTO]]:8080/'],
      [`ip:${ip}`, 'ip:[IP-OCULTO]'],
      [`fim ${ip}.`, 'fim [IP-OCULTO].'],
      [JSON.stringify({ ip }), '{"ip":"[IP-OCULTO]"}']
    ] as const) {
      expect(redactText(text, {}).text).toBe(expected);
    }
  });

  it.each([
    'às 12:30:45', '2026-12-27T10:11:12.123Z', 'std::vector<int>', 'app::Janela', 'versão 45.8.2', 'C:\\Jogos\\a.exe',
    'linha 10: erro', 'a::', 'proporção 16:9', 'operador ::'
  ])('não altera "%s"', (text) => {
    expect(redactText(text, {}).text).toBe(text);
  });

  it('endereço MAC continua com o próprio marcador', () => {
    expect(redactText('AA:BB:CC:DD:EE:FF', {}).text).toBe('[MAC-OCULTO]');
  });
});

describe('v3.0.4 Etapa 2 — todas as saídas exportadas', () => {
  const USER = 'José';
  const HOST = 'PC-JOSÉ';
  const mockIdentity = () => {
    vi.spyOn(os, 'userInfo').mockReturnValue({ username: USER } as ReturnType<typeof os.userInfo>);
    vi.spyOn(os, 'hostname').mockReturnValue(HOST);
  };
  const expectClean = (text: string, label: string) => {
    const nfc = text.normalize('NFC');
    for (const secret of [USER, HOST, '2001:db8::1']) expect(nfc, `${label}: ${secret}`).not.toContain(secret);
  };
  const tempDir = () => {
    const d = mkdtempSync(join(os.tmpdir(), 'coreshift-v304-e2-'));
    dirs.push(d);
    return d;
  };

  it('pacote de suporte: relatório, JSON e logs', async () => {
    mockIdentity();
    const db = new CoreDatabase(':memory:');
    db.insertLog('error', 'teste', `Falha de ${USER} em D:\\Jogos\\${USER}\\a.exe no ${HOST}`, { ip: '2001:db8::1', dono: USER });
    const svc = new SupportBundleService(
      () => ({ name: 'CoreShift', version: '3.0.4', databaseAvailable: true }) as AppInfo,
      db,
      { getSystemInfo: async () => null } as unknown as HardwareCollector,
      {} as ReliabilityService,
      {} as InventoryService
    );
    const preview = await svc.buildPreview({
      days: 7, includeAppInfo: true, includeSystemInfo: true, includeRecentErrors: true,
      includeReliabilityEvents: false, includeInventoryDiff: false, redactSensitiveData: true
    });
    db.close();
    expect(preview.files.map((f) => f.name)).toEqual(['report.md', 'bundle.json', 'logs.txt']);
    for (const f of preview.files) {
      expect(f.content).toContain('Falha de [USUARIO-OCULTO]');
      expectClean(f.content, f.name);
    }
  });

  it('análise de armazenamento: caminho e nome de cada arquivo, sem mexer em outras palavras', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, `${USER}_notas.txt`), 'conteúdo repetido para agrupar');
    writeFileSync(join(dir, `Cópia de ${USER}.txt`), 'conteúdo repetido para agrupar');
    writeFileSync(join(dir, 'Joséfina.txt'), 'x');
    mockIdentity();
    const analyzer = new StorageAnalyzerService();
    const rep = await analyzer.runAnalysisToCompletion({ rootPath: dir });
    expect(rep.largestFiles).toHaveLength(3);
    const { json } = analyzer.formatSanitizedExport(rep.analysisId);
    expect(json).toContain('[USUARIO-OCULTO]_notas.txt');
    expect(json).toContain('Joséfina.txt');
    expectClean(json.replaceAll('Joséfina', ''), 'armazenamento');
  });

  it('prévia da Limpeza Profunda: caminho completo, relativo e avisos, com o mesmo formato', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, `Relatório de ${USER}.tmp`), 'x');
    writeFileSync(join(dir, 'Joséfina.tmp'), 'x');
    const rule: DeepCleanRule = {
      id: 'teste.regra', version: '1', name: 'Teste', category: 'windows-temp', description: 'x', risk: 'safe', allowedRoots: ['%LOCALAPPDATA%'],
      includePatterns: ['**/*'], excludePatterns: [], detectConditions: [], requiresAdmin: false, sideEffects: '', recoveryMode: 'quarantine-supported', recoveryNote: ''
    } as unknown as DeepCleanRule;
    const bad = { ...rule, id: 'teste.bloqueada', allowedRoots: [`D:\\${USER}\\..\\x`] };
    const ctrl = new DeepCleanSessionController(undefined, [rule, bad], () => ({ LOCALAPPDATA: dir, USERPROFILE: `C:\\Users\\${USER}` }));
    const session = await ctrl.runScanToCompletion({ mode: 'deep' });
    expect(session.warnings.join()).toContain(USER);
    mockIdentity();
    const { json } = ctrl.formatSanitizedExport(session.sessionId);
    const parsed = JSON.parse(json);
    expect(parsed.format).toBe('coreshift-deep-clean-preview-v1');
    expect(parsed.candidates.map((c: { relativePath: string }) => c.relativePath).sort()).toEqual(['Joséfina.tmp', 'Relatório de <USER>.tmp']);
    expectClean(json.replaceAll('Joséfina', ''), 'limpeza');
  });

  it('log de drivers: sobrenome depois do espaço não sobra', () => {
    expect(sanitizeDriverLogText('C:\\Users\\Maria Silva\\Downloads\\d.exe')).toBe('C:\\Users\\[USUARIO]\\Downloads\\d.exe');
    expect(sanitizeDriverLogText('"C:\\Users\\José" ok')).toBe('"C:\\Users\\[USUARIO]" ok');
  });
});
