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
import 'document_session.dart';
import 'document_ui_helpers.dart';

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
    required this.onOpenBlog,
    required this.onTrashCurrent,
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
  final VoidCallback? onOpenBlog;
  final VoidCallback onTrashCurrent;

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

/// Interactive save-status indicator inside [DocumentTopBar].
class DocumentSaveStatusIndicator extends StatelessWidget {
  const DocumentSaveStatusIndicator({
    super.key,
    required this.session,
    required this.onResolveConflict,
    this.compact = false,
  });

  final DocumentSession session;
  final VoidCallback onResolveConflict;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    const labels = {
      SaveStatus.saved: '已保存',
      SaveStatus.dirty: '未保存',
      SaveStatus.saving: '保存中',
      SaveStatus.conflict: '版本冲突',
      SaveStatus.unknown: '保存结果未知',
      SaveStatus.error: '保存失败',
    };
    final label = labels[session.status]!;
    final tone = switch (session.status) {
      SaveStatus.saved => KbStatusTone.neutral,
      SaveStatus.dirty => KbStatusTone.warning,
      SaveStatus.saving => KbStatusTone.primary,
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.error => KbStatusTone.danger,
    };
    final Widget indicator = switch (session.status) {
      SaveStatus.saved =>
        compact
            ? Icon(
                LucideIcons.check,
                key: const ValueKey(SaveStatus.saved),
                size: 14,
                color: kb.success.withValues(alpha: 0.85),
              )
            : Row(
                key: const ValueKey(SaveStatus.saved),
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    LucideIcons.check,
                    size: 13.5,
                    color: kb.success.withValues(alpha: 0.85),
                  ),
                  const SizedBox(width: 4),
                  Text(
                    label,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: kb.ink2,
                    ),
                  ),
                ],
              ),
      SaveStatus.dirty =>
        compact
            ? KbBreathingDot(
                key: const ValueKey(SaveStatus.dirty),
                color: kb.amber,
                size: 7,
                breathing: true,
              )
            : Container(
                key: const ValueKey(SaveStatus.dirty),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: kb.accentSoft,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    KbBreathingDot(color: kb.amber, size: 6, breathing: true),
                    const SizedBox(width: 5),
                    Text(
                      label,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.accentFg,
                      ),
                    ),
                  ],
                ),
              ),
      SaveStatus.saving =>
        compact
            ? KbSpinner(
                key: const ValueKey(SaveStatus.saving),
                color: kb.amber,
              )
            : Container(
                key: const ValueKey(SaveStatus.saving),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: kb.accentSoft,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    KbSpinner(color: kb.amber),
                    const SizedBox(width: 5),
                    Text(
                      label,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.accentFg,
                      ),
                    ),
                  ],
                ),
              ),
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.error => KbStatusPill(
        key: ValueKey(session.status),
        label: label,
        tone: tone,
        icon: null,
        showDot: true,
        breathing: false,
        padding: compact
            ? const EdgeInsets.symmetric(horizontal: 7, vertical: 3)
            : const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
      ),
    };
    final VoidCallback? onTap = switch (session.status) {
      SaveStatus.dirty ||
      SaveStatus.error ||
      SaveStatus.unknown => session.save,
      SaveStatus.conflict => onResolveConflict,
      _ => null,
    };
    final tooltip = switch (session.status) {
      SaveStatus.saved => '修改已保存到服务器',
      SaveStatus.dirty =>
        compact || Platform.isAndroid ? '点击立即保存' : '点击立即保存（⌘S）',
      SaveStatus.saving => '正在自动保存…',
      SaveStatus.conflict => '点击查看并解决冲突',
      _ => label,
    };

    return Semantics(
      container: true,
      excludeSemantics: true,
      label: '保存状态：$label',
      button: onTap != null,
      child: Tooltip(
        message: tooltip,
        child: MouseRegion(
          cursor: onTap != null
              ? SystemMouseCursors.click
              : SystemMouseCursors.basic,
          child: GestureDetector(
            onTap: onTap,
            child: AnimatedSwitcher(
              duration: KbMotion.fastOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: indicator,
            ),
          ),
        ),
      ),
    );
  }
}

