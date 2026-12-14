import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button, Panel } from '@renderer/components/ui';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey: string;
  onGoHome: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado ao renderizar este módulo.'
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // O estado já exibe uma interface de recuperação segura ao usuário.
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-12">
          <Panel>
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[var(--danger)] font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Falha ao exibir esta tela
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                O módulo atual encontrou um erro inesperado, mas o CoreShift continua funcionando normalmente.
              </p>
              <pre className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] overflow-x-auto mono-num">
                {this.state.message}
              </pre>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => this.setState({ hasError: false, message: '' })}
                >
                  Tentar novamente
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    this.setState({ hasError: false, message: '' });
                    this.props.onGoHome();
                  }}
                >
                  Voltar à Visão geral
                </Button>
              </div>
            </div>
          </Panel>
        </div>
      );
    }
    return this.props.children;
  }
}
