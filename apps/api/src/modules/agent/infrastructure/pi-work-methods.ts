import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentHarnessTool, Skill } from '@earendil-works/pi-agent-core';
import { Type } from '@earendil-works/pi-ai';

const methodNames = ['knowledge-answer', 'content-edit', 'research-synthesis'] as const;
export type WorkMethodName = (typeof methodNames)[number];

function skillPath(name: WorkMethodName) {
  const relative = join('modules', 'agent', 'resources', 'skills', name, 'SKILL.md');
  const candidates = [
    new URL(`../resources/skills/${name}/SKILL.md`, import.meta.url),
    join(process.cwd(), 'src', relative),
    join(process.cwd(), 'dist', relative),
  ];
  const found = candidates.find(candidate => existsSync(candidate));
  if (!found) throw new Error(`Missing Agent work method: ${name}`);
  return found;
}

function readSkill(name: WorkMethodName): Skill & { version: string } {
  const filePath = skillPath(name);
  const source = readFileSync(filePath, 'utf8');
  const frontmatter = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!frontmatter) throw new Error(`Invalid Agent work method: ${name}`);
  const field = (key: string) => frontmatter[1]!.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1]?.trim();
  const version = field('version');
  const description = field('description');
  if (field('name') !== name || !version || !description)
    throw new Error(`Invalid Agent work method metadata: ${name}`);
  return { name, version, description, content: frontmatter[2]!.trim(), filePath: String(filePath) };
}

const methods = new Map(methodNames.map(name => [name, readSkill(name)]));
export const workMethodSkills: Skill[] = [...methods.values()];

export function createWorkMethodTool(): AgentHarnessTool<undefined> {
  return {
    name: 'load_work_method',
    label: 'Load work method',
    description: 'Read one trusted, versioned DontsKb knowledge-work method when it applies to the current request.',
    parameters: Type.Object({ name: Type.Union(methodNames.map(name => Type.Literal(name))) }),
    replay: 'safe',
    executionMode: 'sequential',
    execute: async (_toolCallId, input) => {
      const name = (input as { name: WorkMethodName }).name;
      const method = methods.get(name);
      if (!method) throw new Error('Unknown work method');
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              name,
              version: method.version,
              description: method.description,
              content: method.content,
            }),
          },
        ],
        details: { name, version: method.version },
      };
    },
  };
}
