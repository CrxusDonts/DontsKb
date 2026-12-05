import 'dart:async';
import 'dart:math' as math;

// Shares Flutter Material primitives with the task timeline.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_details.dart';
import 'agent_ui_kit.dart';

const _genericDelegatedRoles = <String>{'子任务', 'subagent', 'default', 'task'};

final _whitespaceRe = RegExp(r'\s+');
final _mdImageRe = RegExp(r'!\[([^\]]*)\]\([^)]*\)');
final _mdLinkRe = RegExp(r'\[([^\]]+)\]\([^)]*\)');
final _mdUnclosedLinkRe = RegExp(
  r'\[([^\]]+)\]\((?:https?:|dontskb-material:)[^)]*$',
  caseSensitive: false,
);
final _parenIdAnnotationRe = RegExp(
  r'[（(]\s*(?:材料\s*ID|文档\s*ID|material[_\s]?id|document[_\s]?id|task[_\s]?id|id)\s*[:：][^）)]*(?:[）)]|$)',
  caseSensitive: false,
);
final _bareUuidRe = RegExp(
  r'\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b',
  caseSensitive: false,
);
final _leadingBlockPrefixRe = RegExp(r'^(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)');
final _inlineCodeRe = RegExp(r'`([^`]+)`');
final _boldAsteriskRe = RegExp(r'\*\*([^*]+)\*\*');
final _boldUnderscoreRe = RegExp(r'__([^_]+)__');
final _strikeRe = RegExp(r'~~([^~]+)~~');
final _italicAsteriskRe = RegExp(r'(?<!\*)\*([^*]+)\*(?!\*)');
final _strayUnderscoreBoldRe = RegExp(r'(?:^|\s)__+|__+(?:\s|$)');
final _trailingAsteriskRe = RegExp(r'\*+\s*$');
final _emptyParensRe = RegExp(r'(?:（\s*）|\(\s*\))');
final _trailingPunctRe = RegExp(r'[\s·：:，,]+$');
final _leadingPunctRe = RegExp(r'^[\s·]+');
final _leadingToolDirectiveRe = RegExp(
  r'^请(?:先)?(?:用|使用|调用)\s*[a-z][a-z0-9_]{2,}\s*',
  caseSensitive: false,
);
final _leadingGoalPunctRe = RegExp(r'^[，,：:·\s]+');
final _liveActivityToolRe = RegExp(
  r'^([a-z][a-z0-9_]+)(?:\s*([·:：—–-])\s*(.*))?$',
);

/// Sanitizes raw subagent snippets (markdown, inline code, links, internal IDs,
/// and truncated unclosed UUID fragments) into a clean single-line string.
///
/// Mirrors Web `sanitizeDelegatedSnippet` 1:1 in linear O(n) time.
String? agentDelegatedSanitizeSnippet(Object? raw) {
  if (raw is! String) return null;
  var text = raw.replaceAll(_whitespaceRe, ' ').trim();
  if (text.isEmpty) return null;

  // 2. Strip Markdown images first, then links (including truncated URL tails).
  text = text.replaceAllMapped(_mdImageRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_mdLinkRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_mdUnclosedLinkRe, (m) => m.group(1) ?? '');

  // 3. Strip parenthesized internal ID/UUID annotations (including truncated
  //    unclosed tails like `(材料 ID: `88131fac-5918-4...`) and bare full UUIDs.
  text = text.replaceAll(_parenIdAnnotationRe, '');
  text = text.replaceAll(_bareUuidRe, '');

  // 4. Strip leading block prefixes, paired inline markers, and stray unclosed
  //    delimiters left by backend truncation.
  while (true) {
    final next = text.replaceFirst(_leadingBlockPrefixRe, '').trimLeft();
    if (next == text) break;
    text = next;
  }
  text = text.replaceAllMapped(_inlineCodeRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_boldAsteriskRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_boldUnderscoreRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_strikeRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_italicAsteriskRe, (m) => m.group(1) ?? '');

  text = text
      .replaceAll('**', '')
      .replaceAll('~~', '')
      .replaceAll('`', '')
      .replaceAll(_strayUnderscoreBoldRe, ' ')
      .replaceAll(_trailingAsteriskRe, '');

  // 5. Final polish: collapse spaces, remove empty parens and trailing dangles.
  text = text
      .replaceAll(_emptyParensRe, '')
      .replaceAll(_whitespaceRe, ' ')
      .trim()
      .replaceAll(_leadingPunctRe, '')
      .replaceAll(_trailingPunctRe, '')
      .trim();
  return text.isEmpty ? null : text;
}

