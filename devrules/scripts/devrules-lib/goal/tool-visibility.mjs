export function createOwnedToolVisibilityAdapter({ getActiveTools, setActiveTools, getAvailableTools }) {
  if (typeof getActiveTools !== 'function' || typeof setActiveTools !== 'function') {
    throw new Error('tool visibility adapter requires getActiveTools and setActiveTools');
  }
  const hiddenByAdapter = new Set();

  const active = () => [...new Set(getActiveTools())];
  return {
    hiddenByAdapter: () => [...hiddenByAdapter].sort(),
    missingRequired(required) {
      const current = new Set(active());
      return [...new Set(required || [])].filter((name) => !current.has(name)).sort();
    },
    restoreRequired(required) {
      const current = active();
      const available = new Set(typeof getAvailableTools === 'function' ? getAvailableTools() : []);
      const restored = [...new Set(required || [])].filter((name) => !current.includes(name)
        && (hiddenByAdapter.has(name) || available.has(name)));
      if (restored.length) setActiveTools([...current, ...restored]);
      for (const name of restored) hiddenByAdapter.delete(name);
      return restored.sort();
    },
    hide(names) {
      const current = active();
      const requested = new Set(names || []);
      for (const name of current) if (requested.has(name)) hiddenByAdapter.add(name);
      setActiveTools(current.filter((name) => !requested.has(name)));
      return [...hiddenByAdapter].sort();
    },
    restore() {
      const current = active();
      const restored = [...hiddenByAdapter].filter((name) => !current.includes(name));
      setActiveTools([...current, ...restored]);
      hiddenByAdapter.clear();
      return restored.sort();
    },
  };
}
