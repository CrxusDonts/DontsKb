import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Type } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';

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

type WorkMethod = {
  name: WorkMethodName;
  version: string;
  description: string;
  content: string;
  filePath: string;
};

function readSkill(name: WorkMethodName): WorkMethod {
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
export const workMethodSkills: readonly WorkMethod[] = [...methods.values()];

export function availableWorkMethods(name?: WorkMethodName) {
  return name ? workMethodSkills.filter(method => method.name === name) : workMethodSkills;
}

export function createWorkMethodTool(allowedMethod?: WorkMethodName) {
  const available = availableWorkMethods(allowedMethod);
  return defineTool({
    name: 'load_work_method',
    description: 'Read one trusted, versioned DontsKb knowledge-work method when it applies to the current request.',
    parameters: Type.Object({
      name:
        available.length === 1
          ? Type.Literal(available[0]!.name)
          : Type.Union(available.map(method => Type.Literal(method.name))),
    }),
    replay: 'safe',
    execute: async input => {
      const name = input.name;
      const method = methods.get(name);
      if (!method || (allowedMethod && name !== allowedMethod))
        throw new Error('Work method is unavailable for this interaction');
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
  });
}
