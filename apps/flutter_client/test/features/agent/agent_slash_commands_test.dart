import 'package:dontskb_client/features/agent/agent_quick_menu.dart';
import 'package:dontskb_client/features/agent/agent_slash_commands.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('parseAgentSlashCommand', () {
    test('parses bare /compact and instructions case-insensitively', () {
      final bare = parseAgentSlashCommand('  /compact  ');
      expect(bare, isNotNull);
      expect(bare!.kind, 'compact');
      expect(bare.instruction, isNull);
      expect(bare.instructionCodePoints, 0);
      expect(bare.isTooLong, isFalse);

      final withArg = parseAgentSlashCommand('/COMPACT  保留接口与架构决策\n重点保留表结构 ');
      expect(withArg, isNotNull);
      expect(withArg!.instruction, '保留接口与架构决策\n重点保留表结构');
      expect(withArg.instructionCodePoints, '保留接口与架构决策\n重点保留表结构'.runes.length);
      expect(withArg.isTooLong, isFalse);
    });

    test(
      'does not match skill prefixes like /compaction-skill or mid-text',
      () {
        expect(parseAgentSlashCommand('/compaction-skill'), isNull);
        expect(parseAgentSlashCommand('/compaction-skill 保留重点'), isNull);
        expect(parseAgentSlashCommand('/compact-lite'), isNull);
        expect(parseAgentSlashCommand('请先执行 /compact'), isNull);
        expect(parseAgentSlashCommand('   '), isNull);
        expect(parseAgentSlashCommand('/other'), isNull);
      },
    );

    test('counts Unicode code points via runes.length with 500 limit', () {
      // Surrogate-pair emoji counts as 1 code point (2 UTF-16 code units).
      final exact500Emoji = '😀' * 500;
      expect(exact500Emoji.length, 1000);
      expect(exact500Emoji.runes.length, 500);
      final ok = parseAgentSlashCommand('/compact $exact500Emoji');
      expect(ok, isNotNull);
      expect(ok!.instructionCodePoints, 500);
      expect(ok.isTooLong, isFalse);

      final over501Emoji = '😀' * 501;
      final tooLong = parseAgentSlashCommand('/compact $over501Emoji');
      expect(tooLong, isNotNull);
      expect(tooLong!.instructionCodePoints, 501);
      expect(tooLong.isTooLong, isTrue);
    });
  });

  group('slash command matching and token replacement', () {
    test('detects start-of-input triggers only', () {
      expect(isAgentSlashCommandAtStart('/com', 0), isTrue);
      expect(isAgentSlashCommandAtStart('   /com', 3), isTrue);
      expect(isAgentSlashCommandAtStart('帮我按 /com', 4), isFalse);
    });

    test('matches English name and Chinese aliases', () {
      expect(matchAgentSlashCommands('').map((c) => c.id), [
        'compact',
        'visual',
        'mindmap',
        'chart',
        'metrics',
        'timeline',
        'tabs',
        'mermaid',
        'widget',
      ]);
      expect(matchAgentSlashCommands('com').map((c) => c.id), [
        'compact',
        'tabs',
      ]);
      expect(matchAgentSlashCommands('comp').map((c) => c.id), [
        'compact',
        'tabs',
      ]);
      expect(matchAgentSlashCommands('compact').map((c) => c.id), ['compact']);
      expect(matchAgentSlashCommands('压缩').map((c) => c.id), ['compact']);
      expect(matchAgentSlashCommands('上下文').map((c) => c.id), ['compact']);
      expect(matchAgentSlashCommands('nonexistent'), isEmpty);
    });

    test(
      'replaces slash token with /compact and deduplicates adjacent space',
      () {
        const trigger = QuickTrigger(QuickMode.skill, 0, 4, 'com');
        final replaced = replaceAgentQuickToken(
          const TextEditingValue(
            text: '/com',
            selection: TextSelection.collapsed(offset: 4),
          ),
          trigger,
          '/compact ',
        );
        expect(replaced.text, '/compact ');
        expect(replaced.selection.baseOffset, 9);

        final withTail = replaceAgentQuickToken(
          const TextEditingValue(
            text: '/com 保留决策',
            selection: TextSelection.collapsed(offset: 4),
          ),
          trigger,
          '/compact ',
        );
        expect(withTail.text, '/compact 保留决策');
        expect(withTail.selection.baseOffset, 9);
      },
    );
  });
}
