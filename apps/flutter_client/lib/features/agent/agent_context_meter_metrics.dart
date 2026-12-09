import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_transcript.dart';

const agentCompactionInstructionMaxLength = 500;

/// Formats a token count cleanly for compact UI badges (`420`, `12k`, `12.4k`, `1M`).
String formatAgentTokens(int tokens) => kbFormatCompactTokens(tokens);

/// Formats cumulative active execution time for the session usage footer.
String formatAgentSessionDuration(int millis) =>
    kbFormatChineseDuration(millis);

/// Threshold color for the context meter ring and progress bar.
Color agentContextMeterColor(KbTokens kb, double pct) {
  if (pct > 0.9) return kb.danger;
  if (pct > 0.7) return kb.warning;
  return kb.fg;
}

/// Server-first compaction eligibility, falling back to local heuristic only when
/// `snapshot.contextUsage` is absent (e.g. legacy snapshots/tests).
({bool canCompact, String? reason}) resolveAgentCompactionEligibility(
  AgentSnapshot? snapshot, {
  bool compacting = false,
  bool autoCompacting = false,
  bool switching = false,
  bool hasPendingSubmission = false,
  bool hasHandler = true,
}) {
  if (autoCompacting) {
    return (canCompact: false, reason: '正在自动压缩上下文…');
  }
  if (compacting) {
    return (canCompact: false, reason: '正在压缩上下文…');
  }
  if (switching) {
    return (canCompact: false, reason: '正在切换会话…');
  }
  if (hasPendingSubmission) {
    return (canCompact: false, reason: '当前有消息正在发送，完成后可压缩上下文');
  }
  if (!hasHandler) {
    return (canCompact: false, reason: '当前暂不支持压缩上下文');
  }
  final usage = snapshot?.contextUsage;
  if (usage != null && usage['canCompact'] is bool) {
    final canCompact = usage['canCompact'] as bool;
    final reason =
        kbNonEmptyString(usage['compactDisabledReason']) ?? '当前暂无可压缩的对话历史';
    return (canCompact: canCompact, reason: canCompact ? null : reason);
  }
  final fallback = agentConversationCompactionState(
    snapshot,
    compacting: compacting,
    switching: switching,
    hasPendingSubmission: hasPendingSubmission,
  );
  return (
    canCompact: fallback.enabled,
    reason: fallback.enabled ? null : fallback.tooltip,
  );
}

int readAgentContextInt(
  Map<String, dynamic>? map,
  String key, {
  int fallback = 0,
}) {
  final value = map?[key];
  return value is num ? value.toInt() : fallback;
}

double computeAgentContextPct(Map<String, dynamic>? usage) {
  if (usage == null) return 0;
  final used = readAgentContextInt(usage, 'usedTokens');
  final max = readAgentContextInt(usage, 'meterMaxTokens');
  if (used <= 0 || max <= 0) return 0;
  return (used / max).clamp(0.0, 1.0);
}

/// Cuelark-aligned 18×18 circular progress ring (`r = 7`, `strokeWidth = 2.0`,
/// round cap, starting at `-pi/2`).
class AgentContextMeterRingPainter extends CustomPainter {
  const AgentContextMeterRingPainter({
    required this.pct,
    required this.trackColor,
    required this.progressColor,
  });

  final double pct;
  final Color trackColor;
  final Color progressColor;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    const radius = 7.0;
    const strokeWidth = 2.0;

    final trackPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..color = trackColor;
    canvas.drawCircle(center, radius, trackPaint);

    final clamped = pct.clamp(0.0, 1.0);
    if (clamped <= 0) return;

    final progressPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.round
      ..color = progressColor;
    final rect = Rect.fromCircle(center: center, radius: radius);
    canvas.drawArc(
      rect,
      -math.pi / 2,
      clamped * 2 * math.pi,
      false,
      progressPaint,
    );
  }

  @override
  bool shouldRepaint(covariant AgentContextMeterRingPainter oldDelegate) =>
      oldDelegate.pct != pct ||
      oldDelegate.trackColor != trackColor ||
      oldDelegate.progressColor != progressColor;
}

class AgentContextMeterLiveState {
  const AgentContextMeterLiveState({
    required this.snapshot,
    required this.compacting,
    this.autoCompacting = false,
    required this.switching,
    required this.hasPendingSubmission,
    required this.onPrefillCompact,
  });

  final AgentSnapshot? snapshot;
  final bool compacting;
  final bool autoCompacting;
  final bool switching;
  final bool hasPendingSubmission;
  final VoidCallback? onPrefillCompact;
}
