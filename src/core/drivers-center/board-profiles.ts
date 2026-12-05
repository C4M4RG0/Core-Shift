import type { BoardRevisionSource, ComputerPlatformIdentity } from '@shared/types/drivers-center';

export type BoardChipsetFamily =
  | 'AMD-AM4-B550'
  | 'AMD-AM4-B450'
  | 'AMD-AM4-A520'
  | 'AMD-AM4-X570'
  | 'AMD-AM4-LEGACY'
  | 'AMD-AM5-B650'
  | 'AMD-AM5-A620'
  | 'AMD-AM5-X670-X870'
  | 'INTEL-H610'
  | 'INTEL-B660'
  | 'INTEL-B760'
  | 'INTEL-Z690-Z790';

export interface MotherboardSupportProfile {
  profileId: string;
  vendorDisplay: 'GIGABYTE' | 'ASUS' | 'MSI' | 'ASRock';
  modelDisplay: string;
  manufacturerMatch: RegExp;
  productMatch: RegExp;
  chipsetFamily: BoardChipsetFamily;
  hasOnboardWifi: boolean;
  memoryVariant?: 'DDR4' | 'DDR5' | 'BOTH';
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

const AMD_B550_URL = 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am4/b550.html';
const AMD_B450_URL = 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am4/b450.html';
const AMD_A520_URL = 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am4/a520.html';
const AMD_X570_URL = 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am4/x570.html';
const AMD_B650_URL = 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am5/b650.html';
const AMD_A620_URL = 'https://www.amd.com/en/support/downloads/drivers.html/chipsets/am5/a620.html';
const INTEL_CHIPSET_URL = 'https://www.intel.com/content/www/us/en/download/19347/chipset-inf-utility.html';

const AMD_AM4_SUITE = {
  suiteVersion: '6.10.17.152',
  gpioDriverVersion: '2.2.0.130',
  smbusDriverVersion: '5.12.0.44',
  pspDriverVersion: '5.27.0.0'
};

/**
 * Perfis explícitos de placas-mãe AMD (AM4 / AM5) e Intel (H610 / B660 / B760 / Z690 / Z790)
 * com páginas oficiais por modelo, variante Wi-Fi / DDR4-DDR5 e revisão.
 */
export const MOTHERBOARD_SUPPORT_PROFILES: readonly MotherboardSupportProfile[] = [
  // ==================== AMD AM4 — GIGABYTE ====================
  {
    profileId: 'gigabyte-b550m-k',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B550M K',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB550M\s*K\b/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-K-rev-10/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-K-rev-11/support' },
      { revision: '1.2', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-K-rev-12/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'gigabyte-b550m-aorus-elite',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B550M AORUS ELITE',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB550M\s*AORUS\s*ELITE\b(?!.*AX)/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-AORUS-ELITE-rev-10-11-12/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-AORUS-ELITE-rev-10-11-12/support' },
      { revision: '1.2', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-AORUS-ELITE-rev-10-11-12/support' },
      { revision: '1.3', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-AORUS-ELITE-rev-13/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'gigabyte-b550m-ds3h',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B550M DS3H',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB550M\s*DS3H\b(?!.*AC)/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-DS3H-rev-10-11-12-13/support' },
      { revision: '1.4', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-DS3H-rev-14/support' },
      { revision: '1.5', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-DS3H-rev-15/support' },
      { revision: '1.7', supportUrl: 'https://www.gigabyte.com/Motherboard/B550M-DS3H-rev-17/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'gigabyte-b450m-ds3h-v2',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B450M DS3H / DS3H V2',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB450M\s*DS3H\b/i,
    chipsetFamily: 'AMD-AM4-B450',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B450M-DS3H-V2-rev-1x/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B450_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'gigabyte-b450m-gaming',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B450M GAMING',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB450M\s*GAMING\b/i,
    chipsetFamily: 'AMD-AM4-B450',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B450M-GAMING-rev-1x/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B450_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'gigabyte-a520m-k-v2',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'A520M K V2 / A520M DS3H',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bA520M\s*(K\s*V2|DS3H)\b/i,
    chipsetFamily: 'AMD-AM4-A520',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/A520M-K-V2-rev-10/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/A520M-K-V2-rev-11/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_A520_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },

  // ==================== AMD AM4 — ASUS / MSI / ASROCK ====================
  {
    profileId: 'asus-tuf-b550m-plus-wifi',
    vendorDisplay: 'ASUS',
    modelDisplay: 'TUF GAMING B550M-PLUS (WI-FI / WIFI II)',
    manufacturerMatch: /asus/i,
    productMatch: /TUF\s*GAMING\s*B550M-PLUS.*WI-?FI/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: true,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/tuf-gaming/tuf-gaming-b550m-plus-wifi-ii/helpdesk_download/' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'asus-tuf-b550m-plus',
    vendorDisplay: 'ASUS',
    modelDisplay: 'TUF GAMING B550M-PLUS',
    manufacturerMatch: /asus/i,
    productMatch: /TUF\s*GAMING\s*B550M-PLUS(?!.*WI-?FI)/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/tuf-gaming/tuf-gaming-b550m-plus/helpdesk_download/' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'asus-prime-b450m-gaming-br',
    vendorDisplay: 'ASUS',
    modelDisplay: 'PRIME B450M-GAMING/BR',
    manufacturerMatch: /asus/i,
    productMatch: /PRIME\s*B450M-GAMING/i,
    chipsetFamily: 'AMD-AM4-B450',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/br/motherboards-components/motherboards/prime/prime-b450m-gaming-br/helpdesk_download/' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B450_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'asus-tuf-x570-plus',
    vendorDisplay: 'ASUS',
    modelDisplay: 'TUF GAMING X570-PLUS',
    manufacturerMatch: /asus/i,
    productMatch: /TUF\s*GAMING\s*X570-PLUS/i,
    chipsetFamily: 'AMD-AM4-X570',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/tuf-gaming/tuf-gaming-x570-plus/helpdesk_download/' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_X570_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'msi-b550m-pro-vdh-wifi',
    vendorDisplay: 'MSI',
    modelDisplay: 'B550M PRO-VDH WIFI',
    manufacturerMatch: /msi|micro-star/i,
    productMatch: /\bB550M\s*PRO-VDH\s*WIFI\b/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: true,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.msi.com/Motherboard/B550M-PRO-VDH-WIFI/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'msi-b450m-pro-vdh-max',
    vendorDisplay: 'MSI',
    modelDisplay: 'B450M PRO-VDH MAX',
    manufacturerMatch: /msi|micro-star/i,
    productMatch: /\bB450M\s*PRO-VDH\b/i,
    chipsetFamily: 'AMD-AM4-B450',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.msi.com/Motherboard/B450M-PRO-VDH-MAX/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B450_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'asrock-b550m-steel-legend',
    vendorDisplay: 'ASRock',
    modelDisplay: 'B550M Steel Legend',
    manufacturerMatch: /asrock/i,
    productMatch: /\bB550M\s*Steel\s*Legend\b/i,
    chipsetFamily: 'AMD-AM4-B550',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asrock.com/mb/AMD/B550M%20Steel%20Legend/index.asp#Download' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B550_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },

  // ==================== AMD AM5 (B650 / A620) ====================
  {
    profileId: 'gigabyte-b650m-gaming-x-ax',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B650M GAMING X AX',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB650M\s*GAMING\s*X\s*AX\b/i,
    chipsetFamily: 'AMD-AM5-B650',
    hasOnboardWifi: true,
    memoryVariant: 'DDR5',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B650M-GAMING-X-AX-rev-10-11-12/support' },
      { revision: '1.3', supportUrl: 'https://www.gigabyte.com/Motherboard/B650M-GAMING-X-AX-rev-13/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B650_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'asus-tuf-b650m-plus-wifi',
    vendorDisplay: 'ASUS',
    modelDisplay: 'TUF GAMING B650M-PLUS WIFI',
    manufacturerMatch: /asus/i,
    productMatch: /TUF\s*GAMING\s*B650M-PLUS/i,
    chipsetFamily: 'AMD-AM5-B650',
    hasOnboardWifi: true,
    memoryVariant: 'DDR5',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/tuf-gaming/tuf-gaming-b650m-plus-wifi/helpdesk_download/' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_B650_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },
  {
    profileId: 'gigabyte-a620m-gaming-x',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'A620M GAMING X',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bA620M\s*GAMING\s*X\b/i,
    chipsetFamily: 'AMD-AM5-A620',
    hasOnboardWifi: false,
    memoryVariant: 'DDR5',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/A620M-GAMING-X-rev-10/support' }
    ],
    chipsetVendorName: 'AMD',
    chipsetSupportUrl: AMD_A620_URL,
    knownSuiteComponents: AMD_AM4_SUITE
  },

  // ==================== INTEL 600 / 700 (H610 / B660 / B760 / Z690 / Z790) ====================
  {
    profileId: 'gigabyte-h610m-h-ddr4',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'H610M H DDR4',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bH610M\s*H\s*DDR4\b/i,
    chipsetFamily: 'INTEL-H610',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/H610M-H-DDR4-rev-10/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/H610M-H-DDR4-rev-11-13/support' },
      { revision: '1.3', supportUrl: 'https://www.gigabyte.com/Motherboard/H610M-H-DDR4-rev-11-13/support' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'asus-prime-h610m-e-d4',
    vendorDisplay: 'ASUS',
    modelDisplay: 'PRIME H610M-E D4',
    manufacturerMatch: /asus/i,
    productMatch: /PRIME\s*H610M-E\s*D4/i,
    chipsetFamily: 'INTEL-H610',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/prime/prime-h610m-e-d4/helpdesk_download/' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'gigabyte-b660m-ds3h-ddr4',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B660M DS3H DDR4',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB660M\s*DS3H\s*DDR4\b/i,
    chipsetFamily: 'INTEL-B660',
    hasOnboardWifi: false,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B660M-DS3H-DDR4-rev-10/support' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'gigabyte-b760m-aorus-elite-ax',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'B760M AORUS ELITE AX (DDR5)',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bB760M\s*AORUS\s*ELITE\s*AX\b(?!.*DDR4)/i,
    chipsetFamily: 'INTEL-B760',
    hasOnboardWifi: true,
    memoryVariant: 'DDR5',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/B760M-AORUS-ELITE-AX-rev-1x/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/B760M-AORUS-ELITE-AX-rev-1x/support' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'asus-tuf-b760m-plus-wifi-d4',
    vendorDisplay: 'ASUS',
    modelDisplay: 'TUF GAMING B760M-PLUS WIFI D4',
    manufacturerMatch: /asus/i,
    productMatch: /TUF\s*GAMING\s*B760M-PLUS\s*WIFI\s*D4/i,
    chipsetFamily: 'INTEL-B760',
    hasOnboardWifi: true,
    memoryVariant: 'DDR4',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/tuf-gaming/tuf-gaming-b760m-plus-wifi-d4/helpdesk_download/' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'msi-pro-b760m-a-wifi',
    vendorDisplay: 'MSI',
    modelDisplay: 'PRO B760M-A WIFI',
    manufacturerMatch: /msi|micro-star/i,
    productMatch: /\bPRO\s*B760M-A\s*WIFI\b/i,
    chipsetFamily: 'INTEL-B760',
    hasOnboardWifi: true,
    memoryVariant: 'BOTH',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.msi.com/Motherboard/PRO-B760M-A-WIFI/support' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'asus-tuf-z790-plus-wifi',
    vendorDisplay: 'ASUS',
    modelDisplay: 'TUF GAMING Z790-PLUS WIFI',
    manufacturerMatch: /asus/i,
    productMatch: /TUF\s*GAMING\s*Z790-PLUS\s*WIFI/i,
    chipsetFamily: 'INTEL-Z690-Z790',
    hasOnboardWifi: true,
    memoryVariant: 'DDR5',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.asus.com/motherboards-components/motherboards/tuf-gaming/tuf-gaming-z790-plus-wifi/helpdesk_download/' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
  },
  {
    profileId: 'gigabyte-z790-aorus-elite-ax',
    vendorDisplay: 'GIGABYTE',
    modelDisplay: 'Z790 AORUS ELITE AX',
    manufacturerMatch: /gigabyte/i,
    productMatch: /\bZ790\s*AORUS\s*ELITE\s*AX\b/i,
    chipsetFamily: 'INTEL-Z690-Z790',
    hasOnboardWifi: true,
    memoryVariant: 'DDR5',
    revisions: [
      { revision: '1.0', supportUrl: 'https://www.gigabyte.com/Motherboard/Z790-AORUS-ELITE-AX-rev-10/support' },
      { revision: '1.1', supportUrl: 'https://www.gigabyte.com/Motherboard/Z790-AORUS-ELITE-AX-rev-1x/support' }
    ],
    chipsetVendorName: 'Intel',
    chipsetSupportUrl: INTEL_CHIPSET_URL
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
        label: `Suporte Oficial ${profile.vendorDisplay} (${profile.modelDisplay} rev. ${hit.revision})`,
        url: hit.supportUrl,
        revisionMatched: true
      };
    }
  }
  const fallback = profile.revisions[1] ?? profile.revisions[0]!;
  return {
    label: `Suporte Oficial ${profile.vendorDisplay} (${profile.modelDisplay} — seletor de revisões ${profile.revisions.map((r) => r.revision).join('/')})`,
    url: fallback.supportUrl,
    revisionMatched: false
  };
}
