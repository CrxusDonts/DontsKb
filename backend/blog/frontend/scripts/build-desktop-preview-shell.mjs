import { readFile, writeFile } from 'node:fs/promises';

const output = new URL('../../../../apps/flutter_client/assets/blog-preview/', import.meta.url);
const [css, template] = await Promise.all([
  readFile(new URL('preview.css', output), 'utf8'),
  readFile(new URL('../../src/main/resources/templates/blog/preview.html', import.meta.url), 'utf8'),
]);
const shell = template
  .replaceAll(/<script\b[\s\S]*?<\/script>/gi, '')
  .replaceAll(/<link\b[^>]*>/gi, '')
  .replaceAll(/\s+(?:xmlns:th|th:\w+)="[^"]*"/g, '')
  .replace('</head>', `<style>${css}</style></head>`);
if (!shell.includes('id="preview-root"') || !shell.includes('<head>') || /<script\b|\bth:/i.test(shell)) {
  throw new Error('Public blog preview template cannot be packaged for macOS.');
}
await writeFile(new URL('index.html', output), shell);
