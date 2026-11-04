const SKILL_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeTemplateDelegatedSkillIds(value, label = 'skills bundle authority policy') {
  const ids = value ?? [];
  if (!Array.isArray(ids)
      || ids.some((id) => !SKILL_ID_PATTERN.test(String(id || '')))
      || new Set(ids).size !== ids.length) {
    throw new Error(`${label} templateDelegatedSkillIds must contain unique Skill ids`);
  }
  return [...ids].map(String).sort();
}
