import { describe, expect, it } from 'vitest';
import {
  composeSkillMd,
  formatSkillBytes,
  formatSkillSourceLabel,
  parseSkillMd,
  validateSkillDescription,
  validateSkillFilePath,
  validateSkillImportUrlInput,
  validateSkillName,
} from '../../../../../src/features/personal-agent/skills/skill-frontmatter';

describe('skill-frontmatter', () => {
  it('parses and composes standard SKILL.md frontmatter while preserving extra keys', () => {
    const raw = `---
name: weekly-summary
description: "梳理本周笔记与进展：含重点结论"
author: team
---

# 周报规范

1. 按主题汇总
2. 给出下周计划
`;
    const parsed = parseSkillMd(raw);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.name).toBe('weekly-summary');
    expect(parsed.description).toBe('梳理本周笔记与进展：含重点结论');
    expect(parsed.extraFrontmatter).toBe('author: team');
    expect(parsed.body).toContain('# 周报规范');

    const rebuilt = composeSkillMd(parsed);
    const reparsed = parseSkillMd(rebuilt);
    expect(reparsed).toEqual(parsed);
  });

  it('parses multiline YAML block scalar description', () => {
    const raw = `---
name: chart_builder
description: >-
  生成中文数据分析图表
  并在发布前进行视觉自检
---

使用 matplotlib 绘制。`;
    const parsed = parseSkillMd(raw);
    expect(parsed.name).toBe('chart_builder');
    expect(parsed.description).toBe('生成中文数据分析图表 并在发布前进行视觉自检');
    expect(parsed.body).toBe('使用 matplotlib 绘制。');
  });

  it('handles raw markdown without frontmatter gracefully', () => {
    const parsed = parseSkillMd('# 纯正文\n\n内容');
    expect(parsed.hasFrontmatter).toBe(false);
    expect(parsed.name).toBe('');
    expect(parsed.description).toBe('');
    expect(parsed.body).toBe('# 纯正文\n\n内容');
  });

  it('validates skill name, description and attached file paths', () => {
    expect(validateSkillName('valid-skill_01')).toBeNull();
    expect(validateSkillName('')).not.toBeNull();
    expect(validateSkillName('InvalidUpper')).not.toBeNull();
    expect(validateSkillName('-leading-dash')).not.toBeNull();

    expect(validateSkillDescription('适用的场景说明')).toBeNull();
    expect(validateSkillDescription('a'.repeat(1000))).toBeNull();
    expect(validateSkillDescription('a'.repeat(2049))).not.toBeNull();
    expect(validateSkillDescription('   ')).not.toBeNull();

    expect(validateSkillFilePath('references/chart-style.md')).toBeNull();
    expect(validateSkillFilePath('scripts/render.py', ['references/chart-style.md'])).toBeNull();
    expect(validateSkillFilePath('assets/icon.svg')).toBeNull();
    expect(validateSkillFilePath('SKILL.md')).not.toBeNull();
    expect(validateSkillFilePath('../escape.md')).not.toBeNull();
    expect(validateSkillFilePath('/abs/path.md')).not.toBeNull();
    expect(validateSkillFilePath('.env')).not.toBeNull();
    expect(validateSkillFilePath('scripts/.hidden.py')).not.toBeNull();
    expect(validateSkillFilePath('a/b/c/d/e/f/g/too-deep.md')).not.toBeNull();
    expect(validateSkillFilePath('bin/tool.exe')).not.toBeNull();
    expect(validateSkillFilePath('references/Guide.md', ['references/guide.md'])).not.toBeNull();

    expect(validateSkillImportUrlInput('cathrynlavery/diagram-design')).toBeNull();
    expect(validateSkillImportUrlInput('https://github.com/cathrynlavery/diagram-design')).toBeNull();
    expect(validateSkillImportUrlInput('http://github.com/cathrynlavery/diagram-design')).not.toBeNull();
    expect(validateSkillImportUrlInput('not a url')).not.toBeNull();
  });

  it('formats sizes and source labels cleanly', () => {
    expect(formatSkillBytes(512)).toBe('512 B');
    expect(formatSkillBytes(2048)).toBe('2 KiB');
    expect(formatSkillBytes(5_857_477)).toBe('5.6 MiB');
    expect(formatSkillSourceLabel('builtin')).toBe('内置');
    expect(formatSkillSourceLabel('upload_zip')).toBe('ZIP 包');
    expect(formatSkillSourceLabel('url')).toBe('链接导入');
  });
});
