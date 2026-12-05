// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';

class AllDocumentsView extends StatefulWidget {
  const AllDocumentsView({
    super.key,
    required this.api,
    required this.tree,
    required this.onOpenDocument,
    required this.onCreate,
    this.onPeekDocument,
  });
  final ApiClient api;
  final List<dynamic> tree;
  final ValueChanged<String> onOpenDocument;
  final ValueChanged<String>? onPeekDocument;
  final VoidCallback onCreate;
  @override
  State<AllDocumentsView> createState() => _AllDocumentsViewState();
}

class _AllDocumentsViewState extends State<AllDocumentsView> {
  final filter = TextEditingController();
  List<dynamic> summaries = [];
  List<dynamic> tags = [];
  List<dynamic>? tagDocuments;
  final selected = <String>{};
  String? tagId;
  bool loading = true;
  bool tagsUnavailable = false;
  String? error;
  bool byTitle = false;
  bool grid = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final token = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final data = await widget.api.get(
        '/api/v1/documents',
        query: {'limit': 100},
      ) as List;
      if (mounted && generation == token) setState(() => summaries = data);
    } catch (_) {
      if (mounted && generation == token) setState(() => error = '无法加载文档列表');
    }
    try {
      final result =
          await widget.api.get('/api/v1/tags', query: {'limit': 100}) as List;
      if (mounted && generation == token) {
        setState(() {
          tags = result;
          tagsUnavailable = false;
        });
      }
    } catch (_) {
      if (mounted && generation == token) {
        setState(() => tagsUnavailable = true);
      }
    }
    if (mounted && generation == token) setState(() => loading = false);
  }

  Future<void> _selectTag(String? id) async {
    final token = ++generation;
    setState(() {
      tagId = id;
      selected.clear();
      loading = id != null;
      error = null;
      tagDocuments = null;
    });
    if (id == null) return;
    try {
      final data = await widget.api.get(
        '/api/v1/tags/${Uri.encodeComponent(id)}/documents',
        query: {'limit': 100},
      ) as List;
      if (mounted && generation == token) setState(() => tagDocuments = data);
    } catch (_) {
      if (mounted && generation == token) setState(() => error = '无法加载此标签的文档');
    } finally {
      if (mounted && generation == token) setState(() => loading = false);
    }
  }

  @override
  void dispose() {
    generation++;
    filter.dispose();
    super.dispose();
  }

  Widget _tagPill({
    required String label,
    required bool active,
    required VoidCallback onTap,
  }) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: active ? kb.primary : kb.surface,
            borderRadius: kb.borderRadiusMenuItem,
            boxShadow: kb.shadowCard,
          ),
          child: Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: active ? FontWeight.w500 : FontWeight.w400,
              color: active ? kb.onPrimary : kb.fgMuted,
            ),
          ),
        ),
      ),
    );
  }

  Widget _skeletonList(KbTokens kb) => KbSkeleton(
    enabled: true,
    child: Container(
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowCard,
      ),
      child: Column(
        children: [
          for (var i = 0; i < 5; i++)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: i < 4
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
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('文档标题占位文本', style: kb.uiTextStyle(fontSize: 13)),
                        const SizedBox(height: 4),
                        Text(
                          '个人空间 / 路径占位',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '2026-01-01',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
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
    final treeById = <String, Map<String, dynamic>>{
      for (final item in widget.tree)
        if (item is Map && item['id'] is String)
          item['id'] as String: Map<String, dynamic>.from(item),
    };
    String path(String id) {
      final titles = <String>[];
      final seen = <String>{id};
      var parent = treeById[id]?['parentId'];
      while (parent is String && seen.add(parent)) {
        final item = treeById[parent];
        if (item == null) break;
        final title = item['title'] as String? ?? '';
        titles.add(title.isEmpty ? '无标题' : title);
        parent = item['parentId'];
      }
      return titles.isEmpty ? '个人空间' : '个人空间 / ${titles.reversed.join(' / ')}';
    }

    final merged = <String, Map<String, dynamic>>{};
    if (tagId == null) {
      for (final item in treeById.values) {
        merged[item['id'] as String] = {...item};
      }
    }
    for (final raw in tagId == null ? summaries : tagDocuments ?? []) {
      if (raw is Map && raw['id'] is String) {
        final id = raw['id'] as String;
        merged[id] = {...?merged[id], ...Map<String, dynamic>.from(raw)};
      }
    }
    final q = filter.text.trim().toLowerCase();
    final items = merged.values
        .where(
          (item) => '${item['title'] ?? ''} ${path(item['id'] as String)}'
              .toLowerCase()
              .contains(q),
        )
        .toList();
    items.sort((a, b) {
      final nameA = (a['title'] as String? ?? '').toLowerCase();
      final nameB = (b['title'] as String? ?? '').toLowerCase();
      final dateA = DateTime.tryParse(a['updatedAt'] as String? ?? '');
      final dateB = DateTime.tryParse(b['updatedAt'] as String? ?? '');
      final dateCompare = dateB == null
          ? (dateA == null ? 0 : -1)
          : dateA == null
          ? 1
          : dateB.compareTo(dateA);
      final result = byTitle ? nameA.compareTo(nameB) : dateCompare;
      return result != 0
          ? result
          : (a['id'] as String).compareTo(b['id'] as String);
    });

    final compact = isCompactViewport(context);

    Widget row(Map<String, dynamic> item, {required bool showBottomBorder}) {
      final id = item['id'] as String;
      final title = item['title'] as String? ?? '';
      final displayTitle = title.isEmpty ? '无标题' : title;
      final date = DateTime.tryParse(item['updatedAt'] as String? ?? '')
          ?.toLocal();
      final isSelected = selected.contains(id);

      return Material(
        color: isSelected ? kb.subtle : kb.surface,
        child: InkWell(
          hoverColor: kb.hover,
          splashFactory: NoSplash.splashFactory,
          onTap: () => widget.onOpenDocument(id),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              border: showBottomBorder
                  ? Border(
                      bottom: BorderSide(
                        color: kb.line.withValues(alpha: 0.55),
                      ),
                    )
                  : null,
            ),
            child: Row(
              children: [
                if (!compact) ...[
                  Semantics(
                    label: '选择$displayTitle',
                    checked: isSelected,
                    child: ShadCheckbox(
                      key: ValueKey('all-docs-check-$id'),
                      value: isSelected,
                      onChanged: (checked) => setState(() {
                        if (checked) {
                          selected.add(id);
                        } else {
                          selected.remove(id);
                        }
                      }),
                    ),
                  ),
                  const SizedBox(width: 10),
                ],
                Icon(LucideIcons.fileText, size: 15, color: kb.fgMuted),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        displayTitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontWeight: FontWeight.w500,
                          fontSize: 13,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        path(id),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                if (date != null) ...[
                  Text(
                    '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                  ),
                  if (!compact && widget.onPeekDocument != null)
                    const SizedBox(width: 6),
                ],
                if (!compact && widget.onPeekDocument != null)
                  DocumentIconButton(
                    tooltip: '预览 $displayTitle',
                    icon: LucideIcons.eye,
                    size: 28,
                    iconSize: 15,
                    onPressed: () => widget.onPeekDocument!(id),
                  ),
              ],
            ),
          ),
        ),
      );
    }

    Widget gridCard(Map<String, dynamic> doc) {
      final id = '${doc['id']}';
      final title = '${doc['title'] ?? ''}';
      final displayTitle = title.isEmpty ? '无标题页面' : title;
      final isSelected = selected.contains(id);
      final updatedAt = doc['updatedAt'] as String?;
      final date = updatedAt == null ? null : DateTime.tryParse(updatedAt);
      final docPath = path(id);

      return Material(
        color: isSelected ? kb.subtle : kb.surface,
        child: InkWell(
          hoverColor: kb.hover,
          splashFactory: NoSplash.splashFactory,
          onTap: () => widget.onOpenDocument(id),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Row(
                  children: [
                    if (!compact) ...[
                      Semantics(
                        label: '选择$displayTitle',
                        checked: isSelected,
                        child: ShadCheckbox(
                          key: ValueKey('all-docs-check-$id'),
                          value: isSelected,
                          onChanged: (checked) => setState(() {
                            if (checked) {
                              selected.add(id);
                            } else {
                              selected.remove(id);
                            }
                          }),
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Icon(LucideIcons.fileText, size: 15, color: kb.fgMuted),
                    const Spacer(),
                    if (!compact && widget.onPeekDocument != null)
                      DocumentIconButton(
                        tooltip: '预览 $displayTitle',
                        icon: LucideIcons.eye,
                        size: 26,
                        iconSize: 14,
                        onPressed: () => widget.onPeekDocument!(id),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                Text(
                  displayTitle,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontWeight: FontWeight.w600,
                    fontSize: 14,
                    height: 1.35,
                  ),
                ),
                if (docPath.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    docPath,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                ],
                if (date != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}',
                    style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                  ),
                ],
              ],
            ),
          ),
        ),
      );
    }

    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compactDrawerAvailable =
        drawer != null && drawer.isCompact && drawer.hasDrawer;
    return ensureKbShadTheme(
      context,
      child: Column(
        children: [
          if (compactDrawerAvailable)
            DecoratedBox(
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: kb.line)),
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                child: Row(
                  children: [
                    const WorkspaceMobileDrawerButton(),
                    Text(
                      '全部文档',
                      style: kb.serifTextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                        color: kb.fg,
                      ),
                    ),
                  ],
                ),
              ),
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
                  constraints: const BoxConstraints(maxWidth: 1040),
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(
                      compact ? 16 : 28,
                      compact ? 14 : 22,
                      compact ? 16 : 28,
                      48,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (!compactDrawerAvailable) ...[
                                    Text(
                                      '全部文档',
                                      style: kb.serifTextStyle(
                                        fontSize: 28,
                                        fontWeight: FontWeight.w600,
                                        height: 1.25,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                  ],
                                  Text(
                                    '共 ${items.length} 篇文档',
                                    style: kb.uiTextStyle(
                                      color: kb.fgMuted,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            ShadButton(
                              size: compact
                                  ? ShadButtonSize.sm
                                  : ShadButtonSize.regular,
                              onPressed: widget.onCreate,
                              leading: const Icon(LucideIcons.plus, size: 15),
                              child: const Text('新建页面'),
                            ),
                          ],
                        ),
                        SizedBox(height: compact ? 14 : 20),
                        if (compact) ...[
                          ShadInput(
                            key: const ValueKey('all-docs-filter'),
                            controller: filter,
                            onChanged: (_) => setState(() {}),
                            placeholder: const Text('按标题或路径筛选…'),
                            decoration: ShadDecoration(
                              color: kb.surface,
                              shadows: kb.shadowCard,
                              border: ShadBorder.all(
                                radius: kb.borderRadiusControl,
                                width: 0,
                              ),
                              focusedBorder: ShadBorder.all(
                                radius: kb.borderRadiusControl,
                                width: 0,
                              ),
                            ),
                            leading: Padding(
                              padding: const EdgeInsets.only(right: 4),
                              child: Icon(
                                LucideIcons.search,
                                size: 14,
                                color: kb.fgFaint,
                              ),
                            ),
                          ),
                          const SizedBox(height: 10),
                        ],
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            if (!compact)
                              SizedBox(
                                width: 260,
                                child: ShadInput(
                                  key: const ValueKey('all-docs-filter'),
                                  controller: filter,
                                  onChanged: (_) => setState(() {}),
                                  placeholder: const Text('按标题或路径筛选…'),
                                  decoration: ShadDecoration(
                                    color: kb.surface,
                                    shadows: kb.shadowCard,
                                    border: ShadBorder.all(
                                      radius: kb.borderRadiusControl,
                                      width: 0,
                                    ),
                                    focusedBorder: ShadBorder.all(
                                      radius: kb.borderRadiusControl,
                                      width: 0,
                                    ),
                                  ),
                                  leading: Padding(
                                    padding: const EdgeInsets.only(right: 4),
                                    child: Icon(
                                      LucideIcons.search,
                                      size: 14,
                                      color: kb.fgFaint,
                                    ),
                                  ),
                                ),
                              ),
                            DocumentSegmentedToggle<bool>(
                              value: byTitle,
                              options: const [
                                (value: false, label: '最近更新', enabled: true),
                                (value: true, label: '按标题', enabled: true),
                              ],
                              onChanged: (next) =>
                                  setState(() => byTitle = next),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                DocumentIconButton(
                                  onPressed: () => setState(() => grid = false),
                                  icon: LucideIcons.list,
                                  active: !grid,
                                  tooltip: '列表视图',
                                ),
                                const SizedBox(width: 2),
                                DocumentIconButton(
                                  onPressed: () => setState(() => grid = true),
                                  icon: LucideIcons.layoutGrid,
                                  active: grid,
                                  tooltip: '卡片视图',
                                ),
                              ],
                            ),
                          ],
                        ),
                        if (tags.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 14),
                            child: Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                _tagPill(
                                  label: '全部',
                                  active: tagId == null,
                                  onTap: () => _selectTag(null),
                                ),
                                for (final tag in tags)
                                  _tagPill(
                                    label: '#${tag['name']}',
                                    active: tagId == tag['id'],
                                    onTap: () =>
                                        _selectTag(tag['id'] as String),
                                  ),
                              ],
                            ),
                          ),
                        if (tagsUnavailable)
                          Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: ShadButton.ghost(
                              size: ShadButtonSize.sm,
                              onPressed: _load,
                              child: const Text('标签暂时无法加载，点击重试'),
                            ),
                          ),
                        if (selected.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 14),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: kb.surface,
                                borderRadius: kb.borderRadiusCard,
                                boxShadow: kb.shadowCard,
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    '已选择 ${selected.length} 篇',
                                    style: kb.uiTextStyle(
                                      color: kb.fgMuted,
                                      fontSize: 12.5,
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  ShadButton.ghost(
                                    size: ShadButtonSize.sm,
                                    onPressed: () => setState(selected.clear),
                                    child: const Text('清除'),
                                  ),
                                  if (selected.length == 1)
                                    ShadButton.outline(
                                      size: ShadButtonSize.sm,
                                      onPressed: () => widget.onOpenDocument(
                                        selected.single,
                                      ),
                                      child: const Text('打开所选'),
                                    ),
                                ],
                              ),
                            ),
                          ),
                        const SizedBox(height: 20),
                        if (loading)
                          _skeletonList(kb)
                        else if (error != null)
                          ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: tagId == null
                                ? _load
                                : () => _selectTag(tagId),
                            child: Text('$error，点击重试'),
                          )
                        else if (items.isEmpty)
                          Container(
                            width: double.infinity,
                            decoration: BoxDecoration(
                              color: kb.surface,
                              borderRadius: kb.borderRadiusCard,
                              boxShadow: kb.shadowCard,
                            ),
                            child: const KbEmptyState(
                              icon: LucideIcons.fileSearch,
                              title: '没有符合当前筛选条件的文档',
                              description: '尝试调整关键词或切换标签筛选。',
                            ),
                          )
                        else if (!grid)
                          Container(
                            clipBehavior: Clip.antiAlias,
                            decoration: BoxDecoration(
                              color: kb.surface,
                              borderRadius: kb.borderRadiusCard,
                              boxShadow: kb.shadowCard,
                            ),
                            child: Column(
                              children: [
                                for (var i = 0; i < items.length; i++)
                                  row(
                                    items[i],
                                    showBottomBorder: i < items.length - 1,
                                  ),
                              ],
                            ),
                          )
                        else
                          LayoutBuilder(
                            builder: (context, constraints) {
                              final width = constraints.maxWidth > 700
                                  ? (constraints.maxWidth - 24) / 3
                                  : constraints.maxWidth > 450
                                  ? (constraints.maxWidth - 12) / 2
                                  : constraints.maxWidth;
                              return Wrap(
                                spacing: 12,
                                runSpacing: 12,
                                children: [
                                  for (final item in items)
                                    SizedBox(
                                      width: width,
                                      child: Container(
                                        clipBehavior: Clip.antiAlias,
                                        decoration: BoxDecoration(
                                          color: kb.surface,
                                          borderRadius: kb.borderRadiusCard,
                                          boxShadow: kb.shadowCard,
                                        ),
                                        child: gridCard(item),
                                      ),
                                    ),
                                ],
                              );
                            },
                          ),
                        if ((tagId == null
                                ? summaries.length
                                : tagDocuments?.length ?? 0) >=
                            100)
                          Padding(
                            padding: const EdgeInsets.only(top: 12),
                            child: Text(
                              tagId == null
                                  ? '更新时间最多覆盖最近 100 篇；其余页面来自完整页面树。'
                                  : '标签结果最多显示最近 100 篇。',
                              style: kb.uiTextStyle(
                                color: kb.fgFaint,
                                fontSize: 12,
                              ),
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
