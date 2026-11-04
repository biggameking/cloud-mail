import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { resolveSafeRepoPath } from './support.mjs';
import {
  isTechnicalVisualPrototype, resolvedVisualText, validateVisualProduction,
  visualProductionDigest, visualProductionIssue,
} from './visual-production.mjs';

import { rasterDimensions, isVisualAsset, isProductionSource } from './visual-production-media.mjs';

const HASH = /^sha256:[a-f0-9]{64}$/;
const CHECKS = ['subject', 'material', 'composition', 'integration'];

// This validator establishes current artifact identity and declared review
// consistency. Perceptual judgment remains with the agent that sees the pixels.
export async function validateVisualProductionArtifacts(repo, contract, { evidence, completion = false } = {}) {
  if (!contract) return [];
  const errors = validateVisualProduction(contract, { required: true });
  if (errors.length) return errors;
  const plan = contract.visualProduction;
  const add = (code, message, id) => errors.push(visualProductionIssue(code, message, id));
  if (completion && plan.stage !== 'integration') {
    add('ui_visual_sample_not_delivery', 'Sample preparation is implementation progress, not integrated UI acceptance.');
  }
  if (plan.stage !== 'integration' && !completion) return errors;
  const prototype = plan.intent === 'technical-prototype' && isTechnicalVisualPrototype(contract);
  for (const region of plan.regions) {
    if (prototype || (region.role !== 'core-asset' && region.visualDemand !== 'complex')) continue;
    const binding = await readBound(repo, region.sample, errors, region.id, 'sample-review');
    if (!binding) continue;
    let sample;
    try { sample = JSON.parse(binding.toString('utf8')); }
    catch { add('ui_visual_sample_invalid', 'The sample review must be valid JSON.', region.id); continue; }
    if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
      add('ui_visual_sample_invalid', 'The sample review must be an object.', region.id);
      continue;
    }
    if (sample.schemaVersion !== 1 || sample.regionId !== region.id || sample.planDigest !== visualProductionDigest(contract)) {
      add('ui_visual_sample_binding_mismatch', 'Bind the sample review to this region and the current visual decision, scope, targets and constraints.', region.id);
    }
    if (sample.status !== 'pass' || sample.routeDecision !== 'retain'
      || sample.placeholderAbsent !== true || !Array.isArray(sample.remainingDefects) || sample.remainingDefects.length) {
      add('ui_visual_sample_rejected', 'A failed, unobserved, route-change or stand-in sample cannot authorize integration.', region.id);
    }
    for (const check of CHECKS) {
      const row = sample.checks?.[check];
      if (row?.status !== 'pass' || !resolvedVisualText(row.observation)) {
        add('ui_visual_sample_check_missing', `Inspect and explain the rendered ${check}; status words alone do not establish quality.`, region.id);
      }
    }
    if (sample.reviewMethod !== 'rendered-inspection' || !resolvedVisualText(sample.reviewer)
      || !resolvedVisualText(sample.routeReason)) {
      add('ui_visual_review_missing', 'Record who inspected the pixels and why this route remains suitable.', region.id);
    }
    if (sample.surfaceId !== region.surfaceId || !resolvedVisualText(sample.platform) || !resolvedVisualText(sample.viewportOrDevice)
      || !resolvedVisualText(sample.state)
      || !(contract.targets || []).some((target) => target.platform === sample.platform && target.viewportOrDevice === sample.viewportOrDevice
        && target.states?.includes(sample.state))) {
      add('ui_visual_sample_scope_mismatch', 'Render the asset inside the named surface at a declared target size and state.', region.id);
    }
    if (!['reference', 'brief'].includes(sample.authority?.kind)) {
      add('ui_visual_reference_missing', 'Bind the visual source image or the explicit original-design brief.', region.id);
    } else if (sample.authority.kind === 'reference') {
      if (sample.authority.artifact?.path !== plan.reference?.path
        || sample.authority.artifact?.sha256 !== plan.reference?.sha256 || !plan.reference) {
        add('ui_visual_reference_binding_mismatch', 'Review against the exact reference bound in the production plan.', region.id);
      }
      await readBound(repo, sample.authority.artifact, errors, region.id, 'reference');
    } else if (plan.reference || sample.authority.description !== plan.brief) {
      add('ui_visual_brief_binding_mismatch', 'An original sample must use the current visual brief.', region.id);
    }
    const asset = await readBound(repo, sample.asset, errors, region.id, 'asset');
    const production = sample.production;
    if (production?.route !== region.route || production?.tool !== region.tool
      || !resolvedVisualText(production?.operation)
      || production?.output?.path !== sample.asset?.path || production?.output?.sha256 !== sample.asset?.sha256) {
      add('ui_visual_production_chain_unbound', 'Bind route, tool, concrete production operation and output to the reviewed asset.', region.id);
    }
    if (asset && ['generated-image', 'offline-3d', 'existing-asset'].includes(region.route)
      && !isVisualAsset(asset, sample.asset)) {
      add('ui_visual_asset_type_mismatch', 'This route requires an inspectable image or vector asset, not arbitrary text.', region.id);
    }
    if (asset && region.route === 'realtime-3d'
      && !isProductionSource(asset, { ...sample.asset, kind: production?.output?.kind || 'model' })) {
      add('ui_visual_asset_type_mismatch', 'Realtime output must be the actual supported model or runtime-scene source, not arbitrary text.', region.id);
    }
    if (['offline-3d', 'realtime-3d'].includes(region.route)) {
      const sources = production?.sourceArtifacts;
      if (!Array.isArray(sources) || !sources.length) {
        add('ui_visual_3d_source_missing', 'Bind the actual 3D model or scene source used for this result.', region.id);
      } else {
        let sceneCount = 0;
        for (const source of sources) {
          const bytes = await readBound(repo, source, errors, region.id, 'production-source');
          if (!bytes) continue;
          if (source.kind === 'texture' && isVisualAsset(bytes, source)) continue;
          if (isProductionSource(bytes, source)) sceneCount += 1;
          else add('ui_visual_3d_source_invalid', 'Expected a supported model/scene (Blend, glTF, GLB, OBJ) or bound runtime scene code; a file label alone is insufficient.', region.id);
        }
        if (!sceneCount) add('ui_visual_3d_source_missing', 'Textures alone do not establish a 3D scene or model.', region.id);
      }
    }
    const render = await readBound(repo, sample.render, errors, region.id, 'render');
    const dimensions = render && rasterDimensions(render);
    if (render && !dimensions) add('ui_visual_render_not_image', 'Inspect an actual PNG, JPEG or WebP capture of the composition, not a log or SVG source.', region.id);
    const capture = sample.capture;
    const targetSize = typeof sample.viewportOrDevice === 'string' ? /^(\d+)x(\d+)$/.exec(sample.viewportOrDevice) : null;
    if (!capture || ![capture.viewportWidth, capture.viewportHeight, capture.pixelRatio].every((value) => Number.isFinite(value) && value > 0)
      || !dimensions || dimensions.width !== Math.round(capture.viewportWidth * capture.pixelRatio)
      || dimensions.height !== Math.round(capture.viewportHeight * capture.pixelRatio)
      || (targetSize && (capture.viewportWidth !== Number(targetSize[1]) || capture.viewportHeight !== Number(targetSize[2])))) {
      add('ui_visual_capture_size_mismatch', 'Bind actual viewport dimensions and pixel ratio to this target and raster capture; use viewport captures, not distorted full-page exports.', region.id);
    }
    if (completion) {
      const observed = (evidence?.observations || []).some((item) => item.dimension === 'visual'
        && item.result === 'pass' && item.surfaceIds?.includes(region.surfaceId)
        && item.platform === sample.platform && item.viewportOrDevice === sample.viewportOrDevice && item.state === sample.state
        && ((item.currentEvidence === sample.render?.path && item.currentSha256 === sample.render?.sha256)
          || (item.evidence === sample.render?.path && item.evidenceSha256 === sample.render?.sha256)));
      if (!observed) add('ui_visual_final_capture_unbound', 'The reviewed in-surface composition must be an exact current visual observation in runtime evidence.', region.id);
    }
  }
  return errors;
}

async function readBound(repo, artifact, errors, regionId, kind) {
  const fail = (code, message) => errors.push(visualProductionIssue(code, message, regionId));
  if (!artifact || !resolvedVisualText(artifact.path) || typeof artifact.sha256 !== 'string' || !HASH.test(artifact.sha256)) {
    fail('ui_visual_artifact_binding_missing', `Bind the ${kind} path and SHA-256.`);
    return null;
  }
  let target;
  try { target = await resolveSafeRepoPath(repo, artifact.path, `visual ${kind}`); }
  catch (error) { fail('ui_visual_artifact_unsafe', error.message); return null; }
  let bytes;
  try { bytes = await fs.readFile(target); }
  catch (error) {
    if (!['ENOENT', 'EISDIR', 'EACCES'].includes(error.code)) throw error;
    fail('ui_visual_artifact_unreadable', `Cannot read ${kind}: ${artifact.path} (${error.code}).`);
    return null;
  }
  const actual = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
  if (!bytes.length || actual !== artifact.sha256) {
    fail('ui_visual_artifact_stale', `The ${kind} bytes changed or are empty; review the current result.`);
    return null;
  }
  return bytes;
}