/// Resolves the human-facing display title for a delegated subagent.
///
/// Always prefers a concrete [role] over raw prompt [goal]; falls back to a
/// sanitized [goal] with leading tool directives stripped when [role] is empty
/// or generic. Mirrors Web `resolveDelegatedDisplayTitle` 1:1.
String agentDelegatedDisplayTitle(Map<String, dynamic> task) {
  final rawRole = task['role'] is String ? (task['role'] as String).trim() : '';
  if (rawRole.isNotEmpty &&
      !_genericDelegatedRoles.contains(rawRole.toLowerCase())) {
    final cleanedRole = agentDelegatedSanitizeSnippet(rawRole) ?? rawRole;
    if (cleanedRole.isNotEmpty &&
        !_genericDelegatedRoles.contains(cleanedRole.toLowerCase())) {
      return cleanedRole;
    }
  }
  final cleanedGoal = agentDelegatedSanitizeSnippet(task['goal']);
  if (cleanedGoal != null) {
    final stripped = cleanedGoal
        .replaceFirst(_leadingToolDirectiveRe, '')
        .replaceFirst(_leadingGoalPunctRe, '')
        .trim();
    if (stripped.isNotEmpty) return stripped;
  }
  return '子任务';
}

/// Formats a running subagent's live activity into clean human-readable copy,
/// translating known tool identifiers via [agentExecutionToolLabel].
///
/// Mirrors Web `formatDelegatedLiveActivity` 1:1.
String agentDelegatedLiveActivity(Map<String, dynamic> task) {
  final raw = _nonEmpty(task['currentActivity']);
  if (raw != null) {
    final normalized = raw.replaceAll(_whitespaceRe, ' ').trim();
    var candidate = normalized;
    final match = _liveActivityToolRe.firstMatch(normalized);
    if (match != null) {
      final toolId = match.group(1)!;
      final mapped = agentExecutionToolLabel(toolId);
      if (mapped != toolId) {
        final rest = match.group(3)?.trim() ?? '';
        candidate = rest.isNotEmpty ? '$mapped · $rest' : mapped;
      }
    }
    final sanitized = agentDelegatedSanitizeSnippet(candidate);
    if (sanitized != null) return sanitized;
  }
  final toolCalls = task['toolCallCount'];
  if (toolCalls is int && toolCalls > 0) {
    return '已调用 $toolCalls 次工具…';
  }
  return '正在执行…';
}

/// Computes the real parallel wall-clock span of a delegated task batch.
///
/// Uses `max(end) - min(start)` across tasks with valid `startedAt` timestamps,
/// falling back to `max(durationMs)` when timestamps are absent. Never sums
/// parallel durations. Mirrors Web `computeDelegatedBatchDurationMs` 1:1.
int? agentDelegatedBatchDurationMs(
  List<Map<String, dynamic>> tasks, {
  int? nowMs,
}) {
  if (tasks.isEmpty) return null;
  final effectiveNow = nowMs ?? DateTime.now().millisecondsSinceEpoch;
  int? minStart;
  int? maxEnd;

  for (final task in tasks) {
    final startedRaw = task['startedAt'];
    final startDt = startedRaw is String ? DateTime.tryParse(startedRaw) : null;
    if (startDt == null) continue;
    final start = startDt.millisecondsSinceEpoch;
    if (minStart == null || start < minStart) minStart = start;

    final finishedRaw = task['finishedAt'];
    final finishDt = finishedRaw is String
        ? DateTime.tryParse(finishedRaw)
        : null;
    int? end;
    if (finishDt != null) {
      end = finishDt.millisecondsSinceEpoch;
    } else if (task['status'] == 'running') {
      end = effectiveNow;
    } else if (task['durationMs'] case final num dur when dur >= 0) {
      end = start + dur.round();
    }
    if (end != null && (maxEnd == null || end > maxEnd)) {
      maxEnd = end;
    }
  }
  if (minStart != null && maxEnd != null && maxEnd > minStart) {
    return maxEnd - minStart;
  }

  int? maxDuration;
  for (final task in tasks) {
    final raw = task['durationMs'];
    if (raw is num && raw >= 0) {
      final ms = raw.round();
      if (maxDuration == null || ms > maxDuration) maxDuration = ms;
    }
  }
  return maxDuration;
}

/// Resolves a concise, human-readable failure reason for a failed subagent row.
///
/// Mirrors Web `resolveDelegatedFailureReason` 1:1.
String agentDelegatedFailureReason(Map<String, dynamic> task) {
  final rawShort = agentDelegatedShortErrorLabel(task['errorCode']);
  final shortLabel = rawShort ?? '执行失败';
  final prefix = shortLabel == '超时' ? '执行超时' : shortLabel;
  final cleanedMsg = agentDelegatedSanitizeSnippet(task['errorMessage']);
  if (cleanedMsg != null) {
    final startsWithDup =
        cleanedMsg.startsWith(shortLabel) ||
        cleanedMsg.startsWith(prefix) ||
        (rawShort == null && cleanedMsg.startsWith('失败'));
    if (!startsWithDup) {
      return '$prefix · $cleanedMsg';
    }
    return cleanedMsg;
  }
  return agentDelegatedFailureHeadline(task);
}

