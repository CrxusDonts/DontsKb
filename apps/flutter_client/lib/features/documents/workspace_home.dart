// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';

class WorkspaceHome extends StatefulWidget {
  const WorkspaceHome({
    super.key,
    required this.api,
    required this.onCreate,
    required this.onImport,
    this.onImportHtml,
    required this.onOpenDocument,
    this.onQuickCapture,
    this.onOpenCaptures,
    this.onOpenCapture,
    this.onShowAllDocuments,
  });
  final ApiClient api;
  final VoidCallback onCreate;
  final VoidCallback onImport;
  final VoidCallback? onImportHtml;
  final ValueChanged<String> onOpenDocument;
  final VoidCallback? onQuickCapture;
  final VoidCallback? onOpenCaptures;
  final VoidCallback? onShowAllDocuments;
  final ValueChanged<String>? onOpenCapture;
  @override
  State<WorkspaceHome> createState() => _WorkspaceHomeState();
}

class _WorkspaceHomeState extends State<WorkspaceHome> {
  List<dynamic> recent = [];
  List<dynamic> captures = [];
  int? captureCount;
  bool navigationLoading = true;
  bool capturesLoading = true;
  bool navigationError = false;
  bool capturesError = false;

  @override
  void initState() {
    super.initState();
    _loadNavigation();
    _loadCaptures();
  }

  Future<void> _loadNavigation() async {
    if (mounted) {
      setState(() {
        navigationLoading = true;
        navigationError = false;
      });
    }
    try {
      final data = await widget.api.get('/api/v1/navigation') as Map;
      if (mounted) {
        setState(() => recent = (data['recent'] as List).take(8).toList());
      }
    } catch (_) {
      if (mounted) setState(() => navigationError = true);
    } finally {
      if (mounted) setState(() => navigationLoading = false);
    }
  }

  Future<void> _loadCaptures() async {
    if (widget.onOpenCaptures == null) {
      setState(() => capturesLoading = false);
      return;
    }
    if (mounted) {
      setState(() {
        capturesLoading = true;
        capturesError = false;
      });
    }
    try {
      final result = await Future.wait([
        widget.api.get('/api/v1/captures', query: {'view': 'all', 'limit': 3}),
        widget.api.get('/api/v1/captures/stats'),
      ]);
      if (mounted) {
        setState(() {
          captures = (result[0] as Map)['items'] as List;
          captureCount = (result[1] as Map)['total'] as int;
        });
      }
    } catch (_) {
      if (mounted) setState(() => capturesError = true);
    } finally {
      if (mounted) setState(() => capturesLoading = false);
    }
  }

  String _relative(Object? value, DateTime now) {
    final date = value is String ? DateTime.tryParse(value)?.toLocal() : null;
    if (date == null) return '';
    final diff = now.difference(date);
    if (diff.isNegative || diff.inMinutes < 1) return '刚刚';
    if (diff.inHours < 1) return '${diff.inMinutes} 分钟前';
    if (diff.inDays < 1) return '${diff.inHours} 小时前';
    if (diff.inDays < 7) return '${diff.inDays} 天前';
    return '${date.month} 月 ${date.day} 日';
  }

  Widget _captureSkeletonCards(KbTokens kb) => KbSkeleton(
    enabled: true,
    child: LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth >= 540
            ? (constraints.maxWidth - 24) / 3
            : constraints.maxWidth;
        return Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            for (var i = 0; i < 3; i++)
              SizedBox(
                width: width,
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: kb.surface,
                    borderRadius: kb.borderRadiusCard,
                    boxShadow: kb.shadowCard,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '收集来源 · 刚刚',
                        style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                      ),
                      const SizedBox(height: 10),
                      Text(
                        '待整理的随手记与网页摘录内容占位文本',
                        maxLines: 2,
                        style: kb.uiTextStyle(fontSize: 13, height: 1.55),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    ),
  );

  Widget _recentSkeletonRows(KbTokens kb) => KbSkeleton(
    enabled: true,
    child: Container(
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowCard,
      ),
      child: Column(
        children: [
          for (var i = 0; i < 4; i++)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: i < 3
                  ? BoxDecoration(
                      border: Border(
                        bottom: BorderSide(
                          color: kb.line.withValues(alpha: 0.55),
                        ),
                      ),
                    )
                  : null,
              child: Row(
                children: [
                  Icon(LucideIcons.fileText, size: 15, color: kb.fgMuted),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      '最近访问的文档标题占位',
                      style: kb.uiTextStyle(fontSize: 13),
                    ),
                  ),
                  Text(
                    '10 分钟前',
                    style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                  ),
                ],
              ),
            ),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final now = DateTime.now();
    final greeting = now.hour < 12
        ? '早上好'
        : now.hour < 18
        ? '下午好'
        : '晚上好';
    final weekday = ['一', '二', '三', '四', '五', '六', '日'][now.weekday - 1];
    final heading = kb.serifTextStyle(
      fontSize: 17,
      fontWeight: FontWeight.w600,
      color: kb.fg,
    );

