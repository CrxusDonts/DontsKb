import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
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
    required this.onCompact,
  });

  final AgentSnapshot? snapshot;
  final bool compacting;
  final bool switching;
  final bool hasPendingSubmission;
  final Future<Map<String, dynamic>?> Function({String? instruction})?
  onCompact;
}

/// Unified Cuelark-aligned context window meter, token breakdown, built-in
/// compaction form, and session usage footer for the Agent composer toolbar.
class AgentContextMeter extends StatefulWidget {
  const AgentContextMeter({
    super.key,
    required this.snapshot,
    this.compacting = false,
    this.switching = false,
    this.hasPendingSubmission = false,
    this.onCompact,
    this.tight = false,
    this.showPercent = true,
  });

  final AgentSnapshot? snapshot;
  final bool compacting;
  final bool switching;
  final bool hasPendingSubmission;
  final Future<Map<String, dynamic>?> Function({String? instruction})?
  onCompact;
  final bool tight;
  final bool showPercent;

  @override
  State<AgentContextMeter> createState() => _AgentContextMeterState();
}

class _GuardedPopoverController extends ShadPopoverController {
  _GuardedPopoverController(this._canClose);

  final bool Function() _canClose;

  @override
  void hide() {
    if (!_canClose()) return;
    super.hide();
  }

  void forceHide() => super.hide();
}

class _AgentContextMeterState extends State<AgentContextMeter> {
  late final _popover = _GuardedPopoverController(
    () => !widget.compacting && !_submitting,
  );
  late final ValueNotifier<_MeterLiveState> _liveState = ValueNotifier(
    _currentState(),
  );
  bool _hovered = false;
  bool _submitting = false;

