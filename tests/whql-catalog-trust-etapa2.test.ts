import crypto from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DriversCenterService,
  type DriversCenterAdapters
} from '@core/drivers-center/drivers-center-service';
import { buildZipBuffer, parseInfProvider } from '@core/drivers-center/inf-package';
import {
  MOTHERBOARD_COMPONENT_CATALOG,
  type MotherboardComponentPackage
} from '@core/drivers-center/motherboard-catalog';
import {
  evaluatePackageSignatureTrust,
  WHQL_EXPECTED_CN,
  WHQL_EXPECTED_O
} from '@core/security/authenticode';
import { computeFileSha256 } from '@core/security/verified-staging';
import { CoreDatabase } from '@core/storage/database';
import type { PnpScanRawPayload } from '@shared/types/drivers-center';

const cleanupPaths: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupPaths.push(dir);
  return dir;
}

afterEach(() => {
  while (cleanupPaths.length > 0) {
    const p = cleanupPaths.pop()!;
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

const WHQL_SUBJECT = `CN=${WHQL_EXPECTED_CN}, O=${WHQL_EXPECTED_O}, L=Redmond, S=Washington, C=US`;
const VENDOR_INTEL_SUBJECT = 'CN=Intel Corporation, O=Intel Corporation, L=Santa Clara, S=California, C=US';
const FAKE_MS_SUBJECT = 'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US';

const BASE_PAYLOAD: PnpScanRawPayload = {
  platform: {
    computerManufacturer: 'System manufacturer',
    computerModel: 'System Product Name',
    boardManufacturer: 'ASUSTeK COMPUTER INC.',
    boardProduct: 'TUF GAMING B650M-PLUS WIFI',
    boardRevision: 'Rev 1.0',
    chassis: 'desktop',
    platformType: 'custom-desktop',
    windowsCaption: 'Microsoft Windows 11 Pro',
    windowsVersion: '10.0.22631',
    windowsBuild: 22631,
    windowsArch: 'x64',
    userIsAdmin: true
  },
  devices: [
    {
      instanceId: 'PCI\\VEN_8086&DEV_2725\\1',
      name: 'Intel(R) Wi-Fi 6E AX210 160MHz',
      deviceClass: 'Net',
      manufacturer: 'Intel',
      hardwareIds: ['PCI\\VEN_8086&DEV_2725'],
      compatibleIds: [],
      driverVersion: '22.100.0.1',
      driverProvider: 'Intel',
      driverInfName: 'oem12.inf',
      driverDate: '2023-05-01T00:00:00Z',
      problemCode: 0,
      busType: 'PCI',
      vid: null,
      pid: null,
      usbInterface: null,
      ven: '8086',
      dev: '2725',
      subsys: null,
      isComposite: false,
      isBluetooth: false
    }
  ],
  companionApps: []
};

describe('v1.8.3 Etapa 2 — Confiança explícita de catálogos .cat (Fabricante vs WHQL) e rebaixamento de links 403', () => {
  it('avalia corretamente fabricante, WHQL com evidência de pacote, rejeição de WHQL em oferta vendor-only e O=Microsoft com outro CN', () => {
    const thumb = 'AABBCCDD11223344556677889900AABBCCDD1122';
    const issuer = 'CN=Microsoft Windows Third Party Component CA 2014, O=Microsoft Corporation, C=US';

    // 1. .cat assinado pelo fabricante aceito
    const vendorOk = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: VENDOR_INTEL_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'vendor' }
    );
    expect(vendorOk.valid).toBe(true);
    expect(vendorOk.appliedTrustType).toBe('vendor');

    // 2. .cat WHQL aceito quando oferta permite WHQL + INF Provider confere
    const whqlByProvider = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: WHQL_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'vendor-or-whql', infProvider: 'Intel Corporation' }
    );
    expect(whqlByProvider.valid).toBe(true);
    expect(whqlByProvider.appliedTrustType).toBe('whql');

    // 3. .cat WHQL aceito quando oferta permite WHQL + expectedSha256 fixado confere
    const whqlByHash = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: WHQL_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'whql', hasPinnedSha256Match: true }
    );
    expect(whqlByHash.valid).toBe(true);
    expect(whqlByHash.appliedTrustType).toBe('whql');

    // 4. .cat WHQL rejeitado quando não há hash fixado nem INF Provider correspondente
    const whqlNoEvidence = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: WHQL_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'vendor-or-whql', hasPinnedSha256Match: false, infProvider: null }
    );
    expect(whqlNoEvidence.valid).toBe(false);
    expect(whqlNoEvidence.appliedTrustType).toBe('rejected');

    // 5. .cat WHQL rejeitado quando INF Provider diverge do fabricante esperado
    const whqlWrongProvider = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: WHQL_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'vendor-or-whql', hasPinnedSha256Match: true, infProvider: 'Other Vendor LLC' }
    );
    expect(whqlWrongProvider.valid).toBe(false);
    expect(whqlWrongProvider.appliedTrustType).toBe('rejected');

    // 6. .cat WHQL rejeitado numa oferta que exige assinatura do fabricante (vendor)
    const whqlRejectedOnVendorOnly = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: WHQL_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'vendor', hasPinnedSha256Match: true, infProvider: 'Intel Corporation' }
    );
    expect(whqlRejectedOnVendorOnly.valid).toBe(false);
    expect(whqlRejectedOnVendorOnly.appliedTrustType).toBe('rejected');

    // 7. O=Microsoft Corporation com outro CN rejeitado mesmo em oferta WHQL
    const fakeMsCn = evaluatePackageSignatureTrust(
      { status: 'Valid', signerSubject: FAKE_MS_SUBJECT, thumbprint: thumb, issuer },
      'Intel Corporation',
      { trustMode: 'whql', hasPinnedSha256Match: true, infProvider: 'Intel Corporation' }
    );
    expect(fakeMsCn.valid).toBe(false);
    expect(fakeMsCn.appliedTrustType).toBe('rejected');

    // 8. Parser de INF Provider resolve tokens %Chave% em [Strings]
    const inf = '[Version]\r\nProvider=%INTEL%\r\nCatalogFile=net.cat\r\n[Strings]\r\nINTEL="Intel Corporation"\r\n';
    expect(parseInfProvider(inf)).toBe('Intel Corporation');
  });

  it('links oficiais indisponíveis (HTTP 403) do catálogo Intel foram rebaixados para Consulta manual disponível', () => {
    const intelIds = [
      'intel-wifi-ax210-ax211-inf',
      'intel-ethernet-i225-i226-inf',
      'intel-wireless-bluetooth-inf'
    ];
    for (const id of intelIds) {
      const entry = MOTHERBOARD_COMPONENT_CATALOG.find((c) => c.offerId === id);
      expect(entry).toBeTruthy();
      expect(entry?.delivery).toBe('manual-link');
      expect(entry?.downloadUrl).toBeNull();
      expect(entry?.sourceUrl).toMatch(/^https:\/\/www\.intel\.com\//);
    }
  });

  it('DriversCenterService aplica confiança WHQL com INF Provider/SHA-256, bloqueia WHQL em oferta vendor-only e registra o tipo de confiança no histórico', async () => {
    const dbDir = makeTempDir('coreshift-s2-whql-db-');
    const db = new CoreDatabase(join(dbDir, 'whql.sqlite'));

    const validWhqlZip = buildZipBuffer({
      'Netwtw08.inf':
        '[Version]\r\nSignature="$WINDOWS NT$"\r\nProvider=%INTEL%\r\nCatalogFile=netwtw08.cat\r\n[Strings]\r\nINTEL="Intel Corporation"\r\n',
      'netwtw08.cat': 'whql-signed-catalog'
    });
    const validWhqlSha = crypto.createHash('sha256').update(validWhqlZip).digest('hex');

    const whqlCatalog: MotherboardComponentPackage[] = [
      {
        offerId: 'intel-wifi-whql-test',
        category: 'wifi',
        title: 'Intel Wi-Fi WHQL Test',
        ven: '8086',
        devs: ['2725'],
        sourceLabel: 'Intel Oficial',
        sourceUrl: 'https://www.intel.com/content/www/us/en/download/19351/intel-wireless-wi-fi-drivers-for-windows-10-and-windows-11.html',
        delivery: 'assisted-inf',
        downloadUrl: 'https://downloadmirror.intel.com/test/whql-wifi.zip',
        expectedPublisher: 'Intel Corporation',
        expectedSha256: validWhqlSha,
        signatureTrustMode: 'vendor-or-whql',
        proposedVersion: '23.80.0.7',
        minWindowsBuild: 19041,
        supportedArch: ['x64'],
        requiresReboot: false
      }
    ];

    let installCalls = 0;
    const makeAdapters = (): DriversCenterAdapters => ({
      async scanPnp() {
        return BASE_PAYLOAD;
      },
      async downloadOfficialFile(_url, destPath) {
        writeFileSync(destPath, validWhqlZip);
      },
      computeSha256(filePath) {
        return computeFileSha256(filePath);
      },
      async verifySignature(_filePath, expectedPublisher, opts) {
        return evaluatePackageSignatureTrust(
          {
            status: 'Valid',
            signerSubject: WHQL_SUBJECT,
            thumbprint: 'WHQL000011112222333344445555666677778888',
            issuer: 'CN=Microsoft Windows Third Party Component CA 2014, O=Microsoft Corporation, C=US'
          },
          expectedPublisher,
          opts
        );
      },
      async exportCurrentDriver() {
        return { exported: false, backupPath: null, detail: 'Sem backup no teste.' };
      },
      async installInfDriver() {
        installCalls += 1;
        return { exitCode: 0, stdout: 'OK', stderr: '', rebootRequired: false, keptByWindows: false };
      },
      async runOfficialInstaller() {
        return { exitCode: 0 };
      },
      async createRestorePoint() {
        return { ok: true, message: 'OK' };
      },
      async openExternalUrl() {}
    });

    // 1. Oferta com signatureTrustMode='vendor-or-whql' + SHA-256 + Provider aceita WHQL e grava confiança=whql
    const svcWhql = new DriversCenterService(
      db,
      makeAdapters(),
      undefined,
      undefined,
      whqlCatalog,
      undefined,
      join(dbDir, 'bkp-1')
    );
    const rep1 = await svcWhql.scan();
    const dev1 = rep1.motherboard[0]!;
    await svcWhql.startQueue({
      selections: [{ deviceId: dev1.deviceId, offerId: 'intel-wifi-whql-test' }],
      createRestorePoint: false,
      confirmed: true
    });
    await svcWhql.waitForIdle();

    expect(installCalls).toBe(1);
    expect(svcWhql.getQueueState().items[0]?.appliedTrustType).toBe('whql');
    const ops1 = db.listOperations(5);
    expect(ops1[0]?.summary).toContain('confiança=whql');

    // 2. Oferta que exige assinatura do fabricante (vendor) rejeita o mesmo .cat WHQL e grava confiança=rejected
    const vendorOnlyCatalog: MotherboardComponentPackage[] = [
      { ...whqlCatalog[0]!, offerId: 'intel-wifi-vendor-only', signatureTrustMode: 'vendor' }
    ];
    const svcVendor = new DriversCenterService(
      db,
      makeAdapters(),
      undefined,
      undefined,
      vendorOnlyCatalog,
      undefined,
      join(dbDir, 'bkp-2')
    );
    const rep2 = await svcVendor.scan();
    const dev2 = rep2.motherboard[0]!;
    await svcVendor.startQueue({
      selections: [{ deviceId: dev2.deviceId, offerId: 'intel-wifi-vendor-only' }],
      createRestorePoint: false,
      confirmed: true
    });
    await svcVendor.waitForIdle();

    expect(installCalls).toBe(1); // não executou!
    expect(svcVendor.getQueueState().items[0]?.status).toBe('failed');
    expect(svcVendor.getQueueState().items[0]?.appliedTrustType).toBe('rejected');
    const ops2 = db.listOperations(5);
    expect(ops2[0]?.summary).toContain('confiança=rejected');

    db.close();
  });
});
