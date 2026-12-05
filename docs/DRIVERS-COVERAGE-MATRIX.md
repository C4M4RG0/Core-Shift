# Matriz de Cobertura Comprovada — Drivers de Placa-mãe e Componentes

> **Última atualização**: 2026-12-04  
> **Escopo**: Perfis explícitos de placas-mãe AMD (AM4 / AM5) e Intel (600 / 700) integrados em `src/core/drivers-center/board-profiles.ts` e validados por testes automatizados + logs reais.

## Regras globais de segurança
1. **Identidade real do componente prevalece**: o modelo/revisão da placa-mãe seleciona a fonte oficial prioritária, mas cada pacote é validado pelo Hardware ID (`PCI\VEN_...&DEV_...&SUBSYS_...`, `USB\VID_...&PID_...`, `ACPI\...`, `HDAUDIO\...`).
2. **Suíte vs. Driver individual**: versões de suíte (ex.: AMD Chipset `6.10.17.152`) nunca são comparadas numericamente com versões de drivers individuais (ex.: AMD GPIO `3.0.5.0`/`2.2.0.137`, AMD SMBUS `2.0.0.26`).
3. **Áudio HDMI/DisplayPort de GPU**: `HDAUDIO\FUNC_01&VEN_1002&DEV_AA01`, `VEN_10DE` e Intel Display Audio são encaminhados para **Drivers de vídeo**, separados do áudio integrado da placa-mãe.
4. **Controladores críticos de boot/armazenamento**: SATA, AHCI, RAID, VMD, NVMe e `ROOT\Spaceport` permanecem sempre em **Somente inventário**.
5. **Intel Management Engine**: driver MEI é diferenciado de firmware ME (firmware nunca entra na fila automática).

---

## 1. Família AMD AM4

| Fabricante | Modelo | Revisões | Wi-Fi integrado | Memória | Windows | Categorias verificadas |
| --- | --- | --- | --- | --- | --- | --- |
| **GIGABYTE** | **B550M K** *(validada em hardware real + `.log`)* | `1.0`, `1.1`, `1.2` | Não | DDR4 | Win 10/11 x64 | Chipset (GPIO/SMBUS/PCI), Ethernet Realtek GbE, Áudio Realtek, USB xHCI (nativo), GPU Audio redirect, Armazenamento (inventário) |
| **GIGABYTE** | B550M AORUS ELITE | `1.0`, `1.1`, `1.2`, `1.3` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB, Armazenamento (inventário) |
| **GIGABYTE** | B550M DS3H | `1.0`, `1.4`, `1.5`, `1.7` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB, Armazenamento (inventário) |
| **GIGABYTE** | B450M DS3H / DS3H V2 | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB, Armazenamento (inventário) |
| **GIGABYTE** | B450M GAMING | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB, Armazenamento (inventário) |
| **GIGABYTE** | A520M K V2 / A520M DS3H | `1.0`, `1.1` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB, Armazenamento (inventário) |
| **ASUS** | TUF GAMING B550M-PLUS (WI-FI / WIFI II) | `1.0` | Sim | DDR4 | Win 10/11 x64 | Chipset, Ethernet 2.5GbE, Wi-Fi/BT (Intel/MediaTek), Áudio, USB |
| **ASUS** | TUF GAMING B550M-PLUS | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet 2.5GbE, Áudio, USB |
| **ASUS** | PRIME B450M-GAMING/BR | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB |
| **ASUS** | TUF GAMING X570-PLUS | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB |
| **MSI** | B550M PRO-VDH WIFI | `1.0` | Sim | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Wi-Fi/BT, Áudio, USB |
| **MSI** | B450M PRO-VDH MAX | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet, Áudio, USB |
| **ASRock** | B550M Steel Legend | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset, Ethernet 2.5GbE, Áudio, USB |

---

## 2. Família AMD AM5

| Fabricante | Modelo | Revisões | Wi-Fi integrado | Memória | Windows | Categorias verificadas |
| --- | --- | --- | --- | --- | --- | --- |
| **GIGABYTE** | B650M GAMING X AX | `1.0`, `1.3` | Sim | DDR5 | Win 10/11 x64 | Chipset AM5, Ethernet 2.5GbE, Wi-Fi/BT (variantes por revisão), Áudio, USB |
| **ASUS** | TUF GAMING B650M-PLUS WIFI | `1.0` | Sim | DDR5 | Win 10/11 x64 | Chipset AM5, Ethernet 2.5GbE, Wi-Fi/BT, Áudio, USB |
| **GIGABYTE** | A620M GAMING X | `1.0` | Não | DDR5 | Win 10/11 x64 | Chipset AM5, Ethernet, Áudio, USB |

---

## 3. Família Intel 600 / 700

| Fabricante | Modelo | Revisões | Wi-Fi integrado | Memória | Windows | Categorias verificadas |
| --- | --- | --- | --- | --- | --- | --- |
| **GIGABYTE** | H610M H DDR4 | `1.0`, `1.1`, `1.3` | Não | DDR4 | Win 10/11 x64 | Chipset INF, MEI (separado de firmware ME), Ethernet, Áudio, USB, VMD (inventário) |
| **ASUS** | PRIME H610M-E D4 | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset INF, MEI, Ethernet, Áudio, USB, VMD (inventário) |
| **GIGABYTE** | B660M DS3H DDR4 | `1.0` | Não | DDR4 | Win 10/11 x64 | Chipset INF, MEI, Ethernet 2.5GbE, Áudio, USB, VMD (inventário) |
| **GIGABYTE** | B760M AORUS ELITE AX | `1.0`, `1.1` | Sim | DDR5 | Win 10/11 x64 | Chipset INF, MEI, Ethernet 2.5GbE, Wi-Fi/BT (Intel/Realtek), Áudio, USB, VMD (inventário) |
| **ASUS** | TUF GAMING B760M-PLUS WIFI D4 | `1.0` | Sim | DDR4 | Win 10/11 x64 | Chipset INF, MEI, Ethernet 2.5GbE, Wi-Fi/BT, Áudio, USB, VMD (inventário) |
| **MSI** | PRO B760M-A WIFI | `1.0` | Sim | DDR4/DDR5 | Win 10/11 x64 | Chipset INF, MEI, Ethernet 2.5GbE, Wi-Fi/BT, Áudio, USB, VMD (inventário) |
| **ASUS** | TUF GAMING Z790-PLUS WIFI | `1.0` | Sim | DDR5 | Win 10/11 x64 | Chipset INF, MEI, Ethernet 2.5GbE, Wi-Fi/BT, Áudio, USB, VMD (inventário) |
| **GIGABYTE** | Z790 AORUS ELITE AX | `1.0`, `1.1` | Sim | DDR5 | Win 10/11 x64 | Chipset INF, MEI, Ethernet 2.5GbE, Wi-Fi/BT, Áudio, USB, VMD (inventário) |
