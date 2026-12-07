// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_navigation.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'all_documents_controls.dart';
import 'all_documents_items.dart';
import 'document_ui_helpers.dart';

class AllDocumentsView extends StatefulWidget {
  const AllDocumentsView({
    super.key,
    required this.api,
    required this.tree,
    required this.onOpenDocument,
    required this.onCreate,
    this.onPeekDocument,
    this.embedded = false,
    this.extraBottomPadding = 0.0,
  });
  final ApiClient api;
  final List<dynamic> tree;
  final ValueChanged<String> onOpenDocument;
  final ValueChanged<String>? onPeekDocument;
  final VoidCallback onCreate;
  final bool embedded;
  final double extraBottomPadding;
  @override
  State<AllDocumentsView> createState() => _AllDocumentsViewState();
}

class _AllDocumentsViewState extends State<AllDocumentsView> {
  final filter = TextEditingController();
  List<dynamic> summaries = [];
  List<dynamic> tags = [];
  List<dynamic>? tagDocuments;
  final Map<String, List<dynamic>> _tagDocumentsCache =
      <String, List<dynamic>>{};
  final selected = <String>{};
  String? tagId;
  String? _loadedTagId;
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
    final cached = id == null ? null : _tagDocumentsCache[id];
    setState(() {
      tagId = id;
      selected.clear();
      loading = id != null;
      error = null;
      if (id == null) {
        _loadedTagId = null;
      } else if (cached != null) {
        tagDocuments = cached;
        _loadedTagId = id;
      }
    });
    if (id == null) return;
    try {
      final data = await widget.api.get(
        '/api/v1/tags/${Uri.encodeComponent(id)}/documents',
        query: {'limit': 100},
      ) as List;
      if (mounted && generation == token) {
        _tagDocumentsCache[id] = data;
        setState(() {
          tagDocuments = data;
          _loadedTagId = id;
        });
      }
    } catch (_) {
      if (mounted && generation == token) setState(() => error = '无法加载此标签的文档');
    } finally {
      if (mounted && generation == token) setState(() => loading = false);
    }
  }

  void _toggleSelected(String id, bool checked) {
    setState(() {
      if (checked) {
        selected.add(id);
      } else {
        selected.remove(id);
      }
    });
  }

  @override
  void dispose() {
    generation++;
    filter.dispose();
    super.dispose();
  }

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

    final effectiveTagId = tagId == null
        ? null
        : (_loadedTagId == tagId ? tagId : _loadedTagId);
    final merged = <String, Map<String, dynamic>>{};
    if (effectiveTagId == null) {
      for (final item in treeById.values) {
        merged[item['id'] as String] = {...item};
      }
    }
    for (final raw in effectiveTagId == null ? summaries : tagDocuments ?? []) {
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

    final compact = widget.embedded || isCompactViewport(context);
    final bottomClearance = widget.embedded
        ? widget.extraBottomPadding
        : (WorkspaceMobileNavScope.maybeOf(context)?.bottomClearance ?? 0);
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compactDrawerAvailable =
        !widget.embedded && drawer != null && drawer.isCompact && drawer.hasDrawer;

    return ensureKbShadTheme(
      context,
      child: Column(
        children: [
          if (!widget.embedded) ...[
            if (compactDrawerAvailable)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
                child: Row(
                  children: [
                    const WorkspaceMobileDrawerButton(size: 44),
                    const Spacer(),
                    ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: widget.onCreate,
                      leading: const Icon(LucideIcons.plus, size: 15),
                      child: const Text('新建页面'),
                    ),
                  ],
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
          ],
          Expanded(
            child: SingleChildScrollView(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1040),
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(
                      compact ? 16 : 28,
                      widget.embedded ? 8 : (compact ? 8 : 20),
                      compact ? 16 : 28,
                      widget.embedded
                          ? bottomClearance
                          : 48 + bottomClearance,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (!widget.embedded) ...[
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '全部文档',
                                      style: kb.uiTextStyle(
                                        fontSize: compact ? 32 : 28,
                                        fontWeight: FontWeight.w700,
                                        letterSpacing: compact ? -0.6 : -0.4,
                                        height: 1.15,
                                        color: kb.ink,
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Wrap(
                                      spacing: 10,
                                      runSpacing: 4,
                                      crossAxisAlignment:
                                          WrapCrossAlignment.center,
                                      children: [
                                        Text(
                                          '共 ${items.length} 篇文档',
                                          style: kb.tabularTextStyle(
                                            color: kb.ink2,
                                            fontSize: 13.5,
                                          ),
                                        ),
                                        if (loading && items.isNotEmpty)
                                          KbLoadingStatus(
                                            '正在更新…',
                                            style: kb.uiTextStyle(
                                              fontSize: 12,
                                              color: kb.ink3,
                                            ),
                                          ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                              if (!compactDrawerAvailable)
                                ShadButton(
                                  size: compact
                                      ? ShadButtonSize.sm
                                      : ShadButtonSize.regular,
                                  onPressed: widget.onCreate,
                                  leading: const Icon(
                                    LucideIcons.plus,
                                    size: 15,
                                  ),
                                  child: const Text('新建页面'),
                                ),
                            ],
                          ),
                          SizedBox(height: compact ? 14 : 20),
                        ] else ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Row(
                              children: [
                                Text(
                                  '共 ${items.length} 篇文档',
                                  style: kb.tabularTextStyle(
                                    color: kb.ink2,
                                    fontSize: 12.5,
                                  ),
                                ),
                                if (loading && items.isNotEmpty) ...[
                                  const SizedBox(width: 8),
                                  KbLoadingStatus(
                                    '正在更新…',
                                    style: kb.uiTextStyle(
                                      fontSize: 12,
                                      color: kb.ink3,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],
                        AllDocumentsToolbar(
                          compact: compact,
                          filter: filter,
                          byTitle: byTitle,
                          grid: grid,
                          tags: tags,
                          tagId: tagId,
                          tagsUnavailable: tagsUnavailable,
                          onFilterChanged: () => setState(() {}),
                          onByTitleChanged: (next) =>
                              setState(() => byTitle = next),
                          onGridChanged: (next) => setState(() => grid = next),
                          onSelectTag: _selectTag,
                          onRetryTags: _load,
                        ),
                        if (selected.isNotEmpty)
                          AllDocumentsSelectionBar(
                            selectedCount: selected.length,
                            onClear: () => setState(selected.clear),
                            onOpenSelected: selected.length == 1
                                ? () => widget.onOpenDocument(selected.single)
                                : null,
                          ),
                        const SizedBox(height: 18),
                        if (loading && items.isEmpty)
                          const AllDocumentsSkeletonList()
                        else if (error != null)
                          ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: tagId == null
                                ? _load
                                : () => _selectTag(tagId),
                            child: Text('$error，点击重试'),
                          )
                        else if (items.isEmpty)
                          KbGlassPanel(
                            radius: kb.radiusPanel,
                            child: const SizedBox(
                              width: double.infinity,
                              child: KbEmptyState(
                                icon: LucideIcons.fileSearch,
                                title: '没有符合当前筛选条件的文档',
                                description: '尝试调整关键词或切换标签筛选。',
                              ),
                            ),
                          )
                        else if (!grid)
                          KbGlassPanel(
                            radius: kb.radiusPanel,
                            child: Column(
                              children: [
                                for (var i = 0; i < items.length; i++)
                                  AllDocumentsListRow(
                                    item: items[i],
                                    docPath: path(items[i]['id'] as String),
                                    compact: compact,
                                    isSelected: selected.contains(
                                      items[i]['id'] as String,
                                    ),
                                    showBottomBorder: i < items.length - 1,
                                    onToggleSelected: (checked) =>
                                        _toggleSelected(
                                          items[i]['id'] as String,
                                          checked,
                                        ),
                                    onOpen: () => widget.onOpenDocument(
                                      items[i]['id'] as String,
                                    ),
                                    onPeek: widget.onPeekDocument == null
                                        ? null
                                        : () => widget.onPeekDocument!(
                                            items[i]['id'] as String,
                                          ),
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
                                      child: KbGlassPanel(
                                        radius: kb.radiusTile,
                                        child: AllDocumentsGridCard(
                                          doc: item,
                                          docPath: path('${item['id']}'),
                                          compact: compact,
                                          isSelected: selected.contains(
                                            '${item['id']}',
                                          ),
                                          onToggleSelected: (checked) =>
                                              _toggleSelected(
                                                '${item['id']}',
                                                checked,
                                              ),
                                          onOpen: () => widget.onOpenDocument(
                                            '${item['id']}',
                                          ),
                                          onPeek: widget.onPeekDocument == null
                                              ? null
                                              : () => widget.onPeekDocument!(
                                                  '${item['id']}',
                                                ),
                                        ),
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
                                color: kb.ink3,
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
