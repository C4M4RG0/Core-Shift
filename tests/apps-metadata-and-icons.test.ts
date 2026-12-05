import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AppsManager,
  buildReinstallGuide,
  evaluateAppProtection,
  extractFriendlyPublisher,
  type RawInstalledApp
} from '@core/windows-mgmt/apps-manager';
import {
  AppIconResolver,
  detectValidatedImageMime,
  parseDisplayIconPath
} from '@core/windows-mgmt/app-icon-resolver';

// PNG mínimo válido (8-byte magic + cabeçalho mínimo)
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
]);

// ICO mínimo válido
const VALID_ICO_BYTES = Buffer.from([
  0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x10, 0x10, 0x00, 0x00, 0x01, 0x00
]);

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Apps metadata, identity and publisher normalization', () => {
  it('resolves localized Appx name (Spotify) and separates friendly publisher from raw X.500 certificate', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'SpotifyAB.SpotifyMusic',
        displayName: 'Spotify',
        publisher: 'CN=2A1F8B7E-1234-4567-89AB-CDEF01234567',
        publisherDisplayName: 'Spotify AB',
        version: '1.2.48.405',
        category: 'store-appx',
        packageFullName: 'SpotifyAB.SpotifyMusic_1.2.48.405_x64__zpdnekdrzrea0',
        packageFamilyName: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0',
        installScope: 'Usuário',
        architecture: 'X64',
        signatureKind: 'Store',
        installLocation: 'C:\\Program Files\\WindowsApps\\SpotifyAB.SpotifyMusic',
        manifestLogoRelPath: 'Assets\\Square44x44Logo.png'
      }
    ];

    const mgr = new AppsManager(undefined, async () => ({ apps: rawApps }));
    const apps = await mgr.list();

    expect(apps).toHaveLength(1);
    const spotify = apps[0]!;
    expect(spotify.displayName).toBe('Spotify');
    expect(spotify.name).toBe('SpotifyAB.SpotifyMusic');
    expect(spotify.displayNameFallbackUsed).toBe(false);
    expect(spotify.packageType).toBe('Appx/MSIX');
    expect(spotify.publisher).toBe('Spotify AB');
    expect(spotify.publisherCertificate).toBe('CN=2A1F8B7E-1234-4567-89AB-CDEF01234567');
    expect(spotify.installOrigin).toBe('Microsoft Store (assinatura verificada)');
    expect(spotify.hasIconCandidate).toBe(true);
    expect(spotify.reinstallGuide).toContain('Microsoft Store');
    expect(spotify.reinstallGuide).not.toContain('winget install "SpotifyAB.SpotifyMusic"');
  });

  it('falls back explicitly to package name when ms-resource: is unresolved', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'Contoso.SampleTool',
        displayName: 'ms-resource:AppDisplayName',
        publisher: 'CN=00000000-1111-2222-3333-444444444444',
        publisherDisplayName: null,
        version: '2.0.0.0',
        category: 'store-appx',
        packageFullName: 'Contoso.SampleTool_2.0.0.0_x64__abc123',
        packageFamilyName: 'Contoso.SampleTool_abc123',
        signatureKind: 'Developer'
      }
    ];

    const mgr = new AppsManager(undefined, async () => ({ apps: rawApps }));
    const [app] = await mgr.list();
    expect(app).toBeDefined();
    const resolved = app!;

    expect(resolved.displayName).toBe('Contoso.SampleTool');
    expect(resolved.displayNameFallbackUsed).toBe(true);
    // UUID CN não deve virar nome amigável de publicador
    expect(resolved.publisher).toBeNull();
    expect(resolved.publisherCertificate).toBe('CN=00000000-1111-2222-3333-444444444444');
    expect(resolved.installOrigin).toBe('Sideload / Desenvolvedor (Appx/MSIX)');
  });

  it('does not conflate Appx/MSIX package type with Microsoft Store when origin is unknown', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'Vendor.UnknownOriginApp',
        displayName: 'Unknown Origin App',
        publisher: 'CN=Vendor Inc, O=Vendor Inc, C=US',
        publisherDisplayName: null,
        version: '1.0.0',
        category: 'store-appx',
        packageFullName: 'Vendor.UnknownOriginApp_1.0.0_x64__xyz',
        signatureKind: 'None'
      }
    ];

    const mgr = new AppsManager(undefined, async () => ({ apps: rawApps }));
    const [app] = await mgr.list();
    expect(app).toBeDefined();
    const resolved = app!;

    expect(resolved.packageType).toBe('Appx/MSIX');
    expect(resolved.installOrigin).toBe('Não identificada (pacote Appx/MSIX)');
    expect(resolved.installOrigin).not.toContain('Microsoft Store');
    expect(resolved.publisher).toBe('Vendor Inc');
    expect(resolved.publisherCertificate).toBe('CN=Vendor Inc, O=Vendor Inc, C=US');
    expect(resolved.reinstallGuide).not.toContain('winget install');
  });

  it('preserves two distinct packages that share the exact same DisplayName', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: '{11111111-1111-1111-1111-111111111111}',
        displayName: 'Python 3.12',
        publisher: 'Python Software Foundation',
        version: '3.12.1',
        category: 'win32',
        packageFullName: null,
        installScope: 'Sistema',
        architecture: 'x64'
      },
      {
        name: '{22222222-2222-2222-2222-222222222222}',
        displayName: 'Python 3.12',
        publisher: 'Python Software Foundation',
        version: '3.12.4',
        category: 'win32',
        packageFullName: null,
        installScope: 'Usuário',
        architecture: 'x64'
      }
    ];

    const mgr = new AppsManager(undefined, async () => ({ apps: rawApps }));
    const apps = await mgr.list();

    expect(apps).toHaveLength(2);
    expect(apps[0]!.id).not.toBe(apps[1]!.id);
    expect(apps.map((a) => a.version).sort()).toEqual(['3.12.1', '3.12.4']);
    expect(apps.map((a) => a.installScope).sort()).toEqual(['Sistema', 'Usuário']);
    expect(apps.map((a) => a.systemIdentifier).sort()).toEqual([
      '{11111111-1111-1111-1111-111111111111}',
      '{22222222-2222-2222-2222-222222222222}'
    ]);
  });

  it('only emits winget install command in reinstallGuide when wingetId and wingetSource are confirmed', () => {
    const unconfirmed = buildReinstallGuide('store-appx', 'Store', null, null);
    expect(unconfirmed).not.toContain('winget install');

    const partialOnlyId = buildReinstallGuide('store-appx', 'Store', 'Spotify.Spotify', null);
    expect(partialOnlyId).not.toContain('winget install');

    const confirmed = buildReinstallGuide('store-appx', 'Store', 'Spotify.Spotify', 'winget');
    expect(confirmed).toContain('winget install --id "Spotify.Spotify" --exact --source winget');
  });

  it('blocks removal of protected packages using immutable package name even when displayName is friendly', async () => {
    const mgr = new AppsManager(undefined, async () => ({ apps: [] }));
    await expect(
      mgr.removeAppx(
        'Microsoft.WindowsStore',
        'Microsoft.WindowsStore_22401.1401.1.0_x64__8wekyb3d8bbwe'
      )
    ).rejects.toThrow(/APP_PROTECTED/);

    const prot = evaluateAppProtection('Microsoft.WindowsStore', 'store-appx');
    expect(prot.protected).toBe(true);
  });

  it('extractFriendlyPublisher handles plain publisher, O= org name, and UUID CN safely', () => {
    expect(extractFriendlyPublisher('Adobe Inc.', 'CN=Adobe Systems Incorporated')).toEqual({
      friendly: 'Adobe Inc.',
      certificate: 'CN=Adobe Systems Incorporated'
    });
    expect(extractFriendlyPublisher(null, 'CN=1234, O="Mozilla Corporation", C=US')).toEqual({
      friendly: 'Mozilla Corporation',
      certificate: 'CN=1234, O="Mozilla Corporation", C=US'
    });
    expect(
      extractFriendlyPublisher(null, 'CN=A1B2C3D4-E5F6-7890-ABCD-EF1234567890')
    ).toEqual({
      friendly: null,
      certificate: 'CN=A1B2C3D4-E5F6-7890-ABCD-EF1234567890'
    });
  });
});

