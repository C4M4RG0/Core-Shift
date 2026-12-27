import { isIPv6 } from 'node:net';
import os from 'node:os';
import type { HardwareCollector } from '@core/hardware/collector';
import type { ReliabilityService } from '@core/diagnostics/reliability';
import type { InventoryService } from '@core/diagnostics/inventory';
import type { CoreDatabase } from '@core/storage/database';
import type { AppInfo } from '@shared/types/app';
import type {
  SupportBundleFile,
  SupportBundleOptions,
  SupportBundlePreview
} from '@shared/types/support-bundle';

export interface RedactionContext {
  computerName?: string | null;
  /** Nome completo do computador: o NetBIOS (`computerName`) é encurtado para 15 caracteres. */
  hostname?: string | null;
  username?: string | null;
  extraIdentifiers?: string[];
}

export interface RedactionOptions {
  /** Mantém os caminhos, para exportações que já os tratam e precisam deles legíveis. */
  keepPaths?: boolean;
  userLabel?: string;
  deviceLabel?: string;
}

export interface RedactionResult {
  text: string;
  count: number;
  categories: Set<string>;
}

/** Chaves JSON cujo valor é versão técnica numérica (ex.: 10.0.26300) e não deve ser confundida com IPv4. */
const VERSION_KEYS = new Set([
  'version',
  'electron',
  'chrome',
  'node',
  'driverVersion',
  'biosVersion',
  'displayVersion',
  'specVersion'
]);

