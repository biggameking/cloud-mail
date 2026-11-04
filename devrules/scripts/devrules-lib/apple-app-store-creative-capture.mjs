import { resolveRepoPath } from './apple-app-store-launch-repository.mjs';

export const EVIDENCE_STATUSES = ['planned', 'capture-needed', 'ready', 'candidate-bound'];

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function pageKey(page, index, pageIds) {
  return String(page.id || pageIds[index] || `page-${index + 1}`);
}

export async function findMissingCapturePageIds(plan, repo) {
  const pages = Array.isArray(object(plan.storyboard).pages) ? object(plan.storyboard).pages : [];
  const pageIds = pages.map((page) => String(object(page).id || ''));
  const missing = new Set();
  for (const [index, page] of pages.entries()) {
    const item = object(page);
    if (!['ready', 'candidate-bound'].includes(item.evidenceStatus)) continue;
    const captures = Array.isArray(item.captureEvidence) ? item.captureEvidence : [];
    for (const capture of captures) {
      const ref = object(capture).ref;
      if (!nonEmpty(ref)) {
        missing.add(pageKey(item, index, pageIds));
        break;
      }
      const resolved = await resolveRepoPath(repo, ref, {
        label: 'creative capture evidence',
        mustExist: true,
        file: true,
      }).catch(() => null);
      if (!resolved) {
        missing.add(pageKey(item, index, pageIds));
        break;
      }
    }
  }
  return missing;
}

export function captureGapEntries(plan, pageIds, { missingPageIds = new Set() } = {}) {
  const copy = object(plan.copy);
  if (!Object.keys(copy).length) return [];
  const campaign = object(plan.campaign);
  const pages = Array.isArray(object(plan.storyboard).pages) ? object(plan.storyboard).pages : [];
  return pages.flatMap((page, index) => {
    const item = object(page);
    const captures = Array.isArray(item.captureEvidence) ? item.captureEvidence : [];
    const evidenceStatus = EVIDENCE_STATUSES.includes(item.evidenceStatus) ? item.evidenceStatus : 'planned';
    const id = pageKey(item, index, pageIds);
    const missingCapture = missingPageIds.has(id);
    if (['ready', 'candidate-bound'].includes(evidenceStatus) && captures.length > 0 && !missingCapture) return [];
    return [{
      pageId: id,
      order: Number.isInteger(item.order) ? item.order : index + 1,
      evidenceStatus,
      locale: String(campaign.locale || copy.sourceLocale || ''),
      deviceClass: String(campaign.deviceClass || ''),
      proofSurface: String(item.proofSurface || ''),
      action: missingCapture
        ? 'recapture current real app UI and system UI; the declared capture reference is missing or invalid'
        : 'capture current real app UI and system UI in the declared locale and device class',
    }];
  });
}