describe('AppIconResolver security, validation and caching', () => {
  it('validates image magic bytes and rejects non-image or oversized buffers', () => {
    expect(detectValidatedImageMime(VALID_PNG_BYTES)).toBe('image/png');
    expect(detectValidatedImageMime(VALID_ICO_BYTES)).toBe('image/x-icon');
    expect(detectValidatedImageMime(Buffer.from('<html>not an image</html>'))).toBeNull();
    expect(detectValidatedImageMime(Buffer.alloc(300 * 1024, 0x89))).toBeNull();
  });

  it('parses Win32 DisplayIcon strings cleanly and rejects path traversal', () => {
    expect(parseDisplayIconPath('"C:\\Program Files\\App\\app.exe",0')).toBe(
      'C:\\Program Files\\App\\app.exe'
    );
    expect(parseDisplayIconPath('C:\\Tools\\icon.ico,-101')).toBe('C:\\Tools\\icon.ico');
    expect(parseDisplayIconPath('C:\\Tools\\..\\Windows\\System32\\cmd.exe')).toBeNull();
    expect(parseDisplayIconPath('relative\\path.ico')).toBeNull();
  });

  it('resolves Appx scale-200 logo safely and caches result', async () => {
    const dir = makeTempDir('coreshift-appx-');
    const assetsDir = path.join(dir, 'Assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'Square44x44Logo.scale-200.png'), VALID_PNG_BYTES);

    const resolver = new AppIconResolver();
    const first = await resolver.resolve('app:spotify', {
      kind: 'appx',
      installLocation: dir,
      manifestLogoRelPath: 'Assets\\Square44x44Logo.png',
      displayIcon: null
    });
    expect(first).toMatch(/^data:image\/png;base64,/);

    // Apaga o arquivo e valida que o cache em memória responde sem reler o disco
    fs.rmSync(path.join(assetsDir, 'Square44x44Logo.scale-200.png'));
    const second = await resolver.resolve('app:spotify', {
      kind: 'appx',
      installLocation: dir,
      manifestLogoRelPath: 'Assets\\Square44x44Logo.png',
      displayIcon: null
    });
    expect(second).toBe(first);
  });

  it('rejects Appx path traversal outside installLocation and returns null for missing icons', async () => {
    const baseDir = makeTempDir('coreshift-appx-base-');
    const outsideFile = path.join(path.dirname(baseDir), 'secret.png');
    fs.writeFileSync(outsideFile, VALID_PNG_BYTES);

    const resolver = new AppIconResolver();
    const escaped = await resolver.resolve('app:evil', {
      kind: 'appx',
      installLocation: baseDir,
      manifestLogoRelPath: '..\\secret.png',
      displayIcon: null
    });
    expect(escaped).toBeNull();

    const missing = await resolver.resolve('app:missing', {
      kind: 'appx',
      installLocation: baseDir,
      manifestLogoRelPath: 'Assets\\DoesNotExist.png',
      displayIcon: null
    });
    expect(missing).toBeNull();

    fs.rmSync(outsideFile, { force: true });
  });

  it('extracts Win32 .exe icon via injected FileIconExtractor without executing binary', async () => {
    const dir = makeTempDir('coreshift-win32-');
    const fakeExe = path.join(dir, 'sample.exe');
    fs.writeFileSync(fakeExe, Buffer.from('MZ-not-executed'));

    const extractor = vi.fn(async () => VALID_PNG_BYTES);
    const resolver = new AppIconResolver(extractor);
    const url = await resolver.resolve('win32:sample', {
      kind: 'win32',
      installLocation: dir,
      manifestLogoRelPath: null,
      displayIcon: `"${fakeExe}",0`
    });

    expect(extractor).toHaveBeenCalledTimes(1);
    expect(extractor).toHaveBeenCalledWith(fakeExe);
    expect(url).toMatch(/^data:image\/png;base64,/);
  });
});
