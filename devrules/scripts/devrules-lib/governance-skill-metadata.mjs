function normalizeRelativePath(value) {
  return String(value || '').replaceAll('\\', '/').replace(/^\.\//, '');
}

export function isGlobalSkillEntrypoint(relativePath) {
  return /^templates\/global-skills\/[^/]+\/skill\.md$/i.test(normalizeRelativePath(relativePath));
}

export function isGlobalSkillGuidance(relativePath) {
  return /^templates\/global-skills\/[^/]+\/(?:skill\.md|references\/|workflows\/)/i.test(normalizeRelativePath(relativePath));
}

export function skillMetadataObject(frontmatterBody) {
  const lines = String(frontmatterBody || '').split('\n');
  const result = {};
  let nested = false;
  for (const line of lines) {
    const top = line.match(/^metadata:\s*(.*?)\s*$/);
    if (top) {
      nested = !top[1];
      if (top[1]) {
        try {
          const parsed = JSON.parse(top[1]);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(result, parsed);
        } catch {
          // The bounded governance adapter accepts JSON inline metadata only.
        }
      }
      continue;
    }
    if (!nested) continue;
    const item = line.match(/^\s+([A-Za-z0-9_-]+):\s*(.*?)\s*$/);
    if (item) result[item[1]] = item[2].replace(/^['"]|['"]$/g, '');
    else if (!/^\s/.test(line)) nested = false;
  }
  return result;
}
