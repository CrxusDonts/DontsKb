import { CLI_VERSION, main } from './cli.js';
import { notifyOfUpdate } from './update.js';

const args = process.argv.slice(2);
process.exitCode = await main(args);
if (process.exitCode === 0) await notifyOfUpdate(CLI_VERSION, args).catch(() => {});
