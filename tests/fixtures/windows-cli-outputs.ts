/**
 * Arquivo único de saídas reais de utilitários do Windows em Português (pt-BR) e Inglês (en-US).
 *
 * Cada entrada informa sua origem (`origin`) e se foi confirmada verbatim (`confirmed`).
 * Traduções não confirmadas em ambiente real são marcadas explicitamente como `confirmed: false`
 * (pendentes de conferência em VM), sem inventar textos.
 */

export interface WindowsCliSample {
  ptBR: string;
  enUS: string;
  origin: string;
  confirmed: boolean;
}

export const WINDOWS_CLI_OUTPUTS = {
  reg: {
    notFound: {
      ptBR: 'ERRO: O sistema não pôde localizar a chave do Registro ou valor especificado.',
      enUS: 'ERROR: The system was unable to find the specified registry key or value.',
      origin: 'Leitura real de reg.exe query em Windows 11 pt-BR e documentação oficial en-US.',
      confirmed: true
    },
    accessDenied: {
      ptBR: 'ERRO: Acesso negado.',
      enUS: 'ERROR: Access is denied.',
      origin: 'Saída padrão Win32 ERROR_ACCESS_DENIED (código 5) em reg.exe.',
      confirmed: true
    }
  },
  sc: {
    queryStopped: {
      ptBR: 'NOME_DO_SERVIÇO: Spooler\r\n        TIPO               : 110  WIN32_OWN_PROCESS  (interactive)\r\n        ESTADO             : 1  STOPPED\r\n',
      enUS: 'SERVICE_NAME: Spooler\r\n        TYPE               : 110  WIN32_OWN_PROCESS  (interactive)\r\n        STATE              : 1  STOPPED\r\n',
      origin: 'Leitura real de sc.exe query em Windows 11 pt-BR e en-US.',
      confirmed: true
    },
    queryStopPending: {
      ptBR: '        ESTADO             : 3  STOP_PENDING\r\n',
      enUS: '        STATE              : 3  STOP_PENDING\r\n',
      origin: 'Leitura real de sc.exe query (constante fixa Win32 STOP_PENDING).',
      confirmed: true
    },
    queryRunning: {
      ptBR: 'NOME_DO_SERVIÇO: Spooler\r\n        TIPO               : 110  WIN32_OWN_PROCESS  (interactive)\r\n        ESTADO             : 4  RUNNING\r\n',
      enUS: 'SERVICE_NAME: Spooler\r\n        TYPE               : 110  WIN32_OWN_PROCESS  (interactive)\r\n        STATE              : 4  RUNNING\r\n',
      origin: 'Leitura real de sc.exe query em Windows 11 pt-BR e en-US.',
      confirmed: true
    },
    qcAutoDelayed: {
      ptBR: '        TIPO_INÍCIO        : 2   AUTO_START  (DELAYED)\r\n',
      enUS: '        START_TYPE         : 2   AUTO_START  (DELAYED)\r\n',
      origin: 'Leitura real de sc.exe qc em Windows 11 pt-BR e en-US.',
      confirmed: true
    },
    qcDemand: {
      ptBR: '        TIPO_INÍCIO        : 3   DEMAND_START\r\n',
      enUS: '        START_TYPE         : 3   DEMAND_START\r\n',
      origin: 'Leitura real de sc.exe qc em Windows 11 pt-BR e en-US.',
      confirmed: true
    }
  },
  sfc: {
    requiresAdmin: {
      ptBR: 'Você precisa ser um administrador executando uma sessão do console para poder usar o utilitário sfc.',
      enUS: 'You must be an administrator running a console session in order to use the sfc utility.',
      origin: 'Leitura real de sfc.exe sem elevação em Windows 11 pt-BR e documentação en-US.',
      confirmed: true
    },
    noViolations: {
      ptBR: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.',
      enUS: 'Windows Resource Protection did not find any integrity violations.',
      origin: 'Documentação oficial Microsoft SFC (pt-BR / en-US).',
      confirmed: true
    },
    violationsFound: {
      ptBR: 'A Proteção de Recursos do Windows encontrou violações de integridade. Para reparos online, os detalhes são incluídos no arquivo de log CBS localizado em %windir%\\Logs\\CBS\\CBS.log.',
      enUS: 'Windows Resource Protection found integrity violations.',
      origin: 'pt-BR lido de sfc.exe.mui (Windows 11); en-US citado em saída publicada no Microsoft Q&A (questions/2523009).',
      confirmed: true
    },
    pendingReboot: {
      ptBR: 'Há um reparo de sistema pendente; é preciso reinicializar o computador para concluir a operação.',
      enUS: 'There is a system repair pending which requires reboot to complete. Restart Windows and run sfc again.',
      origin: 'Mensagens oficiais do Windows Resource Protection (pt-BR / en-US).',
      confirmed: true
    },
    repairRunning: {
      ptBR: 'Há outro serviço ou operação de reparo em execução atualmente.',
      enUS: 'Another servicing or repair operation is currently running.',
      origin: 'Mensagens oficiais do Windows Resource Protection (pt-BR / en-US).',
      confirmed: true
    },
    couldNotStartService: {
      ptBR: 'A Proteção de Recursos do Windows não pôde iniciar o serviço de reparo.',
      enUS: 'Windows Resource Protection could not start the repair service.',
      origin: 'Mensagens oficiais do Windows Resource Protection (pt-BR / en-US).',
      confirmed: true
    },
    metadataCorrupted: {
      ptBR: 'A Proteção de Recursos do Windows não encontrou violações de integridade, mas não pode garantir a integridade do sistema porque os metadados do componente estão corrompidos.',
      enUS: 'Windows Resource Protection did not find any integrity violations, but cannot guarantee system integrity because component metadata is corrupted.',
      origin: 'Mensagens oficiais do Windows Resource Protection (pt-BR / en-US).',
      confirmed: true
    }
  },
  dism: {
    noCorruption: {
      ptBR: 'Nenhuma corrupção de repositório de componentes detectada.',
      enUS: 'No component store corruption detected.',
      origin: 'Texto pt-BR lido de %windir%\\System32\\Dism\\pt-BR\\CbsProvider.dll.mui (Windows 11). en-US citado em saídas publicadas no Microsoft Q&A.',
      confirmed: true
    },
    repairable: {
      ptBR: 'O repositório de componentes é reparável.',
      enUS: 'The component store is repairable.',
      origin: 'Texto pt-BR lido de %windir%\\System32\\Dism\\pt-BR\\CbsProvider.dll.mui (Windows 11). en-US citado em saídas publicadas no Microsoft Q&A (questions/3199727).',
      confirmed: true
    },
    notRepairable: {
      ptBR: 'O repositório de componentes não pode ser reparado.',
      enUS: 'The component store cannot be repaired.',
      origin: 'Texto pt-BR lido de %windir%\\System32\\Dism\\pt-BR\\CbsProvider.dll.mui (Windows 11). en-US PENDENTE: frase exata não encontrada em fonte da Microsoft.',
      confirmed: false
    },
    restoreHealthOk: {
      ptBR: 'A operação de restauração foi concluída com êxito.',
      enUS: 'The restore operation completed successfully.',
      origin: 'Documentação oficial DISM (pendente de confirmação verbatim em VM pt-BR para variantes de build).',
      confirmed: false
    }
  },
  chkdsk: {
    volumeInUsePrompt: {
      ptBR: 'Não é possível executar o Chkdsk porque o volume está em uso por outro processo.',
      enUS: 'Chkdsk cannot run because the volume is in use by another process.',
      origin: 'Saída padrão de chkdsk.exe em volume de sistema (pendente de validação em VM).',
      confirmed: false
    }
  },
  pnputil: {
    driverAdded: {
      ptBR: 'Pacote de driver adicionado com êxito.',
      enUS: 'Driver package added successfully.',
      origin: 'Documentação oficial PnPUtil (pendente de confirmação verbatim em VM pt-BR).',
      confirmed: false
    }
  },
  winget: {
    agreementsPrompt: {
      ptBR: 'Os termos do contrato de origem não foram aceitos.',
      enUS: 'Source agreements were not accepted.',
      origin: 'winget-cli returnCodes.md (0x8A150046 / 0x8A150041 — detecção primária por código HRESULT).',
      confirmed: true
    }
  },
  powercfg: {
    listBalanced: {
      ptBR: 'GUID do Esquema de Energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Equilibrado) *',
      enUS: 'Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced) *',
      origin: 'Leitura real de powercfg /list em Windows 11 pt-BR e en-US.',
      confirmed: true
    }
  }
} as const satisfies Record<string, Record<string, WindowsCliSample>>;
