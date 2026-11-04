function findingLabel(value) {
  if (typeof value === 'string') return value;
  return value?.source || value?.path || value?.code || JSON.stringify(value);
}

export function renderPiPluginResult(result) {
  switch (result.command) {
    case 'pi-plugin search':
      return result.matches.length
        ? `Matches: ${result.matches.length}\n${result.matches.map((match) => `- ${match.source} — ${match.description || '(no description)'}`).join('\n')}`
        : 'No matches.';
    case 'pi-plugin list':
      return `Project: ${result.project.length} package(s)\n  ${result.project.join(', ') || '(none)'}\nGlobal: ${result.global.length} package(s)\n  ${result.global.join(', ') || '(none)'}\nAudit: ${result.status}`;
    case 'pi-plugin plan':
    case 'pi-plugin install':
    case 'pi-plugin remove':
    case 'pi-plugin update':
      return `${result.command} ${result.status}${result.settings?.delta ? ` — settings ${result.settings.delta.kind}` : ''}${result.blockers?.length ? ` — ${result.blockers.map((item) => item.message).join(' ')}` : ''}`;
    case 'pi-plugin audit':
      return `Audit: ${result.status}\nProject packages: ${result.project.join(', ') || '(none)'}\nMissing: ${result.missing.map(findingLabel).join(', ') || '(none)'}\nUnmanaged resources: ${result.extraneous.map(findingLabel).join(', ') || '(none)'}\nGlobal leakage: ${result.globalLeakage.map(findingLabel).join(', ') || '(none)'}`;
    default:
      return `${result.command}: ${result.status || 'ok'}`;
  }
}

export function piPluginHelpText() {
  return `devrules pi-plugin

Usage:
  devrules pi-plugin search --query <keywords> [--json]
  devrules pi-plugin list --repo <dir> [--json]
  devrules pi-plugin plan --repo <dir> --operation install --source <npm:|git:|path> --capability <id[@version]>... --reason <why> [--json]
  devrules pi-plugin plan --repo <dir> --operation remove --source <npm:|git:|path> [--json]
  devrules pi-plugin install --repo <dir> --source <npm:|git:|path> --capability <id[@version]>... --reason <why> [--apply] [--json]
  devrules pi-plugin remove --repo <dir> --source <npm:|git:|path> [--apply] [--json]
  devrules pi-plugin update --repo <dir> [--source <source>] [--json]
  devrules pi-plugin audit --repo <dir> [--json]

--source is canonical. --add and --remove remain deprecated input aliases only.
Install/remove are dry-run unless --apply is present. Update is fail-closed because
Pi's extension updater spans user and project settings; use a reviewed pinned-source
install plan for upgrades. A first install requires an explicit capability mapping
and dependency rationale; a managed reinstall reuses its reviewed mapping. Apply
must read back both Pi settings/package state and the generic adoption registry.
Everything the Agent decides remains project-local.
`;
}
