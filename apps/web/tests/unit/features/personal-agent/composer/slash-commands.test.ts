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
});