const REDACTION_PATTERNS: ReadonlyArray<{ category: string; rx: RegExp; replacement: string }> = [
  // Chaves de recuperação BitLocker (grupos de 6 dígitos)
  { category: 'segredos', rx: /\b\d{6}(?:-\d{6}){3,}\b/g, replacement: '[SEGREDO-OCULTO]' },
  // Tokens conhecidos (GitHub, OpenAI, Google, JWT, Bearer)
  {
    category: 'segredos',
    rx: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,})\b/g,
    replacement: '[SEGREDO-OCULTO]'
  },
  { category: 'segredos', rx: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: 'Bearer [SEGREDO-OCULTO]' },
  // Pares chave=valor sensíveis ou argumentos de senha/token
  {
    category: 'argumentos-e-segredos',
    rx: /(\b(?:password|passwd|pwd|senha|secret|token|api[_-]?key|access[_-]?key|auth|credential)\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    replacement: '$1[SEGREDO-OCULTO]'
  },
  {
    category: 'argumentos-de-processo',
    rx: /((?:--|-|\/)(?:password|passwd|pwd|token|secret|key|auth|encodedcommand|enc)\s+)("[^"]*"|'[^']*'|[^\s]+)/gi,
    replacement: '$1[ARGS-OCULTOS]'
  },
  // Caminhos pessoais do Windows (barra simples e barra dupla escapada em JSON) e Unix
  {
    category: 'caminhos-pessoais',
    rx: /[A-Za-z]:(?:\\\\|\\)Users(?:\\\\|\\)[^\\/\r\n"'`]+(?:(?:\\\\|\\)[^\r\n"'`]*)?/gi,
    replacement: '[CAMINHO-PESSOAL]'
  },
  {
    category: 'caminhos-pessoais',
    rx: /\b(?:Users|home)(?:\\\\|\\|\/)[^\\/\r\n"'`]+(?:(?:\\\\|\\|\/)[^\r\n"'`]*)?/gi,
    replacement: '[CAMINHO-PESSOAL]'
  },
  { category: 'caminhos-pessoais', rx: /\/(?:Users|home)\/[^/\r\n"'`]+(?:\/[^\r\n"'`]*)?/g, replacement: '[CAMINHO-PESSOAL]' },
  // E-mails
  { category: 'identificadores', rx: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: '[EMAIL-OCULTO]' },
  // Endereços MAC
  { category: 'rede', rx: /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, replacement: '[MAC-OCULTO]' },
  // Endereços IPv4 (4 octetos 0-255)
  {
    category: 'rede',
    rx: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
    replacement: '[IP-OCULTO]'
  }
];

/** Só localiza candidatos; quem decide é `isIPv6`, para não atingir horários nem `std::vector`. */
const IPV6_CANDIDATE_RX = /(?<![\p{L}\p{N}_])[0-9a-f:]*:[0-9a-f:.]*(?:%[0-9a-z_-]+)?(?![\p{L}\p{N}_])/giu;

function redactIpv6(text: string, onRedact: () => void): string {
  return text.replace(IPV6_CANDIDATE_RX, (token) => {
    const [body = '', zone] = token.split('%');
    // Pontuação da frase depois do endereço ("Resposta de ::1:", "fim fe80::1.")
    const address = [body, body.replace(/[:.]$/, '')].find(
      // "a::" isolado é mais provável em código do que em rede; "fe80::" é um prefixo real
      (a) => isIPv6(a) && /[0-9a-f]/i.test(a) && (!a.endsWith('::') || /[0-9a-f]{3}/i.test(a))
    );
    if (!address || (zone !== undefined && address !== body)) return token;
    onRedact();
    return `[IP-OCULTO]${zone === undefined ? body.slice(address.length) : ''}`;
  });
}

// Escritas sem espaço entre palavras: ali um nome pode vir colado a outras letras ("山田さん")
const UNSPACED = ['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar'].map((s) => `\\p{Script=${s}}`).join('');
const WORD_LETTER = `(?![${UNSPACED}])\\p{L}`;

/**
 * Expressão para um nome literal em qualquer alfabeto, nas duas formas do acento (NFC e NFD).
 * `\b` não serve: em JavaScript só reconhece letras sem acento. Não atinge pedaços de outras palavras.
 */
function literalNameRegex(name: string): RegExp {
  const edge = (char: string): string => {
    if (new RegExp(`[${UNSPACED}]`, 'u').test(char)) return '';
    return /\p{N}/u.test(char) ? `\\p{N}|${WORD_LETTER}` : `\\p{M}|${WORD_LETTER}`;
  };
  const chars = Array.from(name.normalize('NFC'));
  const before = edge(chars[0]!);
  const after = edge(chars[chars.length - 1]!);
  const forms = [...new Set([name.normalize('NFD'), name.normalize('NFC')])].map(escapeRegex).join('|');
  return new RegExp(`${before && `(?<!${before})`}(?:${forms})${after && `(?!${after})`}`, 'giu');
}

/** Um único caractere não é ocultado: destruiria o texto. Dentro de `C:\\Users` o caminho já é tratado. */
const isRedactableName = (name: string | null | undefined): name is string =>
  Array.from(name?.trim().normalize('NFC') ?? '').length >= 2;

function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redactText(input: string, ctx: RedactionContext, options: RedactionOptions = {}): RedactionResult {
  let text = input;
  let count = 0;
  const categories = new Set<string>();

  const apply = (rx: RegExp, replacement: string, category: string) => {
    text = text.replace(rx, (...args) => {
      count += 1;
      categories.add(category);
      // Suporta captura $1 quando usada no replacement
      if (replacement.includes('$1') && typeof args[1] === 'string') {
        return replacement.replace('$1', args[1]);
      }
      return replacement;
    });
  };

  // 1. Regras estruturais (caminhos pessoais, segredos, args, IPs, MACs)
  // IPv6 antes do IPv4, que também aparece embutido nele (::ffff:192.0.2.1)
  text = redactIpv6(text, () => {
    count += 1;
    categories.add('rede');
  });
  for (const rule of REDACTION_PATTERNS) {
    if (options.keepPaths && rule.category === 'caminhos-pessoais') continue;
    apply(rule.rx, rule.replacement, rule.category);
  }

  // 2. Identificadores literais conhecidos (nome do PC e usuário atual)
  // O nome mais longo primeiro: o curto pode ser o começo dele
  const devices = [ctx.hostname, ctx.computerName].filter(isRedactableName).sort((a, b) => b.length - a.length);
  for (const device of new Set(devices)) {
    apply(literalNameRegex(device.trim()), options.deviceLabel ?? '[DISPOSITIVO-OCULTO]', 'identificador-dispositivo');
  }
  if (isRedactableName(ctx.username)) {
    apply(literalNameRegex(ctx.username.trim()), options.userLabel ?? '[USUARIO-OCULTO]', 'nome-usuario');
  }
  for (const extra of ctx.extraIdentifiers ?? []) {
    if (extra && extra.trim().length >= 3) {
      apply(new RegExp(escapeRegex(extra.trim()), 'gi'), '[ID-OCULTO]', 'identificadores');
    }
  }

  return { text, count, categories };
}

export function redactJsonValue(
  value: unknown,
  ctx: RedactionContext,
  stats: { count: number; categories: Set<string> },
  parentKey?: string
): unknown {
  if (typeof value === 'string') {
    if (parentKey && VERSION_KEYS.has(parentKey)) return value;
    if (parentKey === 'computerName') {
      stats.count += 1;
      stats.categories.add('identificador-dispositivo');
      return '[DISPOSITIVO-OCULTO]';
    }
    if (parentKey === 'userDataPath') {
      stats.count += 1;
      stats.categories.add('caminhos-pessoais');
      return '[CAMINHO-PESSOAL]';
    }
    if (parentKey === 'pnpDeviceId' || parentKey === 'serialNumber') {
      stats.count += 1;
      stats.categories.add('identificador-dispositivo');
      return '[ID-HARDWARE-OCULTO]';
    }
    const res = redactText(value, ctx);
    stats.count += res.count;
    for (const c of res.categories) stats.categories.add(c);
    return res.text;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item, ctx, stats));
  }

  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactJsonValue(v, ctx, stats, k);
    }
    return out;
  }

  return value;
}

