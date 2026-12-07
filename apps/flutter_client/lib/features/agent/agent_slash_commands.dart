import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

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

/// Parsed visual slash command (e.g. `/脑图 ...` or `/mindmap ...`) with its
/// expanded natural Chinese prompt ready for the standard message pipeline.
@immutable
class ParsedAgentVisualSlashCommand {
  const ParsedAgentVisualSlashCommand({
    required this.command,
    required this.argument,
    required this.expandedPrompt,
  });

  final AgentSlashCommandSpec command;
  final String argument;
  final String expandedPrompt;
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
    this.category = 'system',
    this.modeLabel,
  });

  final String id;
  final String name;
  final String title;
  final String insertText;
  final String description;
  final String? argumentHint;
  final List<String> aliases;
  final String category;
  final String? modeLabel;

  bool get isVisual => category == 'visual';
}

const agentCompactSlashCommand = AgentSlashCommandSpec(
  id: 'compact',
  name: 'compact',
  title: '/compact',
  insertText: '/compact ',
  description: '压缩较早对话上下文，释放窗口空间',
  argumentHint: '可选：保留重点',
  aliases: <String>['compact', '压缩', '上下文'],
  category: 'system',
);

const agentVisualSlashCommands = <AgentSlashCommandSpec>[
  AgentSlashCommandSpec(
    id: 'visual',
    name: 'visual',
    title: '/图解',
    insertText: '/图解 ',
    description: '自动选用最合适的图表、脑图或卡片呈现',
    argumentHint: '可选：主题或要求',
    aliases: <String>['图解', 'tujie', 'visual', 'diagram', '画图'],
    category: 'visual',
    modeLabel: '图解模式',
  ),
  AgentSlashCommandSpec(
    id: 'mindmap',
    name: 'mindmap',
    title: '/脑图',
    insertText: '/脑图 ',
    description: '用思维导图梳理结构与层级',
    argumentHint: '可选：主题或要求',
    aliases: <String>['脑图', '思维导图', 'naotu', 'mindmap'],
    category: 'visual',
    modeLabel: '思维导图模式',
  ),
  AgentSlashCommandSpec(
    id: 'chart',
    name: 'chart',
    title: '/图表',
    insertText: '/图表 ',
    description: '用柱状、折线或饼图对比数值',
    argumentHint: '可选：主题或要求',
    aliases: <String>['图表', '数据图', 'tubiao', 'chart'],
    category: 'visual',
    modeLabel: '数据图表模式',
  ),
  AgentSlashCommandSpec(
    id: 'metrics',
    name: 'metrics',
    title: '/指标',
    insertText: '/指标 ',
    description: '用核心指标卡提炼关键结论',
    argumentHint: '可选：主题或要求',
    aliases: <String>['指标', '指标卡', 'zhibiao', 'metrics', 'kpi'],
    category: 'visual',
    modeLabel: '指标卡模式',
  ),
  AgentSlashCommandSpec(
    id: 'timeline',
    name: 'timeline',
    title: '/时间线',
    insertText: '/时间线 ',
    description: '按时间线或阶段演进拆解',
    argumentHint: '可选：主题或要求',
    aliases: <String>['时间线', '排期', 'shijianxian', 'timeline', 'roadmap'],
    category: 'visual',
    modeLabel: '时间线模式',
  ),
  AgentSlashCommandSpec(
    id: 'tabs',
    name: 'tabs',
    title: '/对比',
    insertText: '/对比 ',
    description: '用多标签页分方案或分视角对照',
    argumentHint: '可选：主题或要求',
    aliases: <String>['对比', '标签页', 'duibi', 'tabs', 'compare'],
    category: 'visual',
    modeLabel: '多视角对比模式',
  ),
  AgentSlashCommandSpec(
    id: 'mermaid',
    name: 'mermaid',
    title: '/流程图',
    insertText: '/流程图 ',
    description: '用 Mermaid 绘制架构、流程或时序图',
    argumentHint: '可选：主题或要求',
    aliases: <String>['流程图', '架构图', '时序图', 'liuchengtu', 'mermaid', 'flow'],
    category: 'visual',
    modeLabel: '流程图模式',
  ),
  AgentSlashCommandSpec(
    id: 'widget',
    name: 'widget',
    title: '/交互',
    insertText: '/交互 ',
    description: '生成可交互的内联 HTML 微件（滑块/模拟/演示）',
    argumentHint: '可选：主题或要求',
    aliases: <String>['交互', '微件', '互动', 'jiaohu', 'widget', 'ui', 'html'],
    category: 'visual',
    modeLabel: '交互微件模式',
  ),
];

