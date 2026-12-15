import { RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { Button, EmptyState } from '@renderer/components/ui';

export function SnapshotPanelHeaderActions({
  loading,
  onImport,
  onRefresh
}: {
  loading: boolean;
  onImport: () => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        icon={<Upload className="w-3.5 h-3.5" />}
        onClick={onImport}
      >
        Importar backup (.json)
      </Button>
      <Button
        size="sm"
        variant="secondary"
        loading={loading}
        icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
        onClick={onRefresh}
      >
        Atualizar
      </Button>
    </div>
  );
}

export function SnapshotEmptyState({ filteredEmpty }: { filteredEmpty: boolean }) {
  if (filteredEmpty) {
    return (
      <EmptyState
        icon={<ShieldCheck className="w-5 h-5" />}
        title="Nenhum snapshot com itens ativos"
        description="Todas as otimizações dos snapshots salvos já foram revertidas. Desmarque o filtro para ver o histórico completo."
      />
    );
  }
  return (
    <EmptyState
      icon={<ShieldCheck className="w-5 h-5" />}
      title="Nenhum snapshot criado ainda"
      description="Snapshots são gerados automaticamente antes de qualquer aplicação na tela Otimizações."
    />
  );
}
