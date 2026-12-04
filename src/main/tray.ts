import { Menu, Tray, nativeImage } from 'electron';
import { existsSync } from 'node:fs';
import { APP_NAME } from '@shared/constants/app';

export interface TrayOptions {
  iconPath: string;
  onShow: () => void;
  onNavigate: (route: string) => void;
  getAutostart: () => boolean;
  onToggleAutostart: (enabled: boolean) => void;
  getBackgroundAlerts: () => boolean;
  onToggleBackgroundAlerts: (enabled: boolean) => void;
  onQuit: () => void;
}

export class AppTray {
  private tray: Tray | null = null;

  constructor(private readonly opts: TrayOptions) {}

  init(): void {
    const img = existsSync(this.opts.iconPath)
      ? nativeImage.createFromPath(this.opts.iconPath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();

    this.tray = new Tray(img);
    this.tray.setToolTip(`${APP_NAME} — Monitoramento e Otimização`);
    this.tray.on('click', () => this.opts.onShow());
    this.refreshMenu();
  }

  refreshMenu(): void {
    if (!this.tray) return;
    const menu = Menu.buildFromTemplate([
      { label: `Abrir ${APP_NAME}`, click: () => this.opts.onShow() },
      { type: 'separator' },
      { label: 'Visão geral', click: () => { this.opts.onShow(); this.opts.onNavigate('overview'); } },
      { label: 'Diagnóstico e Alertas', click: () => { this.opts.onShow(); this.opts.onNavigate('diagnostics'); } },
      { label: 'Otimizações (Simulação)', click: () => { this.opts.onShow(); this.opts.onNavigate('optimizations'); } },
      { label: 'Configurações', click: () => { this.opts.onShow(); this.opts.onNavigate('settings'); } },
      { type: 'separator' },
      {
        label: 'Alertas em segundo plano',
        type: 'checkbox',
        checked: this.opts.getBackgroundAlerts(),
        click: (item) => {
          this.opts.onToggleBackgroundAlerts(item.checked);
          this.refreshMenu();
        }
      },
      {
        label: 'Iniciar com o Windows',
        type: 'checkbox',
        checked: this.opts.getAutostart(),
        click: (item) => {
          this.opts.onToggleAutostart(item.checked);
          this.refreshMenu();
        }
      },
      { type: 'separator' },
      { label: `Sair do ${APP_NAME}`, click: () => this.opts.onQuit() }
    ]);
    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