/// Resolves a concise, human-readable cancellation reason for a cancelled row.
///
/// Mirrors Web `resolveDelegatedCancelReason` 1:1.
String agentDelegatedCancelReason(Map<String, dynamic> task) {
  final cleanedMsg = agentDelegatedSanitizeSnippet(task['errorMessage']);
  if (cleanedMsg != null) return cleanedMsg;
  return task['errorCode'] == 'parent_cancelled' ? '父任务已停止，此子任务随之结束' : '已手动停止';
}

/// Shared display helpers for delegated subagent summaries and details.
String agentDelegatedRoleLabel(Map<String, dynamic> task) {
  final raw = task['role'];
  final trimmed = raw is String ? raw.trim() : '';
  return trimmed.isEmpty ? '子任务' : trimmed;
}

String? agentDelegatedFormatDuration(Object? rawMs) {
  if (rawMs is! num || rawMs < 0) return null;
  final ms = rawMs.round();
  if (ms < 1000) return '${ms}ms';
  final seconds = (ms / 1000).round();
  if (seconds < 600) return '${seconds}s';
  final minutes = seconds ~/ 60;
  final rem = seconds % 60;
  return rem == 0 ? '${minutes}m' : '${minutes}m ${rem}s';
}

String agentDelegatedFormatCount(int value) {
  final raw = '$value';
  if (raw.length <= 3) return raw;
  final buffer = StringBuffer();
  for (var i = 0; i < raw.length; i++) {
    if (i > 0 && (raw.length - i) % 3 == 0) buffer.write(',');
    buffer.write(raw[i]);
  }
  return buffer.toString();
}

String? agentDelegatedShortErrorLabel(Object? errorCode, {Object? durationMs}) {
  final dur = agentDelegatedFormatDuration(durationMs);
  return switch (errorCode) {
    'timeout' => dur == null ? '超时' : '超时 $dur',
    'max_iterations' => '轮次上限',
    'budget_exhausted' => '预算用尽',
    'model_gate_timeout' => '排队超时',
    'model_error' => '模型异常',
    'empty_result' => '未产出结果',
    'cancelled_by_user' => '已手动停止',
    'parent_cancelled' => '随父任务停止',
    'internal_error' => '执行异常',
    _ => null,
  };
}

String agentDelegatedFailureHeadline(Map<String, dynamic> task) {
  final dur = agentDelegatedFormatDuration(task['durationMs']);
  final maxIter = task['maxIterations'];
  return switch (task['errorCode']) {
    'timeout' => dur == null ? '执行超时' : '执行超时（达到 $dur 上限）',
    'max_iterations' => maxIter is int ? '已达到 $maxIter 轮迭代上限' : '已达到迭代轮次上限',
    'budget_exhausted' => '执行预算已用尽',
    'model_gate_timeout' => '等待模型调度超时',
    'model_error' => '模型调用出现异常',
    'empty_result' => '子任务未返回有效结果',
    'cancelled_by_user' => '已手动停止此子任务',
    'parent_cancelled' => '父任务已停止，此子任务随之结束',
    'internal_error' => '执行过程遇到内部异常',
    _ => task['status'] == 'cancelled' ? '此子任务已取消' : '子任务未能完成',
  };
}

({
  String label,
  KbStatusTone tone,
  bool showDot,
  bool breathing,
  IconData? icon,
})
agentDelegatedStatusMeta(Map<String, dynamic> task) {
  final status = task['status'];
  return switch (status) {
    'running' => (
      label: '运行中',
      tone: KbStatusTone.primary,
      showDot: true,
      breathing: true,
      icon: null,
    ),
    'succeeded' => (
      label: '已完成',
      tone: KbStatusTone.success,
      showDot: false,
      breathing: false,
      icon: LucideIcons.check,
    ),
    'failed' => (
      label:
          agentDelegatedShortErrorLabel(
            task['errorCode'],
            durationMs: task['durationMs'],
          ) ??
          '失败',
      tone: KbStatusTone.danger,
      showDot: false,
      breathing: false,
      icon: task['errorCode'] == 'timeout'
          ? LucideIcons.clock
          : LucideIcons.circleAlert,
    ),
    'cancelled' => (
      label: '已取消',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
      icon: LucideIcons.ban,
    ),
    _ => (
      label: '状态未知',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
      icon: null,
    ),
  };
}

String? agentDelegatedIterationsLabel(Map<String, dynamic> task) {
  final iter = task['iterationCount'];
  final maxIter = task['maxIterations'];
  if (iter is int && maxIter is int && maxIter > 0) {
    return '$iter/$maxIter 轮';
  }
  if (iter is int && iter > 0) {
    return '$iter 轮';
  }
  return null;
}

