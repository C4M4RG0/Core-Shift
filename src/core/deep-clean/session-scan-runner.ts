import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import os from 'node:os';
import {
  validateCleanupRootWithRealpath,
  type TempVolumeMeta
} from '@core/security/volume-safety';
import type { AppLogger } from '@core/storage/logger';
import type {
  DeepCleanCandidate,
  DeepCleanCategoryId,
  DeepCleanCategorySummary,
  DeepCleanEligibleIdsRequest,
  DeepCleanEligibleIdsResult,
  DeepCleanRule,
  DeepCleanScanPageRequest,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSelectionSummary,
  DeepCleanSelectionSummaryRequest,
  DeepCleanVolumeInfo
} from '@shared/types/deep-clean';
import { redactText } from '@core/diagnostics/support-bundle';
import { sortDeepCleanCandidates } from './candidate-sorter';
import { enumerateRuleRoot, type EnumeratorFsAdapter } from './enumerator';
import {
  expandAuthorizedPath,
  isForbiddenRootPath,
  toExtendedWindowsPath,
  type PathEnvMap
} from './path-expander';
import {
  extractDriveLetterFromPath,
  getSystemDriveLetter,
  type DeepCleanVolumeProvider
} from './volume-provider';
import { escapeRegex, type StoredSession } from './session-types';

const PROGRESS_THROTTLE_MS = 250;

