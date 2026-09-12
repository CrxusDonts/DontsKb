import { homedir } from 'node:os';
import { join } from 'node:path';

export type Layout = {
  /** Base directory holding config.json; every profile's state lives under stateDir. */
  configDir: string;
  stateDir: string;
  config: string;
  profile: (name: string) => { dir: string; session: string; journal: string; commandLock: string };
};

export function isValidProfileName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name);
}

export function resolveLayout(configDir?: string): Layout {
  const base = configDir ?? join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config'), 'dontskb');
  const stateDir = configDir
    ? join(configDir, 'state')
    : join(process.env.XDG_STATE_HOME?.trim() || join(homedir(), '.local/state'), 'dontskb');
  return {
    configDir: base,
    stateDir,
    config: join(base, 'config.json'),
    profile(name) {
      if (!isValidProfileName(name)) throw new Error(`Invalid profile name: ${name}`);
      const dir = join(stateDir, 'profiles', name);
      return {
        dir,
        session: join(dir, 'session.json'),
        journal: join(dir, 'journal'),
        commandLock: join(dir, 'command.lock'),
      };
    },
  };
}
