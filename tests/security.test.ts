import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateArgs, resolveBinary } from '@core/security/exec';
import {
  buildCspHeader,
  isAllowedExternalUrl,
  isTrustedOrigin,
  resolveRendererAsset
} from '@main/security/policy';
import {
  inventoryCompareArgsSchema,
  inventoryDeleteArgsSchema,
  openExternalArgsSchema,
  reliabilityQuerySchema,
  settingsPatchSchema,
  simulateArgsSchema
} from '@shared/schemas/ipc';

describe('Segurança — Execução e Política', () => {
  it('resolve apenas binários permitidos dentro de System32', () => {
    expect(resolveBinary('powershell').toLowerCase()).toContain('system32\\windowspowershell\\v1.0\\powershell.exe');
    expect(resolveBinary('reg').toLowerCase()).toContain('system32\\reg.exe');
    expect(resolveBinary('powercfg').toLowerCase()).toContain('system32\\powercfg.exe');
  });

  it('rejeita argumentos malformados ou com caractere nulo', () => {
    expect(() => validateArgs(['ok', 'com\0nulo'])).toThrow(/nulo/i);
    expect(() => validateArgs(['a'.repeat(9000)])).toThrow(/muito longo/i);
    expect(() => validateArgs(Array.from({ length: 70 }, () => 'x'))).toThrow(/inválida/i);
  });

  it('valida origens IPC confiáveis e rejeita origens externas', () => {
    expect(isTrustedOrigin('app://coreshift/index.html')).toBe(true);
    expect(isTrustedOrigin('http://localhost:5173/', 'http://localhost:5173')).toBe(true);
    expect(isTrustedOrigin('https://evil.example.com/', 'http://localhost:5173')).toBe(false);
    expect(isTrustedOrigin('file:///C:/Users/test/index.html')).toBe(false);
  });

  it('permite apenas URLs HTTPS da allowlist externa', () => {
    expect(isAllowedExternalUrl('https://learn.microsoft.com/windows')).toBe(true);
    expect(isAllowedExternalUrl('https://support.xbox.com/help')).toBe(true);
    expect(isAllowedExternalUrl('http://learn.microsoft.com/windows')).toBe(false);
    expect(isAllowedExternalUrl('https://malicious.example.com/script')).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
  });

  it('bloqueia path traversal no protocolo app://coreshift', () => {
    const root = resolve('out/renderer');
    expect(resolveRendererAsset('app://coreshift/', root)).toBe(join(root, 'index.html'));
    expect(resolveRendererAsset('app://coreshift/assets/app.js', root)).toBe(join(root, 'assets', 'app.js'));
    expect(resolveRendererAsset('app://coreshift/../../Windows/win.ini', root)).toBeNull();
    expect(resolveRendererAsset('https://coreshift/index.html', root)).toBeNull();
  });

  it('gera CSP estrita em produção sem unsafe-eval ou connect-src externo', () => {
    const prodCsp = buildCspHeader(false);
    expect(prodCsp).toContain("default-src 'self'");
    expect(prodCsp).toContain("script-src 'self'");
    expect(prodCsp).toContain("connect-src 'none'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).not.toContain('unsafe-eval');
  });

  it('valida schemas IPC e bloqueia campos desconhecidos (.strict)', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'dark', accent: '#2dd4bf' }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ theme: 'dark', extraField: true }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ monitorIntervalMs: 123 }).success).toBe(false);
    expect(simulateArgsSchema.safeParse({ ids: ['windows.visual.transparency'] }).success).toBe(true);
    expect(simulateArgsSchema.safeParse({ ids: ['rm -rf /'] }).success).toBe(false);
    expect(openExternalArgsSchema.safeParse({ url: 'not-a-url' }).success).toBe(false);
    expect(reliabilityQuerySchema.safeParse({ days: 14, category: 'app-crash' }).success).toBe(true);
    expect(reliabilityQuerySchema.safeParse({ days: 999 }).success).toBe(false);
    expect(inventoryCompareArgsSchema.safeParse({ fromId: 'inv-123', toId: 'inv-456' }).success).toBe(true);
    expect(inventoryCompareArgsSchema.safeParse({ fromId: '../bad', toId: 'inv-456' }).success).toBe(false);
    expect(inventoryDeleteArgsSchema.safeParse({ id: 'inv-abc-123' }).success).toBe(true);
  });

  it('garante que todos os scripts PowerShell da v0.1.0 são estritamente somente leitura', () => {
    const dir = resolve('scripts/powershell');
    const files = readdirSync(dir).filter((f) => f.endsWith('.ps1'));
    expect(files.length).toBeGreaterThanOrEqual(3);

    const forbiddenPatterns = [
      /\bSet-ItemProperty\b/i,
      /\bNew-ItemProperty\b/i,
      /\bRemove-ItemProperty\b/i,
      /\bRemove-Item\b/i,
      /\bStop-Service\b/i,
      /\bSet-Service\b/i,
      /\bStop-Process\b/i,
      /\bInvoke-WebRequest\b/i,
      /\bInvoke-RestMethod\b/i,
      /\bInvoke-Expression\b/i
    ];

    for (const file of files) {
      const content = readFileSync(join(dir, file), 'utf8');
      for (const rx of forbiddenPatterns) {
        expect(content, `${file} não deve conter ${rx}`).not.toMatch(rx);
      }
    }
  });
});
