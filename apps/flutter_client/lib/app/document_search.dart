import 'dart:async';
import 'dart:math' as math;

import 'package:dio/dio.dart';
// Shares Flutter Material types with MaterialApp.router and existing tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../features/documents/document_reference.dart';
import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_search_controller.dart';
import 'workspace_shell.dart';

export 'workspace_search_controller.dart'
    show WorkspaceSearchChoice, WorkspaceSearchCommand;

typedef _ListRow = ({
  String? header,
  WorkspaceSearchEntry? entry,
  int? entryIndex,
});

class DocumentSearchDialog extends StatefulWidget {
  const DocumentSearchDialog({
    super.key,
    required this.api,
    this.commands = const [],
    this.loadTree,
    this.canCreatePage = false,
  });

  final ApiClient api;
  final List<WorkspaceSearchCommand> commands;
  final Future<List<dynamic>> Function()? loadTree;
  final bool canCreatePage;

  @override
  State<DocumentSearchDialog> createState() => _DocumentSearchDialogState();
}

class _DocumentSearchDialogState extends State<DocumentSearchDialog> {
  static const double _headerHeight = 28.0;
  static const double _rowHeight = 50.0;

  final _input = TextEditingController();
  final _scroll = ScrollController();
  late final _search = WorkspaceSearchController(
    currentApi: () => widget.api,
    loadTree: () => widget.loadTree?.call(),
  );
  int _selected = 0;
  bool _interruptedByComposition = false;
  bool _showFilters = false;

  @override
  void initState() {
    super.initState();
    _input.addListener(_inputChanged);
    _search.addListener(_onSearchChanged);
    unawaited(_search.loadRecent());
  }

  bool get _isComposing {
    final composing = _input.value.composing;
    return composing.isValid && !composing.isCollapsed;
  }

  void _inputChanged() {
    if (_isComposing) {
      if (_search.loading) _interruptedByComposition = true;
      _search.cancelPendingRequest();
      return;
    }
    final query = _input.text.trim();
    if (query != _search.query || _interruptedByComposition) {
      _interruptedByComposition = false;
      _resetSearch();
    }
  }

  void _onSearchChanged() => setState(() {});

