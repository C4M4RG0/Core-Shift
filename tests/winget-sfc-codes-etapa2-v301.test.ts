import { describe, expect, it } from 'vitest';
import {
  WINGET_EXIT_CODES,
  interpretSfcResult,
  interpretWinGetExitCode,
  isWinGetAgreementsNotAccepted,
  isWinGetRebootRequired,
  normalizeWin32ExitCode
} from '@core/security/windows-exit-codes';

describe('v3.0.1 Etapa 2 — Códigos oficiais do WinGet e mensagens reais do SFC', () => {
  it('tabela oficial WinGet: testa cada código com e sem sinal, validando estado e mensagem específica', () => {
    const cases: Array<{
      label: string;
      hex: number;
      expectedSigned: number;
      expectedKind: string;
      expectedReboot: boolean;
      messageRx: RegExp;
      forbiddenMessageRx?: RegExp;
    }> = [
      {
        label: '0x8A150109 INSTALL_REBOOT_REQUIRED_TO_FINISH',
        hex: 0x8a150109,
        expectedSigned: -1978334967,
        expectedKind: 'reboot-required',
        expectedReboot: true,
        messageRx: /reinicie.*concluir|instalado.*reinic/i
      },
      {
        label: '0x8A15010A INSTALL_REBOOT_REQUIRED_FOR_INSTALL (FALHA, não instalado)',
        hex: 0x8a15010a,
        expectedSigned: -1978334966,
        expectedKind: 'failed-reboot-required',
        expectedReboot: false,
        messageRx: /falhou.*reinic|reinic.*tente novamente/i
      },
      {
        label: '0x8A15010B INSTALL_REBOOT_INITIATED',
        hex: 0x8a15010b,
        expectedSigned: -1978334965,
        expectedKind: 'reboot-initiated',
        expectedReboot: true,
        messageRx: /vai reiniciar|ser[aá] reiniciado/i
      },
      {
        label: '0x8A15010C INSTALL_CANCELLED_BY_USER',
        hex: 0x8a15010c,
        expectedSigned: -1978334964,
        expectedKind: 'cancelled',
        expectedReboot: false,
        messageRx: /cancelad/i
      },
      {
        label: '0x8A15010D INSTALL_ALREADY_INSTALLED (não dizer instalado)',
        hex: 0x8a15010d,
        expectedSigned: -1978334963,
        expectedKind: 'already-installed',
        expectedReboot: false,
        messageRx: /outra vers[aã]o.*j[aá]/i
      },
      {
        label: '0x8A15010E INSTALL_DOWNGRADE (já existe versão mais nova, NÃO é reboot)',
        hex: 0x8a15010e,
        expectedSigned: -1978334962,
        expectedKind: 'newer-version-installed',
        expectedReboot: false,
        messageRx: /vers[aã]o mais (?:nova|recente)/i,
        forbiddenMessageRx: /reinic/i
      },
      {
        label: '0x8A150010 NO_APPLICABLE_INSTALLER',
        hex: 0x8a150010,
        expectedSigned: -1978335216,
        expectedKind: 'no-applicable-installer',
        expectedReboot: false,
        messageRx: /nenhum instalador aplic[aá]vel/i
      },
      {
        label: '0x8A15002B UPDATE_NOT_APPLICABLE',
        hex: 0x8a15002b,
        expectedSigned: -1978335189,
        expectedKind: 'already-up-to-date',
        expectedReboot: false,
        messageRx: /n[aã]o [eé] aplic[aá]vel|j[aá] est[aá] atualizad/i
      },
      {
        label: '0x8A150041 PACKAGE_AGREEMENTS_NOT_ACCEPTED',
        hex: 0x8a150041,
        expectedSigned: -1978335167,
        expectedKind: 'agreements-required',
        expectedReboot: false,
        messageRx: /termos do pacote/i
      },
      {
        label: '0x8A150046 SOURCE_AGREEMENTS_NOT_ACCEPTED',
        hex: 0x8a150046,
        expectedSigned: -1978335162,
        expectedKind: 'agreements-required',
        expectedReboot: false,
        messageRx: /termos da fonte/i
      }
    ];

    for (const c of cases) {
      // Testa tanto o valor sem sinal (como o Node recebe no Windows) quanto o assinado negativo
      for (const rawCode of [c.hex, c.expectedSigned]) {
        expect(normalizeWin32ExitCode(rawCode), c.label).toBe(c.expectedSigned);
        expect(isWinGetRebootRequired(rawCode), c.label).toBe(c.expectedReboot);
        const info = interpretWinGetExitCode(rawCode);
        expect(info.kind, c.label).toBe(c.expectedKind);
        expect(info.message, c.label).toMatch(c.messageRx);
        if (c.forbiddenMessageRx) {
          expect(info.message, c.label).not.toMatch(c.forbiddenMessageRx);
        }
      }
    }

    // Constantes corrigidas: 0x8A15002A (manifesto inválido), 0x8A15001E (Store), 0x8A150007 (manifesto) NÃO devem disparar falso match
    expect(isWinGetAgreementsNotAccepted(0x8a150041)).toBe(true);
    expect(isWinGetAgreementsNotAccepted(0x8a150046)).toBe(true);
    expect(isWinGetAgreementsNotAccepted(0x8a15001e)).toBe(false);
    expect(WINGET_EXIT_CODES.NO_APPLICABLE_INSTALLER).toBe(-1978335216);
  });

  it('tabela SFC em PT-BR e EN-US (incluindo UTF-16LE quebrado em blocos e saída vazia com código 0)', () => {
    const chunkedUtf16 = (text: string): string => {
      const buf = Buffer.from(text, 'utf16le');
      // Simula blocos concatenados com bytes NUL preservados ou decodificação UTF-16LE
      const part1 = buf.subarray(0, Math.floor(buf.length / 2)).toString('utf8');
      const part2 = buf.subarray(Math.floor(buf.length / 2)).toString('utf8');
      return part1 + part2;
    };

    // 1. Sem Admin (texto real PT-BR: "Você precisa ser um administrador...")
    const adminPt = interpretSfcResult(
      1,
      'Você precisa ser um administrador executando uma sessão do console para poder usar o utilitário sfc.'
    );
    expect(adminPt.status).toBe('failed');
    expect(adminPt.error).toMatch(/Administrador/i);

    // 1b. Sem Admin em UTF-16LE quebrado em blocos
    const adminPtUtf16 = interpretSfcResult(
      1,
      chunkedUtf16('Você precisa ser um administrador executando uma sessão do console para poder usar o utilitário sfc.')
    );
    expect(adminPtUtf16.status).toBe('failed');
    expect(adminPtUtf16.error).toMatch(/Administrador/i);

    // 2. Reparo pendente -> reboot-required (NÃO sucesso!)
    const pendingPt = interpretSfcResult(
      0,
      'Há um reparo de sistema pendente; é preciso reinicializar o computador para concluir a operação.'
    );
    expect(pendingPt.status).toBe('reboot-required');

    const pendingEn = interpretSfcResult(
      0,
      'There is a system repair pending which requires reboot to complete. Restart Windows and run sfc again.'
    );
    expect(pendingEn.status).toBe('reboot-required');

    // 3. Outro serviço ou operação de reparo em execução
    const busyPt = interpretSfcResult(1, 'Há outro serviço ou operação de reparo em execução atualmente.');
    expect(busyPt.status).toBe('failed');
    expect(busyPt.error).toMatch(/aguard|em execu[cç][aã]o/i);

    const busyEn = interpretSfcResult(1, 'Another servicing or repair operation is currently running.');
    expect(busyEn.status).toBe('failed');

    // 4. Não pôde iniciar o serviço de reparo
    const noSvcPt = interpretSfcResult(1, 'A Proteção de Recursos do Windows não pôde iniciar o serviço de reparo.');
    expect(noSvcPt.status).toBe('failed');
    expect(noSvcPt.error).toMatch(/servi[cç]o de reparo/i);

    const noSvcEn = interpretSfcResult(1, 'Windows Resource Protection could not start the repair service.');
    expect(noSvcEn.status).toBe('failed');

    // 5. Metadados do componente corrompidos -> NÃO é sucesso, recomenda DISM
    const metaPt = interpretSfcResult(
      0,
      'A Proteção de Recursos do Windows não encontrou violações de integridade, mas não pode garantir a integridade do sistema porque os metadados do componente estão corrompidos.'
    );
    expect(metaPt.status).toBe('failed');
    expect(metaPt.error).toMatch(/DISM/i);

    const metaEn = interpretSfcResult(
      0,
      'Windows Resource Protection did not find any integrity violations, but cannot guarantee system integrity because component metadata is corrupted.'
    );
    expect(metaEn.status).toBe('failed');
    expect(metaEn.error).toMatch(/DISM/i);

    // 6. Código 0 SEM nenhum texto -> inconclusivo (NÃO sucesso!)
    const emptyZero = interpretSfcResult(0, '   \r\n  ');
    expect(emptyZero.status).toBe('inconclusive');

    // 7. Sucesso real PT-BR e EN-US
    expect(
      interpretSfcResult(0, 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.').status
    ).toBe('success');
    expect(
      interpretSfcResult(0, 'Windows Resource Protection did not find any integrity violations.').status
    ).toBe('success');
  });
});
