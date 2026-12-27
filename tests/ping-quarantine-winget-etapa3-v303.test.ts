import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuarantineManager, type QuarantineFsOps } from '@core/deep-clean/quarantine-manager';
import { parsePingOutput } from '@core/network/network-service';
import { CoreDatabase } from '@core/storage/database';
import { AppsUpdaterService } from '@core/windows-mgmt/apps-updater';
import type { WinGetAdapter, WinGetInstallCheck, WinGetUpgradesListResult } from '@core/windows-mgmt/winget-adapter';

let db: CoreDatabase;
beforeEach(() => {
  db = new CoreDatabase(':memory:');
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

describe('v3.0.3 Etapa 3 — ping em IPv4 e IPv6', () => {
  const SUMMARY = {
    pt: '\n    Pacotes: Enviados = 2, Recebidos = 2, Perdidos = 0 (0% de perda),\n    Mínimo = 0ms, Máximo = 0ms, Média = 0ms',
    en: '\n    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),\n    Minimum = 7ms, Maximum = 9ms, Average = 8ms'
  };

  it.each<[string, string, number[]]>([
    ['pt-BR ::1', `Resposta de ::1: tempo<1ms \nResposta de ::1: tempo<1ms \nEstatísticas do Ping para ::1:${SUMMARY.pt}`, [0.5, 0.5]],
    ['en-US', `Reply from 2606:4700:4700::1111: time=7ms \nReply from 2606:4700:4700::1111: time=9ms${SUMMARY.en}`, [7, 9]],
    ['alemão com zona', 'Antwort von fe80::1%12: Zeit=3ms\nAntwort von fe80::1%12: Zeit<1ms', [3, 0.5]],
    ['francês com espaços', 'Réponse de 2a00:1450::200e : temps=14 ms\nRéponse de 2a00:1450::200e : temps=15 ms', [14, 15]],
    ['japonês', '::1 からの応答: 時間 =8ms\n::1 からの応答: 時間 <1ms', [8, 0.5]],
    ['IPv4 com resumo', `Resposta de 1.1.1.1: bytes=32 tempo=10ms TTL=57\nResposta de 1.1.1.1: bytes=32 tempo=12ms TTL=57${SUMMARY.pt}`, [10, 12]]
  ])('%s: conta só as respostas', (_label, out, samples) => {
    const r = parsePingOutput(out, 'x', 2);
    expect(r.samplesMs).toEqual(samples);
    expect(r).toMatchObject({ received: 2, lost: 0, lossPct: 0 });
  });

  it('perda parcial e total, com destino inacessível em IPv4 e IPv6', () => {
    const partial = parsePingOutput(
      `Resposta de 2001:db8::1: tempo=20ms\nEsgotado o tempo limite do pedido.\nResposta de fe80::9: Host de destino inacessível.\nHost de destino inacessível.${SUMMARY.pt}`,
      'x', 4
    );
    expect(partial).toMatchObject({ received: 1, lossPct: 75, samplesMs: [20] });
    const total = parsePingOutput(
      'Resposta de 192.168.0.2: Host de destino inacessível.\nResposta de fe80::9: Host de destino inacessível.\nEstatísticas do Ping para fd00::1:', 'x', 2
    );
    expect(total).toMatchObject({ received: 0, lossPct: 100, avgMs: null });
  });
});

describe('v3.0.3 Etapa 3 — quarentena', () => {
  const ROOT = join(tmpdir(), 'coreshift-q-falsa');
  const errno = (code: string) => Object.assign(new Error(`${code}: falha, unlink 'C:\\Users\\Jose\\x'`), { code });

  /** Só o banco é real; nenhum arquivo é tocado. */
  function makeQuarantine(total: number, locked: (n: number) => boolean) {
    for (let n = 0; n < total; n++) {
      db.insertQuarantineItem({
        id: `q-${n}`, planId: 'p', ruleId: 'r', originalPath: `C:\\x\\${n}`, quarantinePath: join(ROOT, 'p', `${n}.qbin`),
        fileName: `${n}.txt`, sizeBytes: 10, sha256: 'x', createdAt: 1000 + Math.floor(n / 3), expiresAt: 9e12
      } as Parameters<CoreDatabase['insertQuarantineItem']>[0]);
    }
    const unlink = vi.fn(async (p: string) => {
      if (unlink.mock.calls.length > total * 3) throw new Error('LAÇO INFINITO');
      if (locked(Number(/(\d+)\.qbin$/.exec(p)![1]))) throw errno('EBUSY');
    });
    return { unlink, qm: new QuarantineManager(db, ROOT, undefined, { unlink } as unknown as QuarantineFsOps) };
  }

  it.each<[string, number, (n: number) => boolean, number]>([
    ['o mais recente bloqueado', 4, (n) => n === 3, 1],
    ['vários bloqueados', 10, (n) => n % 2 === 0, 5],
    ['mais de 200 bloqueados, com livres depois deles', 650, (n) => n >= 200, 450],
    ['todos bloqueados', 3, () => true, 3]
  ])('%s: remove os demais, tenta cada item uma vez e termina', async (_label, total, locked, failed) => {
    const { qm, unlink } = makeQuarantine(total, locked);
    const res = await qm.purgeAllItems();
    expect(res).toMatchObject({ purgedCount: total - failed, freedBytes: (total - failed) * 10, failedCount: failed });
    expect(res.failures).toHaveLength(failed);
    expect(res.failures[0]!.reason).toMatch(/em uso/);
    expect(JSON.stringify(res.failures)).not.toContain('Users');
    expect(unlink).toHaveBeenCalledTimes(total);
    expect(qm.listSummary().activeCount).toBe(failed);
  });

  it('caminho fora da raiz aparece como falha e não é apagado', async () => {
    const { qm, unlink } = makeQuarantine(2, () => false);
    db.insertQuarantineItem({
      id: 'q-fora', planId: 'p', ruleId: 'r', originalPath: 'C:\\x', quarantinePath: 'C:\\Windows\\0.qbin',
      fileName: 'fora.txt', sizeBytes: 10, sha256: 'x', createdAt: 9999, expiresAt: 9e12
    } as Parameters<CoreDatabase['insertQuarantineItem']>[0]);
    const res = await qm.purgeAllItems();
    expect(res).toMatchObject({ purgedCount: 2, failedCount: 1 });
    expect(res.failures[0]).toMatchObject({ fileName: 'fora.txt', reason: expect.stringMatching(/fora da raiz/) });
    expect(unlink.mock.calls.flat().some((p) => p.includes('Windows'))).toBe(false);
  });

  it('a tela separa sucesso total, parcial, nenhum removido e quarentena vazia', async () => {
    const { quarantinePurgeMessages } = await import('@renderer/lib/quarantine-messages');
    const failures = [{ id: 'a', fileName: 'a', reason: 'Arquivo em uso.' }, { id: 'b', fileName: 'b', reason: 'Arquivo em uso.' }];
    const all = quarantinePurgeMessages({ purgedCount: 3, freedBytes: 30, failedCount: 0, failures: [] });
    expect(all).toMatchObject({ info: expect.stringContaining('Quarentena esvaziada: 3'), error: null });
    const partial = quarantinePurgeMessages({ purgedCount: 1, freedBytes: 10, failedCount: 2, failures });
    expect(partial.info).toMatch(/^1 item/);
    expect(partial.error).toMatch(/2 itens não foram removidos.*continuam na quarentena.*Arquivo em uso\.$/);
    const none = quarantinePurgeMessages({ purgedCount: 0, freedBytes: 0, failedCount: 2, failures });
    expect(none).toMatchObject({ info: null, error: expect.stringMatching(/^Nenhum item foi removido/) });
    expect(quarantinePurgeMessages({ purgedCount: 0, freedBytes: 0, failedCount: 0, failures: [] }).info).toMatch(/já estava vazia/);
    expect(readFileSync('src/renderer/components/DeepCleanPreviewTab.tsx', 'utf8')).toContain('quarantinePurgeMessages(res)');
  });

  it('restaurar: só ENOENT prova que o destino está livre', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'coreshift-v303-e3-'));
    try {
      const stored = join(dir, 'p.qbin');
      const dest = join(dir, 'destino.txt');
      writeFileSync(stored, 'novo');
      writeFileSync(dest, 'existente');
      db.insertQuarantineItem({
        id: 'q-1', planId: 'p', ruleId: 'r', originalPath: dest, quarantinePath: stored, fileName: 'destino.txt',
        sizeBytes: 4, sha256: createHash('sha256').update('novo').digest('hex'), createdAt: 1, expiresAt: 9e12
      } as Parameters<CoreDatabase['insertQuarantineItem']>[0]);
      const lstat = vi.fn(async () => { throw errno('EACCES'); });
      const ops = { ...fsp, lstat } as unknown as QuarantineFsOps;
      for (const overwrite of [false, true]) {
        const res = await new QuarantineManager(db, dir, undefined, ops).restoreItem('q-1', overwrite);
        expect(res).toMatchObject({ restored: false, conflict: false, message: expect.stringMatching(/verificar.*continua na quarentena/) });
      }
      expect(readFileSync(dest, 'utf8')).toBe('existente');
      expect(existsSync(stored)).toBe(true);

      rmSync(dest);
      await expect(new QuarantineManager(db, dir).restoreItem('q-1')).resolves.toMatchObject({ restored: true });
      expect(readFileSync(dest, 'utf8')).toBe('novo');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('v3.0.3 Etapa 3 — revalidação obrigatória no WinGet', () => {
  const offer = (id: string) => ({
    name: id, wingetId: id, installedVersion: '1.0', availableVersion: '2.0', source: 'winget' as string | null, idTruncated: false, pinned: false
  });
  const A = 'Vendor.AppA';
  const B = 'Vendor.AppB';
  type Live = () => Promise<WinGetUpgradesListResult>;
  const items = (...list: Array<ReturnType<typeof offer>>): Live => async () => ({ status: 'ok', items: list });

  async function run(live: Live, installed: () => Promise<WinGetInstallCheck> = async () => ({ state: 'installed', version: '1.0' })) {
    let calls = 0;
    const upgraded: string[] = [];
    const adapter = {
      checkAvailability: async () => ({ available: true, version: 'v1' }),
      // 1ª = busca; 2ª = revalidação do A (sob teste); 3ª = revalidação do B, sempre válida
      listUpgrades: async () => (++calls === 2 ? live() : { status: 'ok', items: [offer(A), offer(B)] }),
      isPackageInstalled: async (id: string) =>
        upgraded.includes(id) ? { state: 'installed', version: '2.0' } : installed(),
      upgradePackage: async (id: string) => (upgraded.push(id), { exitCode: 0, stdout: '', stderr: '' })
    } as unknown as WinGetAdapter;
    const svc = new AppsUpdaterService(db, undefined, adapter);
    const scan = await svc.scanUpgrades();
    await svc.startQueue(scan.items.map((i) => i.offerToken), true);
    await svc.waitForIdle();
    const [a, b] = svc.getQueueState().items;
    // Um item recusado nunca interrompe a fila
    expect(b!.status).toBe('updated');
    return { item: a!, upgraded: upgraded.includes(A) };
  }

  it('oferta confirmada: atualiza', async () => {
    expect(await run(items(offer(A), offer(B)))).toMatchObject({ upgraded: true, item: { status: 'updated' } });
  });

  it.each<[string, Live, string]>([
    ['consulta inconclusiva', async () => ({ status: 'inconclusive', items: [], message: 'x' }), 'inconclusive'],
    ['consulta com exceção', async () => { throw new Error('spawn'); }, 'inconclusive'],
    ['ID cortado na nova lista', items({ ...offer(A), wingetId: 'Vendor.Ap…', idTruncated: true }), 'inconclusive'],
    ['nenhuma oferta', async () => ({ status: 'none', items: [] }), 'needs-review'],
    ['pacote sumiu da lista', items(offer(B)), 'needs-review'],
    ['outra versão', items({ ...offer(A), availableVersion: '3.0' }), 'needs-review'],
    ['outra fonte', items({ ...offer(A), source: 'msstore' }), 'needs-review'],
    ['pacote fixado', items({ ...offer(A), pinned: true }), 'needs-review']
  ])('%s: não atualiza', async (_label, live, status) => {
    const { item, upgraded } = await run(live);
    expect(upgraded).toBe(false);
    expect(item.status).toBe(status);
    expect(item.message).toMatch(status === 'inconclusive' ? /tente novamente/i : /nova busca/i);
    expect(item.finishedAt).not.toBeNull();
  });

  it.each<[string, Live]>([
    ['sumiu da lista', items(offer(B))],
    ['nenhuma oferta', async () => ({ status: 'none', items: [] })]
  ])('%s, mas já na versão esperada: já atualizado', async (_label, live) => {
    const { item, upgraded } = await run(live, async () => ({ state: 'installed', version: '2.0' }));
    expect(upgraded).toBe(false);
    expect(item).toMatchObject({ status: 'already-up-to-date', actualVersionAfter: '2.0' });
  });

  it('versão instalada que não pôde ser lida: pede nova revisão', async () => {
    const { item, upgraded } = await run(items(offer(B)), async () => { throw new Error('spawn'); });
    expect(upgraded).toBe(false);
    expect(item.status).toBe('needs-review');
  });
});
