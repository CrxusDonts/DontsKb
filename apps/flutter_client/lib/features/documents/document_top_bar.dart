import 'dart:io';

// Shares Flutter Material primitives with the document workspace bar.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_favorite.dart';
import 'document_mobile_top_bar.dart';
import 'document_more_menu.dart';
import 'document_save_status_indicator.dart';
import 'document_session.dart';

export 'document_more_menu.dart';
export 'document_save_status_indicator.dart';

/// Native transparent top bar for an open document: sits directly on the
/// atmospheric canvas with breadcrumbs and floating glass circle/capsule
/// actions (`DESIGN.md` §4 & Stitch Screen 1).
class DocumentTopBar extends StatelessWidget {
  const DocumentTopBar({
    super.key,
    required this.session,
    required this.visibleAncestors,
    required this.focusMode,
    required this.showTrafficLightSpacer,
    required this.outlineOpen,
    required this.favorite,
    required this.moreMenuController,
    required this.canFindReplace,
    required this.onToggleFocusMode,
    required this.onToggleOutline,
    required this.onNavigate,
    required this.onResolveConflict,
    required this.onOpenAgent,
    required this.onHistory,
    required this.onExportPage,
    required this.onExportMarkdown,
    required this.onMove,
    required this.onCopyPageLink,
    required this.onOpenFindReplace,
    required this.onShowShortcuts,
    required this.onAttachments,
    required this.onBacklinks,
    this.onShareDocument,
    required this.onOpenBlog,
    required this.onTrashCurrent,
    this.mobileSlimMode = false,
    this.onBack,
    this.foldableWide = false,
    this.treePaneOpen = true,
    this.onToggleTreePane,
  });

