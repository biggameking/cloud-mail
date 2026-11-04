import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function stageWebCapabilityExtension(root) {
  await fs.mkdir(path.join(root, 'web-acquisition', 'providers'), { recursive: true });
  const sdkRoot = path.join(root, 'node_modules', '@earendil-works', 'pi-coding-agent');
  await fs.mkdir(sdkRoot, { recursive: true });
  await fs.writeFile(path.join(sdkRoot, 'package.json'), `${JSON.stringify({ type: 'module', exports: './index.js' })}\n`, 'utf8');
  await fs.writeFile(path.join(sdkRoot, 'index.js'), 'export {};\n', 'utf8');
  await fs.copyFile(path.join(templateRoot, 'hooks', 'pi-web-capability-extension.ts'), path.join(root, 'pi-web-capability-extension.ts'));
  await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'safe-files.mjs'), path.join(root, 'safe-files.mjs'));
  for (const name of ['cache.mjs', 'check.mjs', 'content.mjs', 'contract.mjs', 'fetch.mjs', 'index.mjs', 'network-policy.mjs', 'retrieve.mjs', 'search.mjs']) {
    await fs.copyFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'web-acquisition', name), path.join(root, 'web-acquisition', name));
  }
  await fs.copyFile(
    path.join(templateRoot, 'scripts', 'devrules-lib', 'web-acquisition', 'providers', 'brave-search.mjs'),
    path.join(root, 'web-acquisition', 'providers', 'brave-search.mjs'),
  );
}

export function webCapabilityHarness() {
  const tools = new Map();
  return {
    tools,
    pi: {
      registerTool(tool) {
        if (tools.has(tool.name)) throw new Error(`duplicate tool registration: ${tool.name}`);
        tools.set(tool.name, tool);
      },
    },
    ctx: { cwd: templateRoot },
    signal: new AbortController().signal,
  };
}
