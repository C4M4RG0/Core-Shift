import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sortDeepCleanCandidates } from '@core/deep-clean/candidate-sorter';
import { DeepCleanSessionController } from '@core/deep-clean/session-controller';
import { extractDriveLetterFromPath } from '@core/deep-clean/volume-provider';
import type { DeepCleanCandidate, DeepCleanRule, DeepCleanVolumeInfo } from '@shared/types/deep-clean';

const tempRoots: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

function mkRule(id: string, rootDir: string, category: DeepCleanRule['category'] = 'windows-temp'): DeepCleanRule {
  return {
    id,
    name: `Regra ${id}`,
    description: `Descrição ${id}`,
    category,
    origin: 'coreshift-native',
    license: 'MIT',
    version: '1.0.0',
    validationState: 'verified',
    detectConditions: [],
    compatibility: { os: ['win10', 'win11'] },
    allowedRoots: [rootDir],
    includePatterns: ['**/*'],
    excludePatterns: [],
    minAgeHours: 0,
    requiresAdmin: false,
    risk: 'safe',
    sideEffects: 'Nenhum.',
    recoveryMode: 'quarantine-supported',
    recoveryNote: 'Quarentena.',
    maxDepth: 4
  };
}

describe('Deep Clean — Etapa 3 (Discos a escanear, identidade de volume e Organizar por)', () => {
  it('escaneia somente raízes dos volumes selecionados (dois volumes) e sinaliza regras fora do escopo', async () => {
    const base = makeTempDir('coreshift-dc-s3-vols-');
    const dirA = join(base, 'vol-a');
    const dirB = join(base, 'vol-b');
    mkdirSync(dirA, { recursive: true });
    mkdirSync(dirB, { recursive: true });
    writeFileSync(join(dirA, 'sys-temp.tmp'), '123456', 'utf8');
    writeFileSync(join(dirB, 'game-cache.bin'), '1234567890', 'utf8');

    const actualLetter = extractDriveLetterFromPath(base) ?? 'C:';
    const otherLetter = actualLetter === 'C:' ? 'D:' : 'C:';

    // Regra 1 no volume real (actualLetter) e Regra 2 em outro volume (otherLetter)
    const rules = [
      mkRule('rule-vol-actual', dirA, 'windows-temp'),
      mkRule('rule-vol-other', `${otherLetter}\\FakeGamesCache\\nonexistent`, 'games')
    ];

    const volumes: DeepCleanVolumeInfo[] = [
      {
        volumeId: 'vol-SERIAL-A',
        letter: actualLetter,
        label: 'Sistema',
        fileSystem: 'NTFS',
        totalBytes: 500 * 1024 ** 3,
        freeBytes: 200 * 1024 ** 3,
        driveType: 'fixed',
        isSystemVolume: true,
        accessible: true,
        statusNote: null
      },
      {
        volumeId: 'vol-SERIAL-B',
        letter: otherLetter,
        label: 'Dados',
        fileSystem: 'NTFS',
        totalBytes: 1000 * 1024 ** 3,
        freeBytes: 800 * 1024 ** 3,
        driveType: 'fixed',
        isSystemVolume: false,
        accessible: true,
        statusNote: null
      }
    ];

    const controller = new DeepCleanSessionController(
      undefined,
      rules,
      undefined,
      undefined,
      undefined,
      undefined,
      async () => volumes
    );

    // 1. Seleciona somente o segundo volume (otherLetter) -> regra do volume atual é ignorada com aviso explícito
    const scanOnlyOther = await controller.runScanToCompletion({
      mode: 'quick',
      volumeIds: ['vol-SERIAL-B']
    });
    expect(scanOnlyOther.matchedCandidates).toBe(0);
    expect(scanOnlyOther.rulesOutsideSelectedVolumes).toBe(1);
    expect(scanOnlyOther.warnings.some((w) => /outro disco|outro volume/i.test(w))).toBe(true);

    // 2. Seleciona somente o volume atual (actualLetter) -> encontra apenas dirA e marca volumeId/volumeLetter
    const scanActual = await controller.runScanToCompletion({
      mode: 'quick',
      volumeIds: ['vol-SERIAL-A']
    });
    expect(scanActual.matchedCandidates).toBe(1);
    expect(scanActual.rulesOutsideSelectedVolumes).toBe(1);
    const page = controller.getPage({ sessionId: scanActual.sessionId });
    expect(page.items[0]?.volumeId).toBe('vol-SERIAL-A');
    expect(page.items[0]?.volumeLetter).toBe(actualLetter);

    // 3. Mudança de seleção de discos após a prévia exige nova varredura e invalida IDs da sessão anterior
    const scanBoth = await controller.runScanToCompletion({
      mode: 'quick',
      volumeIds: ['vol-SERIAL-A', 'vol-SERIAL-B']
    });
    expect(scanBoth.sessionId).not.toBe(scanActual.sessionId);
    expect(() =>
      controller.createExecutionPlan(scanBoth.sessionId, [page.items[0]!.candidateId])
    ).toThrow(/Candidato não encontrado/);
  });

  it('trata volume desconectado na varredura, volume removido antes da execução e letra reaproveitada por outro disco', async () => {
    const base = makeTempDir('coreshift-dc-s3-disconnect-');
    const targetFile = join(base, 'keep-on-swap.tmp');
    writeFileSync(targetFile, 'conteudo-seguro', 'utf8');

    const letter = extractDriveLetterFromPath(base) ?? 'C:';

    let liveVolumes: DeepCleanVolumeInfo[] = [
      {
        volumeId: 'vol-ORIG-1111',
        letter,
        label: 'Disco Original',
        fileSystem: 'NTFS',
        totalBytes: 500 * 1024 ** 3,
        freeBytes: 100 * 1024 ** 3,
        driveType: 'removable',
        isSystemVolume: false,
        accessible: true,
        statusNote: null
      }
    ];

    const controller = new DeepCleanSessionController(
      undefined,
      [mkRule('rule-removable', base)],
      undefined,
      undefined,
      undefined,
      undefined,
      async () => liveVolumes
    );

    // Solicita volume válido + volume inexistente/desconectado
    const scan = await controller.runScanToCompletion({
      mode: 'quick',
      volumeIds: ['vol-ORIG-1111', 'vol-DESCONECTADO-9999']
    });
    expect(scan.matchedCandidates).toBe(1);
    expect(scan.warnings.some((w) => w.includes('vol-DESCONECTADO-9999'))).toBe(true);

    const cid = controller.getPage({ sessionId: scan.sessionId }).items[0]!.candidateId;

    // Caso A: volume desconectado antes da execução -> item é ignorado e arquivo permanece intacto
    const planDisconnected = controller.createExecutionPlan(scan.sessionId, [cid]);
    liveVolumes = [];
    const repDisconnected = await controller.executePlanToCompletion(planDisconnected.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });
    expect(repDisconnected.counts.deleted).toBe(0);
    expect(repDisconnected.counts.skipped).toBe(1);
    expect(repDisconnected.items[0]?.message).toMatch(/desconectado|indisponível/i);
    expect(existsSync(targetFile)).toBe(true);

    // Caso B: mesma letra reaproveitada por OUTRO volume (volumeId diferente) -> bloqueado por segurança
    const planReusedLetter = controller.createExecutionPlan(scan.sessionId, [cid]);
    liveVolumes = [
      {
        volumeId: 'vol-OUTRO-2222',
        letter,
        label: 'Outro Pendrive',
        fileSystem: 'exFAT',
        totalBytes: 64 * 1024 ** 3,
        freeBytes: 32 * 1024 ** 3,
        driveType: 'removable',
        isSystemVolume: false,
        accessible: true,
        statusNote: null
      }
    ];
    const repReused = await controller.executePlanToCompletion(planReusedLetter.planId, {
      useQuarantine: false,
      confirmedIrreversible: true
    });
    expect(repReused.counts.deleted).toBe(0);
    expect(repReused.counts.skipped).toBe(1);
    expect(repReused.items[0]?.message).toMatch(/letra reaproveitada/i);
    expect(existsSync(targetFile)).toBe(true);
  });

  it('Organizar por ordena tamanhos por bytes (unidades diferentes), nomes com comparação natural, datas/tipos com ausentes no final, cobrindo paginação sem perder itens marcados', async () => {
    const base = makeTempDir('coreshift-dc-s3-sort-');

    // Tamanhos em unidades diferentes: 900 B, 2 KB (2048 B), 1.1 MB (1_153_434 B), 50 B
    const f1 = join(base, 'log10.txt');
    const f2 = join(base, 'log2.txt');
    const f3 = join(base, 'archive.bin');
    const f4 = join(base, 'README'); // sem extensão

    writeFileSync(f1, Buffer.alloc(900, 65));
    writeFileSync(f2, Buffer.alloc(2048, 66));
    writeFileSync(f3, Buffer.alloc(1_153_434, 67));
    writeFileSync(f4, Buffer.alloc(50, 68));

    // Define timestamps distintos
    utimesSync(f1, new Date('2025-01-10T00:00:00Z'), new Date('2025-01-10T00:00:00Z'));
    utimesSync(f2, new Date('2025-05-15T00:00:00Z'), new Date('2025-05-15T00:00:00Z'));
    utimesSync(f3, new Date('2024-06-01T00:00:00Z'), new Date('2024-06-01T00:00:00Z'));
    utimesSync(f4, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));

    const controller = new DeepCleanSessionController(undefined, [mkRule('rule-sort', base)]);
    const scan = await controller.runScanToCompletion({ mode: 'quick' });
    expect(scan.matchedCandidates).toBe(4);

    // Marca 2 itens por ID estável antes de ordenar/paginar
    const initial = controller.getPage({ sessionId: scan.sessionId, sortBy: 'name', sortDirection: 'asc' });
    const markedIds = [initial.items[0]!.candidateId, initial.items[2]!.candidateId];

    // 1. Tamanho crescente por bytes exatos: 50 B (README) < 900 B (log10.txt) < 2 KB (log2.txt) < 1.1 MB (archive.bin)
    const sizeAscPage1 = controller.getPage({
      sessionId: scan.sessionId,
      sortBy: 'size',
      sortDirection: 'asc',
      offset: 0,
      limit: 2
    });
    const sizeAscPage2 = controller.getPage({
      sessionId: scan.sessionId,
      sortBy: 'size',
      sortDirection: 'asc',
      offset: 2,
      limit: 2
    });
    expect([...sizeAscPage1.items, ...sizeAscPage2.items].map((i) => i.fileName)).toEqual([
      'README',
      'log10.txt',
      'log2.txt',
      'archive.bin'
    ]);

    // 2. Nome crescente com comparação natural: archive.bin, log2.txt, log10.txt, README
    const nameAsc = controller.getPage({
      sessionId: scan.sessionId,
      sortBy: 'name',
      sortDirection: 'asc'
    });
    expect(nameAsc.items.map((i) => i.fileName)).toEqual([
      'archive.bin',
      'log2.txt',
      'log10.txt',
      'README'
    ]);

    // 3. Tipo crescente: bin, txt, txt, sem extensão (README sempre no final)
    const typeAsc = controller.getPage({
      sessionId: scan.sessionId,
      sortBy: 'type',
      sortDirection: 'asc'
    });
    expect(typeAsc.items.map((i) => i.fileName)).toEqual([
      'archive.bin',
      'log2.txt',
      'log10.txt',
      'README'
    ]);

    // Tipo decrescente: txt, txt, bin, sem extensão (README ainda no final!)
    const typeDesc = controller.getPage({
      sessionId: scan.sessionId,
      sortBy: 'type',
      sortDirection: 'desc'
    });
    expect(typeDesc.items[typeDesc.items.length - 1]?.fileName).toBe('README');

    // 4. Data de modificação decrescente: 2026 (README), 2025-05 (log2), 2025-01 (log10), 2024 (archive)
    const mtimeDesc = controller.getPage({
      sessionId: scan.sessionId,
      sortBy: 'mtime',
      sortDirection: 'desc'
    });
    expect(mtimeDesc.items.map((i) => i.fileName)).toEqual([
      'README',
      'log2.txt',
      'log10.txt',
      'archive.bin'
    ]);

    // 5. Valores ausentes em mtimeMs (0 / NaN) ficam sempre no final em asc e desc
    const synthetic: DeepCleanCandidate[] = [
      { ...mtimeDesc.items[0]!, candidateId: 'c-missing', fileName: 'missing.tmp', mtimeMs: 0 },
      { ...mtimeDesc.items[1]!, candidateId: 'c-old', fileName: 'old.tmp', mtimeMs: 1000 },
      { ...mtimeDesc.items[2]!, candidateId: 'c-new', fileName: 'new.tmp', mtimeMs: 5000 }
    ];
    expect(sortDeepCleanCandidates(synthetic, 'mtime', 'asc').map((c) => c.candidateId)).toEqual([
      'c-old',
      'c-new',
      'c-missing'
    ]);
    expect(sortDeepCleanCandidates(synthetic, 'mtime', 'desc').map((c) => c.candidateId)).toEqual([
      'c-new',
      'c-old',
      'c-missing'
    ]);

    // 6. Seleção por ID estável preservada integralmente após todas as ordenações e paginações
    const summary = controller.summarizeSelection({
      sessionId: scan.sessionId,
      candidateIds: markedIds
    });
    expect(summary.selectedCount).toBe(2);
  });
});
