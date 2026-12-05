// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

typedef WorkspaceHomeCapturePreviews = ({List<Map> items, int count});

String _formatRelativeTime(Object? value, DateTime now) {
  final date = value is String ? DateTime.tryParse(value)?.toLocal() : null;
  if (date == null) return '';
  final diff = now.difference(date);
  if (diff.isNegative || diff.inMinutes < 1) return '刚刚';
  if (diff.inHours < 1) return '${diff.inMinutes} 分钟前';
  if (diff.inDays < 1) return '${diff.inHours} 小时前';
  if (diff.inDays < 7) return '${diff.inDays} 天前';
  return '${date.month} 月 ${date.day} 日';
}

IconData _captureKindGlyph(Object? kind) => switch (kind) {
  'link' => LucideIcons.link2,
  'quote' => LucideIcons.quote,
  'image' => LucideIcons.image,
  'note' => LucideIcons.stickyNote,
  _ => LucideIcons.inbox,
};

class WorkspaceHomeRecentSection extends StatelessWidget {
  const WorkspaceHomeRecentSection({
    super.key,
    required this.now,
    required this.compact,
    required this.pages,
    required this.loading,
    required this.error,
    required this.onRetry,
    required this.onOpenDocument,
    this.onShowAllDocuments,
  });

  final DateTime now;
  final bool compact;
  final List<Map>? pages;
  final bool loading;
  final Object? error;
  final VoidCallback onRetry;
  final ValueChanged<String> onOpenDocument;
  final VoidCallback? onShowAllDocuments;

  @override
  Widget build(BuildContext context) {
    final headerLink = onShowAllDocuments == null
        ? null
        : _SectionLink(label: '全部页面', onTap: onShowAllDocuments!);
    final currentPages = pages;
    if (currentPages == null) {
      if (error != null && !loading) {
        return KbListPanel(
          title: '继续写作',
          trailing: headerLink,
          showDividers: false,
          children: [_HomePreviewStatus('最近的页面暂时无法加载', onRetry: onRetry)],
        );
      }
      return KbListPanel(
        title: '继续写作',
        trailing: headerLink,
        children: [
          for (var i = 0; i < 3; i++)
            _HomePreviewSkeletonRow(
              compact: compact,
              titleWidthFactor: i.isEven ? 0.58 : 0.42,
              showTrailing: true,
            ),
        ],
      );
    }
    if (currentPages.isEmpty) {
      return KbListPanel(
        title: '继续写作',
        trailing: headerLink,
        showDividers: false,
        children: const [_HomePreviewStatus('还没有最近访问的页面')],
      );
    }
    return KbListPanel(
      title: '继续写作',
      trailing: headerLink,
      children: [
        for (final (index, page) in currentPages.indexed)
          KbListRow(
            icon: LucideIcons.fileText,
            title: kbNonEmptyString(page['title']) ?? '无标题',
            subtitle: index == 0 ? '最近编辑' : null,
            trailingText: _formatRelativeTime(
              page['visitedAt'] ?? page['updatedAt'],
              now,
            ),
            isCurrent: index == 0,
            dense: !compact,
            showChevron: true,
            onTap: () => onOpenDocument(page['id'] as String),
          ),
      ],
    );
  }
}

class WorkspaceHomeCapturesSection extends StatelessWidget {
  const WorkspaceHomeCapturesSection({
    super.key,
    required this.now,
    required this.compact,
    required this.previews,
    required this.loading,
    required this.error,
    required this.onRetry,
    required this.onOpenCapture,
    this.onOpenCaptures,
  });

