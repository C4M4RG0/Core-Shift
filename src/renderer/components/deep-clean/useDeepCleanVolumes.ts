import { useMemo, useState } from 'react';
import type { DeepCleanScanSession, DeepCleanVolumeInfo } from '@shared/types/deep-clean';

export function useDeepCleanVolumes(
  session: DeepCleanScanSession | null,
  onVolumeSelectionChanged: () => void
) {
  const [volumes, setVolumes] = useState<DeepCleanVolumeInfo[]>([]);
  const [loadingVolumes, setLoadingVolumes] = useState(false);
  const [selectedVolumeIds, setSelectedVolumeIds] = useState<Set<string>>(new Set());

  const refreshVolumes = async (preserveSelection = false) => {
    setLoadingVolumes(true);
    try {
      const list = await window.coreshift.deepClean.listVolumes();
      setVolumes(list);
      setSelectedVolumeIds((prev) => {
        if (preserveSelection && prev.size > 0) {
          const available = new Set(list.filter((v) => v.accessible).map((v) => v.volumeId));
          const kept = Array.from(prev).filter((id) => available.has(id));
          if (kept.length > 0) return new Set(kept);
        }
        const defaults = list
          .filter((v) => v.accessible && v.driveType === 'fixed' && !v.isExternal)
          .map((v) => v.volumeId);
        if (defaults.length > 0) return new Set(defaults);
        const firstAccessible = list.find((v) => v.accessible);
        return firstAccessible ? new Set([firstAccessible.volumeId]) : new Set();
      });
    } catch {
      // ignora
    } finally {
      setLoadingVolumes(false);
    }
  };

  const volumesChangedSinceScan = useMemo(() => {
    if (!session || session.status === 'running') return false;
    const scanned = [...(session.selectedVolumeIds ?? [])].sort();
    const current = Array.from(selectedVolumeIds).sort();
    if (scanned.length === 0) return false;
    if (scanned.length !== current.length) return true;
    return scanned.some((id, idx) => id !== current[idx]);
  }, [session?.sessionId, session?.status, session?.selectedVolumeIds, selectedVolumeIds]);

  const toggleVolumeSelection = (volumeId: string) => {
    onVolumeSelectionChanged();
    setSelectedVolumeIds((prev) => {
      const next = new Set(prev);
      if (next.has(volumeId)) next.delete(volumeId);
      else next.add(volumeId);
      return next;
    });
  };

  return {
    volumes,
    loadingVolumes,
    selectedVolumeIds,
    volumesChangedSinceScan,
    refreshVolumes,
    toggleVolumeSelection
  };
}
