// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_navigation.dart';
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
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: active ? kb.segmentThumb : kb.well,
            borderRadius: kb.borderRadiusFull,
            border: active ? Border.all(color: kb.rimFlat, width: 0.5) : null,
            boxShadow: active ? kb.shadowSegment : const <BoxShadow>[],
          ),
          child: Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              color: active ? kb.ink : kb.ink2,
            ),
          ),
        ),
      ),
    );
  }

  Widget _skeletonList(KbTokens kb) => KbSkeleton(
    enabled: true,
    child: KbGlassPanel(
      radius: kb.radiusPanel,
      child: Column(
        children: [
          for (var i = 0; i < 5; i++)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              decoration: i < 4
                  ? BoxDecoration(
                      border: Border(
                        bottom: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    )
                  : null,
              child: Row(
                children: [
                  Icon(LucideIcons.fileText, size: 17, color: kb.ink2),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('文档标题占位文本', style: kb.uiTextStyle(fontSize: 14)),
                        const SizedBox(height: 4),
                        Text(
                          '个人空间 / 路径占位',
                          style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '2026-01-01',
                    style: kb.tabularTextStyle(fontSize: 12, color: kb.ink3),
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

    final compact = isCompactViewport(context);
    final bottomClearance =
        WorkspaceMobileNavScope.maybeOf(context)?.bottomClearance ?? 0;

    Widget row(Map<String, dynamic> item, {required bool showBottomBorder}) {
      final id = item['id'] as String;
      final title = item['title'] as String? ?? '';
      final displayTitle = title.isEmpty ? '无标题' : title;
      final date = DateTime.tryParse(item['updatedAt'] as String? ?? '')
          ?.toLocal();
      final isSelected = selected.contains(id);

      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Material(
            color: isSelected ? kb.well : Colors.transparent,
            child: InkWell(
              hoverColor: kb.hover,
              splashFactory: NoSplash.splashFactory,
              onTap: () => widget.onOpenDocument(id),
              child: Padding(
                padding: EdgeInsets.symmetric(
                  horizontal: compact ? 16 : 14,
                  vertical: compact ? 13 : 11,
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
                    SizedBox(
                      width: 28,
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Icon(
                          LucideIcons.fileText,
                          size: 17,
                          color: isSelected ? kb.amber : kb.ink2,
                        ),
                      ),
                    ),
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
                              fontSize: compact ? 15 : 14,
                              color: kb.ink,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            path(id),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.ink2,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (date != null) ...[
                      Text(
                        '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}',
                        style: kb.tabularTextStyle(
                          fontSize: 12,
                          color: kb.ink3,
                        ),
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
          ),
          if (showBottomBorder)
            Padding(
              padding: EdgeInsets.only(left: compact ? 60 : 14),
              child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            ),
        ],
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
        color: isSelected ? kb.well : Colors.transparent,
        child: InkWell(
          hoverColor: kb.hover,
          splashFactory: NoSplash.splashFactory,
          onTap: () => widget.onOpenDocument(id),
          child: Padding(
            padding: const EdgeInsets.all(16),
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
                    Icon(
                      LucideIcons.fileText,
                      size: 16,
                      color: isSelected ? kb.amber : kb.ink2,
                    ),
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
                const SizedBox(height: 12),
                Text(
                  displayTitle,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontWeight: FontWeight.w600,
                    fontSize: 15,
                    height: 1.35,
                    color: kb.ink,
                  ),
                ),
                if (docPath.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    docPath,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                  ),
                ],
                if (date != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}',
                    style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink3),
                  ),
                ],
              ],
            ),
          ),
        ),
      );
    }

    Widget filterInput() => ShadInput(
      key: const ValueKey('all-docs-filter'),
      controller: filter,
      onChanged: (_) => setState(() {}),
      placeholder: const Text('按标题或路径筛选…'),
      decoration: ShadDecoration(
        color: kb.glass,
        shadows: kb.shadowGlass,
        border: ShadBorder.all(
          radius: kb.borderRadiusFull,
          color: kb.rimFlat,
          width: 0.5,
        ),
        focusedBorder: ShadBorder.all(
          radius: kb.borderRadiusFull,
          color: kb.amber,
          width: 1,
        ),
      ),
      leading: Padding(
        padding: const EdgeInsets.only(right: 4),
        child: Icon(LucideIcons.search, size: 14, color: kb.ink3),
      ),
    );

    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compactDrawerAvailable =
        drawer != null && drawer.isCompact && drawer.hasDrawer;
    return ensureKbShadTheme(
      context,
      child: Column(
        children: [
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
          Expanded(
            child: SingleChildScrollView(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1040),
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(
                      compact ? 16 : 28,
                      compact ? 8 : 20,
                      compact ? 16 : 28,
                      48 + bottomClearance,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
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
                                leading: const Icon(LucideIcons.plus, size: 15),
                                child: const Text('新建页面'),
                              ),
                          ],
                        ),
                        SizedBox(height: compact ? 14 : 20),
                        if (compact) ...[
                          filterInput(),
                          const SizedBox(height: 10),
                        ],
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            if (!compact)
                              SizedBox(width: 260, child: filterInput()),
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
                                const SizedBox(width: 4),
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
                            child: KbGlassCapsule(
                              material: KbGlassMaterial.chrome,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 6,
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    '已选择 ${selected.length} 篇',
                                    style: kb.tabularTextStyle(
                                      color: kb.ink2,
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w500,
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
                        const SizedBox(height: 18),
                        if (loading && items.isEmpty)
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
                                      child: KbGlassPanel(
                                        radius: kb.radiusTile,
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