  final DateTime now;
  final bool compact;
  final WorkspaceHomeCapturePreviews? previews;
  final bool loading;
  final Object? error;
  final VoidCallback onRetry;
  final ValueChanged<Object?> onOpenCapture;
  final VoidCallback? onOpenCaptures;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final currentPreviews = previews;
    final count = currentPreviews?.count;
    final trailing = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if ((count ?? 0) > 0) ...[
          Text(
            '$count 条',
            style: kb.tabularTextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: kb.ink2,
            ),
          ),
          const SizedBox(width: 8),
        ],
        if (onOpenCaptures != null)
          _SectionLink(label: '进入收集箱', onTap: onOpenCaptures!),
      ],
    );

    if (currentPreviews == null) {
      if (error != null && !loading) {
        return KbListPanel(
          title: '待整理收集',
          trailing: trailing,
          showDividers: false,
          children: [_HomePreviewStatus('收集暂时无法加载', onRetry: onRetry)],
        );
      }
      return KbListPanel(
        title: '待整理收集',
        trailing: trailing,
        children: [
          for (var i = 0; i < 3; i++)
            _HomePreviewSkeletonRow(
              compact: compact,
              titleWidthFactor: i.isEven ? 0.68 : 0.48,
              showTrailing: false,
            ),
        ],
      );
    }
    final items = currentPreviews.items;
    if (items.isEmpty) {
      return KbListPanel(
        title: '待整理收集',
        trailing: trailing,
        showDividers: false,
        children: const [_HomePreviewStatus('暂无收集卡片')],
      );
    }
    return KbListPanel(
      title: '待整理收集',
      trailing: trailing,
      children: [
        for (final capture in items)
          KbListRow(
            icon: _captureKindGlyph(capture['kind']),
            title:
                kbNonEmptyString(capture['displayTitle']) ??
                kbNonEmptyString(capture['rawText']) ??
                '未命名收集',
            subtitle: capture['sourceHostname'] as String? ?? '收集',
            trailingText: _formatRelativeTime(capture['createdAt'], now),
            dense: !compact,
            showChevron: true,
            onTap: () => onOpenCapture(capture['id']),
          ),
      ],
    );
  }
}

class _SectionLink extends StatefulWidget {
  const _SectionLink({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  State<_SectionLink> createState() => _SectionLinkState();
}

class _SectionLinkState extends State<_SectionLink> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final fg = _hovered ? kb.ink : kb.ink2;
    return MouseRegion(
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
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.overlayOf(context),
              curve: KbMotion.curve,
              builder: (context, color, _) => Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    widget.label,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: color ?? fg,
                    ),
                  ),
                  const SizedBox(width: 2),
                  Icon(LucideIcons.chevronRight, size: 13.5, color: kb.ink3),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _HomePreviewSkeletonRow extends StatelessWidget {
  const _HomePreviewSkeletonRow({
    required this.compact,
    required this.titleWidthFactor,
    required this.showTrailing,
  });

  final bool compact;
  final double titleWidthFactor;
  final bool showTrailing;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbSkeleton(
      enabled: true,
      child: ConstrainedBox(
        constraints: BoxConstraints(minHeight: compact ? 66 : 54),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
          child: Row(
            children: [
              Container(
                width: 20,
                height: 20,
                margin: const EdgeInsets.symmetric(horizontal: 5),
                decoration: BoxDecoration(
                  color: kb.well,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    FractionallySizedBox(
                      widthFactor: titleWidthFactor,
                      alignment: Alignment.centerLeft,
                      child: Container(
                        height: 13,
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusFull,
                        ),
                      ),
                    ),
                    const SizedBox(height: 7),
                    FractionallySizedBox(
                      widthFactor: 0.28,
                      alignment: Alignment.centerLeft,
                      child: Container(
                        height: 10,
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusFull,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              if (showTrailing) ...[
                const SizedBox(width: 12),
                Container(
                  width: 44,
                  height: 11,
                  decoration: BoxDecoration(
                    color: kb.well,
                    borderRadius: kb.borderRadiusFull,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _HomePreviewStatus extends StatelessWidget {
  const _HomePreviewStatus(this.label, {this.onRetry});

  final String label;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
      child: Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        children: [
          Text(label, style: kb.uiTextStyle(fontSize: 13, color: kb.ink2)),
          if (onRetry != null)
            TextButton(onPressed: onRetry, child: const Text('重试')),
        ],
      ),
    );
  }
}
