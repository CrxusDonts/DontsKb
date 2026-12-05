import 'package:flutter/widgets.dart';

import 'agent_quick_menu.dart';

/// Maximum Unicode code points allowed for `/compact [instruction]` matching
/// backend `ConversationCompactionService`.
const agentCompactInstructionMaxCodePoints = 500;

/// Parsed `/compact [instruction]` slash command.
@immutable
class ParsedAgentSlashCommand {
  const ParsedAgentSlashCommand({
    required this.kind,
    required this.instruction,
    required this.instructionCodePoints,
  });

  final String kind;
  final String? instruction;
  final int instructionCodePoints;

  bool get isTooLong =>
      instructionCodePoints > agentCompactInstructionMaxCodePoints;
}

/// Static descriptor for a built-in composer slash command.
@immutable
class AgentSlashCommandSpec {
  const AgentSlashCommandSpec({
    required this.id,
    required this.name,
    required this.title,
    required this.insertText,
    required this.description,
    this.argumentHint,
    this.aliases = const <String>[],
  });

  final String id;
  final String name;
  final String title;
  final String insertText;
  final String description;
  final String? argumentHint;
  final List<String> aliases;
}

const agentCompactSlashCommand = AgentSlashCommandSpec(
  id: 'compact',
  name: 'compact',
  title: '/compact',
  insertText: '/compact ',
  description: '压缩较早对话上下文，释放窗口空间',
  argumentHint: '可选：保留重点',
  aliases: <String>['compact', '压缩', '上下文'],
);

const agentSystemSlashCommands = <AgentSlashCommandSpec>[
  agentCompactSlashCommand,
];

final _compactCommandPattern = RegExp(
  r'^/compact(?:\s+([\s\S]*))?$',
  caseSensitive: false,
);

/// Parses a `/compact` slash command from [rawText].
///
/// Only matches `/compact` followed by end-of-string or whitespace so skill
/// names like `/compaction-skill` never falsely match. Code points are counted
/// on the trimmed instruction via `runes.length` to match Java
/// `String.codePointCount`.
ParsedAgentSlashCommand? parseAgentSlashCommand(String rawText) {
  final trimmed = rawText.trim();
  if (trimmed.isEmpty) return null;
  final match = _compactCommandPattern.firstMatch(trimmed);
  if (match == null) return null;
  final rawArg = match.group(1)?.trim() ?? '';
  return ParsedAgentSlashCommand(
    kind: 'compact',
    instruction: rawArg.isEmpty ? null : rawArg,
    instructionCodePoints: rawArg.runes.length,
  );
}

/// Returns `true` only when the `/` trigger sits at the start of the composer
/// input (ignoring leading whitespace).
bool isAgentSlashCommandAtStart(String text, int triggerStart) {
  if (triggerStart < 0 || triggerStart > text.length) return false;
  return text.substring(0, triggerStart).trim().isEmpty;
}

/// Matches built-in system slash commands against [query] (supporting English
/// name and Chinese aliases like `压缩` / `上下文`).
List<AgentSlashCommandSpec> matchAgentSlashCommands(String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return agentSystemSlashCommands;
  int score(AgentSlashCommandSpec spec) {
    final name = spec.name.toLowerCase();
    if (name.startsWith(q)) return 100;
    for (final alias in spec.aliases) {
      final lower = alias.toLowerCase();
      if (lower.startsWith(q)) return 95;
    }
    if (name.contains(q)) return 80;
    for (final alias in spec.aliases) {
      if (alias.toLowerCase().contains(q)) return 75;
    }
    var i = 0;
    for (final rune in name.runes) {
      if (i < q.length && String.fromCharCode(rune) == q[i]) i++;
    }
    return i == q.length ? 60 : 0;
  }

  final ranked =
      agentSystemSlashCommands
          .map((spec) => (spec: spec, score: score(spec)))
          .where((entry) => entry.score > 0)
          .toList()
        ..sort((a, b) => b.score.compareTo(a.score));
  return <AgentSlashCommandSpec>[for (final entry in ranked) entry.spec];
}

/// Replaces [trigger] inside [value] with [replacement] (e.g. `'/compact '`),
/// deduplicating an adjacent leading space and placing the caret right after
/// the inserted command.
TextEditingValue replaceAgentQuickToken(
  TextEditingValue value,
  QuickTrigger trigger,
  String replacement,
) {
  if (trigger.start < 0 ||
      trigger.end > value.text.length ||
      trigger.start > trigger.end) {
    return value;
  }
  final before = value.text.substring(0, trigger.start);
  var after = value.text.substring(trigger.end);
  if (replacement.endsWith(' ') && after.startsWith(' ')) {
    after = after.substring(1);
  }
  final nextText = '$before$replacement$after';
  final caret = before.length + replacement.length;
  return TextEditingValue(
    text: nextText,
    selection: TextSelection.collapsed(offset: caret),
  );
}
