function markdownCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function renderDeveloperServicesCatalogMarkdown(catalog) {
  const lines = [
    '# Developer Services Catalog',
    '',
    '> Generated from project-local inventories and global non-secret account records. Do not edit this report manually.',
    '',
    `Generated: ${catalog.generatedAt}`,
    '',
    `Accounts: ${catalog.summary.accounts}; projects: ${catalog.summary.projects}; bindings: ${catalog.summary.bindings}; selectable groups: ${catalog.summary.selectionGroups}; errors: ${catalog.summary.errors}; warnings: ${catalog.summary.warnings}.`,
    '',
    '## Project bindings',
    '',
    '| Project | Binding | Provider | Account | Environment | Role | Target | Selection | Status |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const project of catalog.projects) {
    for (const binding of project.serviceBindings || []) {
      const target = [binding.target?.kind, binding.target?.name].filter(Boolean).join(': ');
      const selection = binding.selection
        ? `${binding.selection.group} (${binding.selection.selector?.name}=${binding.selection.selector?.value})`
        : 'fixed';
      lines.push(`| ${[
        project.project?.id,
        binding.bindingId,
        binding.provider,
        binding.accountRef,
        binding.environment,
        binding.role,
        target,
        selection,
        binding.status,
      ].map(markdownCell).join(' | ')} |`);
    }
  }
  if (catalog.projects.every((project) => (project.serviceBindings || []).length === 0)) {
    lines.push('| — | — | — | — | — | — | — | — | — |');
  }

  lines.push('', '## Selectable service groups', '');
  for (const group of catalog.relationships.selectionGroups) {
    lines.push(`### ${group.projectId} / ${group.group}`, '');
    lines.push('| Binding | Provider | Account | Environment | Selector | Data relationship | Authority | Default |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const binding of group.bindings) {
      const selector = `${binding.selector?.name || ''}=${binding.selector?.value || ''}`;
      lines.push(`| ${[
        binding.bindingId,
        binding.provider,
        binding.accountRef,
        binding.environment,
        selector,
        binding.dataRelationship,
        binding.dataAuthority,
        binding.default ? 'yes' : 'no',
      ].map(markdownCell).join(' | ')} |`);
    }
    lines.push('');
  }
  if (catalog.relationships.selectionGroups.length === 0) lines.push('None.', '');

  lines.push('## Validation', '');
  for (const entry of [...catalog.validation.errors, ...catalog.validation.warnings]) {
    lines.push(`- **${entry.severity.toUpperCase()} ${entry.code}** — ${entry.file}${entry.field ? `:${entry.field}` : ''}: ${entry.message}`);
  }
  if (catalog.validation.errors.length + catalog.validation.warnings.length === 0) lines.push('- Valid; no issues found.');
  lines.push('');
  return `${lines.join('\n')}\n`;
}
