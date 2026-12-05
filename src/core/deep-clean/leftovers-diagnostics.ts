import { access } from 'node:fs/promises';
import type { StartupEntry } from '@shared/types/management';

export interface DiagnosticLeftoverFinding {
  id: string;
  kind: 'orphan-startup-entry';
  name: string;
  location: string;
  targetPath: string;
  evidence: string;
  actionPolicy: 'diagnostic-only';
  recommendation: string;
}

/**
 * Extrai o caminho do executável principal de uma linha de comando de inicialização do Windows.
 */
export function extractExecutableFromCommand(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('"')) {
    const endQuote = trimmed.indexOf('"', 1);
    if (endQuote > 1) {
      const candidate = trimmed.slice(1, endQuote).trim();
      return /^[A-Za-z]:\\/.test(candidate) ? candidate : null;
    }
  }

  const match = trimmed.match(/^([A-Za-z]:\\[^\s"]+\.(?:exe|bat|cmd|vbs|ps1|msc|lnk))/i);
  return match?.[1] ?? null;
}

/**
 * Diagnóstico estritamente somente leitura de entradas de inicialização órfãs (Rodada 4.4).
 * Nunca modifica nem remove entradas automaticamente; exige evidência de alvo ausente.
 */
export async function diagnoseOrphanStartupEntries(
  entries: readonly StartupEntry[],
  existsCheck: (p: string) => Promise<boolean> = async (p) => {
    try {
      await access(p);
      return true;
    } catch {
      return false;
    }
  }
): Promise<DiagnosticLeftoverFinding[]> {
  const findings: DiagnosticLeftoverFinding[] = [];

  for (const entry of entries) {
    if (entry.protected) continue;
    const exePath = extractExecutableFromCommand(entry.command);
    if (!exePath) continue;

    const exists = await existsCheck(exePath);
    if (!exists) {
      findings.push({
        id: `diag-startup:${entry.id}`,
        kind: 'orphan-startup-entry',
        name: entry.name,
        location: entry.location,
        targetPath: exePath,
        evidence: `O executável apontado por "${entry.name}" (${exePath}) não foi encontrado em disco.`,
        actionPolicy: 'diagnostic-only',
        recommendation:
          'Revise na tela Inicialização do CoreShift; desabilite ou remova apenas após confirmar que o aplicativo foi desinstalado.'
      });
    }
  }

  return findings;
}
