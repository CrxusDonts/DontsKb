import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const featureOf = file => /^features\/([^/]+)\//.exec(file)?.[1];

export function findFeatureBoundaryViolations(imports, publicEntrypoints) {
  return imports.filter(entry => {
    const targetFeature = featureOf(entry.target);
    if (!targetFeature || featureOf(entry.from) === targetFeature) return false;
    return !Object.hasOwn(publicEntrypoints, targetFeature) || !publicEntrypoints[targetFeature].includes(entry.target);
  });
}

// Type references and lazy loads still respect public entrypoints, but do not
// participate in synchronous module initialization.
function isStaticRuntimeImport(node) {
  if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return false;
  const clause = ts.isImportDeclaration(node) ? node.importClause : node;
  if (clause?.isTypeOnly) return false;
  const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
  if (node.importClause?.name || !bindings?.elements?.length) return true;
  return bindings.elements.some(element => !element.isTypeOnly);
}

export function findRuntimeImportCycle(imports) {
  const edges = Map.groupBy(
    imports.filter(entry => entry.runtime),
    entry => entry.from,
  );
  const active = new Set();
  const done = new Set();
  function visit(file) {
    if (done.has(file)) return;
    if (active.has(file)) {
      const path = [...active];
      return [...path.slice(path.indexOf(file)), file];
    }
    active.add(file);
    for (const { target } of edges.get(file) ?? []) {
      const cycle = visit(target);
      if (cycle) return cycle;
    }
    active.delete(file);
    done.add(file);
  }
  for (const file of edges.keys()) {
    const cycle = visit(file);
    if (cycle) return cycle;
  }
}

export async function readRelativeImports(sourceRoot) {
  const root = sourceRoot instanceof URL ? fileURLToPath(sourceRoot) : resolve(sourceRoot);
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (/\.tsx?$/.test(entry.name)) files.push(file);
    }
  }
  await walk(root);
  const imports = [];
  for (const file of files) {
    const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function visit(node) {
      let specifier;
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        specifier = node.moduleSpecifier.text;
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments[0] &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        specifier = node.arguments[0].text;
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        specifier = node.argument.literal.text;
      }
      if (specifier?.startsWith('.')) {
        const resolved = ts.resolveModuleName(
          specifier,
          file,
          { moduleResolution: ts.ModuleResolutionKind.Bundler },
          ts.sys,
        ).resolvedModule?.resolvedFileName;
        const asset = resolve(dirname(file), specifier);
        const target = resolved ?? (existsSync(asset) ? asset : undefined);
        if (!target) throw new Error(`${relative(root, file)}: cannot resolve ${specifier}`);
        imports.push({
          from: relative(root, file).replaceAll('\\', '/'),
          target: relative(root, target).replaceAll('\\', '/'),
          runtime: isStaticRuntimeImport(node),
        });
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return imports;
}