const agentSystemSlashCommands = <AgentSlashCommandSpec>[
  agentCompactSlashCommand,
];

const agentAllSlashCommands = <AgentSlashCommandSpec>[
  ...agentSystemSlashCommands,
  ...agentVisualSlashCommands,
];

/// Returns the Lucide icon paired with a built-in slash command id.
IconData agentSlashCommandIcon(String id) => switch (id) {
  'compact' => LucideIcons.minimize2,
  'visual' => LucideIcons.sparkles,
  'mindmap' => LucideIcons.network,
  'chart' => LucideIcons.activity,
  'metrics' => LucideIcons.gauge,
  'timeline' => LucideIcons.clock,
  'tabs' => LucideIcons.layers,
  'mermaid' => LucideIcons.gitBranch,
  'widget' => LucideIcons.blocks,
  _ => LucideIcons.sparkles,
};

/// One-click「转为图解」preset option for completed assistant answers.
@immutable
class AgentAnswerVisualizeOption {
  const AgentAnswerVisualizeOption({
    required this.id,
    required this.label,
    required this.description,
    required this.icon,
    required this.prompt,
  });

  final String id;
  final String label;
  final String description;
  final IconData icon;
  final String prompt;
}

/// 5 one-click visual follow-up presets matching Web 1:1.
final List<AgentAnswerVisualizeOption> agentAnswerVisualizeOptions =
    <AgentAnswerVisualizeOption>[
      AgentAnswerVisualizeOption(
        id: 'mindmap',
        label: '思维导图',
        description: '梳理结构与层级脉络',
        icon: LucideIcons.network,
        prompt: expandAgentVisualSlashPrompt('mindmap', ''),
      ),
      AgentAnswerVisualizeOption(
        id: 'timeline',
        label: '时间线',
        description: '按阶段与演进顺序拆解',
        icon: LucideIcons.clock,
        prompt: expandAgentVisualSlashPrompt('timeline', ''),
      ),
      AgentAnswerVisualizeOption(
        id: 'metrics',
        label: '指标卡',
        description: '提炼核心指标与关键结论',
        icon: LucideIcons.gauge,
        prompt: expandAgentVisualSlashPrompt('metrics', ''),
      ),
      AgentAnswerVisualizeOption(
        id: 'mermaid',
        label: '流程图',
        description: '用 Mermaid 绘制流程或架构图',
        icon: LucideIcons.gitBranch,
        prompt: expandAgentVisualSlashPrompt('mermaid', ''),
      ),
      AgentAnswerVisualizeOption(
        id: 'widget',
        label: '交互微件',
        description: '生成可交互的内联 HTML 演示',
        icon: LucideIcons.blocks,
        prompt: expandAgentVisualSlashPrompt('widget', ''),
      ),
    ];

final _compactCommandPattern = RegExp(
  r'^/compact(?:\s+([\s\S]*))?$',
  caseSensitive: false,
);

final _leadingSlashCommandPattern = RegExp(r'^/([^\s]+)(?:\s+([\s\S]*))?$');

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

