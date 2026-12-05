import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_transcript.dart';
import 'agent_ui_kit.dart';

const agentCompactionInstructionMaxLength = 500;

/// Formats a token count cleanly for compact UI badges (`420`, `12k`, `12.4k`, `1M`).
String formatAgentTokens(int tokens) {
  if (tokens <= 0) return '0';
  if (tokens < 1000) return '$tokens';
  if (tokens < 1000000) {
    final k = tokens / 1000;
    if (tokens >= 100000) return '${k.round()}k';
    return '${_trimTrailingZero(k)}k';
  }
  return '${_trimTrailingZero(tokens / 1000000)}M';
}

String _trimTrailingZero(double value) {
  final fixed = value.toStringAsFixed(1);
  return fixed.endsWith('.0') ? fixed.substring(0, fixed.length - 2) : fixed;
}

/// Formats cumulative active execution time for the session usage footer.
String formatAgentSessionDuration(int millis) {
  if (millis <= 0) return '0 秒';
  if (millis < 1000) return '${millis}ms';
  final seconds = millis ~/ 1000;
  if (seconds < 60) return '$seconds 秒';
  final minutes = seconds ~/ 60;
  final rem = seconds % 60;
  return rem == 0 ? '$minutes 分' : '$minutes 分 $rem 秒';
}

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
  bool switching = false,
  bool hasPendingSubmission = false,
  bool hasHandler = true,
}) {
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
    final rawReason = usage['compactDisabledReason'];
    final reason = rawReason is String && rawReason.trim().isNotEmpty
        ? rawReason.trim()
        : '当前暂无可压缩的对话历史';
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

int _readInt(Map<String, dynamic>? map, String key, {int fallback = 0}) {
  final value = map?[key];
  return value is num ? value.toInt() : fallback;
}

double _computeContextPct(Map<String, dynamic>? usage) {
  if (usage == null) return 0;
  final used = _readInt(usage, 'usedTokens');
  final max = _readInt(usage, 'meterMaxTokens');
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

class _MeterLiveState {
  const _MeterLiveState({
    required this.snapshot,
    required this.compacting,
    required this.switching,
    required this.hasPendingSubmission,
    required this.onPrefillCompact,
  });

  final AgentSnapshot? snapshot;
  final bool compacting;
  final bool switching;
  final bool hasPendingSubmission;
  final VoidCallback? onPrefillCompact;
}

/// Lean read-only Native telemetry popover/sheet for context window occupancy,
/// token breakdown, settled prompt-cache hit rate, session usage footer, and a
/// quiet ghost `/compact` shortcut row.
class AgentContextMeter extends StatefulWidget {
  const AgentContextMeter({
    super.key,
    required this.snapshot,
    this.compacting = false,
    this.switching = false,
    this.hasPendingSubmission = false,
    this.onPrefillCompact,
    this.tight = false,
    this.showPercent = true,
  });

  final AgentSnapshot? snapshot;
  final bool compacting;
  final bool switching;
  final bool hasPendingSubmission;
  final VoidCallback? onPrefillCompact;
  final bool tight;
  final bool showPercent;

  @override
  State<AgentContextMeter> createState() => _AgentContextMeterState();
}

class _AgentContextMeterState extends State<AgentContextMeter> {
  final _popover = ShadPopoverController();
  late final ValueNotifier<_MeterLiveState> _liveState = ValueNotifier(
    _currentState(),
  );
  bool _hovered = false;

  _MeterLiveState _currentState() => _MeterLiveState(
    snapshot: widget.snapshot,
    compacting: widget.compacting,
    switching: widget.switching,
    hasPendingSubmission: widget.hasPendingSubmission,
    onPrefillCompact: widget.onPrefillCompact,
  );

  @override
  void didUpdateWidget(covariant AgentContextMeter oldWidget) {
    super.didUpdateWidget(oldWidget);
    final next = _currentState();
    if (SchedulerBinding.instance.schedulerPhase ==
        SchedulerPhase.persistentCallbacks) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _liveState.value = _currentState();
      });
    } else {
      _liveState.value = next;
    }
  }

  @override
  void dispose() {
    _popover.dispose();
    _liveState.dispose();
    super.dispose();
  }

  Future<void> _openCompactSheet(BuildContext context) async {
    await showAgentAdaptiveSheet<void>(
      context: context,
      scrollable: true,
      contentPadding: const EdgeInsets.fromLTRB(16, 6, 16, 16),
      builder: (sheetContext) => _AgentContextMeterPanel(
        stateListenable: _liveState,
        onClose: () {
          if (sheetContext.mounted) {
            Navigator.of(sheetContext).pop();
          }
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final usage = widget.snapshot?.contextUsage;
    final pct = _computeContextPct(usage);
    final pctInt = (pct * 100).round();
    final pctLabel = '$pctInt%';
    final ringColor = agentContextMeterColor(kb, pct);
    final labelColor = pct > 0.9
        ? kb.danger
        : pct > 0.7
        ? kb.warning
        : kb.fgMuted;
    final busy = widget.compacting;

    final trigger = ListenableBuilder(
      listenable: _popover,
      builder: (context, _) {
        return Semantics(
          button: true,
          label: '上下文窗口 $pctLabel',
          child: Tooltip(
            message: _popover.isOpen ? '' : '上下文窗口 · $pctLabel',
            child: MouseRegion(
              cursor: SystemMouseCursors.click,
              onEnter: (_) => setState(() => _hovered = true),
              onExit: (_) => setState(() => _hovered = false),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  key: const ValueKey('agent-context-meter-button'),
                  borderRadius: kb.borderRadiusControl,
                  onTap: () {
                    Tooltip.dismissAllToolTips();
                    if (compact) {
                      _openCompactSheet(context);
                    } else {
                      _popover.toggle();
                    }
                  },
                  child: AnimatedContainer(
                    duration: KbMotion.fastOf(context),
                    height: 28,
                    padding: EdgeInsets.symmetric(
                      horizontal: widget.showPercent
                          ? (widget.tight ? 5 : 6)
                          : 5,
                    ),
                    decoration: BoxDecoration(
                      color: _hovered ? kb.hover : Colors.transparent,
                      borderRadius: kb.borderRadiusControl,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        SizedBox.square(
                          dimension: 18,
                          child: busy
                              ? Center(child: KbSpinner(color: kb.fgMuted))
                              : CustomPaint(
                                  key: const ValueKey(
                                    'agent-context-meter-ring',
                                  ),
                                  size: const Size.square(18),
                                  painter: AgentContextMeterRingPainter(
                                    pct: pct,
                                    trackColor: kb.fgMuted.withValues(
                                      alpha: 0.2,
                                    ),
                                    progressColor: ringColor,
                                  ),
                                ),
                        ),
                        if (widget.showPercent) ...<Widget>[
                          const SizedBox(width: 4),
                          Text(
                            pctLabel,
                            style: kb
                                .monoTextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w500,
                                  color: labelColor,
                                )
                                .copyWith(
                                  fontFeatures: const <FontFeature>[
                                    FontFeature.tabularFigures(),
                                  ],
                                ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );

    if (compact) return trigger;

    return ShadPopover(
      controller: _popover,
      closeOnTapOutside: true,
      // In shadcn_ui's ShadAnchorAuto, followerAnchor.y == -1 shifts up by
      // -overlayHeight (opening strictly ABOVE the trigger) and
      // followerAnchor.x == -1 aligns overlay.right to target.right.
      anchor: const ShadAnchorAuto(
        offset: Offset(0, -8),
        followerAnchor: Alignment.topLeft,
        targetAnchor: Alignment.topRight,
        fallback: ShadAnchorAuto(
          offset: Offset(0, 8),
          followerAnchor: Alignment.bottomLeft,
          targetAnchor: Alignment.bottomRight,
        ),
      ),
      padding: EdgeInsets.zero,
      decoration: const ShadDecoration(
        color: Colors.transparent,
        border: ShadBorder.none,
        shadows: <BoxShadow>[],
      ),
      popover: (popoverContext) => KbGlassPanel.reading(
        key: const ValueKey('agent-context-meter-surface'),
        radius: popoverContext.kb.radiusTile,
        solid: true,
        showShadow: true,
        shadows: popoverContext.kb.shadowOverlay,
        padding: const EdgeInsets.all(16),
        constraints: BoxConstraints(
          maxWidth: 312,
          maxHeight: (MediaQuery.sizeOf(popoverContext).height - 96).clamp(
            240.0,
            520.0,
          ),
        ),
        child: SingleChildScrollView(
          child: SizedBox(
            width: 280,
            child: _AgentContextMeterPanel(
              stateListenable: _liveState,
              onClose: _popover.hide,
            ),
          ),
        ),
      ),
      child: trigger,
    );
  }
}

class _AgentContextMeterPanel extends StatelessWidget {
  const _AgentContextMeterPanel({
    required this.stateListenable,
    required this.onClose,
  });

  final ValueNotifier<_MeterLiveState> stateListenable;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return DefaultTextStyle.merge(
      textAlign: TextAlign.start,
      child: ValueListenableBuilder<_MeterLiveState>(
        valueListenable: stateListenable,
        builder: (context, live, _) {
          final snapshot = live.snapshot;
          final usage = snapshot?.contextUsage;
          final pct = _computeContextPct(usage);
          final barColor = agentContextMeterColor(kb, pct);
          final usedTokens = _readInt(usage, 'usedTokens');
          final meterMaxTokens = _readInt(usage, 'meterMaxTokens');
          final hardWindowTokens = _readInt(usage, 'hardWindowTokens');
          final triggerTokens = _readInt(usage, 'triggerTokens');
          final windowSource = usage?['windowSource'] as String?;
          final estimationMode = usage?['estimationMode'] as String?;
          final modelName = (usage?['modelName'] as String?)?.trim();
          final historyTurns = _readInt(usage, 'historyTurns');
          final historyOmitted = _readInt(usage, 'historyOmitted');
          final breakdown = usage != null && usage['breakdown'] is Map
              ? agentMap(usage['breakdown'])
              : null;
          final lastCompaction = usage != null && usage['lastCompaction'] is Map
              ? agentMap(usage['lastCompaction'])
              : null;
          final promptCache = snapshot?.promptCache;

          final eligibility = resolveAgentCompactionEligibility(
            snapshot,
            compacting: live.compacting,
            switching: live.switching,
            hasPendingSubmission: live.hasPendingSubmission,
            hasHandler: live.onPrefillCompact != null,
          );

          final tasks = snapshot?.tasks ?? const <Map<String, dynamic>>[];
          var modelRequests = 0;
          var toolCalls = 0;
          var activeMillis = 0;
          for (final task in tasks) {
            if (task['modelRequests'] case final num count) {
              modelRequests += count.toInt();
            } else if (agentMap(task['executionUsage'])['modelAttempts']
                case final num attempts) {
              modelRequests += attempts.toInt();
            }
            if (task['toolCalls'] case final num count) {
              toolCalls += count.toInt();
            }
            if (task['activeMillis'] case final num ms) {
              activeMillis += ms.toInt();
            }
          }

          final String? windowSubtitle = usage == null
              ? null
              : triggerTokens > 0
              ? (windowSource == 'configured'
                    ? '已配窗口 · 约 ${formatAgentTokens(triggerTokens)} 自动压缩'
                    : hardWindowTokens > 0
                    ? '模型窗口 ${formatAgentTokens(hardWindowTokens)} · 约 ${formatAgentTokens(triggerTokens)} 自动压缩'
                    : '约 ${formatAgentTokens(triggerTokens)} 自动压缩')
              : hardWindowTokens > 0
              ? (windowSource == 'configured'
                    ? '已配窗口 ${formatAgentTokens(hardWindowTokens)}'
                    : '模型窗口 ${formatAgentTokens(hardWindowTokens)}')
              : null;

          final systemAndTools = _readInt(breakdown, 'systemAndTools');
          final compactionSummary = _readInt(breakdown, 'compactionSummary');
          final historyTokens = _readInt(breakdown, 'history');
          final workingSet = _readInt(breakdown, 'workingSet');
          final currentTask = _readInt(breakdown, 'currentTask');

          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Text(
                    '上下文窗口',
                    textAlign: TextAlign.start,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                  if (usage != null) ...<Widget>[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 1.5,
                      ),
                      decoration: BoxDecoration(
                        color: kb.subtle,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        estimationMode == 'exact' ? '实测' : '估算',
                        textAlign: TextAlign.start,
                        style: kb.uiTextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w500,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  ],
                  const Spacer(),
                  Text(
                    usage != null && meterMaxTokens > 0
                        ? '${formatAgentTokens(usedTokens)} / ${formatAgentTokens(meterMaxTokens)}'
                        : '0%',
                    textAlign: TextAlign.end,
                    style: kb
                        .monoTextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w500,
                          color: kb.fgMuted,
                        )
                        .copyWith(
                          fontFeatures: const <FontFeature>[
                            FontFeature.tabularFigures(),
                          ],
                        ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(999),
                child: SizedBox(
                  height: 5,
                  child: Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      ColoredBox(color: kb.well),
                      if (pct > 0)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: FractionallySizedBox(
                            widthFactor: pct.clamp(0.0, 1.0),
                            child: AnimatedContainer(
                              duration: KbMotion.fastOf(context),
                              decoration: BoxDecoration(
                                color: barColor,
                                borderRadius: pct >= 0.02
                                    ? const BorderRadius.horizontal(
                                        right: Radius.circular(999),
                                      )
                                    : BorderRadius.zero,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              if (windowSubtitle != null) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  modelName != null && modelName.isNotEmpty
                      ? '$windowSubtitle · $modelName'
                      : windowSubtitle,
                  key: const ValueKey('agent-context-window-subtitle'),
                  textAlign: TextAlign.start,
                  style: kb.uiTextStyle(
                    fontSize: 11,
                    height: 1.4,
                    color: kb.ink2,
                  ),
                ),
              ],
              if (breakdown != null) ...<Widget>[
                const SizedBox(height: 10),
                _breakdownRow(kb, '系统与工具', formatAgentTokens(systemAndTools)),
                if (compactionSummary > 0)
                  _breakdownRow(
                    kb,
                    '压缩摘要',
                    formatAgentTokens(compactionSummary),
                  ),
                _breakdownRow(
                  kb,
                  '对话历史 ($historyTurns 轮)',
                  formatAgentTokens(historyTokens),
                ),
                if (workingSet > 0)
                  _breakdownRow(kb, '工作集', formatAgentTokens(workingSet)),
                if (currentTask > 0)
                  _breakdownRow(kb, '当前任务', formatAgentTokens(currentTask)),
              ],
              if (promptCache != null) ...<Widget>[
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Divider(
                    height: 0.5,
                    thickness: 0.5,
                    color: kb.hairline,
                  ),
                ),
                _buildPromptCacheSection(kb, promptCache),
              ],
              if (historyOmitted > 0) ...<Widget>[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: kb.warningTint,
                    borderRadius: kb.borderRadiusRibbon,
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Padding(
                        padding: const EdgeInsets.only(top: 1.5),
                        child: Icon(
                          LucideIcons.triangleAlert,
                          size: 12.5,
                          color: kb.warning,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          '已有 $historyOmitted 轮较早对话超出原文窗口，建议压缩保留要点',
                          textAlign: TextAlign.start,
                          style: kb.uiTextStyle(
                            fontSize: 11.5,
                            height: 1.45,
                            color: kb.fg,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (lastCompaction != null) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  '上次压缩：涵盖 ${_readInt(lastCompaction, 'compactedTurns')} 轮 · 释放约 ${formatAgentTokens(_readInt(lastCompaction, 'savedTokensEstimate'))} tokens',
                  textAlign: TextAlign.start,
                  style: kb.uiTextStyle(
                    fontSize: 11.5,
                    height: 1.4,
                    color: kb.ink2,
                  ),
                ),
              ],
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
              ),
              Text(
                '模型请求 $modelRequests 次 · 工具调用 $toolCalls 次 · 用时 ${formatAgentSessionDuration(activeMillis)} · ${tasks.length} 个任务',
                key: const ValueKey('agent-session-usage-footer'),
                textAlign: TextAlign.start,
                style: kb
                    .uiTextStyle(fontSize: 11, height: 1.45, color: kb.ink3)
                    .copyWith(
                      fontFeatures: const <FontFeature>[
                        FontFeature.tabularFigures(),
                      ],
                    ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
              ),
              if (live.compacting)
                Row(
                  key: const ValueKey('agent-context-meter-compacting-status'),
                  children: <Widget>[
                    KbSpinner(color: kb.ink2, label: '正在压缩较早上下文'),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '正在压缩较早上下文…',
                        textAlign: TextAlign.start,
                        style: kb.uiTextStyle(fontSize: 11.5, color: kb.ink2),
                      ),
                    ),
                  ],
                )
              else if (eligibility.canCompact)
                _GhostCompactShortcutRow(
                  onTap: () {
                    onClose();
                    live.onPrefillCompact?.call();
                  },
                )
              else
                Text(
                  eligibility.reason ?? '当前暂无可压缩的对话历史',
                  key: const ValueKey('agent-compaction-disabled-reason'),
                  textAlign: TextAlign.start,
                  style: kb.uiTextStyle(
                    fontSize: 11,
                    height: 1.45,
                    color: kb.ink3,
                  ),
                ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildPromptCacheSection(KbTokens kb, AgentPromptCacheUsage cache) {
    final hasHits = cache.cachedTokens > 0;
    final hitRate = cache.hitRatePercent;
    final highHit = hitRate >= 50;
    final rateColor = !hasHits
        ? kb.ink2
        : highHit
        ? kb.success
        : kb.ink;
    final latestRate = cache.latestHitRatePercent;
    final subtitle = hasHits
        ? '本会话已命中 ${formatAgentTokens(cache.cachedTokens)} / ${formatAgentTokens(cache.inputTokens)} 输入${latestRate != null ? '（最近 $latestRate%）' : ''}'
        : '本会话已统计 ${formatAgentTokens(cache.inputTokens)} 输入 · 尚无缓存命中';

    return Column(
      key: const ValueKey('agent-prompt-cache-section'),
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            if (hasHits) ...<Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: highHit ? kb.success : kb.ink2,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
            ],
            Expanded(
              child: Text(
                '缓存命中率',
                textAlign: TextAlign.start,
                style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
              ),
            ),
            Text(
              hasHits ? '$hitRate%' : '0% · 未命中',
              key: const ValueKey('agent-prompt-cache-rate'),
              textAlign: TextAlign.end,
              style: kb
                  .monoTextStyle(
                    fontSize: 12,
                    fontWeight: hasHits ? FontWeight.w600 : FontWeight.w500,
                    color: rateColor,
                  )
                  .copyWith(
                    fontFeatures: const <FontFeature>[
                      FontFeature.tabularFigures(),
                    ],
                  ),
            ),
          ],
        ),
        if (hasHits) ...<Widget>[
          const SizedBox(height: 6),
          ClipRRect(
            key: const ValueKey('agent-prompt-cache-bar'),
            borderRadius: BorderRadius.circular(999),
            child: SizedBox(
              height: 3,
              child: Stack(
                fit: StackFit.expand,
                children: <Widget>[
                  ColoredBox(color: kb.well),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: FractionallySizedBox(
                      widthFactor: (cache.cachedTokens / cache.inputTokens)
                          .clamp(0.0, 1.0),
                      child: ColoredBox(color: highHit ? kb.success : kb.ink2),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 5),
        Tooltip(
          message: subtitle,
          child: Text(
            subtitle,
            key: const ValueKey('agent-prompt-cache-subtitle'),
            textAlign: TextAlign.start,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.tabularTextStyle(
              fontSize: 11,
              height: 1.4,
              color: kb.ink2,
            ),
          ),
        ),
      ],
    );
  }

  Widget _breakdownRow(KbTokens kb, String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2.5),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              label,
              textAlign: TextAlign.start,
              style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
            ),
          ),
          const SizedBox(width: 8),
          Text(
            value,
            textAlign: TextAlign.end,
            style: kb
                .monoTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: kb.ink,
                )
                .copyWith(
                  fontFeatures: const <FontFeature>[
                    FontFeature.tabularFigures(),
                  ],
                ),
          ),
        ],
      ),
    );
  }
}

class _GhostCompactShortcutRow extends StatefulWidget {
  const _GhostCompactShortcutRow({required this.onTap});

  final VoidCallback onTap;

  @override
  State<_GhostCompactShortcutRow> createState() =>
      _GhostCompactShortcutRowState();
}

class _GhostCompactShortcutRowState extends State<_GhostCompactShortcutRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        key: const ValueKey('agent-context-meter-compact-shortcut'),
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
          decoration: BoxDecoration(
            color: _hovered ? kb.well : Colors.transparent,
            borderRadius: kb.borderRadiusRibbon,
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  '输入 /compact 压缩较早上下文',
                  textAlign: TextAlign.start,
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.ink2),
                ),
              ),
              const SizedBox(width: 4),
              Icon(LucideIcons.chevronRight, size: 13.5, color: kb.ink3),
            ],
          ),
        ),
      ),
    );
  }
}
