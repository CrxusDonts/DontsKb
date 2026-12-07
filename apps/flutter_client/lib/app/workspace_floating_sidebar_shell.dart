import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'workspace_shell.dart';

/// Wraps a desktop floating left-edge sidebar [KbGlassPanel] with outer
/// margins and windowed macOS traffic-light top clearance.
///
/// On windowed macOS (`isMacOS && !isFullScreen`), reserves
/// [kMacTrafficLightTopClearance] (`36px`) above the panel with a top
/// [WindowDragArea] strip so system traffic lights sit over open atmospheric
/// canvas without intersecting the rounded panel corner. Smoothly collapses
/// back to [kWorkspaceFloatingMargin] (`12px`) in full-screen macOS, on
/// non-macOS targets, or when [applyMacTopClearance] is `false`.
class WorkspaceFloatingSidebarShell extends StatefulWidget {
  const WorkspaceFloatingSidebarShell({
    super.key,
    required this.child,
    this.width,
    this.chromeController,
    this.applyMacTopClearance = true,
  });

  final Widget child;
  final double? width;
  final WindowChromeController? chromeController;
  final bool applyMacTopClearance;

  @override
  State<WorkspaceFloatingSidebarShell> createState() =>
      _WorkspaceFloatingSidebarShellState();
}

class _WorkspaceFloatingSidebarShellState
    extends State<WorkspaceFloatingSidebarShell> {
  WindowChromeController get _controller =>
      widget.chromeController ?? WindowChromeController.instance;

  @override
  void initState() {
    super.initState();
    if (widget.applyMacTopClearance) {
      unawaited(_controller.initialize());
    }
  }

  @override
  void didUpdateWidget(covariant WorkspaceFloatingSidebarShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.applyMacTopClearance &&
        (oldWidget.chromeController != widget.chromeController ||
            !oldWidget.applyMacTopClearance)) {
      unawaited(_controller.initialize());
    }
  }

  Widget _buildFrame(
    BuildContext context, {
    required bool needsTrafficLightTopClearance,
    required Widget panel,
  }) {
    final topInset = needsTrafficLightTopClearance
        ? kMacTrafficLightTopClearance
        : kWorkspaceFloatingMargin;
    final stack = Stack(
      fit: StackFit.expand,
      clipBehavior: Clip.none,
      children: <Widget>[
        if (needsTrafficLightTopClearance)
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: kMacTrafficLightTopClearance,
            child: WindowDragArea(
              key: const ValueKey('sidebar-mac-titlebar-drag-strip'),
              controller: _controller,
              behavior: HitTestBehavior.opaque,
              child: const SizedBox.expand(),
            ),
          ),
        AnimatedPadding(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: EdgeInsets.fromLTRB(
            kWorkspaceFloatingMargin,
            topInset,
            0,
            kWorkspaceFloatingMargin,
          ),
          child: panel,
        ),
      ],
    );
    if (widget.width case final width?) {
      return SizedBox(width: width + kWorkspaceFloatingMargin, child: stack);
    }
    return stack;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final panel = KbGlassPanel(
      key: const ValueKey('workspace-sidebar-panel'),
      material: KbGlassMaterial.glass,
      radius: kb.radiusPanel,
      child: widget.child,
    );
    if (!widget.applyMacTopClearance || !_controller.isMacOS) {
      return _buildFrame(
        context,
        needsTrafficLightTopClearance: false,
        panel: panel,
      );
    }
    return ValueListenableBuilder<bool>(
      valueListenable: _controller.isFullScreen,
      child: panel,
      builder: (context, isFullScreen, child) => _buildFrame(
        context,
        needsTrafficLightTopClearance: !isFullScreen,
        panel: child!,
      ),
    );
  }
}

class CollapsedSidebarExpandControl extends StatelessWidget {
  const CollapsedSidebarExpandControl({
    super.key,
    required this.onExpand,
    this.chromeController,
  });

  final VoidCallback onExpand;
  final WindowChromeController? chromeController;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 10, right: 6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          WindowDragArea(
            controller: chromeController,
            child: SizedBox(
              height: kMacTitlebarHeight,
              child: MacTrafficLightSpacer(controller: chromeController),
            ),
          ),
          KbGlassCircleButton(
            key: const ValueKey('sidebar-expand-button'),
            tooltip: '展开侧栏',
            icon: LucideIcons.panelLeftOpen,
            size: 32,
            iconSize: 15,
            onPressed: onExpand,
          ),
        ],
      ),
    );
  }
}

