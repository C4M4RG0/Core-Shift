import { Cpu, HardDrive, MemoryStick, Monitor } from 'lucide-react';
import { Tabs, type TabItem } from '@renderer/components/ui';
import type { HardwareTabId } from '@renderer/lib/navigation';
import { CpuPage, GpuPage, MemoryPage, StoragePage } from './HardwarePages';

const HARDWARE_TABS: readonly TabItem<HardwareTabId>[] = [
  { id: 'cpu', label: 'Processador', icon: <Cpu className="w-3.5 h-3.5" /> },
  { id: 'gpu', label: 'Placa de vídeo', icon: <Monitor className="w-3.5 h-3.5" /> },
  { id: 'memory', label: 'Memória RAM', icon: <MemoryStick className="w-3.5 h-3.5" /> },
  { id: 'storage', label: 'Armazenamento', icon: <HardDrive className="w-3.5 h-3.5" /> }
];

export interface HardwareHubPageProps {
  activeTab: HardwareTabId;
  onSelectTab: (tab: HardwareTabId) => void;
}

export function HardwareHubPage({ activeTab, onSelectTab }: HardwareHubPageProps) {
  return (
    <div className="flex flex-col gap-[var(--space-tabs-to-content)]">
      <Tabs
        ariaLabel="Seções de Hardware"
        items={HARDWARE_TABS}
        activeId={activeTab}
        onChange={onSelectTab}
      />

      {activeTab === 'cpu' && <CpuPage />}
      {activeTab === 'gpu' && <GpuPage />}
      {activeTab === 'memory' && <MemoryPage />}
      {activeTab === 'storage' && <StoragePage />}
    </div>
  );
}