/// Overflow popover menu for document actions inside [DocumentTopBar].
///
/// Uses WebView-safe `kb.readingSurface` (zero `BackdropFilter`) because this
/// popover floats directly above the embedded `EditorView`.
class DocumentMoreMenu extends StatelessWidget {
  const DocumentMoreMenu({
    super.key,
    required this.session,
    required this.controller,
    required this.buttonSize,
    required this.iconSize,
    required this.canFindReplace,
    this.hideDesktopShortcuts = false,
    this.onToggleOutline,
    required this.onHistory,
    required this.onExportPage,
    required this.onExportMarkdown,
    required this.onMove,
    required this.onCopyPageLink,
    required this.onOpenFindReplace,
    required this.onShowShortcuts,
    required this.onAttachments,
    required this.onBacklinks,
    required this.onOpenBlog,
    required this.onTrashCurrent,
  });

  final DocumentSession session;
  final ShadPopoverController controller;
  final double buttonSize;
  final double iconSize;
  final bool canFindReplace;
  final bool hideDesktopShortcuts;
  final VoidCallback? onToggleOutline;
  final VoidCallback onHistory;
  final VoidCallback onExportPage;
  final VoidCallback onExportMarkdown;
  final VoidCallback onMove;
  final VoidCallback onCopyPageLink;
  final VoidCallback onOpenFindReplace;
  final VoidCallback onShowShortcuts;
  final VoidCallback onAttachments;
  final VoidCallback onBacklinks;
  final VoidCallback? onOpenBlog;
  final VoidCallback onTrashCurrent;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    void runAction(VoidCallback action) {
      controller.hide();
      action();
    }

    return ShadPopover(
      controller: controller,
      effects: KbMotion.overlayInEffects(context),
      reverseDuration: KbMotion.overlayOf(context),
      padding: const EdgeInsets.all(8),
      popover: (_) => SizedBox(
        width: 224,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (onToggleOutline != null)
              DocumentMenuItem(
                icon: LucideIcons.listTree,
                label: '页面目录',
                onPressed: () => runAction(onToggleOutline!),
              ),
            DocumentMenuItem(
              icon: LucideIcons.history,
              label: '历史版本',
              onPressed: () => runAction(onHistory),
            ),
            DocumentMenuItem(
              icon: LucideIcons.download,
              label: '导出此页',
              onPressed: () => runAction(onExportPage),
            ),
            DocumentMenuItem(
              icon: LucideIcons.fileCode,
              label: '导出 Markdown',
              onPressed: () => runAction(onExportMarkdown),
            ),
            DocumentMenuItem(
              icon: LucideIcons.folderInput,
              label: '移动页面',
              onPressed: () => runAction(onMove),
            ),
            DocumentMenuItem(
              icon: LucideIcons.link2,
              label: '复制页面链接',
              onPressed: () => runAction(onCopyPageLink),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            ),
            DocumentMenuItem(
              icon: LucideIcons.search,
              label: '查找与替换',
              shortcut: hideDesktopShortcuts ? null : '⌘F',
              enabled: canFindReplace,
              onPressed: () => runAction(onOpenFindReplace),
            ),
            if (!hideDesktopShortcuts)
              DocumentMenuItem(
                icon: LucideIcons.keyboard,
                label: '键盘快捷键',
                enabled: !session.composing,
                onPressed: () => runAction(onShowShortcuts),
              ),
            DocumentMenuItem(
              icon: LucideIcons.paperclip,
              label: '文档附件',
              onPressed: () => runAction(onAttachments),
            ),
            DocumentMenuItem(
              icon: LucideIcons.arrowLeftRight,
              label: '反向链接',
              onPressed: () => runAction(onBacklinks),
            ),
            if (onOpenBlog != null)
              DocumentMenuItem(
                icon: LucideIcons.globe,
                label: '发布到博客',
                onPressed: () => runAction(onOpenBlog!),
              ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            ),
            DocumentMenuItem(
              icon: LucideIcons.trash2,
              label: '移到回收站',
              danger: true,
              onPressed: () => runAction(onTrashCurrent),
            ),
          ],
        ),
      ),
      child: KbGlassCircleButton(
        tooltip: '更多操作',
        icon: LucideIcons.ellipsis,
        size: buttonSize,
        iconSize: iconSize,
        onPressed: controller.toggle,
      ),
    );
  }
}
