import { main } from './java-cli.js';

process.exitCode = await main(process.argv.slice(2));