String agentDelegatedCardMetrics(
  Map<String, dynamic> task, {
  int? liveElapsedMs,
  bool includeIterations = true,
}) {
  final status = task['status'];
  final rawMs = task['durationMs'];
  final effectiveMs = status == 'running' && liveElapsedMs != null
      ? (rawMs is num ? math.max(rawMs.round(), liveElapsedMs) : liveElapsedMs)
      : rawMs;
  final duration = agentDelegatedFormatDuration(effectiveMs);
  if (!includeIterations) {
    return duration ?? '';
  }

  final iter = task['iterationCount'];
  final maxIter = task['maxIterations'];
  String? iterations;
  if (status == 'running' ||
      (status == 'failed' && task['errorCode'] == 'max_iterations')) {
    if (iter is int && maxIter is int && maxIter > 0) {
      iterations = '$iter/$maxIter 轮';
    } else if (iter is int && iter > 0) {
      iterations = '$iter 轮';
    }
  } else if (iter is int && iter > 0) {
    iterations = '$iter 轮';
  }
  return [?iterations, ?duration].join(' · ');
}

String agentDelegatedRedelegatePrompt(Map<String, dynamic> task) {
  final role = agentDelegatedRoleLabel(task);
  final goal = '${task['goal'] ?? ''}'.trim();
  return '请重新委派「$role」子任务，目标：$goal。如已有冻结材料可直接复用。';
}

String agentDelegatedAdjustPrompt(Map<String, dynamic> task) {
  final role = agentDelegatedRoleLabel(task);
  final goal = '${task['goal'] ?? ''}'.trim();
  return '请调整「$role」子任务的要求后重新委派（原目标：$goal）：';
}

String agentDelegatedFollowUpPrompt(Map<String, dynamic> task) {
  final role = agentDelegatedRoleLabel(task);
  final goal = '${task['goal'] ?? ''}'.trim();
  return '基于「$role」子任务的结果（$goal），继续分析：';
}

/// A parent task's server-projected child jobs, rendered as a progressive
/// Native quiet timeline summary (when all succeeded) or one unified grouped
/// Native panel (when running, failed, cancelled, selected, or expanded).
class AgentDelegatedTasks extends StatefulWidget {
  const AgentDelegatedTasks({
    super.key,
    this.taskId,
    required this.tasks,
    this.selectedTaskId,
    this.cancellingIds = const <String>{},
    this.cancelErrorIds = const <String>{},
    this.collapsible = true,
    this.onSelect,
    this.onCancel,
    this.onRetry,
  });

  final String? taskId;
  final List<Map<String, dynamic>> tasks;
  final String? selectedTaskId;
  final Set<String> cancellingIds;
  final Set<String> cancelErrorIds;
  final bool collapsible;
  final ValueChanged<String>? onSelect;
  final ValueChanged<String>? onCancel;
  final ValueChanged<Map<String, dynamic>>? onRetry;

  @override
  State<AgentDelegatedTasks> createState() => _AgentDelegatedTasksState();
}

class _AgentDelegatedTasksState extends State<AgentDelegatedTasks> {
  bool? _manualOpen;
  bool _headerHovered = false;

  static bool _allSucceededFor(List<Map<String, dynamic>> tasks) =>
      tasks.isNotEmpty && tasks.every((t) => t['status'] == 'succeeded');

  static bool _hasActiveSelectionFor(
    List<Map<String, dynamic>> tasks,
    String? selectedTaskId,
  ) => selectedTaskId != null && tasks.any((t) => t['id'] == selectedTaskId);

  bool get _allSucceeded => _allSucceededFor(widget.tasks);
  bool get _hasActiveSelection =>
      _hasActiveSelectionFor(widget.tasks, widget.selectedTaskId);
  bool get _autoOpen => !_allSucceeded || _hasActiveSelection;
  bool get _expanded => !widget.collapsible ? true : (_manualOpen ?? _autoOpen);

