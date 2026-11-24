import 'dart:async';

import 'package:dio/dio.dart';
// Shares Flutter Material types with MaterialApp.router and existing tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../features/documents/document_reference.dart';
import '../ui/core/ui_core.dart';
import 'workspace_shell.dart';

typedef WorkspaceSearchChoice = ({String kind, String id, String? blockId});
typedef WorkspaceSearchCommand = ({
  String id,
  String label,
  IconData icon,
  List<String> keywords,
});

enum _SearchGroup { results, recent, commands }

typedef _SearchEntry = ({
  WorkspaceSearchChoice choice,
  String label,
  String? snippet,
  DateTime? updatedAt,
  IconData icon,
  _SearchGroup group,
});

typedef _ListRow = ({String? header, _SearchEntry? entry, int? entryIndex});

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
  Timer? _debounce;
  CancelToken? _request;
  int _generation = 0;
  int _selected = 0;
  bool _loading = false;
  bool _interruptedByComposition = false;
  String? _error;
  String? _cursor;
  String _scope = 'all';
  String _query = '';
  String _tag = '';
  String _rootDocumentId = '';
  int _updatedWithinDays = 0;
  String? _dateFloor;
  bool _showFilters = false;
  bool _loadingFilters = false;
  bool _filterOptionsUnavailable = false;
  bool _loadedFilters = false;
  List<String> _tags = const [];
  Map<String, String> _rootTitles = const {};
  List<_SearchEntry> _recent = const [];
  List<_SearchEntry> _results = const [];

  @override
  void initState() {
    super.initState();
    _input.addListener(_inputChanged);
    unawaited(_loadRecent());
  }

  Future<void> _loadRecent() async {
    try {
      final data = await widget.api.get('/api/v1/navigation');
      if (!mounted || data is! Map || data['recent'] is! List) return;
      setState(() {
        _recent = [
          for (final item in (data['recent'] as List).take(6))
            if (item case {'id': final String id, 'title': final String title})
              (
                choice: (kind: 'document', id: id, blockId: null),
                label: title.trim().isEmpty ? '无标题' : title,
                snippet: null,
                updatedAt: null,
                icon: LucideIcons.fileText,
                group: _SearchGroup.recent,
              ),
        ];
      });
    } on Exception {
      // Recent activity can fail independently of search.
    }
  }

  bool get _isComposing {
    final composing = _input.value.composing;
    return composing.isValid && !composing.isCollapsed;
  }

  void _inputChanged() {
    if (_isComposing) {
      if (_loading) _interruptedByComposition = true;
      _debounce?.cancel();
      _request?.cancel();
      return;
    }
    final query = _input.text.trim();
    if (query != _query || _interruptedByComposition) {
      _interruptedByComposition = false;
      _resetSearch(query);
    }
  }

  void _resetSearch(String query) {
    _debounce?.cancel();
    _request?.cancel();
    _request = null;
    final generation = ++_generation;
    setState(() {
      _query = query;
      _dateFloor = _updatedWithinDays == 0 ? null : _updatedAfter();
      _loading = query.isNotEmpty;
      _error = null;
      _cursor = null;
      _results = const [];
      _selected = 0;
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    if (query.isNotEmpty) {
      _debounce = Timer(
        const Duration(milliseconds: 180),
        () => _search(generation, query),
      );
    }
  }

  Future<void> _search(int generation, String query, {String? cursor}) async {
    final request = CancelToken();
    _request = request;
    try {
      final page = await widget.api.get(
        '/api/v1/search',
        query: {
          'q': query,
          'scope': _scope,
          'cursor': ?cursor,
          if (_scope != 'captures' && _tag.isNotEmpty) 'tag': _tag,
          if (_scope != 'captures' && _rootDocumentId.isNotEmpty)
            'rootDocumentId': _rootDocumentId,
          'updatedAfter': ?_dateFloor,
        },
        cancelToken: request,
      );
      if (!mounted || generation != _generation || request.isCancelled) return;
      if (page is! Map || page['items'] is! List) {
        throw const FormatException('无效的搜索结果。');
      }
      final results = (page['items'] as List)
          .whereType<Map>()
          .map(_fromApi)
          .nonNulls;
      setState(() {
        final seen = _results
            .map((item) => (item.choice.kind, item.choice.id))
            .toSet();
        _results = [
          ..._results,
          for (final item in results)
            if (seen.add((item.choice.kind, item.choice.id))) item,
        ];
        final next = page['nextCursor'];
        _cursor = next is String && next.isNotEmpty && next != cursor
            ? next
            : null;
        _loading = false;
        _error = null;
      });
    } on Exception {
      if (!mounted || generation != _generation || request.isCancelled) return;
      setState(() {
        _loading = false;
        _error = '搜索失败，请重试。';
      });
    }
  }

  String _updatedAfter() {
    final today = DateTime.now();
    return DateTime(
      today.year,
      today.month,
      today.day - _updatedWithinDays,
    ).toUtc().toIso8601String();
  }

  Future<void> _loadFilterOptions() async {
    if (_loadingFilters || _loadedFilters) return;
    setState(() {
      _loadingFilters = true;
      _filterOptionsUnavailable = false;
    });
    try {
      final values = await Future.wait([
        widget.api.get('/api/v1/tags', query: {'limit': 100}),
        widget.loadTree?.call() ?? widget.api.get('/api/v1/document-tree'),
      ]);
      if (!mounted) return;
      final tagRows = values.first;
      final tree = values.last;
      if (tagRows is! List || tree is! List) {
        throw const FormatException('无效的筛选选项。');
      }
      final names = <String>{
        for (final row in tagRows)
          if (row case {'name': final String name} when name.isNotEmpty) name,
      };
      setState(() {
        _tags = names.toList();
        _rootTitles = {
          for (final row in tree)
            if (row case {'id': final String id, 'title': final String title})
              id: title.isEmpty ? '无标题' : title,
        };
        _loadedFilters = true;
      });
    } on Exception {
      if (mounted) setState(() => _filterOptionsUnavailable = true);
    } finally {
      if (mounted) setState(() => _loadingFilters = false);
    }
  }

  _SearchEntry? _fromApi(Map item) {
    final kind = item['type'];
    if (kind != 'document' && kind != 'capture') return null;
    final id = item[kind == 'document' ? 'documentId' : 'captureId'];
    if (id is! String || id.isEmpty) return null;
    final title = item['title'];
    final snippet = item['snippet'];
    final block = item['sourceBlockId'];
    final updatedAt = item['updatedAt'];
    final sourceUrl = item['sourceUrl'];
    return (
      choice: (
        kind: kind as String,
        id: id,
        blockId: block is String ? block : null,
      ),
      label: title is String && title.trim().isNotEmpty ? title : '无标题',
      snippet: snippet is String && snippet.isNotEmpty
          ? snippet
          : kind == 'capture' && sourceUrl is String
          ? sourceUrl
          : null,
      updatedAt: updatedAt is String
          ? DateTime.tryParse(updatedAt)?.toLocal()
          : null,
      icon: kind == 'capture' ? LucideIcons.inbox : LucideIcons.fileText,
      group: _SearchGroup.results,
    );
  }

  List<_SearchEntry> get _entries {
    final lower = _query.toLowerCase();
    return [
      if (_query.isNotEmpty)
        ..._results
      else if (_scope != 'captures')
        ..._recent,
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
            group: _SearchGroup.commands,
          ),
    ];
  }

  List<_ListRow> _buildRows(List<_SearchEntry> entries) {
    final rows = <_ListRow>[];
    _SearchGroup? currentGroup;
    for (var i = 0; i < entries.length; i++) {
      final entry = entries[i];
      if (entry.group != currentGroup) {
        currentGroup = entry.group;
        final label = switch (entry.group) {
          _SearchGroup.results => '搜索结果',
          _SearchGroup.recent => '最近访问',
          _SearchGroup.commands => '快捷命令',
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

  void _choose(_SearchEntry item, {bool preview = false}) {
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

  void _loadMore() {
    if (_loading) return;
    setState(() => _loading = true);
    unawaited(_search(_generation, _query, cursor: _cursor));
  }

  Widget _scopeSegmented(KbTokens kb) {
    const segments = [('all', '全部'), ('documents', '页面'), ('captures', '收集')];
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: kb.sidebar,
        borderRadius: kb.borderRadiusControl,
        border: Border.all(color: kb.line),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (final (value, label) in segments)
            _ScopePill(
              key: ValueKey('search-scope-$value'),
              label: label,
              selected: _scope == value,
              onTap: () {
                if (_scope == value) return;
                _scope = value;
                _resetSearch(_input.text.trim());
              },
            ),
        ],
      ),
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
        color: kb.paper,
        borderRadius: kb.borderRadiusMenuItem,
        border: Border.all(color: kb.line),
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

  Widget _filterRow(KbTokens kb) => Container(
    padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
    decoration: BoxDecoration(
      color: kb.panel,
      border: Border(bottom: BorderSide(color: kb.line)),
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Row(
          children: <Widget>[
            if (_scope != 'captures') ...<Widget>[
              Expanded(
                child: _filterDropdown<String>(
                  kb: kb,
                  value: _tag,
                  icon: LucideIcons.tag,
                  items: <DropdownMenuItem<String>>[
                    const DropdownMenuItem(value: '', child: Text('全部标签')),
                    for (final name in _tags)
                      DropdownMenuItem(value: name, child: Text(name)),
                  ],
                  onChanged: (value) {
                    _tag = value ?? '';
                    _resetSearch(_input.text.trim());
                  },
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _filterDropdown<String>(
                  kb: kb,
                  value: _rootDocumentId,
                  icon: LucideIcons.folder,
                  items: <DropdownMenuItem<String>>[
                    const DropdownMenuItem(value: '', child: Text('全部位置')),
                    for (final entry in _rootTitles.entries)
                      DropdownMenuItem(
                        value: entry.key,
                        child: Text(
                          entry.value,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: (value) {
                    _rootDocumentId = value ?? '';
                    _resetSearch(_input.text.trim());
                  },
                ),
              ),
              const SizedBox(width: 8),
            ],
            Expanded(
              child: _filterDropdown<int>(
                kb: kb,
                value: _updatedWithinDays,
                icon: LucideIcons.calendar,
                items: const <DropdownMenuItem<int>>[
                  DropdownMenuItem(value: 0, child: Text('任意时间')),
                  DropdownMenuItem(value: 7, child: Text('最近 7 天')),
                  DropdownMenuItem(value: 30, child: Text('最近 30 天')),
                ],
                onChanged: (value) {
                  _updatedWithinDays = value ?? 0;
                  _resetSearch(_input.text.trim());
                },
              ),
            ),
          ],
        ),
        if (_filterOptionsUnavailable)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Align(
              alignment: Alignment.centerLeft,
              child: ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: _loadFilterOptions,
                child: const Text('重试加载标签与位置'),
              ),
            ),
          ),
      ],
    ),
  );

  Widget _resultsList(
    KbTokens kb,
    List<_SearchEntry> entries, {
    required bool wide,
  }) {
    if (_loading && entries.isEmpty) {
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
      if (_error != null) {
        return KbEmptyState(
          icon: LucideIcons.circleAlert,
          title: _error!,
          action: ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: _loadMore,
            child: const Text('重新搜索'),
          ),
        );
      }
      if (_query.isEmpty) {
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

  Widget _resultPanel(KbTokens kb, _SearchEntry? item) {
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
        _query.isNotEmpty &&
        _scope != 'captures' &&
        !_loading &&
        _error == null &&
        !_results.any(
          (item) =>
              item.choice.kind == 'document' &&
              item.label.trim().toLowerCase() == _query.toLowerCase(),
        );
    final hasActiveFilters =
        _tag.isNotEmpty || _rootDocumentId.isNotEmpty || _updatedWithinDays > 0;

    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.symmetric(horizontal: 40, vertical: 28),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 780, maxHeight: 500),
        child: Container(
          decoration: BoxDecoration(
            color: kb.surface,
            borderRadius: kb.borderRadiusDialog,
            border: Border.all(color: kb.lineStrong),
            boxShadow: kb.shadowOverlay,
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: <Widget>[
              // Top search input bar
              Container(
                padding: const EdgeInsets.fromLTRB(14, 10, 12, 10),
                decoration: BoxDecoration(
                  color: kb.surface,
                  border: Border(bottom: BorderSide(color: kb.line)),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(LucideIcons.search, size: 17, color: kb.fgMuted),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Focus(
                        onKeyEvent: _handleKey,
                        child: TextField(
                          key: const ValueKey('command-palette-input'),
                          autofocus: true,
                          controller: _input,
                          maxLength: 200,
                          style: kb.uiTextStyle(
                            fontSize: 14,
                            height: 1.4,
                            color: kb.fg,
                          ),
                          decoration: InputDecoration(
                            isDense: true,
                            filled: false,
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            contentPadding: const EdgeInsets.symmetric(
                              vertical: 4,
                            ),
                            hintText: '搜索或执行命令',
                            hintStyle: kb.uiTextStyle(
                              fontSize: 14,
                              color: kb.fgFaint,
                            ),
                            counterText: '',
                          ),
                          onSubmitted: (_) => _openSelected(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    _scopeSegmented(kb),
                    const SizedBox(width: 6),
                    WorkspaceIconButton(
                      key: const ValueKey('command-palette-filter-button'),
                      tooltip: '筛选',
                      icon: LucideIcons.slidersHorizontal,
                      selected: _showFilters || hasActiveFilters,
                      size: 28,
                      iconSize: 14,
                      onPressed: () {
                        setState(() => _showFilters = !_showFilters);
                        if (_showFilters) unawaited(_loadFilterOptions());
                      },
                    ),
                  ],
                ),
              ),
              if (_showFilters) _filterRow(kb),
              if (_loading || (_showFilters && _loadingFilters))
                KbMotion.shouldAnimateAmbient(context)
                    ? const LinearProgressIndicator(minHeight: 2)
                    : Container(
                        height: 2,
                        color: kb.primary.withValues(alpha: 0.45),
                      ),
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
                        Container(width: 1, color: kb.line),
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
              if (!_loading &&
                  _query.isNotEmpty &&
                  (_cursor != null || _error != null))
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
                      onPressed: _loadMore,
                      child: Text(_error == null ? '加载更多' : '重新搜索'),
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
                      query: _query,
                      onTap: () {
                        if (!_isComposing) {
                          Navigator.pop<WorkspaceSearchChoice>(context, (
                            kind: 'createDocument',
                            id: _query,
                            blockId: null,
                          ));
                        }
                      },
                    ),
                  ),
                ),
              // Subtle keyboard hint footer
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
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                    ),
                    const SizedBox(width: 14),
                    const KbKbd('↵', fontSize: 10),
                    const SizedBox(width: 6),
                    Text(
                      '打开',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                    ),
                    const Spacer(),
                    const KbKbd('Esc', fontSize: 10),
                    const SizedBox(width: 6),
                    Text(
                      '关闭',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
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
    _debounce?.cancel();
    _request?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }
}

class _ScopePill extends StatefulWidget {
  const _ScopePill({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_ScopePill> createState() => _ScopePillState();
}

class _ScopePillState extends State<_ScopePill> {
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
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.surface
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
            boxShadow: widget.selected ? kb.shadowCard : const <BoxShadow>[],
          ),
          child: Text(
            widget.label,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: widget.selected ? FontWeight.w500 : FontWeight.w400,
              height: 1.2,
              color: widget.selected ? kb.fg : kb.fgMuted,
            ),
          ),
        ),
      ),
    );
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

  final _SearchEntry item;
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
        ? kb.tint.withValues(alpha: 0.72)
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
              // 2px terracotta left indicator bar on active item
              AnimatedContainer(
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                width: 2,
                height: active ? 24 : 0,
                margin: const EdgeInsets.only(left: 2),
                decoration: BoxDecoration(
                  color: active ? kb.primary : Colors.transparent,
                  borderRadius: BorderRadius.circular(1),
                ),
              ),
              const SizedBox(width: 9),
              Icon(
                widget.item.icon,
                size: 15,
                color: active ? kb.tintFg : kb.fgMuted,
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
            color: _hovered ? kb.tint : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(LucideIcons.plus, size: 15, color: kb.primary),
              const SizedBox(width: 7),
              Flexible(
                child: Text(
                  '新建页面「${widget.query}」',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                    color: kb.tintFg,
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

  final _SearchEntry item;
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
            color: _hovered ? kb.tint : kb.surface,
            borderRadius: kb.borderRadiusControl,
            border: Border.all(
              color: _hovered ? kb.primary.withValues(alpha: 0.35) : kb.line,
            ),
            boxShadow: kb.shadowCard,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                LucideIcons.eye,
                size: 14,
                color: _hovered ? kb.tintFg : kb.fgMuted,
              ),
              const SizedBox(width: 6),
              Text(
                '就地预览',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  color: _hovered ? kb.tintFg : kb.fg,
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
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(
                  color: kb.tint,
                  borderRadius: kb.borderRadiusMenuItem,
                  border: Border.all(color: kb.primary.withValues(alpha: 0.25)),
                ),
                child: Text(
                  '命中正文段落',
                  style: kb.uiTextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: kb.tintFg,
                  ),
                ),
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
