import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const skillUrl = new URL('../../skills/dontskb-documents/SKILL.md', import.meta.url);
const richBlocksPromptUrl = new URL(
  '../../../../backend/agent/src/main/resources/agent-skills/interactive-visual/SKILL.md',
  import.meta.url,
);

describe('portable documents Skill contract', () => {
  it('has valid frontmatter and documents the core read/create/edit/media workflow', async () => {
    const source = await readFile(skillUrl, 'utf8');
    const frontmatter = source.match(/^---\n([\s\S]+?)\n---\n/);
    expect(frontmatter, 'Skill must exist with YAML frontmatter').not.toBeNull();
    expect(frontmatter![1]!.length).toBeLessThanOrEqual(1024);
    expect(frontmatter![1]).toMatch(/^name: dontskb-documents$/m);
    expect(frontmatter![1]).toMatch(/^description: /m);

    for (const term of [
      'docs preview-markdown',
      'docs create',
      'dontskb search',
      '--scope documents',
      'docs read',
      '--view outline',
      'blocks get',
      'schema edits',
      'changes prepare',
      'changes preview',
      'changes commit',
      'assets upload',
      'media prepare',
      'htmlEmbed',
    ]) {
      expect(source, `missing workflow contract: ${term}`).toContain(term);
    }
  });

  it('stays aligned with every dontskb-* rich block language advertised to the built-in agent', async () => {
    const [skillSource, promptSource] = await Promise.all([
      readFile(skillUrl, 'utf8'),
      readFile(richBlocksPromptUrl, 'utf8'),
    ]);

    // Widgets run only in chat. Compare the persisted document languages with the source Skill.
    const promptLanguages = [...new Set(promptSource.match(/\bdontskb-[a-z-]+\b(?!:)/g) ?? [])]
      .filter(language => language !== 'dontskb-widget')
      .sort();
    expect(promptLanguages.length).toBeGreaterThan(0);

    for (const language of promptLanguages) {
      expect(skillSource, `dontskb-documents skill is missing rich block language: ${language}`).toContain(language);
    }

    for (const detail of [
      'layout: right|left|both',
      '禁止混入无前缀普通正文行',
      '[!NOTE]',
      'prefers-color-scheme: dark',
    ]) {
      expect(skillSource, `missing rich block detail: ${detail}`).toContain(detail);
    }
  });
});
