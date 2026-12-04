/**
 * Tipos da Verificação das Proteções do PC (somente leitura).
 * Distingue rigorosamente: habilitado, desabilitado, recurso ausente,
 * ausência de permissão e consulta indisponível.
 * Nunca armazena chaves de recuperação, credenciais ou segredos.
 */

export type ProtectionId =
  | 'secure-boot'
  | 'tpm'
  | 'disk-encryption'
  | 'firewall'
  | 'windows-defender';

export type ProtectionState =
  | 'enabled'
  | 'disabled'
  | 'absent'
  | 'access-denied'
  | 'unavailable';

export interface ProtectionDetail {
  label: string;
  value: string;
}

export interface ProtectionItem {
  id: ProtectionId;
  name: string;
  state: ProtectionState;
  summary: string;
  details: ProtectionDetail[];
  source: string;
  checkedAt: number;
  windowsSettingsUri: string | null;
}

export interface ProtectionsReport {
  checkedAt: number;
  items: ProtectionItem[];
}
