// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../ui/core/ui_core.dart';
import 'workspace_shell.dart';

/// Hosts a right-hand contextual panel alongside [content]:
/// - On wide viewports (`>= narrowBreakpoint`), floats [panel] as a 26px
///   frosted [KbGlassPanel] beside [content] with an air gap (never blurring
///   over `EditorView`).
/// - On narrow viewports (`< narrowBreakpoint`), slides [panel] in from the
///   right with 28px left corners using WebView-safe [KbGlassPanel.reading]
///   (no [BackdropFilter]), [KbTokens.scrim], click-outside dismissal, and
///   Escape key dismissal.
///
/// Guardrail: [content] is never wrapped in Opacity/Scale/Clip animations so
/// embedded `WKWebView` / `AppKitView` / `AndroidViewSurface` hosts stay stable.
class WorkspaceContextPanelHost extends StatefulWidget {
  const WorkspaceContextPanelHost({
    super.key,
    required this.open,
    required this.content,
    required this.panel,
    required this.onDismiss,
    this.narrowBreakpoint = 760,
    this.wideWidth = 390,
    this.narrowWidth = 360,
    this.layout,
    this.divider,
    this.panelScope,
    this.dismissLabel,
  });

  final bool open;
  final Widget content;
  final Widget? panel;
  final VoidCallback onDismiss;
  final double narrowBreakpoint;
  final double wideWidth;
  final double narrowWidth;
  final ({bool docked, double width})? layout;
  final Widget? divider;
  final Object? panelScope;
  final String? dismissLabel;

  @override
  State<WorkspaceContextPanelHost> createState() =>
      _WorkspaceContextPanelHostState();
}

class _WorkspaceContextPanelHostState extends State<WorkspaceContextPanelHost> {
  static const double _dockedGap = 10.0;

  // Keeps an open context panel mounted when resizing across docked/drawer.
  final _panelSlotKey = GlobalKey();
  Widget? _exitingPanel;

  @override
  void didUpdateWidget(WorkspaceContextPanelHost oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.panelScope != oldWidget.panelScope || widget.open) {
      _exitingPanel = null;
    } else if (oldWidget.open) {
      _exitingPanel = oldWidget.panel;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final activePanel = widget.open ? widget.panel : _exitingPanel;
    final viewportWidth = MediaQuery.sizeOf(context).width;
    final docked =
        widget.layout?.docked ?? viewportWidth >= widget.narrowBreakpoint;
    final width =
        widget.layout?.width ??
        (docked
            ? (viewportWidth < 1040
                  ? (viewportWidth * 0.37).clamp(
                      widget.wideWidth.clamp(0.0, 300.0),
                      widget.wideWidth,
                    )
                  : widget.wideWidth)
            : widget.narrowWidth.clamp(
                0.0,
                (viewportWidth - 32).clamp(0.0, widget.narrowWidth),
              ));
    final modal = !docked && widget.open;
    final content = ExcludeSemantics(
      excluding: modal,
      child: ExcludeFocus(excluding: modal, child: widget.content),
    );
    final panelSlot = activePanel == null
        ? null
        : KeyedSubtree(key: _panelSlotKey, child: activePanel);
    final panel = panelSlot == null
        ? null
        : IgnorePointer(
            ignoring: !widget.open,
            child: ExcludeSemantics(
              excluding: !widget.open,
              child: ExcludeFocus(
                excluding: !widget.open,
                child: docked
                    // Docked beside content (never overlapping EditorView): floating 26px glass.
                    ? Padding(
                        padding: const EdgeInsets.fromLTRB(
                          0,
                          kWorkspaceFloatingMargin,
                          kWorkspaceFloatingMargin,
                          kWorkspaceFloatingMargin,
                        ),
                        child: KbGlassPanel(
                          material: KbGlassMaterial.glass,
                          radius: kb.radiusPanel,
                          child: panelSlot,
                        ),
                      )
                    : CallbackShortcuts(
                        bindings: {
                          const SingleActivator(LogicalKeyboardKey.escape):
                              widget.onDismiss,
                        },
                        child: FocusScope(
                          autofocus: modal,
                          child: Focus(
                            autofocus: modal,
                            // Slide-over drawer may overlay EditorView: WebView-safe readingSurface.
                            child: KbGlassPanel.reading(
                              key: const ValueKey('context-panel-drawer'),
                              borderRadius: BorderRadius.horizontal(
                                left: Radius.circular(kb.radiusHeroPanel),
                              ),
                              shadows: kb.shadowOverlay,
                              child: SafeArea(top: false, child: panelSlot),
                            ),
                          ),
                        ),
                      ),
              ),
            ),
          );
    final dockedTotalWidth = width + kWorkspaceFloatingMargin;
    return KbPanelTransition(
      open: widget.open,
      child: content,
      onHidden: () {
        if (mounted && !widget.open && _exitingPanel != null) {
          setState(() => _exitingPanel = null);
        }
      },
      builder: (context, progress, main) {
        final showPanel = panel != null && (widget.open || progress > 0);
        final visibleWidth =
            progress * (docked ? dockedTotalWidth + _dockedGap : width);
        return Stack(
          fit: StackFit.expand,
          children: [
            Positioned.fill(
              right: docked && showPanel ? visibleWidth : 0,
              child: main!,
            ),
            if (showPanel) ...[
              if (!docked)
                Positioned.fill(
                  child: IgnorePointer(
                    ignoring: !widget.open,
                    child: ModalBarrier(
                      key: const ValueKey('context-panel-scrim'),
                      color: kb.scrim.withValues(alpha: kb.scrim.a * progress),
                      onDismiss: widget.onDismiss,
                      semanticsLabel:
                          widget.dismissLabel ??
                          MaterialLocalizations.of(context)
                              .modalBarrierDismissLabel,
                    ),
                  ),
                ),
              Positioned(
                top: 0,
                bottom: 0,
                right: docked
                    ? visibleWidth - dockedTotalWidth - _dockedGap
                    : visibleWidth - width,
                width: docked ? dockedTotalWidth : width,
                child: panel,
              ),
              if (docked && widget.open && widget.divider != null)
                Positioned(
                  top: kWorkspaceFloatingMargin,
                  bottom: kWorkspaceFloatingMargin,
                  right: visibleWidth - _dockedGap,
                  width: _dockedGap,
                  child: widget.divider!,
                ),
            ],
          ],
        );
      },
    );
  }
}
