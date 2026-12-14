import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeCp850, decodeOemConsoleBuffer, sanitizeThermalZoneC } from '@core/security/console-encoding';
import { parseCpuTopology, parsePowerScheme } from '@core/hardware/collector';
import { formatCoresThreads, pickCoreGridColumns } from '@renderer/pages/HardwarePages';
import { UNAVAILABLE } from '@renderer/lib/format';

describe('v2.0.1 Etapa 3 — Dados da tela Processador (CP850, núcleos/threads, térmica e grade)', () => {
  it('decodifica saída CP850 do powercfg com "Desempenho Máximo", "Equilibrado" e "Economia de energia" sem caracteres quebrados', () => {
    // Em CP850: 'á' = 0xA0, 'í' = 0xA1, 'ó' = 0xA2, 'ç' = 0x87, 'ã' = 0xC6
    const maxPerfCp850 = Buffer.concat([
      Buffer.from('GUID do Esquema de Energia: e9a42b02-d5df-448d-aa00-03f14749eb61  (Desempenho M', 'ascii'),
      Buffer.from([0xa0]), // á em CP850
      Buffer.from('ximo)\r\n', 'ascii')
    ]);

    const decodedMax = decodeOemConsoleBuffer(maxPerfCp850, 850);
    expect(decodedMax).not.toContain('\uFFFD');
    expect(decodedMax).not.toContain('◆');
    const parsedMax = parsePowerScheme(decodedMax);
    expect(parsedMax.guid).toBe('e9a42b02-d5df-448d-aa00-03f14749eb61');
    expect(parsedMax.name).toBe('Desempenho Máximo');

    const balancedBuf = Buffer.from(
      'GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Equilibrado)\r\n',
      'ascii'
    );
    expect(parsePowerScheme(decodeOemConsoleBuffer(balancedBuf, 850)).name).toBe('Equilibrado');

    const saverBuf = Buffer.from(
      'GUID do Esquema de Energia: a1841308-3541-4fab-bc81-f71556f20b4a  (Economia de energia)\r\n',
      'ascii'
    );
    expect(parsePowerScheme(decodeOemConsoleBuffer(saverBuf, 850)).name).toBe('Economia de energia');

    // Testa também decodeCp850 direto com ç e ã
    const ptBuf = Buffer.from([0x43, 0x6f, 0x6e, 0x66, 0x69, 0x67, 0x75, 0x72, 0x61, 0x87, 0xc6, 0x6f]);
    expect(decodeCp850(ptBuf)).toBe('Configuração');
  });

  it('parseCpuTopology trata um processador (objeto único), dois processadores e campo NumberOfCores ausente', () => {
    // 1 processador retornado como objeto único (não array)
    expect(
      parseCpuTopology({ NumberOfCores: 6, NumberOfLogicalProcessors: 12 })
    ).toEqual({ cores: 6, threads: 12 });

    // 2 processadores em array
    expect(
      parseCpuTopology([
        { NumberOfCores: 8, NumberOfLogicalProcessors: 16 },
        { NumberOfCores: 8, NumberOfLogicalProcessors: 16 }
      ])
    ).toEqual({ cores: 16, threads: 32 });

    // NumberOfCores ausente, fallback para NumberOfEnabledCore
    expect(
      parseCpuTopology({ NumberOfCores: null, NumberOfEnabledCore: 6, NumberOfLogicalProcessors: 12 })
    ).toEqual({ cores: 6, threads: 12 });

    // Núcleos ausentes, apenas threads disponíveis (via fallback)
    expect(parseCpuTopology({ NumberOfCores: null, NumberOfLogicalProcessors: null }, 12)).toEqual({
      cores: null,
      threads: 12
    });

    // Nenhum campo disponível
    expect(parseCpuTopology(null, null)).toEqual({ cores: null, threads: null });
  });

  it('formatCoresThreads e pickCoreGridColumns formatam corretamente e evitam linha incompleta na grade', () => {
    expect(formatCoresThreads(6, 12)).toBe('6 núcleos, 12 threads');
    expect(formatCoresThreads(null, 12)).toBe('12 threads');
    expect(formatCoresThreads(null, null)).toBe(UNAVAILABLE);

    expect(pickCoreGridColumns(12)).toBe(6);
    expect(pickCoreGridColumns(16)).toBe(8);
    expect(pickCoreGridColumns(8)).toBe(8);
    expect(pickCoreGridColumns(6)).toBe(6);
    expect(pickCoreGridColumns(4)).toBe(4);
    expect(pickCoreGridColumns(20)).toBe(5);
    expect(pickCoreGridColumns(24)).toBe(8);
  });

  it('sanitizeThermalZoneC oculta leituras abaixo de 20 °C ou acima de 110 °C como não confiáveis', () => {
    expect(sanitizeThermalZoneC(16.9)).toBeNull();
    expect(sanitizeThermalZoneC(19.9)).toBeNull();
    expect(sanitizeThermalZoneC(20)).toBe(20);
    expect(sanitizeThermalZoneC(47.4)).toBe(47.4);
    expect(sanitizeThermalZoneC(110)).toBe(110);
    expect(sanitizeThermalZoneC(110.1)).toBeNull();
    expect(sanitizeThermalZoneC(null)).toBeNull();
  });

  it('scripts PowerShell usam @($cpus), Win32_PowerPlan em Unicode e filtro térmico 20..110 °C', () => {
    const hw = fs.readFileSync(path.resolve(process.cwd(), 'scripts/powershell/hardware-info.ps1'), 'utf8');
    expect(hw).toContain("@(Get-Cim 'Win32_Processor')");
    expect(hw).toContain('NumberOfEnabledCore');
    expect(hw).toContain('GetLogicalProcessorInformationEx');
    expect(hw).toContain("Win32_PowerPlan");

    const games = fs.readFileSync(path.resolve(process.cwd(), 'scripts/powershell/games-detect.ps1'), 'utf8');
    expect(games).toContain('Win32_PowerPlan');

    const perf = fs.readFileSync(path.resolve(process.cwd(), 'scripts/powershell/perf-sampler.ps1'), 'utf8');
    expect(perf).toContain('$c -ge 20 -and $c -le 110');
  });
});
