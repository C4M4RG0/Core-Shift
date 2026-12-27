import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToolsService } from '@core/tools/tools-service';
import { IntegrityCheckResultCard } from '@renderer/components/IntegrityCheckResultCard';
import type { IntegrityCheckKind, IntegrityCheckResult, IntegrityCheckStatus } from '@shared/types/v050';
import { WINDOWS_CLI_OUTPUTS } from './fixtures/windows-cli-outputs';

const { sfc, dism } = WINDOWS_CLI_OUTPUTS;

async function check(kind: IntegrityCheckKind, exitCode: number, stdout: string): Promise<IntegrityCheckResult> {
  return new ToolsService(undefined, async () => ({ exitCode, stdout, stderr: '' })).runIntegrityCheck(kind);
}

type Case = [label: string, kind: IntegrityCheckKind, sample: { ptBR: string; enUS: string }, code: number, status: IntegrityCheckStatus];

const CASES: Case[] = [
  ['DISM sem corrupção', 'dism-check', dism.noCorruption, 0, 'healthy'],
  ['DISM reparável', 'dism-check', dism.repairable, 0, 'issues-found'],
  ['DISM reparável no ScanHealth', 'dism-scan', dism.repairable, 0, 'issues-found'],
  ['DISM não reparável', 'dism-scan', dism.notRepairable, 0, 'unrepairable'],
  ['DISM não reparável com código de erro', 'dism-check', dism.notRepairable, 14098, 'unrepairable'],
  ['SFC sem violações', 'sfc-verify', sfc.noViolations, 0, 'healthy'],
  ['SFC com violações', 'sfc-verify', sfc.violationsFound, 0, 'issues-found'],
  ['SFC com violações e código 1', 'sfc-verify', sfc.violationsFound, 1, 'issues-found'],
  ['SFC com metadados corrompidos', 'sfc-verify', sfc.metadataCorrupted, 0, 'issues-found'],
  ['SFC com reparo pendente', 'sfc-verify', sfc.pendingReboot, 1, 'reboot-required'],
  ['SFC sem Administrador', 'sfc-verify', sfc.requiresAdmin, 1, 'requires-admin'],
  ['SFC com outro reparo em execução', 'sfc-verify', sfc.repairRunning, 1, 'failed'],
  ['SFC sem serviço de reparo', 'sfc-verify', sfc.couldNotStartService, 1, 'failed']
];

describe('v3.0.2 Etapa 2 — resultado verdadeiro nas verificações de integridade', () => {
  it.each(CASES)('%s', async (_label, kind, sample, code, status) => {
    for (const text of [sample.ptBR, sample.enUS]) {
      const res = await check(kind, code, `Versão: 10.0.26300.740\r\n[====100.0%====] \r\n${text}\r\n`);
      expect(res.status, text).toBe(status);
      expect(res.summary).toBeTruthy();
    }
  });

  it.each<[string, IntegrityCheckKind, number, string, IntegrityCheckStatus]>([
    ['código 0 sem texto', 'dism-check', 0, '', 'inconclusive'],
    ['código 0 com texto desconhecido', 'dism-scan', 0, 'A operação foi concluída com êxito.', 'inconclusive'],
    ['SFC com código 0 e idioma desconhecido', 'sfc-verify', 0, 'Der Windows-Ressourcenschutz ...', 'inconclusive'],
    ['texto do DISM não vale para o SFC', 'sfc-verify', 0, dism.noCorruption.ptBR, 'inconclusive'],
    ['texto saudável com código de erro', 'dism-check', 87, dism.noCorruption.ptBR, 'failed'],
    ['código 740', 'dism-check', 740, '', 'requires-admin'],
    ['código 3010', 'dism-check', 3010, '', 'reboot-required'],
    ['código desconhecido', 'dism-check', 87, '', 'failed']
  ])('%s nunca vira sucesso indevido', async (_label, kind, code, text, status) => {
    expect((await check(kind, code, text)).status).toBe(status);
  });

  it('reconhece saída UTF-16 com NUL, quebrada em linhas e com acentos ilegíveis', async () => {
    const utf16 = [...sfc.violationsFound.ptBR].join('\0');
    expect((await check('sfc-verify', 0, utf16)).status).toBe('issues-found');
    expect((await check('sfc-verify', 0, sfc.noViolations.ptBR.replace(/ /g, '\r\n'))).status).toBe('healthy');
    const broken = (s: string) => s.replace(/[^\x00-\x7F]/g, '\uFFFD');
    expect((await check('sfc-verify', 0, broken(sfc.noViolations.ptBR))).status).toBe('healthy');
    expect((await check('sfc-verify', 0, broken(sfc.metadataCorrupted.ptBR))).status).toBe('issues-found');
    expect((await check('dism-check', 0, broken(dism.repairable.ptBR))).status).toBe('issues-found');
    expect((await check('dism-check', 0, broken(dism.notRepairable.ptBR))).status).toBe('unrepairable');
  });

  it('interpreta e mostra a conclusão mesmo depois de uma saída longa de progresso', async () => {
    const res = await check('dism-scan', 0, `${'[=====  50.0%  =====]\r\n'.repeat(2000)}${dism.repairable.ptBR}`);
    expect(res.status).toBe('issues-found');
    expect(res.output).toContain(dism.repairable.ptBR);
    expect(res.output.length).toBeLessThanOrEqual(12000);
  });

  it('a verificação executa só o comando de leitura, uma única vez', async () => {
    const runner = vi.fn(async () => ({ exitCode: 0, stdout: dism.repairable.ptBR, stderr: '' }));
    const res = await new ToolsService(undefined, runner).runIntegrityCheck('dism-check');
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner).toHaveBeenCalledWith('dism', ['/Online', '/Cleanup-Image', '/CheckHealth'], expect.anything());
    expect(res.recommendMaintenance).toBe(true);
  });

  it.each<[IntegrityCheckStatus, string, string]>([
    ['healthy', 'Saudável', '--ok'],
    ['issues-found', 'Problema encontrado', '--warn'],
    ['unrepairable', 'Problema grave', '--danger'],
    ['reboot-required', 'Reinicialização pendente', '--warn'],
    ['requires-admin', 'Exige Administrador', '--warn'],
    ['failed', 'Verificação falhou', '--danger'],
    ['inconclusive', 'Inconclusivo', '--info']
  ])('a tela mostra %s com rótulo, cor e ícone próprios', (status, label, color) => {
    const html = renderToStaticMarkup(
      React.createElement(IntegrityCheckResultCard, {
        result: {
          kind: 'dism-check', status, exitCode: 0, summary: 'Resumo.', output: 'saída',
          recommendMaintenance: status === 'issues-found', durationMs: 1000, checkedAt: 0
        },
        onOpenMaintenance: () => {}
      })
    );
    expect(html).toContain(label);
    expect(html).toContain(`border-[var(${color})]`);
    expect(html).toContain(`text-[var(${color})]`);
    expect(html).toContain('role="status"');
    expect(html.includes('lucide-circle-check')).toBe(status === 'healthy');
    expect(html.includes('Abrir Manutenção do sistema')).toBe(status === 'issues-found');
  });
});
