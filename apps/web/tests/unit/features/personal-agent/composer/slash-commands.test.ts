import { describe, expect, it } from 'vitest';
import {
  AGENT_SLASH_COMMANDS,
  countUnicodeCodePoints,
  MAX_COMPACT_INSTRUCTION_CODE_POINTS,
  parseAgentSlashCommand,
  scoreSlashCommandMatch,
} from '../../../../../src/features/personal-agent/composer/slash-commands';

describe('parseAgentSlashCommand', () => {
  it('parses /compact with or without focus instruction (case-insensitive & multiline)', () => {
    expect(parseAgentSlashCommand('/compact')).toEqual({
      kind: 'compact',
      instruction: null,
      instructionCodePoints: 0,
      tooLong: false,
    });
    expect(parseAgentSlashCommand('  /COMPACT   ')).toEqual({
      kind: 'compact',
      instruction: null,
      instructionCodePoints: 0,
      tooLong: false,
    });
    expect(parseAgentSlashCommand('/compact 保留接口与架构决策')).toEqual({
      kind: 'compact',
      instruction: '保留接口与架构决策',
      instructionCodePoints: 9,
      tooLong: false,
    });
    expect(parseAgentSlashCommand('/compact\n第一点\n第二点')).toEqual({
      kind: 'compact',
      instruction: '第一点\n第二点',
      instructionCodePoints: 7,
      tooLong: false,
    });
  });

  it('never false-matches skill names or mid-sentence text', () => {
    expect(parseAgentSlashCommand('/compaction-skill')).toBeNull();
    expect(parseAgentSlashCommand('/compact-helper 保留')).toBeNull();
    expect(parseAgentSlashCommand('帮我 /compact')).toBeNull();
    expect(parseAgentSlashCommand('普通消息')).toBeNull();
    expect(parseAgentSlashCommand('   ')).toBeNull();
  });

  it('counts Unicode code points accurately for surrogate-pair emojis against the 500-code-point limit', () => {
    const exact500Emojis = '🚀'.repeat(MAX_COMPACT_INSTRUCTION_CODE_POINTS);
    expect(exact500Emojis.length).toBe(1000); // UTF-16 code units
    expect(countUnicodeCodePoints(exact500Emojis)).toBe(500);
    expect(parseAgentSlashCommand(`/compact ${exact500Emojis}`)).toEqual({
      kind: 'compact',
      instruction: exact500Emojis,
      instructionCodePoints: 500,
      tooLong: false,
    });

    const over500Emojis = '🚀'.repeat(MAX_COMPACT_INSTRUCTION_CODE_POINTS + 1);
    expect(parseAgentSlashCommand(`/compact ${over500Emojis}`)).toEqual({
      kind: 'compact',
      instruction: over500Emojis,
      instructionCodePoints: 501,
      tooLong: true,
    });
  });

  it('matches /compact by English token and Chinese aliases', () => {
    const compact = AGENT_SLASH_COMMANDS[0]!;
    expect(scoreSlashCommandMatch(compact, '')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(compact, 'com')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(compact, 'compact')).toBeGreaterThan(scoreSlashCommandMatch(compact, 'com'));
    expect(scoreSlashCommandMatch(compact, '压缩')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(compact, '上下文')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(compact, 'diagram')).toBe(0);
  });

  it('parses all 8 visual slash commands in both Chinese and English forms with or without arguments', () => {
    const cases: ReadonlyArray<{
      id: string;
      zh: string;
      en: string;
      prefix: string;
      emptyPrompt: string;
    }> = [
      {
        id: 'visual',
        zh: '/图解',
        en: '/visual',
        prefix: '请优先使用合适的可视化组件（图表、脑图、指标卡、时间线或流程图）清晰呈现：',
        emptyPrompt: '请把上面的内容整理成最合适的可视化图解呈现',
      },
      {
        id: 'mindmap',
        zh: '/脑图',
        en: '/mindmap',
        prefix: '请使用思维导图（dontskb-mindmap）清晰梳理：',
        emptyPrompt: '请把上面的内容整理成思维导图（dontskb-mindmap），保留核心结构与要点',
      },
      {
        id: 'chart',
        zh: '/图表',
        en: '/chart',
        prefix: '请使用数据图表（dontskb-chart）清晰对比呈现：',
        emptyPrompt: '请把上面的关键数据整理成数据图表（dontskb-chart）呈现',
      },
      {
        id: 'metrics',
        zh: '/指标',
        en: '/metrics',
        prefix: '请使用核心指标卡（dontskb-metrics）提炼总览：',
        emptyPrompt: '请把上面的核心结论提炼成指标卡（dontskb-metrics）总览',
      },
      {
        id: 'timeline',
        zh: '/时间线',
        en: '/timeline',
        prefix: '请使用时间线（dontskb-timeline）按阶段拆解：',
        emptyPrompt: '请把上面的过程或计划整理成时间线（dontskb-timeline）呈现',
      },
      {
        id: 'tabs',
        zh: '/对比',
        en: '/tabs',
        prefix: '请使用多标签页（dontskb-tabs）分方案或分视角对照：',
        emptyPrompt: '请把上面的多方案或不同视角整理成多标签页（dontskb-tabs）对照',
      },
      {
        id: 'mermaid',
        zh: '/流程图',
        en: '/mermaid',
        prefix: '请使用 Mermaid 流程图/架构图清晰绘制：',
        emptyPrompt: '请把上面的链路或架构整理成 Mermaid 图呈现',
      },
      {
        id: 'widget',
        zh: '/交互',
        en: '/widget',
        prefix: '请先参考内置技能 interactive-visual，生成一个紧凑无外链的交互微件（dontskb-widget）来演示：',
        emptyPrompt: '请先参考内置技能 interactive-visual，把上面的概念做成一个紧凑可交互的内联微件（dontskb-widget）',
      },
    ];

    expect(AGENT_SLASH_COMMANDS).toHaveLength(9);

    for (const item of cases) {
      expect(parseAgentSlashCommand(item.zh)).toMatchObject({
        kind: 'visual_prompt',
        id: item.id,
        argument: null,
        expandedPrompt: item.emptyPrompt,
      });
      expect(parseAgentSlashCommand(`  ${item.zh}   `)).toMatchObject({
        kind: 'visual_prompt',
        id: item.id,
        argument: null,
        expandedPrompt: item.emptyPrompt,
      });
      expect(parseAgentSlashCommand(`${item.zh} 核心概念`)).toMatchObject({
        kind: 'visual_prompt',
        id: item.id,
        argument: '核心概念',
        expandedPrompt: `${item.prefix}核心概念`,
      });
      expect(parseAgentSlashCommand(`${item.en.toUpperCase()} 架构演进`)).toMatchObject({
        kind: 'visual_prompt',
        id: item.id,
        argument: '架构演进',
        expandedPrompt: `${item.prefix}架构演进`,
      });
      expect(parseAgentSlashCommand(`${item.en}\n第一项\n第二项`)).toMatchObject({
        kind: 'visual_prompt',
        id: item.id,
        argument: '第一项\n第二项',
        expandedPrompt: `${item.prefix}第一项\n第二项`,
      });
    }

    expect(parseAgentSlashCommand('/mindmap-skill 主题')).toBeNull();
    expect(parseAgentSlashCommand('请帮我 /脑图 架构')).toBeNull();
  });

  it('scores visual commands accurately by Chinese name, English token, and aliases', () => {
    const byId = new Map(AGENT_SLASH_COMMANDS.map(cmd => [cmd.id, cmd]));
    const mindmap = byId.get('mindmap')!;
    const widget = byId.get('widget')!;
    const visual = byId.get('visual')!;

    expect(scoreSlashCommandMatch(mindmap, '脑图')).toBe(120);
    expect(scoreSlashCommandMatch(mindmap, 'mindmap')).toBe(120);
    expect(scoreSlashCommandMatch(mindmap, '脑')).toBe(100);
    expect(scoreSlashCommandMatch(mindmap, 'naotu')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(mindmap, '思维导图')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(widget, '交互')).toBe(120);
    expect(scoreSlashCommandMatch(widget, 'html')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(visual, 'diagram')).toBeGreaterThan(0);
    expect(scoreSlashCommandMatch(mindmap, 'unrelated-xyz')).toBe(0);
  });
});