  @override
  void didUpdateWidget(covariant AgentDelegatedTasks oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.taskId != widget.taskId) {
      _manualOpen = null;
      return;
    }
    final oldHasSelection = _hasActiveSelectionFor(
      oldWidget.tasks,
      oldWidget.selectedTaskId,
    );
    if (!oldHasSelection && _hasActiveSelection) {
      _manualOpen = null;
    }
    final oldAllSucceeded = _allSucceededFor(oldWidget.tasks);
    if (oldAllSucceeded && !_allSucceeded) {
      _manualOpen = null;
    }
  }

  void _toggleExpanded() {
    if (!widget.collapsible) return;
    setState(() {
      _manualOpen = !_expanded;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (widget.tasks.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final tasks = widget.tasks;
    final allSucceeded = _allSucceeded;
    final expanded = _expanded;

    var running = 0;
    var succeeded = 0;
    var failed = 0;
    var timeouts = 0;
    var cancelled = 0;
    for (final task in tasks) {
      switch (task['status']) {
        case 'running':
          running++;
        case 'succeeded':
          succeeded++;
        case 'failed':
          failed++;
          if (task['errorCode'] == 'timeout') timeouts++;
        case 'cancelled':
          cancelled++;
      }
    }
    final issueLabel = failed > 0
        ? (timeouts == failed ? '$timeouts 超时' : '$failed 失败')
        : null;
    final batchDuration = agentDelegatedFormatDuration(
      agentDelegatedBatchDurationMs(tasks),
    );

    final isQuietCollapsed = allSucceeded && !expanded;

    Widget headerTitle;
    if (isQuietCollapsed) {
      final titles = <String>[
        for (final task in tasks) agentDelegatedDisplayTitle(task),
      ];
      final titleList = switch (titles.length) {
        1 => titles[0],
        2 => '${titles[0]}、${titles[1]}',
        _ => '${titles[0]}、${titles[1]} 等',
      };
      headerTitle = Text(
        '${tasks.length} 个子智能体已完成 · $titleList',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w400,
          height: 1.35,
          color: _headerHovered ? kb.ink : kb.ink2,
        ),
      );
    } else {
      final baseStyle = kb.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        height: 1.35,
        color: kb.ink2,
      );
      final dangerStyle = kb.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        height: 1.35,
        color: kb.danger,
      );
      final spans = <InlineSpan>[];
      if (allSucceeded) {
        spans.add(TextSpan(text: '${tasks.length} 个子智能体已完成'));
      } else if (running == tasks.length) {
        spans.add(
          TextSpan(
            text: tasks.length == 1 ? '子智能体执行中' : '${tasks.length} 个子智能体并行执行中',
          ),
        );
      } else if (running > 0) {
        spans.add(TextSpan(text: '子智能体 · $succeeded/${tasks.length} 已完成'));
        if (issueLabel != null) {
          spans.add(const TextSpan(text: ' · '));
          spans.add(TextSpan(text: issueLabel, style: dangerStyle));
        }
        if (cancelled > 0) {
          spans.add(TextSpan(text: ' · $cancelled 已取消'));
        }
      } else {
        spans.add(TextSpan(text: '${tasks.length} 个子智能体'));
        if (succeeded > 0) {
          spans.add(TextSpan(text: ' · $succeeded 已完成'));
        }
        if (issueLabel != null) {
          spans.add(const TextSpan(text: ' · '));
          spans.add(TextSpan(text: issueLabel, style: dangerStyle));
        }
        if (cancelled > 0) {
          spans.add(TextSpan(text: ' · $cancelled 已取消'));
        }
      }
      headerTitle = Text.rich(
        TextSpan(style: baseStyle, children: spans),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      );
    }

    final showBatchDuration =
        batchDuration != null && (allSucceeded || !expanded);

    final headerContent = ConstrainedBox(
      constraints: BoxConstraints(minHeight: compact ? 44 : 32),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        child: Row(
          children: <Widget>[
            Icon(
              LucideIcons.gitBranch,
              size: isQuietCollapsed ? 14 : 13.5,
              color: isQuietCollapsed
                  ? (_headerHovered ? kb.ink2 : kb.ink3)
                  : kb.ink2,
            ),
            const SizedBox(width: 7),
            Expanded(child: headerTitle),
            if (showBatchDuration || widget.collapsible) ...<Widget>[
              const SizedBox(width: 8),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (showBatchDuration)
                    Text(
                      batchDuration,
                      style: kb.tabularTextStyle(fontSize: 12, color: kb.ink3),
                    ),
                  if (showBatchDuration && widget.collapsible)
                    const SizedBox(width: 6),
                  if (widget.collapsible)
                    AnimatedRotation(
                      turns: expanded ? 0.5 : 0.0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 14,
                        color: kb.ink3,
                      ),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );

    final Widget header = widget.collapsible
        ? Semantics(
            button: true,
            expanded: expanded,
            child: MouseRegion(
              cursor: SystemMouseCursors.click,
              onEnter: (_) => setState(() => _headerHovered = true),
              onExit: (_) => setState(() => _headerHovered = false),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  key: const ValueKey('agent-delegated-toggle'),
                  borderRadius: kb.borderRadiusRibbon,
                  hoverColor: kb.well.withValues(alpha: 0.5),
                  onTap: _toggleExpanded,
                  child: headerContent,
                ),
              ),
            ),
          )
        : Semantics(header: true, child: headerContent);

    return Semantics(
      container: true,
      label: '子任务',
      child: Padding(
        padding: const EdgeInsets.only(top: 2, bottom: 6),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final narrow = constraints.maxWidth < 340;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                header,
                KbAnimatedDisclosure(
                  expanded: expanded,
                  duration: KbMotion.viewOf(context),
                  child: expanded
                      ? Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: KbGlassPanel(
                            key: const ValueKey('agent-delegated-group-panel'),
                            radius: kb.radiusTile,
                            padding: const EdgeInsets.symmetric(vertical: 4),
                            enableBlur: false,
                            solid: true,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                for (
                                  var i = 0;
                                  i < tasks.length;
                                  i++
                                ) ...<Widget>[
                                  if (i > 0)
                                    Divider(
                                      height: 0.5,
                                      thickness: 0.5,
                                      indent: 40,
                                      endIndent: 0,
                                      color: kb.hairline,
                                    ),
                                  _DelegatedTaskRow(
                                    key: ValueKey(tasks[i]['id'] as String),
                                    task: tasks[i],
                                    selected:
                                        widget.selectedTaskId != null &&
                                        tasks[i]['id'] == widget.selectedTaskId,
                                    cancelling: widget.cancellingIds.contains(
                                      tasks[i]['id'],
                                    ),
                                    cancelError: widget.cancelErrorIds.contains(
                                      tasks[i]['id'],
                                    ),
                                    compact: compact,
                                    narrow: narrow,
                                    onSelect: widget.onSelect == null
                                        ? null
                                        : () => widget.onSelect!(
                                            tasks[i]['id'] as String,
                                          ),
                                    onCancel: widget.onCancel == null
                                        ? null
                                        : () => widget.onCancel!(
                                            tasks[i]['id'] as String,
                                          ),
                                    onRetry: widget.onRetry == null
                                        ? null
                                        : () => widget.onRetry!(tasks[i]),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        )
                      : null,
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _DelegatedTaskRow extends StatefulWidget {
  const _DelegatedTaskRow({
    required super.key,
    required this.task,
    required this.selected,
    required this.cancelling,
    required this.cancelError,
    required this.compact,
    required this.narrow,
    this.onSelect,
    this.onCancel,
    this.onRetry,
  });

  final Map<String, dynamic> task;
  final bool selected;
  final bool cancelling;
  final bool cancelError;
  final bool compact;
  final bool narrow;
  final VoidCallback? onSelect;
  final VoidCallback? onCancel;
  final VoidCallback? onRetry;

  @override
  State<_DelegatedTaskRow> createState() => _DelegatedTaskRowState();
}

class _DelegatedTaskRowState extends State<_DelegatedTaskRow>
    with TickerProviderStateMixin {
  bool _hovered = false;
  bool _pressed = false;
  Timer? _elapsedTimer;
  int? _liveElapsedMs;

  AnimationController? _popController;
  Animation<double>? _popScale;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncElapsedTimer();
  }

  @override
  void didUpdateWidget(covariant _DelegatedTaskRow oldWidget) {
    super.didUpdateWidget(oldWidget);
    final oldStatus = oldWidget.task['status'];
    final nextStatus = widget.task['status'];
    if (oldStatus == 'running' &&
        nextStatus == 'succeeded' &&
        !KbMotion.isReduced(context)) {
      _triggerCompletionPop();
    }
    if (oldStatus != nextStatus ||
        oldWidget.task['startedAt'] != widget.task['startedAt']) {
      _syncElapsedTimer();
    }
  }

  void _triggerCompletionPop() {
    final controller = _popController ??= AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 360),
    );
    _popScale ??= TweenSequence<double>(<TweenSequenceItem<double>>[
      TweenSequenceItem<double>(
        tween: Tween<double>(
          begin: 0.55,
          end: 1.15,
        ).chain(CurveTween(curve: Curves.easeOutCubic)),
        weight: 60,
      ),
      TweenSequenceItem<double>(
        tween: Tween<double>(
          begin: 1.15,
          end: 1.0,
        ).chain(CurveTween(curve: Curves.easeInOut)),
        weight: 40,
      ),
    ]).animate(controller);
    controller.forward(from: 0);
  }

  void _syncElapsedTimer() {
    final isRunning = widget.task['status'] == 'running';
    final allowAmbient = KbMotion.shouldAnimateAmbient(context);
    final startedAt = widget.task['startedAt'] is String
        ? DateTime.tryParse(widget.task['startedAt'] as String)
        : null;
    if (!isRunning || !allowAmbient || startedAt == null) {
      _elapsedTimer?.cancel();
      _elapsedTimer = null;
      if (!isRunning) _liveElapsedMs = null;
      return;
    }
    void update() {
      if (!mounted) return;
      final elapsed = DateTime.now().difference(startedAt).inMilliseconds;
      if (elapsed >= 0) {
        setState(() => _liveElapsedMs = elapsed);
      }
    }

    _elapsedTimer ??= Timer.periodic(
      const Duration(seconds: 1),
      (_) => update(),
    );
  }

  @override
  void dispose() {
    _elapsedTimer?.cancel();
    _popController?.dispose();
    super.dispose();
  }

  Widget _buildLeadingIcon(KbTokens kb, Object? status, Object? errorCode) {
    Widget icon;
    switch (status) {
      case 'succeeded':
        icon = Icon(LucideIcons.check, size: 15, color: kb.success);
        if (_popScale case final scale?) {
          icon = ScaleTransition(scale: scale, child: icon);
        }
      case 'running':
        icon = _RunningAmberDot(color: kb.amber);
      case 'failed':
        icon = Icon(
          errorCode == 'timeout' ? LucideIcons.clock : LucideIcons.circleAlert,
          size: 15,
          color: kb.danger,
        );
      case 'cancelled':
        icon = Icon(LucideIcons.ban, size: 15, color: kb.ink3);
      default:
        icon = Icon(LucideIcons.circleAlert, size: 15, color: kb.ink3);
    }
    return SizedBox(width: 20, child: Center(child: icon));
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final task = widget.task;
    final id = '${task['id'] ?? ''}';
    final status = task['status'];
    final errorCode = task['errorCode'];
    final isRunning = status == 'running';
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final isInteractive = widget.onSelect != null;

    final title = agentDelegatedDisplayTitle(task);
    final metrics = agentDelegatedCardMetrics(
      task,
      liveElapsedMs: _liveElapsedMs,
      includeIterations: !widget.narrow,
    );

    final Widget? subline;
    if (isRunning) {
      subline = KbTextShimmer(
        text: agentDelegatedLiveActivity(task),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(fontSize: 12, height: 1.35, color: kb.ink2),
      );
    } else if (isFailed) {
      subline = Text(
        agentDelegatedFailureReason(task),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(fontSize: 12, height: 1.35, color: kb.danger),
      );
    } else if (isCancelled) {
      subline = Text(
        agentDelegatedCancelReason(task),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(fontSize: 12, height: 1.35, color: kb.ink2),
      );
    } else {
      // Succeeded rows are intentionally single-line with zero raw markdown
      // summary previews (spec §5.3.C & §5.4).
      subline = null;
    }

    final hasSubline = subline != null;
    final minHeight = widget.compact
        ? (hasSubline ? 64.0 : 54.0)
        : (hasSubline ? 54.0 : 44.0);

    final showStop = isRunning && widget.onCancel != null;
    final showRetry = (isFailed || isCancelled) && widget.onRetry != null;

    final rowBg = widget.selected
        ? (isFailed
              ? kb.dangerTint.withValues(alpha: 0.45)
              : kb.well.withValues(alpha: 0.72))
        : (isInteractive && _hovered)
        ? kb.hover
        : Colors.transparent;

    final titleWeight = isRunning
        ? FontWeight.w600
        : isCancelled
        ? FontWeight.w400
        : FontWeight.w500;
    final titleColor = isCancelled ? kb.ink2 : kb.ink;

    final chevronColor = widget.selected
        ? (isFailed ? kb.danger : kb.amber)
        : (_hovered && isInteractive ? kb.ink2 : kb.ink3);

    final reduced = KbMotion.isReduced(context);

    final Widget rowContent = Stack(
      children: <Widget>[
        AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          constraints: BoxConstraints(minHeight: minHeight),
          color: rowBg,
          padding: EdgeInsets.symmetric(
            horizontal: 14,
            vertical: widget.compact ? 8 : 9,
          ),
          alignment: Alignment.centerLeft,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: <Widget>[
                  _buildLeadingIcon(kb, status, errorCode),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Tooltip(
                      message: title,
                      waitDuration: const Duration(milliseconds: 500),
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13.5,
                          fontWeight: titleWeight,
                          height: 1.35,
                          color: titleColor,
                        ),
                      ),
                    ),
                  ),
                  if (metrics.isNotEmpty ||
                      showStop ||
                      showRetry ||
                      isInteractive) ...<Widget>[
                    const SizedBox(width: 8),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        if (metrics.isNotEmpty)
                          Text(
                            metrics,
                            style: kb.tabularTextStyle(
                              fontSize: 12,
                              color: kb.ink2,
                            ),
                          ),
                        if (showStop) ...<Widget>[
                          if (metrics.isNotEmpty) const SizedBox(width: 8),
                          _SubagentQuickAction(
                            key: ValueKey('agent-delegated-stop-$id'),
                            label: widget.cancelling ? '停止中' : '单停',
                            foreground: kb.ink2,
                            hoverForeground: kb.ink,
                            background: kb.well.withValues(alpha: 0.8),
                            hoverBackground: kb.well,
                            compact: widget.compact,
                            busy: widget.cancelling,
                            onTap: widget.cancelling ? null : widget.onCancel,
                          ),
                        ] else if (showRetry) ...<Widget>[
                          if (metrics.isNotEmpty) const SizedBox(width: 8),
                          _SubagentQuickAction(
                            key: ValueKey('agent-delegated-retry-$id'),
                            label: '重试',
                            foreground: isFailed ? kb.danger : kb.ink2,
                            hoverForeground: isFailed ? kb.danger : kb.ink,
                            background: isFailed
                                ? kb.dangerTint.withValues(alpha: 0.75)
                                : kb.well.withValues(alpha: 0.8),
                            hoverBackground: isFailed ? kb.dangerTint : kb.well,
                            compact: widget.compact,
                            onTap: widget.onRetry,
                          ),
                        ],
                        if (isInteractive) ...<Widget>[
                          const SizedBox(width: 6),
                          AnimatedSlide(
                            offset: !reduced && _hovered
                                ? const Offset(0.14, 0)
                                : Offset.zero,
                            duration: KbMotion.fastOf(context),
                            curve: KbMotion.curve,
                            child: Icon(
                              LucideIcons.chevronRight,
                              size: 14,
                              color: chevronColor,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ],
              ),
              if (subline != null)
                Padding(
                  padding: const EdgeInsets.only(left: 26, top: 2),
                  child: subline,
                ),
              if (widget.cancelError)
                Padding(
                  padding: const EdgeInsets.only(left: 26, top: 4),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(
                      '停止请求尚未确认，请稍后重试。',
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        height: 1.35,
                        color: kb.danger,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        if (widget.selected)
          Positioned(
            left: 4,
            top: 8,
            bottom: 8,
            width: 2.5,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: isFailed ? kb.danger : kb.amber,
                borderRadius: kb.borderRadiusFull,
              ),
            ),
          ),
      ],
    );

    if (!isInteractive) {
      return Semantics(
        container: true,
        selected: widget.selected,
        child: rowContent,
      );
    }

    return Semantics(
      button: true,
      selected: widget.selected,
      child: Focus(
        onKeyEvent: (_, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onSelect?.call();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onSelect,
            child: reduced
                ? rowContent
                : AnimatedScale(
                    scale: _pressed ? 0.985 : 1.0,
                    duration: KbMotion.pressOf(context),
                    curve: KbMotion.curve,
                    child: rowContent,
                  ),
          ),
        ),
      ),
    );
  }
}

class _RunningAmberDot extends StatefulWidget {
  const _RunningAmberDot({required this.color});

  final Color color;

  @override
  State<_RunningAmberDot> createState() => _RunningAmberDotState();
}

class _RunningAmberDotState extends State<_RunningAmberDot>
    with SingleTickerProviderStateMixin {
  AnimationController? _controller;
  bool _animating = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncController();
  }

  void _syncController() {
    final animate = KbMotion.shouldAnimateAmbient(context);
    _animating = animate;
    if (animate) {
      final controller = _controller ??= AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 1600),
      );
      if (!controller.isAnimating) {
        controller.repeat();
      }
    } else {
      _controller?.stop(canceled: true);
      _controller?.reset();
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final core = SizedBox.square(
      dimension: 7,
      child: DecoratedBox(
        decoration: BoxDecoration(color: widget.color, shape: BoxShape.circle),
      ),
    );
    final controller = _controller;
    if (!_animating || controller == null) {
      return SizedBox.square(
        dimension: 15,
        child: Stack(
          alignment: Alignment.center,
          children: <Widget>[
            SizedBox.square(
              dimension: 13,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: widget.color.withValues(alpha: 0.2),
                  shape: BoxShape.circle,
                ),
              ),
            ),
            core,
          ],
        ),
      );
    }
    return SizedBox.square(
      dimension: 15,
      child: Stack(
        alignment: Alignment.center,
        children: <Widget>[
          AnimatedBuilder(
            animation: controller,
            builder: (context, _) {
              final t = Curves.easeOut.transform(controller.value);
              final scale = 1.0 + t * 1.1;
              final opacity = (1.0 - t) * 0.45;
              return Transform.scale(
                scale: scale,
                child: SizedBox.square(
                  dimension: 7,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: widget.color.withValues(alpha: opacity),
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
              );
            },
          ),
          core,
        ],
      ),
    );
  }
}