export function buildSessionPage(
  stored: StoredSession | undefined,
  req: DeepCleanScanPageRequest
): DeepCleanScanPageResult {
  const offset = Math.max(0, req.offset ?? 0);
  const limit = Math.min(200, Math.max(1, req.limit ?? 50));
  if (!stored) {
    return { sessionId: req.sessionId, total: 0, offset, limit, items: [] };
  }

  const categorySet =
    req.categories && req.categories.length > 0
      ? new Set(req.categories)
      : req.category
        ? new Set([req.category])
        : null;
  const q = req.search?.trim().toLowerCase() ?? '';
  const filtered = stored.candidates.filter((c) => {
    if (categorySet && !categorySet.has(c.category)) return false;
    if (req.ruleId && c.ruleId !== req.ruleId && !c.matchedRuleIds.includes(req.ruleId)) return false;
    if (req.risk && c.risk !== req.risk) return false;
    if (q && !`${c.fileName} ${c.relativePath} ${c.ruleId} ${c.reason}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const sorted = sortDeepCleanCandidates(filtered, req.sortBy ?? 'size', req.sortDirection ?? 'desc');

  return {
    sessionId: req.sessionId,
    total: sorted.length,
    offset,
    limit,
    items: sorted.slice(offset, offset + limit).map((i) => ({ ...i }))
  };
}

export function computeEligibleSafeIds(
  stored: StoredSession | undefined,
  req: DeepCleanEligibleIdsRequest
): DeepCleanEligibleIdsResult {
  if (!stored) {
    return {
      sessionId: req.sessionId,
      candidateIds: [],
      totalCount: 0,
      totalEstimatedReclaimableBytes: 0
    };
  }

  const categorySet = req.categories && req.categories.length > 0 ? new Set(req.categories) : null;
  const candidateIds: string[] = [];
  let totalEstimatedReclaimableBytes = 0;

  for (const c of stored.candidates) {
    if (c.risk !== 'safe') continue;
    if (categorySet && !categorySet.has(c.category)) continue;
    const meta = stored.candidateMetaById.get(c.candidateId);
    if (!meta) continue;
    if (isForbiddenRootPath(meta.candidate.fullPath) || isForbiddenRootPath(meta.rootAbs)) continue;
    candidateIds.push(c.candidateId);
    totalEstimatedReclaimableBytes += c.estimatedReclaimableBytes;
  }

  return {
    sessionId: req.sessionId,
    candidateIds,
    totalCount: candidateIds.length,
    totalEstimatedReclaimableBytes
  };
}

export function computeSelectionSummary(
  stored: StoredSession | undefined,
  req: DeepCleanSelectionSummaryRequest
): DeepCleanSelectionSummary {
  const empty: DeepCleanSelectionSummary = {
    sessionId: req.sessionId,
    selectedCount: 0,
    selectedEstimatedReclaimableBytes: 0,
    selectedLogicalBytes: 0,
    visibleSelectedCount: 0,
    hiddenSelectedCount: 0,
    byRisk: { safe: 0, moderate: 0, advanced: 0 }
  };

  if (!stored || req.candidateIds.length === 0) return empty;

  const categorySet =
    req.visibleCategories && req.visibleCategories.length > 0 ? new Set(req.visibleCategories) : null;
  const q = req.visibleSearch?.trim().toLowerCase() ?? '';

  const seen = new Set<string>();
  for (const cid of req.candidateIds) {
    if (seen.has(cid)) continue;
    seen.add(cid);
    const meta = stored.candidateMetaById.get(cid);
    if (!meta) continue;
    const c = meta.candidate;
    if (c.risk === 'protected') continue;

    empty.selectedCount += 1;
    empty.selectedEstimatedReclaimableBytes += c.estimatedReclaimableBytes;
    empty.selectedLogicalBytes += c.logicalBytes;
    if (c.risk === 'safe') empty.byRisk.safe += 1;
    else if (c.risk === 'moderate') empty.byRisk.moderate += 1;
    else if (c.risk === 'advanced') empty.byRisk.advanced += 1;

    const matchesCategory = !categorySet || categorySet.has(c.category);
    const matchesRisk = !req.visibleRisk || c.risk === req.visibleRisk;
    const matchesSearch =
      !q || `${c.fileName} ${c.relativePath} ${c.ruleId} ${c.reason}`.toLowerCase().includes(q);

    if (matchesCategory && matchesRisk && matchesSearch) {
      empty.visibleSelectedCount += 1;
    }
  }

  empty.hiddenSelectedCount = Math.max(0, empty.selectedCount - empty.visibleSelectedCount);
  return empty;
}

export function formatSessionSanitizedExport(
  stored: StoredSession,
  env: PathEnvMap
): { json: string; candidateCount: number } {
  const userProfile = env.USERPROFILE || '';
  const userName = os.userInfo().username || '';
  const hostName = os.hostname() || '';

  const sanitizePath = (raw: string): string => {
    let out = raw;
    if (userProfile) {
      out = out.replace(new RegExp(`${escapeRegex(userProfile)}(?=[\\\\/"'\\s]|$)`, 'gi'), '%USERPROFILE%');
    }
    // Qualquer conta do computador, não só a atual
    out = out.replace(/([\\/]Users[\\/])(?!(?:Public|Default|All Users)(?:[\\/]|$))[^\\/\r\n"'<]+/gi, '$1<USER>');
    return redactText(
      out,
      { username: userName, computerName: hostName },
      { keepPaths: true, userLabel: '<USER>', deviceLabel: '<HOST>' }
    ).text;
  };

  const payload = {
    format: 'coreshift-deep-clean-preview-v1',
    exportedAt: new Date().toISOString(),
    sanitized: true,
    session: {
      ...stored.session,
      warnings: stored.session.warnings.map(sanitizePath)
    },
    candidates: stored.candidates.slice(0, 5000).map((c) => ({
      candidateId: c.candidateId,
      ruleId: c.ruleId,
      matchedRuleIds: c.matchedRuleIds,
      category: c.category,
      risk: c.risk,
      relativePath: sanitizePath(c.relativePath),
      sanitizedPath: sanitizePath(c.fullPath),
      logicalBytes: c.logicalBytes,
      estimatedReclaimableBytes: c.estimatedReclaimableBytes,
      isHardLinkDuplicate: c.isHardLinkDuplicate,
      recoveryMode: c.recoveryMode
    }))
  };

  return {
    json: JSON.stringify(payload, null, 2),
    candidateCount: stored.candidates.length
  };
}

async function checkDetectConditions(rule: DeepCleanRule, env: PathEnvMap): Promise<boolean> {
  if (rule.detectConditions.length === 0) return true;
  for (const cond of rule.detectConditions) {
    const expanded = expandAuthorizedPath(cond, env);
    if (!expanded) continue;
    try {
      await access(toExtendedWindowsPath(expanded));
      return true;
    } catch {
      // tenta próxima condição (OR)
    }
  }
  return false;
}

export async function runDeepCleanScanLoop(params: {
  stored: StoredSession;
  rules: readonly DeepCleanRule[];
  requestedVolumeIds?: readonly string[];
  envProvider: () => PathEnvMap;
  fsAdapter: EnumeratorFsAdapter;
  volumeProvider: DeepCleanVolumeProvider;
  emitProgress: (session: DeepCleanScanSession) => void;
  logger?: AppLogger;
}): Promise<void> {
  const { stored, rules, requestedVolumeIds, envProvider, fsAdapter, volumeProvider, emitProgress, logger } = params;
  const { session, candidates, abortController } = stored;
  const env = envProvider();
  const seenPaths = new Map<string, DeepCleanCandidate>();
  const seenInodes = new Set<string>();
  const catMap = new Map<DeepCleanCategoryId, DeepCleanCategorySummary>();
  let lastEmit = Date.now();
  let hadPartialAccess = false;
  let rulesOutsideSelectedVolumes = 0;

  const getCatSummary = (cat: DeepCleanCategoryId): DeepCleanCategorySummary => {
    let s = catMap.get(cat);
    if (!s) {
      s = {
        category: cat,
        candidateCount: 0,
        logicalBytes: 0,
        estimatedReclaimableBytes: 0,
        inaccessibleCount: 0,
        reparseSkippedCount: 0,
        ruleIds: []
      };
      catMap.set(cat, s);
    }
    return s;
  };

  try {
    let allowedVolumeByLetter: Map<string, DeepCleanVolumeInfo> | null = null;
    const allVolumeByLetter = new Map<string, DeepCleanVolumeInfo>();

    if (requestedVolumeIds && requestedVolumeIds.length > 0) {
      const liveVolumes = await volumeProvider();
      const liveById = new Map(liveVolumes.map((v) => [v.volumeId, v]));
      for (const v of liveVolumes) {
        allVolumeByLetter.set(v.letter.toUpperCase(), v);
      }

      allowedVolumeByLetter = new Map();
      const resolvedIds: string[] = [];
      const resolvedLetters: string[] = [];

      for (const reqId of new Set(requestedVolumeIds)) {
        const vol = liveById.get(reqId);
        if (!vol) {
          session.warnings.push(
            `Volume "${reqId}" desconectado ou indisponível no momento da varredura; ignorado.`
          );
          hadPartialAccess = true;
          continue;
        }
        if (!vol.accessible) {
          session.warnings.push(
            `Volume ${vol.letter} inacessível (${vol.statusNote ?? 'sem permissão'}); ignorado.`
          );
          hadPartialAccess = true;
          continue;
        }
        allowedVolumeByLetter.set(vol.letter.toUpperCase(), vol);
        resolvedIds.push(vol.volumeId);
        resolvedLetters.push(vol.letter.toUpperCase());
      }

      session.selectedVolumeIds = resolvedIds;
      session.selectedVolumeLetters = resolvedLetters;

      if (allowedVolumeByLetter.size === 0) {
        session.warnings.push('Nenhum dos volumes selecionados está acessível para varredura.');
      }
    }

    for (const rule of rules) {
      if (abortController.signal.aborted) break;
      if (rule.risk === 'protected') continue;

      session.currentCategory = rule.category;
      session.currentRuleId = rule.id;

      const detected = await checkDetectConditions(rule, env);
      if (!detected) continue;

      let ruleHadRootInSelectedVolume = false;
      let ruleHadRootOutsideSelectedVolume = false;

      for (const rootTemplate of rule.allowedRoots) {
        if (abortController.signal.aborted) break;
        const expandedRoot = expandAuthorizedPath(rootTemplate, env);
        if (!expandedRoot) {
          session.warnings.push(`Regra ${rule.id}: raiz "${rootTemplate}" não pôde ser resolvida ou foi bloqueada.`);
          hadPartialAccess = true;
          continue;
        }

        const rootLetter = extractDriveLetterFromPath(expandedRoot);
        if (allowedVolumeByLetter) {
          if (!rootLetter || !allowedVolumeByLetter.has(rootLetter)) {
            ruleHadRootOutsideSelectedVolume = true;
            continue;
          }
        }
        ruleHadRootInSelectedVolume = true;

        const catSummary = getCatSummary(rule.category);
        if (!catSummary.ruleIds.includes(rule.id)) {
          catSummary.ruleIds.push(rule.id);
        }

        const matchedVolume = rootLetter
          ? (allowedVolumeByLetter?.get(rootLetter) ?? allVolumeByLetter.get(rootLetter))
          : undefined;

        // Proteção unificada fail-closed contra discos externos/removíveis/não confirmados em raízes TEMP
        const isTempRoot = /%TEMP%|%TMP%/i.test(rootTemplate);
        if (isTempRoot) {
          if (allVolumeByLetter.size === 0) {
            try {
              const liveVolumes = await volumeProvider();
              for (const v of liveVolumes) {
                allVolumeByLetter.set(v.letter.toUpperCase(), v);
              }
            } catch {
              // fail-closed abaixo se não for possível resolver o volume
            }
          }
          const resolveDriveMeta = async (letter: string): Promise<TempVolumeMeta | null> => {
            const v = allowedVolumeByLetter?.get(letter) ?? allVolumeByLetter.get(letter);
            if (!v) return null;
            return {
              driveType: v.driveType === 'fixed' ? 3 : v.driveType === 'removable' ? 2 : 0,
              busType: v.busType ?? (v.isExternal ? 'USB' : null),
              osSystemDrive: v.isSystemVolume ? v.letter : getSystemDriveLetter()
            };
          };
          const rootCheck = await validateCleanupRootWithRealpath(
            expandedRoot,
            resolveDriveMeta,
            undefined,
            getSystemDriveLetter()
          );
          if (!rootCheck.allowed) {
            session.warnings.push(`Regra ${rule.id}: ${rootCheck.reason ?? 'pasta bloqueada por segurança.'}`);
            hadPartialAccess = true;
            continue;
          }
        }

        const res = await enumerateRuleRoot(
          expandedRoot,
          rule,
          abortController.signal,
          () => {
            const now = Date.now();
            if (now - lastEmit >= PROGRESS_THROTTLE_MS) {
              lastEmit = now;
              session.durationMs = now - session.startedAt;
              session.categories = Array.from(catMap.values());
              emitProgress(session);
            }
          },
          fsAdapter
        );

        session.scannedFiles += res.scannedFiles;
        session.inaccessibleCount += res.inaccessibleCount;
        session.reparseSkippedCount += res.reparseSkippedCount;
        catSummary.inaccessibleCount += res.inaccessibleCount;
        catSummary.reparseSkippedCount += res.reparseSkippedCount;

        if (res.rootInaccessible || res.inaccessibleCount > 0) {
          hadPartialAccess = true;
          if (res.rootInaccessible && rule.requiresAdmin) {
            session.warnings.push(
              `${rule.name}: acesso negado (execute como Administrador para varredura completa).`
            );
          }
        }

        for (const f of res.files) {
          const canonicalKey = f.fullPath.toLowerCase();
          const existing = seenPaths.get(canonicalKey);
          if (existing) {
            if (!existing.matchedRuleIds.includes(rule.id)) {
              existing.matchedRuleIds.push(rule.id);
            }
            session.overlapDedupedCount += 1;
            continue;
          }

          let isHardLinkDuplicate = false;
          if (f.nlink > 1n && f.ino > 0n) {
            const inodeKey = `${f.dev.toString()}:${f.ino.toString()}`;
            if (seenInodes.has(inodeKey)) {
              isHardLinkDuplicate = true;
              session.hardLinkDedupedCount += 1;
            } else {
              seenInodes.add(inodeKey);
            }
          }

          const estimatedReclaimableBytes = isHardLinkDuplicate ? 0 : f.logicalBytes;
          const candidate: DeepCleanCandidate = {
            candidateId: `cand-${randomUUID()}`,
            ruleId: rule.id,
            matchedRuleIds: [rule.id],
            category: rule.category,
            risk: rule.risk,
            relativePath: f.relativePath,
            fullPath: f.fullPath,
            fileName: f.fileName,
            logicalBytes: f.logicalBytes,
            estimatedReclaimableBytes,
            allocatedBytes: null,
            isHardLinkDuplicate,
            mtimeMs: f.mtimeMs,
            reason: rule.description,
            recoveryMode: rule.recoveryMode,
            volumeId: matchedVolume?.volumeId,
            volumeLetter: matchedVolume?.letter ?? rootLetter ?? undefined
          };

          seenPaths.set(canonicalKey, candidate);
          candidates.push(candidate);
          stored.candidateMetaById.set(candidate.candidateId, {
            candidate,
            rootAbs: expandedRoot,
            dev: f.dev,
            ino: f.ino
          });
          session.matchedCandidates += 1;
          session.totalLogicalBytes += f.logicalBytes;
          session.totalEstimatedReclaimableBytes += estimatedReclaimableBytes;

          catSummary.candidateCount += 1;
          catSummary.logicalBytes += f.logicalBytes;
          catSummary.estimatedReclaimableBytes += estimatedReclaimableBytes;
        }

        if (res.cancelled) break;
      }

      if (!ruleHadRootInSelectedVolume && ruleHadRootOutsideSelectedVolume) {
        rulesOutsideSelectedVolumes += 1;
      }
    }

    session.rulesOutsideSelectedVolumes = rulesOutsideSelectedVolumes;
    if (rulesOutsideSelectedVolumes > 0 && session.selectedVolumeLetters?.length) {
      session.warnings.push(
        `${rulesOutsideSelectedVolumes} regra(s) têm raízes vinculadas ao volume do sistema ou perfil em outro disco e não foram executadas nos volumes selecionados (${session.selectedVolumeLetters.join(', ')}).`
      );
    }

    session.currentCategory = null;
    session.currentRuleId = null;
    session.categories = Array.from(catMap.values());
    session.finishedAt = Date.now();
    session.durationMs = session.finishedAt - session.startedAt;
    session.status = abortController.signal.aborted
      ? 'cancelled'
      : hadPartialAccess
        ? 'partial'
        : 'completed';

    logger?.info(
      'deep-clean',
      `Varredura ${session.status} (${session.sessionId}): ${session.matchedCandidates} candidatos, ${session.totalEstimatedReclaimableBytes} bytes estimados em ${session.durationMs}ms`
    );
  } catch (err) {
    session.status = 'failed';
    session.finishedAt = Date.now();
    session.durationMs = session.finishedAt - session.startedAt;
    session.warnings.push(err instanceof Error ? err.message : String(err));
    logger?.error('deep-clean', `Erro na varredura ${session.sessionId}`, { error: String(err) });
  } finally {
    emitProgress(session);
  }
}
