// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import '../captures/capture_models.dart' show captureKindIcon, captureKindLabel;
import 'document_mobile_layout.dart';

typedef WorkspaceHomePages = ({List<Map> recent, List<Map> favorites});

class WorkspaceHomeRecentSection extends StatefulWidget {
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
  final WorkspaceHomePages? pages;
  final bool loading;
  final Object? error;
  final VoidCallback onRetry;
  final ValueChanged<String> onOpenDocument;
  final VoidCallback? onShowAllDocuments;

  @override
  State<WorkspaceHomeRecentSection> createState() => _HomeRecentState();
}

class _HomeRecentState extends State<WorkspaceHomeRecentSection> {
  bool? _favorites;
  int _limit = 3;

  @override
  Widget build(BuildContext context) {
    final data = widget.pages;
    final hasFavorites = data != null && data.favorites.isNotEmpty;
    final favorites = hasFavorites && (_favorites ?? data.recent.isEmpty);
    final pages = favorites ? data.favorites : data?.recent;
    final more = (pages?.length ?? 0) - _limit;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _PreviewHeader(
          title: '继续写作',
          action: '全部页面',
          onTap: widget.onShowAllDocuments,
          toggle: !hasFavorites
              ? null
              : KbSegmentedControl<bool>(
                  compact: true,
                  semanticLabel: '选择页面列表',
                  value: favorites,
                  options: const [
                    KbSegmentedOption(value: false, label: '继续写作'),
                    KbSegmentedOption(value: true, label: '星标页面'),
                  ],
                  onChanged: (value) => setState(() {
                    _favorites = value;
                    _limit = 3;
                  }),
                ),
        ),
        KbListPanel(
          children: [
            if (pages == null) ...[
              if (widget.error != null && !widget.loading)
                _HomePreviewStatus('最近的页面暂时无法加载', onRetry: widget.onRetry)
              else
                for (var i = 0; i < 3; i++)
                  _HomePreviewSkeletonRow(
                    compact: widget.compact,
                    titleWidthFactor: i.isEven ? 0.58 : 0.42,
                    showTrailing: true,
                  ),
            ] else if (pages.isEmpty)
              const _HomePreviewStatus('还没有最近访问的页面')
            else ...[
              for (final (index, page) in pages.take(_limit).indexed)
                _pageRow(page, favorites, index),
              if (pages.length > 3)
                Wrap(
                  alignment: WrapAlignment.center,
                  children: [
                    if (more > 0)
                      TextButton.icon(
                        style: TextButton.styleFrom(
                          foregroundColor: context.kb.ink2,
                        ),
                        onPressed: () => setState(() => _limit += 20),
                        icon: const Icon(LucideIcons.chevronDown, size: 14),
                        label: Text(more > 20 ? '再看 20 篇' : '展开其余 $more 篇'),
                      ),
                    if (_limit > 3)
                      TextButton.icon(
                        style: TextButton.styleFrom(
                          foregroundColor: context.kb.ink2,
                        ),
                        onPressed: () => setState(() => _limit = 3),
                        icon: const Icon(LucideIcons.chevronUp, size: 14),
                        label: const Text('收起列表'),
                      ),
                  ],
                ),
            ],
          ],
        ),
      ],
    );
  }

  Widget _pageRow(Map page, bool favorites, int index) {
    final time = formatDocumentRelativeTime(
      page['visitedAt'] ?? page['updatedAt'],
      widget.now,
    );
    final label = page['visitedAt'] != null ? '最近访问' : '最后更新';
    return KbListRow(
      icon: favorites ? LucideIcons.star : LucideIcons.fileText,
      title: kbNonEmptyString(page['title']) ?? '无标题',
      subtitle: time.isEmpty ? null : '$label · $time',
      isCurrent: !favorites && index == 0,
      dense: !widget.compact,
      showChevron: !widget.compact,
      onTap: () => widget.onOpenDocument(page['id'] as String),
    );
  }
}

class WorkspaceHomeCapturesSection extends StatelessWidget {
  const WorkspaceHomeCapturesSection({
    super.key,
    required this.now,
    required this.compact,
    required this.items,
    required this.count,
    required this.loading,
    required this.error,
    required this.onRetry,
    required this.onOpenCapture,
    this.onOpenCaptures,
  });

  final DateTime now;
  final bool compact;
  final List<Map>? items;
  final int? count;
  final bool loading;
  final Object? error;
  final VoidCallback onRetry;
  final ValueChanged<Object?> onOpenCapture;
  final VoidCallback? onOpenCaptures;

  @override
  Widget build(BuildContext context) {
    final items = this.items;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _PreviewHeader(
          title: '最近收集',
          count: count,
          action: '进入收集箱',
          onTap: onOpenCaptures,
        ),
        KbListPanel(
          children: [
            if (items == null) ...[
              if (error != null && !loading)
                _HomePreviewStatus('收集暂时无法加载', onRetry: onRetry)
              else
                for (var i = 0; i < 3; i++)
                  _HomePreviewSkeletonRow(
                    compact: compact,
                    titleWidthFactor: i.isEven ? 0.68 : 0.48,
                    showTrailing: false,
                  ),
            ] else if (items.isEmpty)
              const _HomePreviewStatus('暂无收集卡片')
            else
              for (final capture in items)
                KbListRow(
                  icon: captureKindIcon(capture['kind']),
                  title:
                      kbNonEmptyString(capture['displayTitle']) ??
                      kbNonEmptyString(capture['title']) ??
                      kbNonEmptyString(capture['rawText']) ??
                      kbNonEmptyString(capture['sourceUrl']) ??
                      '未命名收集',
                  subtitle: [
                    kbNonEmptyString(capture['sourceHostname']) ??
                        captureKindLabel(capture['kind']),
                    if (compact)
                      formatDocumentRelativeTime(capture['createdAt'], now),
                  ].where((text) => text.isNotEmpty).join(' · '),
                  trailingText: compact
                      ? null
                      : formatDocumentRelativeTime(capture['createdAt'], now),
                  dense: !compact,
                  showChevron: !compact,
                  onTap: () => onOpenCapture(capture['id']),
                ),
          ],
        ),
      ],
    );
  }
}

class _PreviewHeader extends StatelessWidget {
  const _PreviewHeader({
    required this.title,
    required this.action,
    required this.onTap,
    this.toggle,
    this.count,
  });

  final String title;
  final String action;
  final VoidCallback? onTap;
  final Widget? toggle;
  final int? count;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(left: 4, right: 4, bottom: 8),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 36),
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            toggle ??
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      title,
                      style: kb.uiTextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: kb.ink2,
                      ),
                    ),
                    if ((count ?? 0) > 0) ...[
                      const SizedBox(width: 8),
                      Text(
                        '$count 条',
                        style: kb.tabularTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.ink2,
                        ),
                      ),
                    ],
                  ],
                ),
            if (onTap != null) _SectionLink(label: action, onTap: onTap!),
          ],
        ),
      ),
    );
  }
}

class _SectionLink extends StatelessWidget {
  const _SectionLink({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return TextButton.icon(
      onPressed: onTap,
      style: TextButton.styleFrom(
        foregroundColor: kb.ink2,
        padding: const EdgeInsets.symmetric(horizontal: 4),
        minimumSize: const Size(44, 36),
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        textStyle: kb.uiTextStyle(fontSize: 13, fontWeight: FontWeight.w500),
      ),
      iconAlignment: IconAlignment.end,
      icon: Icon(LucideIcons.chevronRight, size: 14, color: kb.ink3),
      label: Text(label),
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