  _MeterLiveState _currentState() => _MeterLiveState(
    snapshot: widget.snapshot,
    compacting: widget.compacting,
    switching: widget.switching,
    hasPendingSubmission: widget.hasPendingSubmission,
    onCompact: widget.onCompact,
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

  void _setSubmitting(bool value) {
    if (_submitting == value || !mounted) return;
    setState(() => _submitting = value);
  }

  Future<void> _openCompactSheet(BuildContext context) async {
    await showAgentAdaptiveSheet<void>(
      context: context,
      scrollable: true,
      contentPadding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
      builder: (sheetContext) => _AgentContextMeterPanel(
        stateListenable: _liveState,
        onSubmittingChanged: _setSubmitting,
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
    final busy = widget.compacting || _submitting;

    final trigger = Semantics(
      button: true,
      label: '上下文窗口 $pctLabel',
      child: Tooltip(
        message: '上下文窗口 · $pctLabel',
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
                if (compact) {
                  _openCompactSheet(context);
                } else if (!busy) {
                  _popover.toggle();
                }
              },
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                height: 28,
                padding: EdgeInsets.symmetric(
                  horizontal: widget.showPercent ? (widget.tight ? 5 : 6) : 5,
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
                              key: const ValueKey('agent-context-meter-ring'),
                              size: const Size.square(18),
                              painter: AgentContextMeterRingPainter(
                                pct: pct,
                                trackColor: kb.fgMuted.withValues(alpha: 0.2),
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

    if (compact) return trigger;

    return ShadPopover(
      controller: _popover,
      closeOnTapOutside: true,
      anchor: const ShadAnchorAuto(
        offset: Offset(0, -6),
        followerAnchor: Alignment.topCenter,
        targetAnchor: Alignment.topCenter,
        fallback: ShadAnchorAuto(
          offset: Offset(0, 6),
          followerAnchor: Alignment.bottomCenter,
          targetAnchor: Alignment.bottomCenter,
        ),
      ),
      padding: const EdgeInsets.all(14),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(
          radius: kb.borderRadiusCard,
          color: kb.line,
          width: 1,
        ),
      ),
      popover: (popoverContext) => ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: 324,
          maxHeight: (MediaQuery.sizeOf(popoverContext).height - 96).clamp(
            240.0,
            520.0,
          ),
        ),
        child: SingleChildScrollView(
          child: SizedBox(
            width: 324,
            child: _AgentContextMeterPanel(
              stateListenable: _liveState,
              onSubmittingChanged: _setSubmitting,
              onClose: _popover.forceHide,
            ),
          ),
        ),
      ),
      child: trigger,
    );
  }
}

class _AgentContextMeterPanel extends StatefulWidget {
  const _AgentContextMeterPanel({
    required this.stateListenable,
    required this.onSubmittingChanged,
    required this.onClose,
  });

  final ValueNotifier<_MeterLiveState> stateListenable;
  final ValueChanged<bool> onSubmittingChanged;
  final VoidCallback onClose;

  @override
  State<_AgentContextMeterPanel> createState() =>
      _AgentContextMeterPanelState();
}

class _AgentContextMeterPanelState extends State<_AgentContextMeterPanel> {
  final _input = TextEditingController();
  bool _submitting = false;
  String? _error;

  int get _trimmedLength => _input.text.trim().runes.length;
  bool get _tooLong => _trimmedLength > agentCompactionInstructionMaxLength;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _submit(_MeterLiveState live) async {
    final composing = _input.value.composing;
    if (_submitting ||
        live.compacting ||
        _tooLong ||
        live.onCompact == null ||
        (composing.isValid && !composing.isCollapsed)) {
      return;
    }
    final trimmed = _input.text.trim();
    setState(() {
      _submitting = true;
      _error = null;
    });
    widget.onSubmittingChanged(true);
    try {
      final result = await live.onCompact!(
        instruction: trimmed.isEmpty ? null : trimmed,
      );
      if (!mounted) return;
      widget.onSubmittingChanged(false);
      _input.clear();
      setState(() {
        _submitting = false;
        _error = null;
      });
      widget.onClose();
      if (result != null && mounted) {
        final turns = result['compactedTurns'];
        showKbToast(
          context,
          turns is int && turns > 0 ? '已压缩较早上下文（涵盖 $turns 轮）' : '已压缩较早上下文',
          tone: KbStatusTone.success,
        );
      }
    } catch (error) {
      if (!mounted) return;
      widget.onSubmittingChanged(false);
      setState(() {
        _submitting = false;
        _error = switch (error) {
          ApiException(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          StateError(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          _ => '压缩上下文失败，请重试。',
        };
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return PopScope(
      canPop: !_submitting,
      child: ValueListenableBuilder<_MeterLiveState>(
        valueListenable: widget.stateListenable,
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

          final busy = _submitting || live.compacting;
          final eligibility = resolveAgentCompactionEligibility(
            snapshot,
            compacting: busy,
            switching: live.switching,
            hasPendingSubmission: live.hasPendingSubmission,
            hasHandler: live.onCompact != null,
          );
          final showForm = eligibility.canCompact || busy;
          final canSubmit = eligibility.canCompact && !busy && !_tooLong;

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
                  height: 6,
                  child: Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      ColoredBox(color: kb.fgMuted.withValues(alpha: 0.14)),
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
                  style: kb.uiTextStyle(
                    fontSize: 11,
                    height: 1.4,
                    color: kb.fgFaint,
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
              if (historyOmitted > 0) ...<Widget>[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: kb.warning.withValues(alpha: 0.1),
                    borderRadius: kb.borderRadiusControl,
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
                  style: kb.uiTextStyle(
                    fontSize: 11.5,
                    height: 1.4,
                    color: kb.fgMuted,
                  ),
                ),
              ],
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Divider(height: 1, thickness: 1, color: kb.line),
              ),
              if (showForm) ...<Widget>[
                Text(
                  '保留重点（可选）',
                  style: kb.uiTextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
                  ),
                ),
                const SizedBox(height: 6),
                TextField(
                  key: const ValueKey('agent-compaction-instruction-input'),
                  controller: _input,
                  readOnly: busy,
                  maxLines: 1,
                  textInputAction: TextInputAction.done,
                  style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                  decoration: InputDecoration(
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    hintText: '例如：保留接口与架构决策',
                    hintStyle: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                    helperText: _trimmedLength > 0
                        ? '$_trimmedLength / $agentCompactionInstructionMaxLength'
                        : null,
                    errorText: _tooLong
                        ? '保留重点最多 $agentCompactionInstructionMaxLength 个字符'
                        : null,
                  ),
                  onChanged: (_) => setState(() => _error = null),
                  onSubmitted: (_) => _submit(live),
                ),
                if (_error case final message?)
                  KbBanner(
                    message: message,
                    tone: KbStatusTone.danger,
                    margin: const EdgeInsets.only(top: 8),
                    rounded: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 7,
                    ),
                  ),
                const SizedBox(height: 8),
                ShadButton(
                  key: const ValueKey('agent-compaction-confirm-button'),
                  size: ShadButtonSize.sm,
                  enabled: canSubmit,
                  onPressed: canSubmit ? () => _submit(live) : null,
                  child: KbBusyLabel(
                    busy: busy,
                    label: '压缩上下文',
                    busyLabel: '正在压缩',
                  ),
                ),
              ] else ...<Widget>[
                Text(
                  eligibility.reason ?? '当前暂无可压缩的对话历史',
                  key: const ValueKey('agent-compaction-disabled-reason'),
                  style: kb.uiTextStyle(
                    fontSize: 11.5,
                    height: 1.45,
                    color: kb.fgMuted,
                  ),
                ),
              ],
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Divider(height: 1, thickness: 1, color: kb.line),
              ),
              Text(
                '模型请求 $modelRequests 次 · 工具调用 $toolCalls 次 · 用时 ${formatAgentSessionDuration(activeMillis)} · ${tasks.length} 个任务',
                key: const ValueKey('agent-session-usage-footer'),
                style: kb
                    .uiTextStyle(fontSize: 11, height: 1.45, color: kb.fgFaint)
                    .copyWith(
                      fontFeatures: const <FontFeature>[
                        FontFeature.tabularFigures(),
                      ],
                    ),
              ),
            ],
          );
        },
      ),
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
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          ),
          Text(
            value,
            style: kb
                .monoTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: kb.fg,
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