/// Compact pill quick action (`单停` / `重试`).
///
/// Strictly honors `#115`: never uses a widthless `Container(alignment: Alignment.center)`;
/// uses `Center(widthFactor: 1, heightFactor: 1)` + `Row(mainAxisSize: MainAxisSize.min)`
/// so the capsule stays naturally sized inside a horizontal row.
class _SubagentQuickAction extends StatefulWidget {
  const _SubagentQuickAction({
    super.key,
    required this.label,
    required this.foreground,
    required this.hoverForeground,
    required this.background,
    required this.hoverBackground,
    required this.compact,
    this.busy = false,
    this.onTap,
  });

  final String label;
  final Color foreground;
  final Color hoverForeground;
  final Color background;
  final Color hoverBackground;
  final bool compact;
  final bool busy;
  final VoidCallback? onTap;

  @override
  State<_SubagentQuickAction> createState() => _SubagentQuickActionState();
}

class _SubagentQuickActionState extends State<_SubagentQuickAction> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
    final fg = !enabled
        ? kb.ink3
        : _hovered
        ? widget.hoverForeground
        : widget.foreground;
    final bg = _hovered && enabled ? widget.hoverBackground : widget.background;

    return Semantics(
      button: true,
      enabled: enabled,
      label: widget.label,
      child: MouseRegion(
        cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          // Absorb taps even while disabled/busy so tapping does not bubble to the row.
          onTap: widget.onTap ?? () {},
          child: ConstrainedBox(
            constraints: BoxConstraints(
              minHeight: widget.compact ? 44 : 24,
              minWidth: widget.compact ? 44 : 0,
            ),
            child: Center(
              widthFactor: 1,
              heightFactor: 1,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 3.5,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (widget.busy) ...<Widget>[
                        KbSpinner(size: 10, color: fg),
                        const SizedBox(width: 4),
                      ],
                      Text(
                        widget.label,
                        maxLines: 1,
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w500,
                          height: 1.2,
                          color: fg,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

String? _nonEmpty(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}
