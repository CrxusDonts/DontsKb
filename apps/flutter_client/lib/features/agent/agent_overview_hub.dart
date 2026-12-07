import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_mobile_layout.dart';
import 'agent_overview_hub_panel.dart';
import 'agent_overview_summary.dart';
import 'agent_ui_kit.dart';

/// Top-right 「概览」 (Overview) hub hosting a WebView-safe desktop
/// [ShadPopover] (`>= 680px`) or Native mobile Bottom Sheet (`< 680px`).
///
/// Platform View Guardrail:
/// Whenever [avoidBackdropBlur] is `true` (`workspaceOpen || isCompanion`),
/// the desktop popover strictly uses blur-free [KbGlassPanel.reading] so
/// embedded `WKWebView` / `AppKitView` / `AndroidViewSurface` views never suffer
/// backdrop blur compositing artifacts.
class AgentOverviewHub extends StatefulWidget {
  const AgentOverviewHub({
    super.key,
    required this.summary,
    required this.workspaceOpen,
    required this.avoidBackdropBlur,
    required this.onOpenReview,
    required this.onOpenOutputsOrFiles,
    required this.onOpenTerminal,
    required this.onOpenTrace,
    required this.onOpenSubagent,
    required this.onOpenSkills,
    required this.onOpenConnections,
    required this.onOpenSchedules,
    required this.onOpenSettings,
    this.onLocatePendingOther,
    this.onCloseWorkspace,
    this.activeSubagent,
    this.companion = false,
    this.iconOnly = false,
    this.narrowBadge = false,
    this.dockedMode = false,
    this.dockedOpen = false,
    this.onToggleDocked,
  });

  final AgentOverviewSummary summary;
  final bool workspaceOpen;
  final bool avoidBackdropBlur;
  final void Function(String taskId, String proposalId) onOpenReview;
  final void Function(String taskId, String proposalId)? onLocatePendingOther;
  final void Function(String taskId, {required bool openOutputs})
  onOpenOutputsOrFiles;
  final ValueChanged<String> onOpenTerminal;
  final ValueChanged<String> onOpenTrace;
  final void Function(String taskId, String childId) onOpenSubagent;
  final VoidCallback onOpenSkills;
  final VoidCallback onOpenConnections;
  final VoidCallback onOpenSchedules;
  final VoidCallback onOpenSettings;
  final VoidCallback? onCloseWorkspace;
  final ({String taskId, String childId})? activeSubagent;
  final bool companion;
  final bool iconOnly;
  final bool narrowBadge;
  final bool dockedMode;
  final bool dockedOpen;
  final VoidCallback? onToggleDocked;

  @override
  State<AgentOverviewHub> createState() => _AgentOverviewHubState();
}

class _AgentOverviewHubState extends State<AgentOverviewHub> {
  final _popoverController = ShadPopoverController();
  bool _popoverOpen = false;
  bool _sheetOpen = false;

  @override
  void initState() {
    super.initState();
    _popoverController.addListener(_syncPopoverOpen);
  }