    final floatingPillDecoration = ShadDecoration(
      shadows: kb.shadowCard,
      border: ShadBorder.all(radius: kb.borderRadiusControl, width: 0),
    );
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compactDrawerAvailable =
        drawer != null && drawer.isCompact && drawer.hasDrawer;
    return EnsureDocumentShadTheme(
      child: Column(
        children: [
          if (compactDrawerAvailable)
            Container(
              height: kMacTitlebarHeight,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              alignment: Alignment.centerLeft,
              child: const WorkspaceMobileDrawerButton(),
            )
          else
            WindowDragArea(
              child: SizedBox(
                height: sidebarCollapsed
                    ? kMacTitlebarHeight
                    : kMacTitlebarHeight / 2,
              ),
            ),
          Expanded(
            child: SingleChildScrollView(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 720),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(28, 28, 28, 56),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          greeting,
                          style: kb.serifTextStyle(
                            fontSize: 32,
                            height: 1.2,
                            fontWeight: FontWeight.w600,
                            letterSpacing: -0.3,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              width: 6,
                              height: 6,
                              decoration: BoxDecoration(
                                color: kb.accent,
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 7),
                            Text(
                              '${now.month} 月 ${now.day} 日 · 星期$weekday',
                              style: kb.uiTextStyle(
                                fontSize: 13,
                                color: kb.fgMuted,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 22),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            ShadButton(
                              onPressed: widget.onCreate,
                              leading: const Icon(LucideIcons.plus, size: 15),
                              child: const Text('新建页面'),
                            ),
                            if (widget.onQuickCapture != null)
                              ShadButton.secondary(
                                decoration: floatingPillDecoration,
                                onPressed: widget.onQuickCapture,
                                leading: Icon(
                                  LucideIcons.penLine,
                                  size: 14,
                                  color: kb.fgMuted,
                                ),
                                child: const Text('随手记'),
                              ),
                            if (widget.onImportHtml != null)
                              ShadButton.secondary(
                                decoration: floatingPillDecoration,
                                onPressed: widget.onImportHtml,
                                leading: Icon(
                                  LucideIcons.code,
                                  size: 14,
                                  color: kb.fgMuted,
                                ),
                                child: const Text('导入 HTML'),
                              ),
                            Tooltip(
                              message: '导入 Markdown',
                              child: ShadButton.secondary(
                                decoration: floatingPillDecoration,
                                width: 34,
                                height: 34,
                                padding: EdgeInsets.zero,
                                onPressed: widget.onImport,
                                child: Icon(
                                  LucideIcons.fileUp,
                                  size: 15,
                                  color: kb.fgMuted,
                                ),
                              ),
                            ),
                          ],
                        ),
                        if (widget.onOpenCaptures != null) ...[
                          const SizedBox(height: 38),
                          Row(
                            children: [
                              Text('待整理收集', style: heading),
                              if (captureCount != null &&
                                  captureCount! > 0) ...[
                                const SizedBox(width: 8),
                                KbStatusPill(
                                  label: '$captureCount 条',
                                  tone: KbStatusTone.neutral,
                                ),
                              ],
                              const Spacer(),
                              ShadButton.ghost(
                                size: ShadButtonSize.sm,
                                onPressed: widget.onOpenCaptures,
                                trailing: Icon(
                                  LucideIcons.arrowRight,
                                  size: 13,
                                  color: kb.fgMuted,
                                ),
                                child: Text(
                                  '进入收集箱',
                                  style: kb.uiTextStyle(
                                    fontSize: 12.5,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 12),
                          if (capturesLoading)
                            _captureSkeletonCards(kb)
                          else if (capturesError)
                            ShadButton.ghost(
                              size: ShadButtonSize.sm,
                              onPressed: _loadCaptures,
                              child: const Text('收集暂时无法加载，点击重试'),
                            )
                          else if (captures.isEmpty)
                            Container(
                              width: double.infinity,
                              decoration: BoxDecoration(
                                color: kb.surface,
                                borderRadius: kb.borderRadiusCard,
                                boxShadow: kb.shadowCard,
                              ),
                              child: const KbEmptyState(
                                icon: LucideIcons.inbox,
                                title: '暂无收集卡片',
                                description: '可随时记录随手记、摘录或网页链接。',
                                padding: EdgeInsets.symmetric(
                                  horizontal: 20,
                                  vertical: 22,
                                ),
                              ),
                            )
                          else
                            LayoutBuilder(
                              builder: (context, constraints) {
                                final width = constraints.maxWidth >= 540
                                    ? (constraints.maxWidth - 24) / 3
                                    : constraints.maxWidth;
                                return Wrap(
                                  spacing: 12,
                                  runSpacing: 12,
                                  children: [
                                    for (final raw in captures)
                                      _CapturePreviewCard(
                                        width: width,
                                        meta:
                                            '${raw['sourceHostname'] ?? '收集'} · ${_relative(raw['createdAt'], now)}',
                                        body:
                                            (raw['displayTitle'] as String?)
                                                    ?.trim()
                                                    .isNotEmpty ==
                                                true
                                            ? raw['displayTitle'] as String
                                            : (raw['rawText'] as String?)
                                                      ?.trim()
                                                      .isNotEmpty ==
                                                  true
                                            ? raw['rawText'] as String
                                            : '未命名收集',
                                        onTap: () {
                                          final id = raw['id'];
                                          final open = widget.onOpenCapture;
                                          if (id is String && open != null) {
                                            open(id);
                                          } else {
                                            widget.onOpenCaptures?.call();
                                          }
                                        },
                                      ),
                                  ],
                                );
                              },
                            ),
                        ],
                        const SizedBox(height: 38),
                        Row(
                          children: [
                            Text('继续写作', style: heading),
                            const Spacer(),
                            if (widget.onShowAllDocuments != null)
                              ShadButton.ghost(
                                size: ShadButtonSize.sm,
                                onPressed: widget.onShowAllDocuments,
                                trailing: Icon(
                                  LucideIcons.arrowRight,
                                  size: 13,
                                  color: kb.fgMuted,
                                ),
                                child: Text(
                                  '全部页面',
                                  style: kb.uiTextStyle(
                                    fontSize: 12.5,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        if (navigationLoading)
                          _recentSkeletonRows(kb)
                        else if (navigationError)
                          ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: _loadNavigation,
                            child: const Text('最近访问暂时无法加载，点击重试'),
                          )
                        else if (recent.isEmpty)
                          Container(
                            width: double.infinity,
                            decoration: BoxDecoration(
                              color: kb.surface,
                              borderRadius: kb.borderRadiusCard,
                              boxShadow: kb.shadowCard,
                            ),
                            child: const KbEmptyState(
                              icon: LucideIcons.fileText,
                              title: '还没有最近访问的页面',
                              description: '新建第一篇文档开始写作，或导入现有 Markdown。',
                              padding: EdgeInsets.symmetric(
                                horizontal: 20,
                                vertical: 24,
                              ),
                            ),
                          )
                        else
                          Container(
                            clipBehavior: Clip.antiAlias,
                            decoration: BoxDecoration(
                              color: kb.surface,
                              borderRadius: kb.borderRadiusCard,
                              boxShadow: kb.shadowCard,
                            ),
                            child: Column(
                              children: [
                                for (var i = 0; i < recent.length; i++)
                                  _RecentDocumentRow(
                                    title:
                                        (recent[i]['title'] as String).isEmpty
                                        ? '无标题'
                                        : recent[i]['title'] as String,
                                    timestamp: _relative(
                                      recent[i]['visitedAt'] ??
                                          recent[i]['updatedAt'],
                                      now,
                                    ),
                                    showDivider: i < recent.length - 1,
                                    onTap: () => widget.onOpenDocument(
                                      recent[i]['id'] as String,
                                    ),
                                  ),
                              ],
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
    );
  }
}

class _CapturePreviewCard extends StatefulWidget {
  const _CapturePreviewCard({
    required this.width,
    required this.meta,
    required this.body,
    required this.onTap,
  });

  final double width;
  final String meta;
  final String body;
  final VoidCallback onTap;

  @override
  State<_CapturePreviewCard> createState() => _CapturePreviewCardState();
}

class _CapturePreviewCardState extends State<_CapturePreviewCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return SizedBox(
      width: widget.width,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusCard,
              boxShadow: _hovered ? kb.shadowSurface : kb.shadowCard,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 5,
                      height: 5,
                      decoration: BoxDecoration(
                        color: kb.accent,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        widget.meta,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgFaint,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  widget.body,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 13, height: 1.55),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _RecentDocumentRow extends StatefulWidget {
  const _RecentDocumentRow({
    required this.title,
    required this.timestamp,
    required this.showDivider,
    required this.onTap,
  });

  final String title;
  final String timestamp;
  final bool showDivider;
  final VoidCallback onTap;

  @override
  State<_RecentDocumentRow> createState() => _RecentDocumentRowState();
}

class _RecentDocumentRowState extends State<_RecentDocumentRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          decoration: BoxDecoration(
            color: _hovered ? kb.hover : Colors.transparent,
            border: widget.showDivider
                ? Border(
                    bottom: BorderSide(color: kb.line.withValues(alpha: 0.55)),
                  )
                : null,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          child: Row(
            children: [
              Icon(LucideIcons.fileText, size: 15, color: kb.fgMuted),
              const SizedBox(width: 11),
              Expanded(
                child: Text(
                  widget.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
              if (widget.timestamp.isNotEmpty) ...[
                const SizedBox(width: 12),
                Text(
                  widget.timestamp,
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                ),
              ],
              const SizedBox(width: 6),
              Icon(
                LucideIcons.chevronRight,
                size: 14,
                color: _hovered ? kb.fg : kb.fgFaint,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
