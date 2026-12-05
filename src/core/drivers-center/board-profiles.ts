import type { BoardRevisionSource, ComputerPlatformIdentity } from '@shared/types/drivers-center';

export interface MotherboardSupportProfile {
  profileId: string;
  manufacturerMatch: RegExp;
  productMatch: RegExp;
  chipsetFamily: 'AMD-AM4-B550' | 'AMD-AM4-B450' | 'AMD-AM5-B650' | 'INTEL-600-700';
  revisions: Array<{
    revision: string;
    supportUrl: string;
  }>;
  chipsetVendorName: 'AMD' | 'Intel';
  chipsetSupportUrl: string;
  /** Versão da suíte de chipset e versões individuais de drivers internos conhecidos (separados explicitamente). */
  knownSuiteComponents?: {
    suiteVersion: string;
    gpioDriverVersion?: string;
    smbusDriverVersion?: string;
    pspDriverVersion?: string;
  };
}

/**
 * Perfis explícitos de placas-mãe com páginas oficiais por revisão
 * (iniciando pela Gigabyte B550M K — rev. 1.0, 1.1 e 1.2).
 */
export const MOTHERBOARD_SUPPORT_PROFILES: readonly MotherboardSupportProfile[] = [
  {
    profileId: 'gigabyte-b550m-k',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB550M\s*K\b/i,
    chipsetFamily: 'AMD-AM4-B550',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-K-rev-10/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-K-rev-11/support' },
      { revision: '1.2', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-K-rev-12/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am4/b550.html',
    knownSuiteComponents: {
      suiteVersion: '6.10.17.152',
      gpioDriverVersion: '2.2.0.130',
      smbusDriverVersion: '5.12.0.44',
      pspDriverVersion: '5.27.0.0'
    }
  }
];

export function isUnknownBoardRevision(rev: string | null | undefined): boolean {
  if (!rev) return true;
  const s = rev.trim().toLowerCase();
  return (
    s === '' ||
    s === 'x.x' ||
    s === 'default string' ||
    s === 'to be filled by o.e.m.' ||
    s === 'unknown' ||
    s === 'n/a' ||
    s === 'none'
  );
}

export function resolveBoardRevisionState(
  rawRevision: string | null,
  confirmedRevision: string | null
): { revision: string | null; source: BoardRevisionSource } {
  if (confirmedRevision && !isUnknownBoardRevision(confirmedRevision)) {
    return { revision: confirmedRevision.trim(), source: 'user-confirmed' };
  }
  if (!isUnknownBoardRevision(rawRevision)) {
    return { revision: rawRevision!.trim(), source: 'detected' };
  }
  return { revision: rawRevision, source: 'unknown' };
}

export function findMotherboardProfile(platform: ComputerPlatformIdentity): MotherboardSupportProfile | null {
  const mfr = platform.boardManufacturer ?? '';
  const prod = platform.boardProduct ?? '';
  for (const p of MOTHERBOARD_SUPPORT_PROFILES) {
    if (p.manufacturerMatch.test(mfr) && p.productMatch.test(prod)) {
      return p;
    }
  }
  return null;
}

export function resolveMotherboardPortalForProfile(
  profile: MotherboardSupportProfile,
  revision: string | null
): { label: string; url: string; revisionMatched: boolean } {
  if (revision && !isUnknownBoardRevision(revision)) {
    const cleanRev = revision.toLowerCase().replace(/^rev\.?\s*/i, '').trim();
    const hit = profile.revisions.find((r) => r.revision.toLowerCase() === cleanRev);
    if (hit) {
      return {
        label: `Suporte Oficial GIGABYTE (${profile.profileId.toUpperCase()} rev. ${hit.revision})`,
        url: hit.supportUrl,
        revisionMatched: true
      };
    }
  }
  const fallback = profile.revisions[1] ?? profile.revisions[0]!;
  return {
    label: `Suporte Oficial GIGABYTE (revisão não confirmada — seletor de revisões ${profile.revisions.map((r) => r.revision).join('/')})`,
    url: fallback.supportUrl,
    revisionMatched: false
  };
}
