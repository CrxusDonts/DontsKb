import { readFile } from 'node:fs/promises';
import { CliError } from './errors.js';

export async function readTextInput(value: string | undefined, flag: string): Promise<string> {
  if (value === undefined) throw new CliError('usage', `--${flag} is required.`);
  if (value === '-') return readStdin();
  try {
    return await readFile(value, 'utf8');
  } catch {
    throw new CliError('usage', `Cannot read ${value}.`);
  }
}

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => {
      value += chunk;
    });
    process.stdin.on('end', () => resolve(value));
    process.stdin.on('error', reject);
  });
}
