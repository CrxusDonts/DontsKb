// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_shell.dart';

/// Hosts a contextual companion panel alongside [content]:
/// - On `desktop` (`>= narrowBreakpoint`): floats [panel] as a 26px frosted
///   [KbGlassPanel] beside [content] with an air gap (never blurring over
///   `EditorView`).
/// - On `foldableWide` (`>= 720dp` touch): docks [panel] as a 360dp right split
///   using WebView-safe [KbGlassPanel.reading] (zero [BackdropFilter]).
/// - On `compact` / `foldablePortrait` (`< 720dp` touch or `< 680dp` narrow):
///   slides [panel] up as a full-width draggable Bottom Sheet (`~88%` viewport
///   height, top 28px corners + grabber, swipe-down/scrim/Esc dismiss) using
///   WebView-safe [KbGlassPanel.reading] (NEVER [BackdropFilter] over `EditorView`).
/// - On narrow desktop (`680 <= width < narrowBreakpoint`): slides [panel] in
///   from the right with 28px left corners using [KbGlassPanel.reading].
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
  static const double _mobileSheetHeightFactor = 0.88;

  // Keeps an open context panel mounted when resizing across sheet/drawer/docked.
  final _panelSlotKey = GlobalKey();
  Widget? _exitingPanel;
  double _sheetDragOffset = 0.0;

  @override
  void didUpdateWidget(WorkspaceContextPanelHost oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.panelScope != oldWidget.panelScope || widget.open) {
      _exitingPanel = null;
      if (widget.open != oldWidget.open) {
        _sheetDragOffset = 0.0;
      }
    } else if (oldWidget.open) {
      _exitingPanel = oldWidget.panel;
      _sheetDragOffset = 0.0;
    }
  }

  void _handleSheetDragUpdate(DragUpdateDetails details) {
    if (!widget.open) return;
    final next = (_sheetDragOffset + details.delta.dy).clamp(0.0, 480.0);
    if ((next - _sheetDragOffset).abs() >= 0.5) {
      setState(() => _sheetDragOffset = next);
    }
  }

  void _handleSheetDragEnd(DragEndDetails details, double sheetHeight) {
    if (!widget.open) return;
    final velocity = details.primaryVelocity ?? 0.0;
    final shouldDismiss =
        velocity > 360 || _sheetDragOffset > (sheetHeight * 0.18).clamp(72.0, 140.0);
    setState(() => _sheetDragOffset = 0.0);
    if (shouldDismiss) {
      widget.onDismiss();
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final activePanel = widget.open ? widget.panel : _exitingPanel;
    final viewport = MediaQuery.sizeOf(context);
    final viewportWidth = viewport.width;
    final viewportHeight = viewport.height;
    final mode = workspaceViewportModeOf(context);
    final isMobileSheet =
        (mode == WorkspaceViewportMode.compact ||
            mode == WorkspaceViewportMode.foldablePortrait) &&
        widget.layout?.docked != true;
    final isFoldableSplit = mode == WorkspaceViewportMode.foldableWide;
    final docked =
        !isMobileSheet &&
        (widget.layout?.docked ??
            (isFoldableSplit ? true : viewportWidth >= widget.narrowBreakpoint));
    final width =
        widget.layout?.width ??
        (isFoldableSplit
            ? (viewportWidth < 820
                  ? (viewportWidth * 0.44).clamp(300.0, 360.0)
                  : 360.0)
            : docked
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
    final sheetHeight = (viewportHeight * _mobileSheetHeightFactor).clamp(
      220.0,
      viewportHeight,
    );
    final modal = !docked && widget.open;
    final content = ExcludeSemantics(
      excluding: modal,
      child: ExcludeFocus(excluding: modal, child: widget.content),
    );
    final panelSlot = activePanel == null
        ? null
        : KeyedSubtree(key: _panelSlotKey, child: activePanel);

    Widget? buildSurface() {
      if (panelSlot == null) return null;
      if (docked) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(
            0,
            kWorkspaceFloatingMargin,
            kWorkspaceFloatingMargin,
            kWorkspaceFloatingMargin,
          ),
          child: isFoldableSplit
              // FoldableWide split obeys EditorView blur-free guardrail.
              ? KbGlassPanel.reading(
                  key: const ValueKey('context-panel-foldable-split'),
                  radius: kb.radiusPanel,
                  child: panelSlot,
                )
              // Desktop docked beside content (never overlapping EditorView).
              : KbGlassPanel(
                  material: KbGlassMaterial.glass,
                  radius: kb.radiusPanel,
                  child: panelSlot,
                ),
        );
      }
      if (isMobileSheet) {
        return CallbackShortcuts(
          bindings: <ShortcutActivator, VoidCallback>{
            const SingleActivator(LogicalKeyboardKey.escape): widget.onDismiss,
          },
          child: FocusScope(
            autofocus: modal,
            child: Focus(
              autofocus: modal,
              // Full-width bottom sheet may overlay EditorView: strictly blur-free readingSurface.
              child: KbGlassPanel.reading(
                key: const ValueKey('context-panel-bottom-sheet'),
                borderRadius: BorderRadius.vertical(
                  top: Radius.circular(kb.radiusHeroPanel),
                ),
                shadows: kb.shadowOverlay,
                child: SafeArea(
                  top: false,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      GestureDetector(
                        key: const ValueKey('context-panel-sheet-grabber'),
                        behavior: HitTestBehavior.opaque,
                        onVerticalDragUpdate: _handleSheetDragUpdate,
                        onVerticalDragEnd: (details) =>
                            _handleSheetDragEnd(details, sheetHeight),
                        onVerticalDragCancel: () {
                          if (_sheetDragOffset != 0) {
                            setState(() => _sheetDragOffset = 0.0);
                          }
                        },
                        child: const KbSheetGrabber(
                          margin: EdgeInsets.only(top: 10, bottom: 10),
                        ),
                      ),
                      Expanded(child: panelSlot),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      }
      return CallbackShortcuts(
        bindings: <ShortcutActivator, VoidCallback>{
          const SingleActivator(LogicalKeyboardKey.escape): widget.onDismiss,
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
      );
    }

    final builtSurface = buildSurface();
    final panel = builtSurface == null
        ? null
        : IgnorePointer(
            ignoring: !widget.open,
            child: ExcludeSemantics(
              excluding: !widget.open,
              child: ExcludeFocus(
                excluding: !widget.open,
                child: builtSurface,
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
        final dragFraction = isMobileSheet && sheetHeight > 0
            ? (_sheetDragOffset / sheetHeight).clamp(0.0, 1.0)
            : 0.0;
        final scrimProgress = (progress * (1.0 - dragFraction)).clamp(0.0, 1.0);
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
                      color: kb.scrim.withValues(
                        alpha: kb.scrim.a * scrimProgress,
                      ),
                      onDismiss: widget.onDismiss,
                      semanticsLabel:
                          widget.dismissLabel ??
                          MaterialLocalizations.of(context)
                              .modalBarrierDismissLabel,
                    ),
                  ),
                ),
              if (isMobileSheet)
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: -sheetHeight * (1 - progress) - _sheetDragOffset,
                  height: sheetHeight,
                  child: panel,
                )
              else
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
