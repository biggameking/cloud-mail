// Stable entrypoints; each operation retains one implementation owner.
export { DESIGN_ROOT_FILES, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-assets.mjs';
export { initializeRepo } from './repo-initialize.mjs';
export { scanRepo } from './repo-scan.mjs';
export { auditRepo, isSharedTemplateRoot } from './repo-content-audit.mjs';