  void _resetSearch({
    String? scope,
    String? tag,
    String? rootDocumentId,
    int? updatedWithinDays,
  }) {
    _selected = 0;
    _search.reset(
      _input.text.trim(),
      scope: scope,
      tag: tag,
      rootDocumentId: rootDocumentId,
      updatedWithinDays: updatedWithinDays,
    );
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  List<WorkspaceSearchEntry> get _entries {
    final lower = _search.query.toLowerCase();
    return [
      if (_search.query.isNotEmpty)
        ..._search.results
      else if (_search.scope != 'captures')
        ..._search.recent,
      for (final command in widget.commands)
        if ([
          command.label,
          ...command.keywords,
        ].any((text) => text.toLowerCase().contains(lower)))
          (
            choice: (kind: 'command', id: command.id, blockId: null),
            label: command.label,
            snippet: null,
            updatedAt: null,
            icon: command.icon,
            group: WorkspaceSearchGroup.commands,
          ),
    ];
  }

  List<_ListRow> _buildRows(List<WorkspaceSearchEntry> entries) {
    final rows = <_ListRow>[];
    WorkspaceSearchGroup? currentGroup;
    for (var i = 0; i < entries.length; i++) {
      final entry = entries[i];
      if (entry.group != currentGroup) {
        currentGroup = entry.group;
        final label = switch (entry.group) {
          WorkspaceSearchGroup.results => '搜索结果',
          WorkspaceSearchGroup.recent => '最近访问',
          WorkspaceSearchGroup.commands => '快捷命令',
        };
        rows.add((header: label, entry: null, entryIndex: null));
      }
      rows.add((header: null, entry: entry, entryIndex: i));
    }
    return rows;
  }

  void _openSelected() {
    final entries = _entries;
    if (entries.isEmpty) return;
    _choose(entries[_selected.clamp(0, entries.length - 1)]);
  }

  void _choose(WorkspaceSearchEntry item, {bool preview = false}) {
    if (_isComposing) return;
    final choice = item.choice;
    Navigator.pop(
      context,
      preview
          ? (kind: 'peekDocument', id: choice.id, blockId: choice.blockId)
          : choice,
    );
  }

  void _scrollToSelected(List<_ListRow> rows, int selectedIndex) {
    if (!_scroll.hasClients) return;
    var offset = 0.0;
    for (final row in rows) {
      if (row.entryIndex == selectedIndex) {
        final top = offset;
        final bottom = top + _rowHeight;
        final position = _scroll.position;
        if (top < position.pixels) {
          _scroll.jumpTo(top.clamp(0, position.maxScrollExtent));
        } else if (bottom > position.pixels + position.viewportDimension) {
          _scroll.jumpTo(
            (bottom - position.viewportDimension).clamp(
              0,
              position.maxScrollExtent,
            ),
          );
        }
        return;
      }
      offset += row.header != null ? _headerHeight : _rowHeight;
    }
  }

  KeyEventResult _handleKey(FocusNode node, KeyEvent event) {
    if (_isComposing || (event is! KeyDownEvent && event is! KeyRepeatEvent)) {
      return KeyEventResult.ignored;
    }
    final delta = switch (event.logicalKey) {
      LogicalKeyboardKey.arrowDown => 1,
      LogicalKeyboardKey.arrowUp => -1,
      _ => 0,
    };
    final entries = _entries;
    if (delta == 0 || entries.isEmpty) return KeyEventResult.ignored;
    final next = (_selected + delta).clamp(0, entries.length - 1);
    setState(() => _selected = next);
    _scrollToSelected(_buildRows(entries), next);
    return KeyEventResult.handled;
  }

  Widget _scopeSegmented(KbTokens kb) {
    return KbSegmentedControl<String>(
      value: _search.scope,
      trackColor: kb.sidebar,
      trackPadding: const EdgeInsets.all(2),
      selectedFontWeight: FontWeight.w500,
      options: const [
        KbSegmentedOption(
          key: ValueKey('search-scope-all'),
          value: 'all',
          label: '全部',
        ),
        KbSegmentedOption(
          key: ValueKey('search-scope-documents'),
          value: 'documents',
          label: '页面',
        ),
        KbSegmentedOption(
          key: ValueKey('search-scope-captures'),
          value: 'captures',
          label: '收集',
        ),
      ],
      onChanged: (value) => _resetSearch(scope: value),
    );
  }

  Widget _filterDropdown<T>({
    required KbTokens kb,
    required T value,
    required IconData icon,
    required List<DropdownMenuItem<T>> items,
    required ValueChanged<T?> onChanged,
  }) {
    return Container(
      height: 30,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusMenuItem,
        boxShadow: kb.shadowCard,
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 13, color: kb.fgMuted),
          const SizedBox(width: 6),
          Expanded(
            child: DropdownButtonHideUnderline(
              child: DropdownButton<T>(
                value: value,
                isExpanded: true,
                isDense: true,
                dropdownColor: kb.surface,
                borderRadius: kb.borderRadiusCard,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fg),
                icon: Icon(
                  LucideIcons.chevronsUpDown,
                  size: 12,
                  color: kb.fgFaint,
                ),
                items: items,
                onChanged: onChanged,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _filterRow(KbTokens kb, {required bool compact}) {
    final tagDropdown = _filterDropdown<String>(
      kb: kb,
      value: _search.tag,
      icon: LucideIcons.tag,
      items: <DropdownMenuItem<String>>[
        const DropdownMenuItem(value: '', child: Text('全部标签')),
        for (final name in _search.tags)
          DropdownMenuItem(value: name, child: Text(name)),
      ],
      onChanged: (value) {
        _resetSearch(tag: value ?? '');
      },
    );
    final rootDropdown = _filterDropdown<String>(
      kb: kb,
      value: _search.rootDocumentId,
      icon: LucideIcons.folder,
      items: <DropdownMenuItem<String>>[
        const DropdownMenuItem(value: '', child: Text('全部位置')),
        for (final entry in _search.rootTitles.entries)
          DropdownMenuItem(
            value: entry.key,
            child: Text(entry.value, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (value) {
        _resetSearch(rootDocumentId: value ?? '');
      },
    );
    final dateDropdown = _filterDropdown<int>(
      kb: kb,
      value: _search.updatedWithinDays,
      icon: LucideIcons.calendar,
      items: const <DropdownMenuItem<int>>[
        DropdownMenuItem(value: 0, child: Text('任意时间')),
        DropdownMenuItem(value: 7, child: Text('最近 7 天')),
        DropdownMenuItem(value: 30, child: Text('最近 30 天')),
      ],
      onChanged: (value) {
        _resetSearch(updatedWithinDays: value ?? 0);
      },
    );

    return Container(
      padding: EdgeInsets.fromLTRB(compact ? 12 : 14, 8, compact ? 12 : 14, 8),
      decoration: BoxDecoration(
        color: kb.panel,
        border: Border(
          bottom: BorderSide(color: kb.line.withValues(alpha: 0.65)),
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (compact)
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: <Widget>[
                  if (_search.scope != 'captures') ...<Widget>[
                    SizedBox(width: 124, child: tagDropdown),
                    const SizedBox(width: 8),
                    SizedBox(width: 124, child: rootDropdown),
                    const SizedBox(width: 8),
                  ],
                  SizedBox(width: 124, child: dateDropdown),
                ],
              ),
            )
          else
            Row(
              children: <Widget>[
                if (_search.scope != 'captures') ...<Widget>[
                  Expanded(child: tagDropdown),
                  const SizedBox(width: 8),
                  Expanded(child: rootDropdown),
                  const SizedBox(width: 8),
                ],
                Expanded(child: dateDropdown),
              ],
            ),
          if (_search.filterOptionsUnavailable)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: _search.loadFilterOptions,
                  child: const Text('重试加载标签与位置'),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _resultsList(
    KbTokens kb,
    List<WorkspaceSearchEntry> entries, {
    required bool wide,
  }) {
    if (_search.loading && entries.isEmpty) {
      return KbSkeleton(
        enabled: true,
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
          children: const <Widget>[
            _SearchSkeletonRow(),
            _SearchSkeletonRow(),
            _SearchSkeletonRow(),
            _SearchSkeletonRow(),
          ],
        ),
      );
    }

    if (entries.isEmpty) {
      if (_search.error != null) {
        return KbEmptyState(
          icon: LucideIcons.circleAlert,
          title: _search.error!,
          action: ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: _search.loadMore,
            child: const Text('重新搜索'),
          ),
        );
      }
      if (_search.query.isEmpty) {
        return const SizedBox.shrink();
      }
      return const KbEmptyState(
        icon: LucideIcons.search,
        title: '没有匹配结果',
        description: '换个关键词，或直接用下方按钮创建新页面。',
      );
    }

    final rows = _buildRows(entries);
    return ListView.builder(
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
      itemCount: rows.length,
      itemBuilder: (context, index) {
        final row = rows[index];
        if (row.header case final header?) {
          return Container(
            height: _headerHeight,
            padding: const EdgeInsets.fromLTRB(10, 8, 10, 2),
            alignment: Alignment.centerLeft,
            child: Text(
              header,
              style: kb.uiTextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w500,
                color: kb.fgFaint,
              ),
            ),
          );
        }

        final item = row.entry!;
        final entryIndex = row.entryIndex!;
        final selected = entryIndex == _selected;
        return _CommandPaletteRow(
          key: ValueKey(
            'search-item-${item.choice.kind}-${item.choice.id}-${item.choice.blockId ?? ''}',
          ),
          item: item,
          selected: selected,
          showInlinePreview: !wide && item.choice.kind == 'document',
          onHover: wide
              ? () {
                  if (_selected != entryIndex) {
                    setState(() => _selected = entryIndex);
                  }
                }
              : null,
          onTap: () => _choose(item),
          onPreview: () => _choose(item, preview: true),
        );
      },
    );
  }

  Widget _resultPanel(KbTokens kb, WorkspaceSearchEntry? item) {
    if (item == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Text(
            '选择结果以查看摘要',
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
          ),
        ),
      );
    }
    if (item.choice.kind == 'document') {
      return _SearchDocumentSummary(
        key: ValueKey((item.choice.id, item.choice.blockId)),
        item: item,
        api: widget.api,
        loadTree: widget.loadTree,
        onPreview: () => _choose(item, preview: true),
      );
    }
    return _SearchSummary(
      icon: item.icon,
      location: item.choice.kind == 'capture' ? '收集卡片' : '命令',
      title: item.label,
      updatedAt: item.updatedAt,
      summary: item.snippet,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final entries = _entries;
    final clampedSelected = entries.isEmpty
        ? 0
        : _selected.clamp(0, entries.length - 1);
    final showQuickCreate =
        widget.canCreatePage &&
        _search.query.isNotEmpty &&
        _search.scope != 'captures' &&
        !_search.loading &&
        _search.error == null &&
        !_search.results.any(
          (item) =>
              item.choice.kind == 'document' &&
              item.label.trim().toLowerCase() == _search.query.toLowerCase(),
        );
    final hasActiveFilters =
        _search.tag.isNotEmpty ||
        _search.rootDocumentId.isNotEmpty ||
        _search.updatedWithinDays > 0;

    final compact = isCompactViewport(context);
    final viewport = MediaQuery.sizeOf(context);
    final inputField = Expanded(
      child: Focus(
        onKeyEvent: _handleKey,
        child: TextField(
          key: const ValueKey('command-palette-input'),
          autofocus: true,
          controller: _input,
          maxLength: 200,
          style: kb.uiTextStyle(fontSize: 14, height: 1.4, color: kb.fg),
          decoration: InputDecoration(
            isDense: true,
            filled: false,
            border: InputBorder.none,
            enabledBorder: InputBorder.none,
            focusedBorder: InputBorder.none,
            contentPadding: const EdgeInsets.symmetric(vertical: 4),
            hintText: '搜索或执行命令',
            hintStyle: kb.uiTextStyle(fontSize: 14, color: kb.fgFaint),
            counterText: '',
          ),
          onSubmitted: (_) => _openSelected(),
        ),
      ),
    );
    final filterButton = WorkspaceIconButton(
      key: const ValueKey('command-palette-filter-button'),
      tooltip: '筛选',
      icon: LucideIcons.slidersHorizontal,
      selected: _showFilters || hasActiveFilters,
      size: 28,
      iconSize: 14,
      onPressed: () {
        setState(() => _showFilters = !_showFilters);
        if (_showFilters) {
          unawaited(_search.loadFilterOptions());
        }
      },
    );

    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: compact
          ? const EdgeInsets.fromLTRB(12, 16, 12, 16)
          : const EdgeInsets.symmetric(horizontal: 40, vertical: 28),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: 780,
          maxHeight: compact ? math.min(viewport.height - 32, 620.0) : 500,
        ),
        child: Container(
          decoration: BoxDecoration(
            color: kb.surface,
            borderRadius: kb.borderRadiusDialog,
            boxShadow: kb.shadowOverlay,
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: <Widget>[
              // Top search input bar
              Container(
                padding: EdgeInsets.fromLTRB(
                  compact ? 12 : 14,
                  10,
                  compact ? 10 : 12,
                  10,
                ),
                decoration: BoxDecoration(
                  color: kb.surface,
                  border: Border(
                    bottom: BorderSide(color: kb.line.withValues(alpha: 0.65)),
                  ),
                ),
                child: compact
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Row(
                            children: <Widget>[
                              (_search.loading ||
                                      (_showFilters && _search.loadingFilters))
                                  ? KbSpinner(color: kb.fgMuted, label: '正在搜索')
                                  : Icon(
                                      LucideIcons.search,
                                      size: 17,
                                      color: kb.fgMuted,
                                    ),
                              const SizedBox(width: 10),
                              inputField,
                              const SizedBox(width: 6),
                              filterButton,
                              const SizedBox(width: 2),
                              WorkspaceIconButton(
                                tooltip: '关闭',
                                icon: LucideIcons.x,
                                size: 28,
                                iconSize: 15,
                                onPressed: () => Navigator.pop(context),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Align(
                            alignment: Alignment.centerLeft,
                            child: _scopeSegmented(kb),
                          ),
                        ],
                      )
                    : Row(
                        children: <Widget>[
                          (_search.loading ||
                                  (_showFilters && _search.loadingFilters))
                              ? KbSpinner(color: kb.fgMuted, label: '正在搜索')
                              : Icon(
                                  LucideIcons.search,
                                  size: 17,
                                  color: kb.fgMuted,
                                ),
                          const SizedBox(width: 10),
                          inputField,
                          const SizedBox(width: 8),
                          _scopeSegmented(kb),
                          const SizedBox(width: 6),
                          filterButton,
                        ],
                      ),
              ),
              if (_showFilters) _filterRow(kb, compact: compact),
              // Results + preview pane
              Expanded(
                child: LayoutBuilder(
                  builder: (context, constraints) {
                    final wide = constraints.maxWidth >= 660;
                    final list = _resultsList(kb, entries, wide: wide);
                    if (!wide) return list;
                    final item = entries.isEmpty
                        ? null
                        : entries[clampedSelected];
                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Expanded(child: list),
                        Container(
                          width: 1,
                          color: kb.line.withValues(alpha: 0.65),
                        ),
                        SizedBox(
                          width: 244,
                          child: ColoredBox(
                            color: kb.panel,
                            child: _resultPanel(kb, item),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
              if (!_search.loading &&
                  _search.query.isNotEmpty &&
                  (_search.cursor != null || _search.error != null))
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    border: Border(top: BorderSide(color: kb.line)),
                  ),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: _search.loadMore,
                      child: Text(_search.error == null ? '加载更多' : '重新搜索'),
                    ),
                  ),
                ),
              if (showQuickCreate)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
                  decoration: BoxDecoration(
                    color: kb.panel,
                    border: Border(top: BorderSide(color: kb.line)),
                  ),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: _QuickCreateRow(
                      query: _search.query,
                      onTap: () {
                        if (!_isComposing) {
                          Navigator.pop<WorkspaceSearchChoice>(context, (
                            kind: 'createDocument',
                            id: _search.query,
                            blockId: null,
                          ));
                        }
                      },
                    ),
                  ),
                ),
              // Subtle keyboard hint footer (desktop only)
              if (!compact)
                Container(
                  height: 34,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  decoration: BoxDecoration(
                    color: kb.sidebar,
                    border: Border(top: BorderSide(color: kb.line)),
                  ),
                  child: Row(
                    children: <Widget>[
                      const KbKbd.combo(['↑', '↓'], fontSize: 10),
                      const SizedBox(width: 6),
                      Text(
                        '选择',
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                      const SizedBox(width: 14),
                      const KbKbd('↵', fontSize: 10),
                      const SizedBox(width: 6),
                      Text(
                        '打开',
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                      const Spacer(),
                      const KbKbd('Esc', fontSize: 10),
                      const SizedBox(width: 6),
                      Text(
                        '关闭',
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ).animate(effects: KbMotion.dialogInEffects(context)),
    );
  }

  @override
  void dispose() {
    _search.dispose();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }
}

class _CommandPaletteRow extends StatefulWidget {
  const _CommandPaletteRow({
    super.key,
    required this.item,
    required this.selected,
    required this.showInlinePreview,
    required this.onTap,
    required this.onPreview,
    this.onHover,
  });

  final WorkspaceSearchEntry item;
  final bool selected;
  final bool showInlinePreview;
  final VoidCallback onTap;
  final VoidCallback onPreview;
  final VoidCallback? onHover;

  @override
  State<_CommandPaletteRow> createState() => _CommandPaletteRowState();
}

class _CommandPaletteRowState extends State<_CommandPaletteRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final active = widget.selected;
    final bg = active
        ? kb.subtle
        : _hovered
        ? kb.hover
        : Colors.transparent;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) {
        setState(() => _hovered = true);
        widget.onHover?.call();
      },
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          height: _DocumentSearchDialogState._rowHeight,
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              const SizedBox(width: 10),
              Icon(
                widget.item.icon,
                size: 15,
                color: active ? kb.fg : kb.fgMuted,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      widget.item.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: active ? FontWeight.w500 : FontWeight.w400,
                        height: 1.3,
                        color: active ? kb.fg : kb.fg,
                      ),
                    ),
                    if (widget.item.snippet case final snippet?)
                      Padding(
                        padding: const EdgeInsets.only(top: 1),
                        child: Text(
                          snippet,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 11.5,
                            height: 1.25,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (widget.showInlinePreview) ...<Widget>[
                const SizedBox(width: 4),
                WorkspaceIconButton(
                  tooltip: '就地预览',
                  icon: LucideIcons.eye,
                  size: 28,
                  iconSize: 15,
                  onPressed: widget.onPreview,
                ),
              ] else if (active) ...<Widget>[
                const SizedBox(width: 6),
                const KbKbd('↵', fontSize: 10),
              ],
              const SizedBox(width: 8),
            ],
          ),
        ),
      ),
    );
  }
}

class _QuickCreateRow extends StatefulWidget {
  const _QuickCreateRow({required this.query, required this.onTap});

  final String query;
  final VoidCallback onTap;

  @override
  State<_QuickCreateRow> createState() => _QuickCreateRowState();
}

class _QuickCreateRowState extends State<_QuickCreateRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        key: const ValueKey('command-palette-quick-create'),
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: _hovered ? kb.subtle : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(LucideIcons.plus, size: 15, color: kb.accent),
              const SizedBox(width: 7),
              Flexible(
                child: Text(
                  '新建页面「${widget.query}」',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SearchSkeletonRow extends StatelessWidget {
  const _SearchSkeletonRow();

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 8),
      child: Row(
        children: <Widget>[
          Icon(LucideIcons.fileText, size: 15, color: kb.fgFaint),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  '搜索结果加载占位标题',
                  style: kb.uiTextStyle(fontSize: 13, color: kb.fg),
                ),
                const SizedBox(height: 3),
                Text(
                  '正在从工作区检索匹配的文档与摘要内容',
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SearchDocumentSummary extends StatefulWidget {
  const _SearchDocumentSummary({
    super.key,
    required this.item,
    required this.api,
    required this.loadTree,
    required this.onPreview,
  });

  final WorkspaceSearchEntry item;
  final ApiClient api;
  final Future<List<dynamic>> Function()? loadTree;
  final VoidCallback onPreview;

  @override
  State<_SearchDocumentSummary> createState() => _SearchDocumentSummaryState();
}

class _SearchDocumentSummaryState extends State<_SearchDocumentSummary> {
  final _request = CancelToken();
  DocumentReferenceSnapshot? _snapshot;
  String _location = '个人空间';
  int? _characterCount;

  @override
  void initState() {
    super.initState();
    unawaited(_loadDocument());
    if (widget.loadTree != null) unawaited(_loadLocation());
  }

  Future<void> _loadDocument() async {
    try {
      final snapshot = await DocumentReferenceSnapshot.read(
        widget.api,
        widget.item.choice.id,
        _request,
      );
      if (!mounted) return;
      setState(() {
        _snapshot = snapshot;
        _characterCount = snapshot.characterCount;
      });
    } on Exception {
      // Keep the search excerpt available while the saved article is unavailable.
    }
  }

  Future<void> _loadLocation() async {
    try {
      final tree = await widget.loadTree!();
      if (mounted) {
        setState(
          () => _location = documentLocationLabel(tree, widget.item.choice.id),
        );
      }
    } on Exception {
      // The workspace label is sufficient when the tree is unavailable.
    }
  }

  @override
  void dispose() {
    _request.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return _SearchSummary(
      icon: widget.item.icon,
      location: _location,
      title: _snapshot?.title ?? widget.item.label,
      characterCount: _characterCount,
      updatedAt: _snapshot?.updatedAt ?? widget.item.updatedAt,
      summary: _snapshot?.excerpt ?? widget.item.snippet,
      hasBlockMatch: widget.item.choice.blockId != null,
      action: Tooltip(
        message: '就地预览',
        child: _PreviewButton(kb: kb, onTap: widget.onPreview),
      ),
    );
  }
}

class _PreviewButton extends StatefulWidget {
  const _PreviewButton({required this.kb, required this.onTap});

  final KbTokens kb;
  final VoidCallback onTap;

  @override
  State<_PreviewButton> createState() => _PreviewButtonState();
}

class _PreviewButtonState extends State<_PreviewButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = widget.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        key: const ValueKey('command-palette-peek-button'),
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: _hovered ? kb.subtle : kb.surface,
            borderRadius: kb.borderRadiusControl,
            boxShadow: _hovered ? kb.shadowSurface : kb.shadowCard,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                LucideIcons.eye,
                size: 14,
                color: _hovered ? kb.fg : kb.fgMuted,
              ),
              const SizedBox(width: 6),
              Text(
                '就地预览',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  color: kb.fg,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SearchSummary extends StatelessWidget {
  const _SearchSummary({
    required this.icon,
    required this.location,
    required this.title,
    this.characterCount,
    this.updatedAt,
    this.summary,
    this.hasBlockMatch = false,
    this.action,
  });

  final IconData icon;
  final String location;
  final String title;
  final int? characterCount;
  final DateTime? updatedAt;
  final String? summary;
  final bool hasBlockMatch;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final metadata = [
      if (characterCount case final count?) '$count 字',
      if (updatedAt case final date?)
        '更新于 ${MaterialLocalizations.of(context).formatShortDate(date)}',
    ];
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, size: 13, color: kb.fgMuted),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  location,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              height: 1.35,
              color: kb.fg,
            ),
          ),
          if (metadata.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                metadata.join(' · '),
                style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
              ),
            ),
          if (hasBlockMatch)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: KbStatusPill(
                label: '命中正文段落',
                tone: KbStatusTone.primary,
                padding: EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              ),
            ),
          if (summary case final text?)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(
                text,
                maxLines: 8,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  height: 1.55,
                  color: kb.fgMuted,
                ),
              ),
            ),
          if (action case final widget?)
            Padding(padding: const EdgeInsets.only(top: 14), child: widget),
        ],
      ),
    );
  }
}