class WorkspaceMobileSidebarDrawerOverlay extends StatefulWidget {
  const WorkspaceMobileSidebarDrawerOverlay({
    super.key,
    required this.open,
    required this.drawerWidth,
    required this.content,
    required this.sidebar,
    required this.onClose,
  });

  final bool open;
  final double drawerWidth;
  final Widget content;
  final Widget sidebar;
  final VoidCallback onClose;

  @override
  State<WorkspaceMobileSidebarDrawerOverlay> createState() =>
      _WorkspaceMobileSidebarDrawerOverlayState();
}

class _WorkspaceMobileSidebarDrawerOverlayState
    extends State<WorkspaceMobileSidebarDrawerOverlay> {
  double _dragOffset = 0.0;

  @override
  void didUpdateWidget(
    covariant WorkspaceMobileSidebarDrawerOverlay oldWidget,
  ) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.open != widget.open && _dragOffset != 0.0) {
      _dragOffset = 0.0;
    }
  }

  void _handleDragUpdate(DragUpdateDetails details) {
    if (!widget.open) return;
    final next = (_dragOffset + details.delta.dx).clamp(
      -widget.drawerWidth,
      0.0,
    );
    if ((next - _dragOffset).abs() >= 0.5) {
      setState(() => _dragOffset = next);
    }
  }

  void _handleDragEnd(DragEndDetails details) {
    if (!widget.open) return;
    final velocity = details.primaryVelocity ?? 0.0;
    final shouldClose =
        velocity < -250 || _dragOffset <= -widget.drawerWidth * 0.3;
    setState(() => _dragOffset = 0.0);
    if (shouldClose) {
      widget.onClose();
    }
  }

  void _handleDragCancel() {
    if (_dragOffset != 0.0) {
      setState(() => _dragOffset = 0.0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        ExcludeSemantics(
          excluding: widget.open,
          child: ExcludeFocus(excluding: widget.open, child: widget.content),
        ),
        Positioned.fill(
          child: KbPanelTransition(
            open: widget.open,
            builder: (context, progress, child) {
              if (progress == 0 && !widget.open) {
                return const SizedBox.shrink();
              }
              final effectiveProgress =
                  (progress + (_dragOffset / widget.drawerWidth)).clamp(
                    0.0,
                    1.0,
                  );
              return IgnorePointer(
                ignoring: !widget.open,
                child: ExcludeSemantics(
                  excluding: !widget.open,
                  child: ExcludeFocus(
                    excluding: !widget.open,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        GestureDetector(
                          key: const ValueKey('mobile-sidebar-scrim'),
                          behavior: HitTestBehavior.opaque,
                          onTap: widget.onClose,
                          onHorizontalDragUpdate: _handleDragUpdate,
                          onHorizontalDragEnd: _handleDragEnd,
                          onHorizontalDragCancel: _handleDragCancel,
                          child: ColoredBox(
                            color: kb.scrim.withValues(
                              alpha: kb.scrim.a * effectiveProgress,
                            ),
                          ),
                        ),
                        Positioned(
                          top: 0,
                          bottom: 0,
                          left: widget.drawerWidth * (progress - 1) + _dragOffset,
                          width: widget.drawerWidth,
                          child: GestureDetector(
                            behavior: HitTestBehavior.translucent,
                            onHorizontalDragUpdate: _handleDragUpdate,
                            onHorizontalDragEnd: _handleDragEnd,
                            onHorizontalDragCancel: _handleDragCancel,
                            child: child!,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
            child: CallbackShortcuts(
              bindings: <ShortcutActivator, VoidCallback>{
                const SingleActivator(LogicalKeyboardKey.escape):
                    widget.onClose,
              },
              child: FocusScope(
                autofocus: true,
                // WebView-safe 28px drawer: readingSurface (~0.92), no BackdropFilter.
                child: KbGlassPanel.reading(
                  key: const ValueKey('mobile-sidebar-drawer'),
                  borderRadius: BorderRadius.horizontal(
                    right: Radius.circular(kb.radiusHeroPanel),
                  ),
                  shadows: kb.shadowOverlay,
                  child: SafeArea(top: false, child: widget.sidebar),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
