import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_execution_details.dart';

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

  text = text.replaceAllMapped(_mdImageRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_mdLinkRe, (m) => m.group(1) ?? '');
  text = text.replaceAllMapped(_mdUnclosedLinkRe, (m) => m.group(1) ?? '');

  text = text.replaceAll(_parenIdAnnotationRe, '');
  text = text.replaceAll(_bareUuidRe, '');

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
  final rawRole = kbNonEmptyString(task['role']) ?? '';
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
  final raw = kbNonEmptyString(task['currentActivity']);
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
    final start = kbParseEpochMs(task['startedAt']);
    if (start == null) continue;
    if (minStart == null || start < minStart) minStart = start;

    final finishMs = kbParseEpochMs(task['finishedAt']);
    int? end;
    if (finishMs != null) {
      end = finishMs;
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
String agentDelegatedRoleLabel(Map<String, dynamic> task) =>
    kbNonEmptyString(task['role']) ?? '子任务';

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
