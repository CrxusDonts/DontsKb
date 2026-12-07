// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';

/// Top titlebar chrome for [BlogScreen].
class BlogScreenTopbar extends StatelessWidget {
  const BlogScreenTopbar({
    super.key,
    required this.isPostEditor,
    required this.showBackButton,
    required this.backButtonLabel,
    required this.hasUnsaved,
    required this.onBack,
  });

  final bool isPostEditor;
  final bool showBackButton;
  final String backButtonLabel;
  final bool hasUnsaved;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final singlePane = isMobileSinglePane(context);
    final mobileShell = WorkspaceMobileShellScope.maybeOf(context);

    if (singlePane) {
      final backAction = showBackButton
          ? onBack
          : mobileShell?.onBackToPrimary;
      return SizedBox(
        height: kWorkspaceMobileTopBarHeight,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: <Widget>[
              if (backAction != null) ...<Widget>[
                KbGlassCircleButton(
                  key: const ValueKey('blog-mobile-back-button'),
                  tooltip: showBackButton ? backButtonLabel : '返回',
                  semanticLabel: showBackButton ? backButtonLabel : '返回',
                  icon: LucideIcons.arrowLeft,
                  size: 40,
                  iconSize: 18,
                  onPressed: backAction,
                ),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Text(
                  isPostEditor ? '发布到博客' : '博客管理',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                    color: kb.fg,
                  ),
                ),
              ),
              if (hasUnsaved) ...<Widget>[
                const SizedBox(width: 8),
                const KbStatusPill(
                  label: '有未保存修改',
                  tone: KbStatusTone.warning,
                  showDot: true,
                ),
              ],
            ],
          ),
        ),
      );
    }

    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight,
        padding: EdgeInsets.fromLTRB(
          sidebarCollapsed ? 16 : 36,
          0,
          36,
          0,
        ),
        child: Row(
          children: <Widget>[
            if (sidebarCollapsed) ...<Widget>[
              const MacTrafficLightSpacer(),
              const SizedBox(width: 40),
            ],
            if (showBackButton) ...[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: onBack,
                leading: const Icon(LucideIcons.arrowLeft, size: 14),
                child: Text(backButtonLabel),
              ),
              const SizedBox(width: 8),
            ],
            Expanded(
              child: Text(
                isPostEditor ? '发布到博客' : '博客管理',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                  letterSpacing: -0.25,
                  height: 1.08,
                  color: kb.fg,
                ),
              ),
            ),
            if (hasUnsaved) ...<Widget>[
              const SizedBox(width: 8),
              const KbStatusPill(
                label: '有未保存修改',
                tone: KbStatusTone.warning,
                showDot: true,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Underline section tabs for switching between site settings, posts, and tags.
class BlogScreenTabs extends StatelessWidget {
  const BlogScreenTabs({
    super.key,
    required this.activeTab,
    required this.onSelectTab,
  });

  final int activeTab;
  final ValueChanged<int> onSelectTab;

  static const _tabs = <(int, String, String)>[
    (0, '站点资料', 'blog-tab-site'),
    (1, '文章管理', 'blog-tab-posts'),
    (2, '标签管理', 'blog-tab-tags'),
    (3, '分享链接', 'blog-tab-shares'),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      padding: EdgeInsets.symmetric(horizontal: compact ? 16 : 36),
      alignment: Alignment.centerLeft,
      child: KbSlidingTrack(
        selectedIndex: activeTab,
        spacing: 22,
        duration: KbMotion.segment,
        curve: KbMotion.curve,
        thumbHeight: 2,
        thumb: DecoratedBox(
          key: const ValueKey('blog-tab-indicator'),
          decoration: BoxDecoration(
            color: kb.amber,
            borderRadius: kb.borderRadiusFull,
          ),
        ),
        children: <Widget>[
          for (final (index, label, keyName) in _tabs)
            _UnderlineTab(
              key: ValueKey(keyName),
              label: label,
              selected: activeTab == index,
              onTap: () => onSelectTab(index),
            ),
        ],
      ),
    );
  }
}

/// Top error/retry banner shown above [BlogScreen] tab content.
class BlogScreenErrorBanner extends StatelessWidget {
  const BlogScreenErrorBanner({
    super.key,
    required this.message,
    required this.hasPending,
    required this.hasPendingPublication,
    required this.hasPendingDraft,
    required this.hasPendingUpload,
    required this.onRetryPublication,
    required this.onRetryDraft,
    required this.onRetryUpload,
    required this.onReload,
  });

  final String message;
  final bool hasPending;
  final bool hasPendingPublication;
  final bool hasPendingDraft;
  final bool hasPendingUpload;
  final VoidCallback onRetryPublication;
  final VoidCallback onRetryDraft;
  final VoidCallback onRetryUpload;
  final VoidCallback onReload;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    return KbBanner(
      message: message,
      tone: hasPending ? KbStatusTone.warning : KbStatusTone.danger,
      rounded: true,
      bordered: true,
      borderRadius: kb.borderRadiusTile,
      margin: EdgeInsets.fromLTRB(compact ? 16 : 28, 12, compact ? 16 : 28, 0),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      trailing: hasPendingPublication
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: onRetryPublication,
              child: const Text('重试原操作'),
            )
          : hasPendingDraft
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: onRetryDraft,
              child: const Text('核对并重试草稿'),
            )
          : hasPendingUpload
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: onRetryUpload,
              child: const Text('重试图片上传'),
            )
          : ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: onReload,
              child: const Text('重新加载'),
            ),
    );
  }
}

/// Initial loading skeleton for [BlogScreen].
class BlogScreenLoadingSkeleton extends StatelessWidget {
  const BlogScreenLoadingSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final compact = isCompactViewport(context);
    return SingleChildScrollView(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 16 : 32,
        vertical: compact ? 18 : 24,
      ),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: KbSkeleton(
            enabled: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: const <Widget>[
                SettingsGroup(
                  title: '发布状态',
                  children: <Widget>[
                    SettingsRow(
                      title: '站点状态',
                      description: '正在读取站点发布状态与公开配置',
                      trailing: SizedBox(width: 68, height: 22),
                    ),
                  ],
                ),
                SettingsGroup(
                  title: '基本信息',
                  children: <Widget>[
                    SettingsRow(
                      title: '站点标识',
                      description: 'my-knowledge-base',
                    ),
                    SettingsRow(title: '站点名称', description: '正在读取博客站点名称'),
                    SettingsRow(title: '简介', description: '正在读取博客简介与关于页面配置'),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _UnderlineTab extends StatefulWidget {
  const _UnderlineTab({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_UnderlineTab> createState() => _UnderlineTabState();
}

class _UnderlineTabState extends State<_UnderlineTab> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.selected
        ? kb.fg
        : _hovered
        ? kb.fg
        : kb.fgMuted;

    return Semantics(
      selected: widget.selected,
      button: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(2, 10, 2, 11),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.segmentOf(context),
              curve: KbMotion.curve,
              builder: (context, animatedColor, _) => Text(
                widget.label,
                style: kb.uiTextStyle(
                  fontSize: 13,
                  fontWeight: widget.selected
                      ? FontWeight.w600
                      : FontWeight.w400,
                  color: animatedColor ?? fg,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