/// Expands a visual command [id] and trimmed [argument] into a crisp Chinese
/// user prompt for the standard Agent message pipeline.
String expandAgentVisualSlashPrompt(String id, String argument) {
  final topic = argument.trim();
  final hasTopic = topic.isNotEmpty;
  return switch (id) {
    'visual' =>
      hasTopic
          ? '请用最合适的可视化形式（思维导图、数据图表、指标卡、时间线、多标签页、Mermaid 流程图或内联交互微件）直观呈现以下内容：\n$topic'
          : '请把上一轮回答的核心内容整理为最合适的可视化呈现（优先选用思维导图、数据图表、指标卡、时间线、多标签页或流程图）。',
    'mindmap' =>
      hasTopic
          ? '请用思维导图（dontskb-mindmap）梳理并呈现以下主题的结构与层级：\n$topic'
          : '请把上一轮回答整理成一张结构清晰的思维导图（dontskb-mindmap）。',
    'chart' =>
      hasTopic
          ? '请用数据图表（dontskb-chart）清晰对比并呈现以下数据或主题：\n$topic'
          : '请把上一轮回答中的关键数据整理成直观的数据图表（dontskb-chart）。',
    'metrics' =>
      hasTopic
          ? '请用核心指标卡（dontskb-metrics）提炼并呈现以下内容的关键结论：\n$topic'
          : '请把上一轮回答的核心指标与结论提炼成指标卡（dontskb-metrics）。',
    'timeline' =>
      hasTopic
          ? '请用时间线（dontskb-timeline）按阶段或时间演进拆解以下内容：\n$topic'
          : '请把上一轮回答按阶段演进整理成时间线（dontskb-timeline）。',
    'tabs' =>
      hasTopic
          ? '请用多标签页（dontskb-tabs）分方案或分视角对照分析以下内容：\n$topic'
          : '请把上一轮回答的不同方案或视角整理成多标签页对照（dontskb-tabs）。',
    'mermaid' =>
      hasTopic
          ? '请用 Mermaid 图表（mermaid）绘制以下主题的架构、流程或时序关系：\n$topic'
          : '请把上一轮回答的流程、架构或交互关系整理成 Mermaid 流程图（mermaid）。',
    'widget' =>
      hasTopic
          ? '请生成一个自包含、可交互的内联 HTML 微件（dontskb-widget），直观演示以下主题：\n$topic'
          : '请把上一轮回答的核心概念做成一个可交互的内联 HTML 微件（dontskb-widget），方便我通过滑块或切换直观体验。',
    _ => topic,
  };
}

/// Parses a visual slash command (Chinese `/脑图 ...`, English `/mindmap ...`,
/// or exact alias like `/思维导图 ...` / `/kpi ...`) from [rawText].
ParsedAgentVisualSlashCommand? parseAgentVisualSlashCommand(String rawText) {
  final trimmed = rawText.trim();
  if (!trimmed.startsWith('/')) return null;
  final match = _leadingSlashCommandPattern.firstMatch(trimmed);
  if (match == null) return null;
  final token = match.group(1)!.toLowerCase();
  final arg = match.group(2)?.trim() ?? '';

  for (final spec in agentVisualSlashCommands) {
    final titleToken = spec.title.startsWith('/')
        ? spec.title.substring(1).toLowerCase()
        : spec.title.toLowerCase();
    final matched =
        titleToken == token ||
        spec.name.toLowerCase() == token ||
        spec.aliases.any((alias) => alias.toLowerCase() == token);
    if (matched) {
      return ParsedAgentVisualSlashCommand(
        command: spec,
        argument: arg,
        expandedPrompt: expandAgentVisualSlashPrompt(spec.id, arg),
      );
    }
  }
  return null;
}

/// Returns `true` only when the `/` trigger sits at the start of the composer
/// input (ignoring leading whitespace).
bool isAgentSlashCommandAtStart(String text, int triggerStart) {
  if (triggerStart < 0 || triggerStart > text.length) return false;
  return text.substring(0, triggerStart).trim().isEmpty;
}

/// Matches built-in system and visual slash commands against [query]
/// (searching Chinese title, English token, aliases, and description).
List<AgentSlashCommandSpec> matchAgentSlashCommands(String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return agentAllSlashCommands;
  int score(AgentSlashCommandSpec spec) {
    final name = spec.name.toLowerCase();
    final title = spec.title.startsWith('/')
        ? spec.title.substring(1).toLowerCase()
        : spec.title.toLowerCase();
    final desc = spec.description.toLowerCase();
    if (name == q || title == q) return 110;
    for (final alias in spec.aliases) {
      if (alias.toLowerCase() == q) return 105;
    }
    if (name.startsWith(q) || title.startsWith(q)) return 100;
    for (final alias in spec.aliases) {
      if (alias.toLowerCase().startsWith(q)) return 95;
    }
    if (name.contains(q) || title.contains(q)) return 80;
    for (final alias in spec.aliases) {
      if (alias.toLowerCase().contains(q)) return 75;
    }
    var i = 0;
    for (final rune in name.runes) {
      if (i < q.length && String.fromCharCode(rune) == q[i]) i++;
    }
    if (i == q.length) return 60;
    if (desc.contains(q)) return 40;
    return 0;
  }

  final ranked =
      agentAllSlashCommands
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
