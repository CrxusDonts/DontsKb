import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const featureOf = file => /^features\/([^/]+)\//.exec(file)?.[1];

export function findFeatureBoundaryViolations(imports, publicEntrypoints) {
  return imports.filter(entry => {
    const targetFeature = featureOf(entry.target);
    const published = publicEntrypoints[targetFeature];
    return published && featureOf(entry.from) !== targetFeature && !published.includes(entry.target);
  });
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
        ts.isStringLiteral(node.arguments[0])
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
        if (target && !relative(root, target).startsWith('..')) {
          imports.push({
            from: relative(root, file).replaceAll('\\', '/'),
            target: relative(root, target).replaceAll('\\', '/'),
          });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return imports;
}
