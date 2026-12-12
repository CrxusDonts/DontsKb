import 'dart:async';
import 'dart:math' as math;

// Shares Flutter Material types with MaterialApp.router and existing tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../ui/core/ui_core.dart';
import 'document_search_header.dart';
import 'document_search_preview.dart';
import 'document_search_rows.dart';
import 'responsive_layout.dart';
import 'workspace_search_controller.dart';

export 'workspace_search_controller.dart'
    show WorkspaceSearchChoice, WorkspaceSearchCommand;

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
  final _input = TextEditingController();
  final _inputFocus = FocusNode();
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

  void _scrollToSelected(List<DocumentSearchListRow> rows, int selectedIndex) {
    if (!_scroll.hasClients) return;
    var offset = 0.0;
    for (final row in rows) {
      if (row.entryIndex == selectedIndex) {
        final top = offset;
        final bottom = top + kDocumentSearchRowHeight;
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
      offset += row.header != null
          ? kDocumentSearchHeaderHeight
          : kDocumentSearchRowHeight;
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
    _scrollToSelected(buildDocumentSearchRows(entries), next);
    return KeyEventResult.handled;
  }

  Widget _resultPanel(KbTokens kb, WorkspaceSearchEntry? item) {
    if (item == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Text(
            '选择结果以查看摘要',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink3),
          ),
        ),
      );
    }
    if (item.choice.kind == 'document') {
      return SearchDocumentSummary(
        key: ValueKey((item.choice.id, item.choice.blockId)),
        item: item,
        api: widget.api,
        loadTree: widget.loadTree,
        onPreview: () => _choose(item, preview: true),
      );
    }
    return SearchSummary(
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
    // Under a phone keyboard, pinned actions can consume the entire result area.
    final availableHeight =
        viewport.height - MediaQuery.viewInsetsOf(context).vertical;
    final shortWindow = availableHeight < 420;
    final dense = availableHeight < 300;
    final actions = <Widget>[
      if (!_search.loading &&
          _search.query.isNotEmpty &&
          entries.isNotEmpty &&
          (_search.cursor != null || _search.error != null))
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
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
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
          decoration: BoxDecoration(
            color: kb.well.withValues(alpha: 0.35),
            border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
          ),
          child: Align(
            alignment: Alignment.centerLeft,
            child: QuickCreateRow(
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
    ];

    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: EdgeInsets.symmetric(
        horizontal: compact ? 12 : 40,
        vertical: dense
            ? 6
            : compact
            ? 16
            : 28,
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: 780,
          maxHeight: compact ? math.min(viewport.height - 32, 620.0) : 520,
        ),
        // WebView-safe modal panel: 28px readingSurface (~0.92), no BackdropFilter.
        child: KbGlassPanel.reading(
          radius: kb.radiusHeroPanel,
          shadows: kb.shadowOverlay,
          child: Column(
            children: <Widget>[
              DocumentSearchHeaderBar(
                compact: compact,
                dense: dense,
                loading:
                    _search.loading || (_showFilters && _search.loadingFilters),
                scope: _search.scope,
                filtersSelected: _showFilters || hasActiveFilters,
                controller: _input,
                focusNode: _inputFocus,
                onKeyEvent: _handleKey,
                onSubmitted: (_) => _openSelected(),
                onScopeChanged: (value) => _resetSearch(scope: value),
                onToggleFilters: () {
                  setState(() => _showFilters = !_showFilters);
                  if (_showFilters) {
                    unawaited(_search.loadFilterOptions());
                  }
                },
                onClose: () => Navigator.pop(context),
              ),
              if (_showFilters)
                DocumentSearchFilterBar(
                  compact: compact,
                  dense: dense,
                  scope: _search.scope,
                  tag: _search.tag,
                  tags: _search.tags,
                  rootDocumentId: _search.rootDocumentId,
                  rootTitles: _search.rootTitles,
                  updatedWithinDays: _search.updatedWithinDays,
                  filterOptionsUnavailable: _search.filterOptionsUnavailable,
                  onTagChanged: (value) => _resetSearch(tag: value),
                  onRootDocumentChanged: (value) =>
                      _resetSearch(rootDocumentId: value),
                  onUpdatedWithinDaysChanged: (value) =>
                      _resetSearch(updatedWithinDays: value),
                  onRetryLoadFilterOptions: _search.loadFilterOptions,
                ),
              // Results + preview pane
              Expanded(
                child: LayoutBuilder(
                  builder: (context, constraints) {
                    final wide = constraints.maxWidth >= 660;
                    final list = DocumentSearchResultsList(
                      scrollController: _scroll,
                      trailing: shortWindow ? actions : const [],
                      loading: _search.loading,
                      error: _search.error,
                      query: _search.query,
                      entries: entries,
                      selectedIndex: _selected,
                      wide: wide,
                      onRetry: _search.loadMore,
                      onSearchAll: hasActiveFilters || _search.scope != 'all'
                          ? () =>
                                _resetSearch(scope: 'all', updatedWithinDays: 0)
                          : null,
                      onHoverIndex: (entryIndex) {
                        if (_selected != entryIndex) {
                          setState(() => _selected = entryIndex);
                        }
                      },
                      onChoose: _choose,
                      onPreview: (item) => _choose(item, preview: true),
                    );
                    if (!wide) return list;
                    final item = entries.isEmpty
                        ? null
                        : entries[clampedSelected];
                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Expanded(child: list),
                        Container(width: 0.5, color: kb.hairline),
                        SizedBox(
                          width: 248,
                          child: ColoredBox(
                            color: kb.well.withValues(alpha: 0.35),
                            child: _resultPanel(kb, item),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
              if (!shortWindow) ...actions,
              // Subtle keyboard hint footer (desktop only)
              if (!compact && !shortWindow)
                const DocumentSearchKeyboardFooter(),
            ],
          ),
        ),
      ),
    );
  }

  @override
  void dispose() {
    _search.dispose();
    _inputFocus.dispose();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }
}
