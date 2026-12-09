// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_compaction_status.dart';
import 'agent_context_meter_metrics.dart';
import 'agent_context_meter_panel.dart';
import 'agent_mobile_layout.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

export 'agent_context_meter_metrics.dart'
    show
        AgentContextMeterRingPainter,
        agentCompactionInstructionMaxLength,
        agentContextMeterColor,
        computeAgentContextPct,
        formatAgentSessionDuration,
        formatAgentTokens,
        resolveAgentCompactionEligibility;

/// Opens the native context-window telemetry & compaction sheet directly.
/// Reused by both [AgentContextMeter] and the mobile `[+]` composer sheet.
Future<void> showAgentContextMeterSheet(
  BuildContext context, {
  required AgentSnapshot? snapshot,
  bool compacting = false,
  bool autoCompacting = false,
  bool switching = false,
  bool hasPendingSubmission = false,
  VoidCallback? onPrefillCompact,
}) async {
  final effectiveAutoCompacting =
      autoCompacting || isAgentSnapshotAutoCompacting(snapshot);
  final state = ValueNotifier<AgentContextMeterLiveState>(
    AgentContextMeterLiveState(
      snapshot: snapshot,
      compacting: compacting,
      autoCompacting: effectiveAutoCompacting,
      switching: switching,
      hasPendingSubmission: hasPendingSubmission,
      onPrefillCompact: onPrefillCompact,
    ),
  );
  try {
    await showAgentAdaptiveSheet<void>(
      context: context,
      scrollable: true,
      contentPadding: const EdgeInsets.fromLTRB(16, 6, 16, 16),
      builder: (sheetContext) => AgentContextMeterPanel(
        stateListenable: state,
        onClose: () {
          if (sheetContext.mounted) {
            Navigator.of(sheetContext).pop();
          }
        },
      ),
    );
  } finally {
    state.dispose();
  }
}

/// Lean read-only Native telemetry popover/sheet for context window occupancy,
/// token breakdown, settled prompt-cache hit rate, session usage footer, and a
/// quiet ghost `/compact` shortcut row.
class AgentContextMeter extends StatefulWidget {
  const AgentContextMeter({
    super.key,
    required this.snapshot,
    this.compacting = false,
    this.autoCompacting = false,
    this.switching = false,
    this.hasPendingSubmission = false,
    this.onPrefillCompact,
    this.tight = false,
    this.showPercent = true,
  });

  final AgentSnapshot? snapshot;
  final bool compacting;
  final bool autoCompacting;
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
  late final ValueNotifier<AgentContextMeterLiveState> _liveState =
      ValueNotifier(_currentState());
  bool _hovered = false;

  bool get _effectiveAutoCompacting =>
      widget.autoCompacting || isAgentSnapshotAutoCompacting(widget.snapshot);

  AgentContextMeterLiveState _currentState() => AgentContextMeterLiveState(
    snapshot: widget.snapshot,
    compacting: widget.compacting,
    autoCompacting: _effectiveAutoCompacting,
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
      builder: (sheetContext) => AgentContextMeterPanel(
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
    final compact = agentUsesTouchUi(context) || isCompactViewport(context);
    final usage = widget.snapshot?.contextUsage;
    final pct = computeAgentContextPct(usage);
    final pctInt = (pct * 100).round();
    final pctLabel = '$pctInt%';
    final labelColor = pct > 0.9
        ? kb.danger
        : pct > 0.7
        ? kb.warning
        : kb.fgMuted;
    final autoCompacting = _effectiveAutoCompacting;
    final busy = widget.compacting || autoCompacting;
    final semanticsLabel = autoCompacting
        ? '正在自动压缩上下文…'
        : widget.compacting
        ? '正在压缩上下文…'
        : '上下文窗口 $pctLabel';
    final tooltipMessage = autoCompacting
        ? '正在自动压缩上下文…'
        : widget.compacting
        ? '正在压缩上下文…'
        : '上下文窗口 · $pctLabel';

    final trigger = ListenableBuilder(
      listenable: _popover,
      builder: (context, _) {
        return Semantics(
          button: true,
          label: semanticsLabel,
          child: Tooltip(
            message: _popover.isOpen ? '' : tooltipMessage,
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
                          child: AnimatedSwitcher(
                            duration: KbMotion.fastOf(context),
                            child: busy
                                ? Center(
                                    key: const ValueKey(
                                      'agent-context-meter-spinner',
                                    ),
                                    child: KbSpinner(
                                      color: autoCompacting
                                          ? kb.amber
                                          : kb.fgMuted,
                                      label: autoCompacting
                                          ? '正在自动压缩上下文…'
                                          : '正在压缩上下文…',
                                    ),
                                  )
                                : TweenAnimationBuilder<double>(
                                    key: const ValueKey(
                                      'agent-context-meter-ring-tween',
                                    ),
                                    tween: Tween<double>(end: pct),
                                    duration: KbMotion.panelOf(context),
                                    curve: KbMotion.easeOut,
                                    builder: (context, animatedPct, _) =>
                                        CustomPaint(
                                          key: const ValueKey(
                                            'agent-context-meter-ring',
                                          ),
                                          size: const Size.square(18),
                                          painter: AgentContextMeterRingPainter(
                                            pct: animatedPct,
                                            trackColor: kb.fgMuted.withValues(
                                              alpha: 0.2,
                                            ),
                                            progressColor:
                                                agentContextMeterColor(
                                                  kb,
                                                  animatedPct,
                                                ),
                                          ),
                                        ),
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
            child: AgentContextMeterPanel(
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
