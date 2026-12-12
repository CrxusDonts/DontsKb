const prefix = '#/components/schemas/';

export function componentName(reference: string): string {
  if (!reference.startsWith(prefix)) throw new Error('Unsupported content schema reference.');
  return reference.slice(prefix.length);
}

/** The generator and the offline CLI must close over exactly the same local references. */
export function referencedComponents(schemas: ReadonlyMap<string, unknown>, roots: string[]) {
  const selected = new Map<string, unknown>();
  function visit(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    if ('$ref' in value && typeof value.$ref === 'string') include(componentName(value.$ref));
    for (const child of Object.values(value)) visit(child);
  }
  function include(name: string): void {
    if (selected.has(name)) return;
    const schema = schemas.get(name);
    if (!schema) throw new Error(`Missing public content schema ${name}. Generate the Java OpenAPI snapshot first.`);
    selected.set(name, schema);
    visit(schema);
  }
  roots.forEach(include);
  return { schemas: Object.fromEntries([...selected.keys()].sort().map(name => [name, selected.get(name)])) };
}
