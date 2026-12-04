import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProtectionsService, sanitizeProtectionItem } from '@core/diagnostics/protections';
import { openWindowsSettingsArgsSchema } from '@shared/schemas/ipc';

describe('Verificação das Proteções do PC', () => {
  it('distingue habilitado, desabilitado, ausente, sem permissão e indisponível (nunca confundindo permissão com desabilitado)', async () => {
    const service = new ProtectionsService(async () => ({
      items: [
        {
          id: 'secure-boot',
          name: 'Secure Boot',
          state: 'enabled',
          summary: 'Ativo',
          details: [{ label: 'Firmware', value: 'UEFI' }],
          source: 'HKLM',
          windowsSettingsUri: 'ms-settings:windowsdefender'
        },
        {
          id: 'tpm',
          name: 'TPM',
          state: 'access-denied',
          summary: 'Permissão administrativa necessária',
          details: [],
          source: 'Win32_Tpm',
          windowsSettingsUri: 'ms-settings:windowsdefender'
        },
        {
          id: 'disk-encryption',
          name: 'BitLocker',
          state: 'absent',
          summary: 'Sem suporte',
          details: [],
          source: 'Win32_EncryptableVolume',
          windowsSettingsUri: 'ms-settings:deviceencryption'
        },
        {
          id: 'firewall',
          name: 'Firewall',
          state: 'disabled',
          summary: 'Perfil público inativo',
          details: [],
          source: 'Get-NetFirewallProfile',
          windowsSettingsUri: 'windowsdefender://network'
        }
      ]
    }));

    const rep = await service.check();
    expect(rep.items.find((i) => i.id === 'secure-boot')?.state).toBe('enabled');
    expect(rep.items.find((i) => i.id === 'tpm')?.state).toBe('access-denied');
    expect(rep.items.find((i) => i.id === 'tpm')?.state).not.toBe('disabled');
    expect(rep.items.find((i) => i.id === 'disk-encryption')?.state).toBe('absent');
    expect(rep.items.find((i) => i.id === 'firewall')?.state).toBe('disabled');
  });

  it('remove chaves de recuperação e rótulos sensíveis caso apareçam nos detalhes', () => {
    const sanitized = sanitizeProtectionItem(
      {
        id: 'disk-encryption',
        name: 'BitLocker',
        state: 'enabled',
        summary: 'Protegido',
        details: [
          { label: 'Unidade C:', value: 'Protegido' },
          { label: 'Recovery Key', value: '123456-123456-123456-123456-123456-123456' },
          { label: 'Outro campo', value: '111111-222222-333333-444444-555555-666666' }
        ],
        source: 'Win32_EncryptableVolume',
        windowsSettingsUri: 'ms-settings:deviceencryption'
      },
      Date.now()
    );

    expect(sanitized.details.length).toBe(1);
    expect(sanitized.details[0]?.label).toBe('Unidade C:');
  });

  it('valida estritamente a allowlist de URIs do Windows Settings e audita que o script não lê chaves de recuperação', () => {
    expect(openWindowsSettingsArgsSchema.safeParse({ uri: 'windowsdefender://threat' }).success).toBe(true);
    expect(openWindowsSettingsArgsSchema.safeParse({ uri: 'ms-settings:deviceencryption' }).success).toBe(true);
    expect(openWindowsSettingsArgsSchema.safeParse({ uri: 'cmd://calc' }).success).toBe(false);
    expect(openWindowsSettingsArgsSchema.safeParse({ uri: 'https://evil.example.com' }).success).toBe(false);

    const script = readFileSync(resolve('scripts/powershell/protections-check.ps1'), 'utf8');
    expect(script).not.toMatch(/GetKeyProtector|RecoveryPassword|Disable-|Set-NetFirewall|Set-MpPreference/i);
  });
});