export class SupportBundleService {
  constructor(
    private readonly getAppInfo: () => AppInfo,
    private readonly db: CoreDatabase,
    private readonly hardware: HardwareCollector,
    private readonly reliability: ReliabilityService,
    private readonly inventory: InventoryService
  ) {}

  async buildPreview(options: SupportBundleOptions): Promise<SupportBundlePreview> {
    const generatedAt = Date.now();
    const days = Math.min(Math.max(Math.trunc(options.days || 7), 1), 30);
    const cutoffTs = generatedAt - days * 86400_000;

    const appInfo = this.getAppInfo();
    const sysInfo = await this.hardware.getSystemInfo(false).catch(() => null);

    let username: string | null = null;
    try {
      username = os.userInfo().username || process.env.USERNAME || null;
    } catch {
      username = process.env.USERNAME || null;
    }

    const ctx: RedactionContext = {
      computerName: sysInfo?.os.computerName ?? null,
      hostname: os.hostname(),
      username
    };

    const bundleObj: Record<string, unknown> = {
      generatedAt: new Date(generatedAt).toISOString(),
      periodDays: days,
      redacted: options.redactSensitiveData
    };

    const mdLines: string[] = [];
    mdLines.push('# Pacote de Suporte — CoreShift');
    mdLines.push(`Gerado em: ${new Date(generatedAt).toLocaleString('pt-BR')}`);
    mdLines.push(`Intervalo incluído: últimos ${days} dia(s)`);
    mdLines.push(
      `Ocultação de dados sensíveis: ${options.redactSensitiveData ? 'ATIVA (padrão)' : 'DESATIVADA pelo usuário'}`
    );
    mdLines.push('');

    if (options.includeAppInfo) {
      bundleObj.app = {
        name: appInfo.name,
        version: appInfo.version,
        electron: appInfo.electron,
        chrome: appInfo.chrome,
        node: appInfo.node,
        isPackaged: appInfo.isPackaged,
        databaseAvailable: appInfo.databaseAvailable,
        schemaVersion: this.db.schemaVersion
      };
      mdLines.push('## Versão do CoreShift');
      mdLines.push(`- CoreShift ${appInfo.version} (Electron ${appInfo.electron}, Node ${appInfo.node}, SQLite schema v${this.db.schemaVersion})`);
      mdLines.push('');
    }

    if (options.includeSystemInfo && sysInfo) {
      bundleObj.system = {
        os: sysInfo.os,
        cpu: sysInfo.cpu,
        gpus: sysInfo.gpus,
        memoryTotalBytes: sysInfo.memory.totalBytes,
        disks: sysInfo.disks,
        volumes: sysInfo.volumes.map((v) => ({
          letter: v.letter,
          fileSystem: v.fileSystem,
          sizeBytes: v.sizeBytes,
          freeBytes: v.freeBytes
        })),
        displays: sysInfo.displays
      };
      mdLines.push('## Informações do sistema');
      mdLines.push(`- SO: ${sysInfo.os.caption ?? 'Windows'} (Build ${sysInfo.os.build ?? '—'}.${sysInfo.os.ubr ?? '—'})`);
      mdLines.push(`- CPU: ${sysInfo.cpu.name ?? 'Não disponível'}`);
      mdLines.push(`- GPUs: ${sysInfo.gpus.map((g) => `${g.name} (${g.driverVersion ?? '—'})`).join('; ') || 'Não disponível'}`);
      mdLines.push(`- RAM: ${(sysInfo.memory.totalBytes / 1024 ** 3).toFixed(1)} GB`);
      mdLines.push('');
    }

    let rawLogsText = 'Nenhum log selecionado.';
    if (options.includeRecentErrors) {
      const logs = this.db
        .listLogs(300)
        .filter((l) => l.ts >= cutoffTs && (l.level === 'error' || l.level === 'warn'));
      bundleObj.recentErrors = logs;
      mdLines.push(`## Erros e avisos recentes (${logs.length})`);
      for (const l of logs.slice(0, 25)) {
        mdLines.push(`- [${l.level.toUpperCase()}] [${l.scope}] ${new Date(l.ts).toISOString()} — ${l.message}`);
      }
      if (logs.length === 0) mdLines.push('- Nenhum erro ou aviso no período.');
      mdLines.push('');
      rawLogsText =
        logs.length > 0
          ? logs
              .map((l) => `${new Date(l.ts).toISOString()} [${l.level.toUpperCase()}] [${l.scope}] ${l.message}${l.data ? ` ${l.data}` : ''}`)
              .join('\n')
          : 'Nenhum erro ou aviso registrado no período selecionado.';
    }

    if (options.includeReliabilityEvents) {
      const rel = await this.reliability.query({ days, page: 1, pageSize: 50 });
      bundleObj.reliability = {
        summaryCounts: rel.summaryCounts,
        sources: rel.sources,
        groups: rel.groups.slice(0, 30),
        correlations: rel.correlations
      };
      mdLines.push(`## Eventos de confiabilidade (${rel.totalEvents} eventos em ${rel.totalGroups} grupos)`);
      for (const g of rel.groups.slice(0, 20)) {
        mdLines.push(`- [${g.severity.toUpperCase()}] ${g.summary} (${g.count}x | ${g.source} ID ${g.eventId})`);
      }
      if (rel.groups.length === 0) mdLines.push('- Nenhum evento de falha no período.');
      mdLines.push('');
    }

    if (options.includeInventoryDiff) {
      const captures = this.inventory.listCaptures(5);
      if (captures.length >= 2) {
        const diff = this.inventory.compare(captures[1]!.id, captures[0]!.id);
        bundleObj.inventoryDiff = diff;
        mdLines.push(`## Comparação de inventário (${diff.changes.length} item(ns))`);
        mdLines.push(`- Intervalo: ${Math.round(diff.intervalMs / 60_000)} minuto(s)`);
        for (const c of diff.changes.slice(0, 30)) {
          mdLines.push(`- [${c.kind.toUpperCase()}] ${c.sectionLabel} / ${c.entity} (${c.field}): ${c.previousValue ?? '—'} → ${c.currentValue ?? '—'}`);
        }
        mdLines.push('');
      } else {
        bundleObj.inventoryDiff = { note: 'Menos de 2 capturas de inventário disponíveis para comparação.' };
        mdLines.push('## Comparação de inventário');
        mdLines.push('- Menos de 2 capturas de inventário disponíveis.');
        mdLines.push('');
      }
    }

    // Aplica exatamente as mesmas regras de ocultação a JSON, relatório Markdown e logs
    const stats = { count: 0, categories: new Set<string>() };
    let finalMd = mdLines.join('\n');
    let finalLogs = rawLogsText;
    let finalJsonObj: unknown = bundleObj;

    if (options.redactSensitiveData) {
      finalJsonObj = redactJsonValue(bundleObj, ctx, stats);
      const mdRedacted = redactText(finalMd, ctx);
      finalMd = mdRedacted.text;
      stats.count += mdRedacted.count;
      for (const c of mdRedacted.categories) stats.categories.add(c);

      const logRedacted = redactText(finalLogs, ctx);
      finalLogs = logRedacted.text;
      stats.count += logRedacted.count;
      for (const c of logRedacted.categories) stats.categories.add(c);
    }

    const finalJson = JSON.stringify(finalJsonObj, null, 2);

    const files: SupportBundleFile[] = [
      { name: 'report.md', kind: 'markdown', content: finalMd, bytes: Buffer.byteLength(finalMd, 'utf8') },
      { name: 'bundle.json', kind: 'json', content: finalJson, bytes: Buffer.byteLength(finalJson, 'utf8') },
      { name: 'logs.txt', kind: 'log', content: finalLogs, bytes: Buffer.byteLength(finalLogs, 'utf8') }
    ];

    return {
      generatedAt,
      options: { ...options, days },
      redactionStats: {
        enabled: options.redactSensitiveData,
        totalRedactions: stats.count,
        categoriesApplied: Array.from(stats.categories).sort()
      },
      files
    };
  }
}