  final DocumentSession session;
  final List<Map<String, dynamic>> visibleAncestors;
  final bool focusMode;
  final bool showTrafficLightSpacer;
  final bool outlineOpen;
  final DocumentFavorite favorite;
  final ShadPopoverController moreMenuController;
  final bool canFindReplace;
  final ValueChanged<bool> onToggleFocusMode;
  final VoidCallback onToggleOutline;
  final ValueChanged<String> onNavigate;
  final VoidCallback onResolveConflict;
  final VoidCallback onOpenAgent;
  final VoidCallback onHistory;
  final VoidCallback onExportPage;
  final VoidCallback onExportMarkdown;
  final VoidCallback onMove;
  final VoidCallback onCopyPageLink;
  final VoidCallback onOpenFindReplace;
  final VoidCallback onShowShortcuts;
  final VoidCallback onAttachments;
  final VoidCallback onBacklinks;
  final VoidCallback? onShareDocument;
  final VoidCallback? onOpenBlog;
  final VoidCallback onTrashCurrent;
  final bool mobileSlimMode;
  final VoidCallback? onBack;
  final bool foldableWide;
  final bool treePaneOpen;
  final VoidCallback? onToggleTreePane;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (focusMode) {
      return WindowDragArea(
        child: Container(
          height: kMacTitlebarHeight + 4,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              const Spacer(),
              Tooltip(
                message: '退出专注',
                child: Semantics(
                  button: true,
                  label: '退出专注',
                  child: MouseRegion(
                    cursor: SystemMouseCursors.click,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: () => onToggleFocusMode(false),
                      child: KbGlassCapsule(
                        height: 34,
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              LucideIcons.minimize2,
                              size: 13.5,
                              color: kb.ink2,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              '退出专注',
                              style: kb.uiTextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                                color: kb.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    if (mobileSlimMode || foldableWide) {
      return DocumentMobileTopBar(
        session: session,
        outlineOpen: outlineOpen,
        favorite: favorite,
        canFindReplace: canFindReplace,
        foldableWide: foldableWide,
        treePaneOpen: treePaneOpen,
        onToggleFocusMode: onToggleFocusMode,
        onToggleOutline: onToggleOutline,
        onResolveConflict: onResolveConflict,
        onOpenAgent: onOpenAgent,
        onHistory: onHistory,
        onExportPage: onExportPage,
        onExportMarkdown: onExportMarkdown,
        onMove: onMove,
        onCopyPageLink: onCopyPageLink,
        onOpenFindReplace: onOpenFindReplace,
        onAttachments: onAttachments,
        onBacklinks: onBacklinks,
        onTrashCurrent: onTrashCurrent,
        onBack: onBack,
        onToggleTreePane: onToggleTreePane,
        onShareDocument: onShareDocument,
        onOpenBlog: onOpenBlog,
      );
    }

    return WindowDragArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final compactViewport = isCompactViewport(context);
          final compact = compactViewport || constraints.maxWidth < 460;
          final hideDesktopShortcuts = compactViewport || Platform.isAndroid;
          final horizontalPadding = compact ? 10.0 : 14.0;
          final beforeStatusGap = compact ? 6.0 : 12.0;
          final afterStatusGap = compact ? 6.0 : 10.0;
          final buttonGap = compact ? 6.0 : 7.0;
          final buttonSize = compact ? 36.0 : 34.0;
          final iconSize = compact ? 17.0 : 16.0;
          final shownAncestors = compact
              ? const <Map<String, dynamic>>[]
              : visibleAncestors;

          return Container(
            height: compact ? 52.0 : kMacTitlebarHeight + 4,
            padding: EdgeInsets.symmetric(horizontal: horizontalPadding),
            color: Colors.transparent,
            child: Row(
              children: [
                WorkspaceMobileDrawerButton(size: buttonSize),
                if (showTrafficLightSpacer) ...const [
                  MacTrafficLightSpacer(),
                  SizedBox(width: 44),
                ],
                Expanded(
                  child: Row(
                    children: [
                      for (final ancestor in shownAncestors) ...[
                        Flexible(
                          child: Tooltip(
                            message: (ancestor['title'] as String).isEmpty
                                ? '无标题'
                                : ancestor['title'] as String,
                            child: InkWell(
                              borderRadius: kb.borderRadiusRibbon,
                              hoverColor: kb.hover,
                              splashFactory: NoSplash.splashFactory,
                              onTap: () => onNavigate(ancestor['id'] as String),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 4,
                                ),
                                child: Text(
                                  (ancestor['title'] as String).isEmpty
                                      ? '无标题'
                                      : ancestor['title'] as String,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 13,
                                    color: kb.ink2,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 2),
                          child: Text(
                            '/',
                            style: kb.uiTextStyle(fontSize: 13, color: kb.ink3),
                          ),
                        ),
                      ],
                      Flexible(
                        child: Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: compact ? 2 : 4,
                          ),
                          child: Text(
                            session.current.title.isEmpty
                                ? '无标题'
                                : session.current.title,
                            key: const ValueKey('document-breadcrumb-title'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              color: kb.ink,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                SizedBox(width: beforeStatusGap),
                DocumentSaveStatusIndicator(
                  session: session,
                  compact: compact,
                  onResolveConflict: onResolveConflict,
                ),
                SizedBox(width: afterStatusGap),
                if (!compact) ...[
                  KbGlassCircleButton(
                    tooltip: '专注模式',
                    icon: LucideIcons.maximize2,
                    size: buttonSize,
                    iconSize: iconSize,
                    onPressed: () {
                      moreMenuController.hide();
                      onToggleFocusMode(true);
                    },
                  ),
                  SizedBox(width: buttonGap),
                  KbGlassCircleButton(
                    tooltip: '页面目录',
                    icon: LucideIcons.listTree,
                    selected: outlineOpen,
                    size: buttonSize,
                    iconSize: iconSize,
                    onPressed: onToggleOutline,
                  ),
                  SizedBox(width: buttonGap),
                ],
                ListenableBuilder(
                  listenable: favorite,
                  builder: (context, _) => KbGlassCircleButton(
                    tooltip: favorite.value == null && !favorite.busy
                        ? '重新读取收藏状态'
                        : '收藏',
                    icon: LucideIcons.star,
                    selected: favorite.value == true,
                    size: buttonSize,
                    iconSize: iconSize,
                    onPressed: favorite.busy ? null : favorite.activate,
                  ),
                ),
                SizedBox(width: buttonGap),
                if (!compact && constraints.maxWidth >= 720)
                  _AgentGlassPillButton(
                    tooltip: '询问助手',
                    height: buttonSize,
                    onPressed: onOpenAgent,
                  )
                else
                  KbGlassCircleButton(
                    tooltip: '询问助手',
                    icon: LucideIcons.sparkles,
                    size: buttonSize,
                    iconSize: iconSize,
                    onPressed: onOpenAgent,
                  ),
                SizedBox(width: buttonGap),
                DocumentMoreMenu(
                  session: session,
                  controller: moreMenuController,
                  buttonSize: buttonSize,
                  iconSize: iconSize,
                  canFindReplace: canFindReplace,
                  hideDesktopShortcuts: hideDesktopShortcuts,
                  onToggleOutline: compact ? onToggleOutline : null,
                  onHistory: onHistory,
                  onExportPage: onExportPage,
                  onExportMarkdown: onExportMarkdown,
                  onMove: onMove,
                  onCopyPageLink: onCopyPageLink,
                  onOpenFindReplace: onOpenFindReplace,
                  onShowShortcuts: onShowShortcuts,
                  onAttachments: onAttachments,
                  onBacklinks: onBacklinks,
                  onShareDocument: onShareDocument,
                  onOpenBlog: onOpenBlog,
                  onTrashCurrent: onTrashCurrent,
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _AgentGlassPillButton extends StatefulWidget {
  const _AgentGlassPillButton({
    required this.tooltip,
    required this.height,
    required this.onPressed,
  });

  final String tooltip;
  final double height;
  final VoidCallback onPressed;

  @override
  State<_AgentGlassPillButton> createState() => _AgentGlassPillButtonState();
}

class _AgentGlassPillButtonState extends State<_AgentGlassPillButton> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final duration = KbMotion.fastOf(context);
    final pill = KbGlassCapsule(
      height: widget.height,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: _hovered ? kb.hover : Colors.transparent,
          borderRadius: kb.borderRadiusFull,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 6,
              height: 6,
              decoration: BoxDecoration(
                color: kb.amber,
                shape: BoxShape.circle,
              ),
            ),
            const SizedBox(width: 7),
            Text(
              'Agent',
              style: kb.uiTextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                height: 1.2,
                color: kb.ink,
              ),
            ),
          ],
        ),
      ),
    );
    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        label: widget.tooltip,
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
            onTap: widget.onPressed,
            child: reduced
                ? pill
                : AnimatedScale(
                    scale: _pressed ? 0.97 : 1.0,
                    duration: duration,
                    curve: KbMotion.curve,
                    child: AnimatedOpacity(
                      opacity: _pressed ? 0.7 : 1.0,
                      duration: duration,
                      curve: KbMotion.curve,
                      child: pill,
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}
