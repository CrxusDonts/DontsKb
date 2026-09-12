#!/usr/bin/env node

import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import ts from 'typescript';

function parseArguments(argv) {
  const options = {
    project: 'apps/web/tsconfig.json',
  };
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag !== '--project') throw new Error(`Unknown argument: ${flag}`);
    const value = argv[++index];
    if (!value) throw new Error(`Missing value for ${flag}`);
    options[flag.slice(2)] = value;
  }
  return options;
}

function displayPath(path) {
  const output = relative(realpathSync(process.cwd()), realpathSync(path));
  return (output || '.').split(sep).join('/');
}

function loadProgram(projectPath) {
  const config = ts.readConfigFile(projectPath, ts.sys.readFile);
  if (config.error) throw new Error(ts.formatDiagnostic(config.error, formatHost));
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    resolve(projectPath, '..'),
    undefined,
    projectPath,
  );
  if (parsed.errors.length) throw new Error(ts.formatDiagnostics(parsed.errors, formatHost));
  return {
    program: ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options }),
    rootNames: parsed.fileNames,
  };
}

const formatHost = {
  getCanonicalFileName: path => path,
  getCurrentDirectory: () => process.cwd(),
  getNewLine: () => '\n',
};

function collectDeprecations(program, rootNames) {
  const rootFiles = new Set(rootNames.map(path => resolve(path)));
  const results = [];
  for (const sourceFile of program.getSourceFiles()) {
    const absolutePath = resolve(sourceFile.fileName);
    if (
      sourceFile.isDeclarationFile ||
      !rootFiles.has(absolutePath) ||
      absolutePath.includes(`${sep}node_modules${sep}`)
    )
      continue;
    for (const diagnostic of program.getSuggestionDiagnostics(sourceFile)) {
      if (diagnostic.reportsDeprecated !== true || diagnostic.start === undefined) continue;
      const position = sourceFile.getLineAndCharacterOfPosition(diagnostic.start);
      results.push({
        file: displayPath(absolutePath),
        line: position.line + 1,
        character: position.character + 1,
        code: diagnostic.code,
        text: ts.getTokenAtPosition(sourceFile, diagnostic.start).getText(sourceFile),
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
      });
    }
  }
  return results;
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
    const project = isAbsolute(options.project) ? options.project : resolve(process.cwd(), options.project);
    const { program, rootNames } = loadProgram(project);
    const diagnostics = collectDeprecations(program, rootNames);
    if (diagnostics.length) {
      console.log('TypeScript deprecations found:');
      for (const item of diagnostics)
        console.log(`${item.file}:${item.line}:${item.character} TS${item.code} ${item.text}: ${item.message}`);
      process.exitCode = 1;
      return;
    }
    console.log(`TypeScript deprecation check passed (${rootNames.length} source files).`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

await main();