  @override
  void didUpdateWidget(covariant AgentOverviewHub oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.dockedMode &&
        !oldWidget.dockedMode &&
        _popoverController.isOpen) {
      _popoverController.hide();
    }
  }

  @override
  void dispose() {
    _popoverController
      ..removeListener(_syncPopoverOpen)
      ..dispose();
    super.dispose();
  }

  void _syncPopoverOpen() {
    final next = _popoverController.isOpen;
    if (next != _popoverOpen && mounted) {
      setState(() => _popoverOpen = next);
    }
  }

  void _closeOverlay(BuildContext? sheetContext) {
    if (sheetContext != null) {
      Navigator.of(sheetContext).pop();
    } else {
      _popoverController.hide();
    }
  }

  Future<void> _openMobileSheet(BuildContext context) async {
    if (_sheetOpen) return;
    setState(() => _sheetOpen = true);
    try {
      await showKbBottomSheet<void>(
        context: context,
        builder: (sheetContext) {
          final size = MediaQuery.sizeOf(sheetContext);
          return ensureKbShadTheme(
            sheetContext,
            child: SafeArea(
              top: false,
              child: ConstrainedBox(
                constraints: BoxConstraints(maxHeight: size.height * 0.78),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    const KbSheetGrabber(),
                    Flexible(
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(10, 0, 10, 12),
                        child: AgentOverviewPanelContent(
                          summary: widget.summary,
                          workspaceOpen: widget.workspaceOpen,
                          mobileSheet: true,
                          activeSubagent: widget.activeSubagent,
                          onDismiss: () => _closeOverlay(sheetContext),
                          onOpenReview: widget.onOpenReview,
                          onLocatePendingOther: widget.onLocatePendingOther,
                          onOpenOutputsOrFiles: widget.onOpenOutputsOrFiles,
                          onOpenTerminal: widget.onOpenTerminal,
                          onOpenTrace: widget.onOpenTrace,
                          onOpenSubagent: widget.onOpenSubagent,
                          onOpenSkills: widget.onOpenSkills,
                          onOpenConnections: widget.onOpenConnections,
                          onOpenSchedules: widget.onOpenSchedules,
                          onOpenSettings: widget.onOpenSettings,
                          onCloseWorkspace: widget.onCloseWorkspace,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      );
    } finally {
      if (mounted) setState(() => _sheetOpen = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final compact =
        agentIsCompactMobile(context) || isCompactViewport(context);
    final useDockedToggle =
        !compact && widget.dockedMode && widget.onToggleDocked != null;
    final trigger = AgentOverviewTrigger(
      key: const ValueKey('agent-overview-trigger'),
      summary: widget.summary,
      popoverOpen: compact
          ? _sheetOpen
          : (useDockedToggle ? widget.dockedOpen : _popoverOpen),
      workspaceOpen: widget.workspaceOpen,
      compact: compact,
      iconOnly: widget.iconOnly,
      narrowBadge: compact || widget.companion || widget.narrowBadge,
      dockedMode: useDockedToggle,
      onTap: compact
          ? () => unawaited(_openMobileSheet(context))
          : (useDockedToggle
                ? widget.onToggleDocked!
                : _popoverController.toggle),
    );

    if (compact || useDockedToggle) {
      return trigger;
    }

    final kb = context.kb;
    final viewportWidth = MediaQuery.sizeOf(context).width;
    final popoverWidth = widget.companion
        ? (viewportWidth - 24).clamp(240.0, 300.0)
        : 320.0;

    return ShadPopover(
      controller: _popoverController,
      closeOnTapOutside: true,
      anchor: const ShadAnchorAuto(
        offset: Offset(0, 8),
        followerAnchor: Alignment.bottomLeft,
        targetAnchor: Alignment.bottomRight,
        fallback: ShadAnchorAuto(
          offset: Offset(0, -8),
          followerAnchor: Alignment.topLeft,
          targetAnchor: Alignment.topRight,
        ),
      ),
      effects: KbMotion.overlayInEffects(context),
      reverseDuration: KbMotion.overlayOf(context),
      padding: EdgeInsets.zero,
      shadows: const <BoxShadow>[],
      decoration: const ShadDecoration(
        color: Colors.transparent,
        border: ShadBorder.none,
        shadows: <BoxShadow>[],
      ),
      popover: (_) {
        final content = Material(
          color: Colors.transparent,
          child: AgentOverviewPanelContent(
            summary: widget.summary,
            workspaceOpen: widget.workspaceOpen,
            mobileSheet: false,
            activeSubagent: widget.activeSubagent,
            onDismiss: () => _closeOverlay(null),
            onOpenReview: widget.onOpenReview,
            onLocatePendingOther: widget.onLocatePendingOther,
            onOpenOutputsOrFiles: widget.onOpenOutputsOrFiles,
            onOpenTerminal: widget.onOpenTerminal,
            onOpenTrace: widget.onOpenTrace,
            onOpenSubagent: widget.onOpenSubagent,
            onOpenSkills: widget.onOpenSkills,
            onOpenConnections: widget.onOpenConnections,
            onOpenSchedules: widget.onOpenSchedules,
            onOpenSettings: widget.onOpenSettings,
            onCloseWorkspace: widget.onCloseWorkspace,
          ),
        );
        if (widget.avoidBackdropBlur) {
          return KbGlassPanel.reading(
            key: const ValueKey('agent-overview-popover-surface'),
            width: popoverWidth,
            radius: kb.radiusPanel,
            shadows: kb.shadowOverlay,
            padding: const EdgeInsets.all(8),
            child: content,
          );
        }
        return KbGlassPanel.chrome(
          key: const ValueKey('agent-overview-popover-surface'),
          width: popoverWidth,
          radius: kb.radiusPanel,
          shadows: kb.shadowOverlay,
          padding: const EdgeInsets.all(8),
          child: content,
        );
      },
      child: trigger,
    );
  }
}

/// Top-right 「概览」 capsule trigger supporting all four visual states
/// (`idle-empty`, `idle`, `attention`, `active`).
class AgentOverviewTrigger extends StatefulWidget {
  const AgentOverviewTrigger({
    super.key,
    required this.summary,
    required this.popoverOpen,
    required this.workspaceOpen,
    required this.onTap,
    this.compact = false,
    this.iconOnly = false,
    this.narrowBadge = false,
    this.dockedMode = false,
  });

  final AgentOverviewSummary summary;
  final bool popoverOpen;
  final bool workspaceOpen;
  final VoidCallback onTap;
  final bool compact;
  final bool iconOnly;
  final bool narrowBadge;
  final bool dockedMode;

  @override
  State<AgentOverviewTrigger> createState() => _AgentOverviewTriggerState();
}

class _AgentOverviewTriggerState extends State<AgentOverviewTrigger> {
  bool _hovered = false;
  bool _pressed = false;

  String get _semanticLabel {
    final s = widget.summary;
    if (s.totalPendingCount > 0) {
      return '概览，${s.totalPendingCount} 项待确认';
    }
    if (s.runningSubagentCount > 0 && s.runningCommandCount == 0) {
      return '概览，${s.runningSubagentCount} 个子智能体运行中';
    }
    if (s.runningActivityCount > 0) {
      return '概览，${s.runningActivityCount} 项运行中';
    }
    return '概览';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final s = widget.summary;
    final reduced = KbMotion.isReduced(context);
    final hasPending = s.totalPendingCount > 0;
    final hasRunning = !hasPending && s.runningActivityCount > 0;
    final isEmpty = s.isEmpty;

    final Color bg;
    if (widget.workspaceOpen && !widget.popoverOpen) {
      bg = kb.well;
    } else if (_hovered || _pressed) {
      bg = Color.alphaBlend(kb.hover, kb.glassFallback);
    } else {
      bg = kb.glassFallback;
    }

    final Color borderColor;
    final double borderWidth;
    if (hasPending) {
      borderColor = kb.amber.withValues(alpha: 0.35);
      borderWidth = 1.0;
    } else if (widget.popoverOpen) {
      borderColor = kb.amber.withValues(alpha: 0.30);
      borderWidth = 1.0;
    } else {
      borderColor = kb.rimFlat;
      borderWidth = 0.5;
    }

    final iconColor = widget.popoverOpen || widget.workspaceOpen
        ? kb.amber
        : kb.ink2;
    final textColor = isEmpty && !widget.popoverOpen && !_hovered
        ? kb.ink2
        : kb.ink;

    final String labelText;
    if (hasPending) {
      labelText = '概览 · ${s.totalPendingCount}';
    } else if (hasRunning && !widget.narrowBadge) {
      labelText = '概览 · ${s.runningActivityCount} 运行中';
    } else {
      labelText = '概览';
    }

    final minHeight = widget.compact ? 44.0 : 32.0;
    final transparentIdleIcon =
        widget.compact &&
        widget.iconOnly &&
        !widget.workspaceOpen &&
        !widget.popoverOpen &&
        !_hovered &&
        !_pressed;

    return Semantics(
      button: true,
      expanded: widget.popoverOpen,
      selected: widget.workspaceOpen || widget.popoverOpen,
      label: _semanticLabel,
      child: Tooltip(
        message: _semanticLabel,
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
            onTap: widget.onTap,
            child: AnimatedScale(
              scale: _pressed && !reduced ? 0.97 : 1.0,
              duration: KbMotion.pressOf(context),
              curve: KbMotion.curve,
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                constraints: BoxConstraints(
                  minHeight: minHeight,
                  minWidth: widget.compact
                      ? 44.0
                      : (widget.iconOnly ? 32.0 : 0),
                ),
                padding: EdgeInsets.symmetric(
                  horizontal: widget.iconOnly ? 8 : (widget.compact ? 10 : 11),
                  vertical: widget.compact ? 6 : 5,
                ),
                decoration: BoxDecoration(
                  color: transparentIdleIcon ? Colors.transparent : bg,
                  borderRadius: kb.borderRadiusFull,
                  border: transparentIdleIcon
                      ? null
                      : Border.all(color: borderColor, width: borderWidth),
                ),
                child: Center(
                  widthFactor: 1,
                  heightFactor: 1,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (hasPending) ...<Widget>[
                        KbBreathingDot(
                          color: kb.amber,
                          size: 6,
                          breathing: false,
                        ),
                        const SizedBox(width: 6),
                      ] else if (hasRunning) ...<Widget>[
                        KbBreathingDot(
                          color: kb.amber,
                          size: 6,
                          breathing: true,
                        ),
                        const SizedBox(width: 6),
                      ],
                      Icon(LucideIcons.layoutGrid, size: 14, color: iconColor),
                      if (!widget.iconOnly) ...<Widget>[
                        const SizedBox(width: 6),
                        Text(
                          labelText,
                          maxLines: 1,
                          softWrap: false,
                          style: kb.tabularTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: textColor,
                          ),
                        ),
                        const SizedBox(width: 4),
                        if (widget.dockedMode)
                          Icon(
                            widget.popoverOpen
                                ? LucideIcons.panelRightClose
                                : LucideIcons.panelRightOpen,
                            size: 13,
                            color: iconColor,
                          )
                        else
                          AnimatedRotation(
                            turns: widget.popoverOpen ? 0.5 : 0.0,
                            duration: KbMotion.fastOf(context),
                            curve: KbMotion.curve,
                            child: Icon(
                              LucideIcons.chevronDown,
                              size: 12,
                              color: kb.ink2,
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
      ),
    );
  }
}
