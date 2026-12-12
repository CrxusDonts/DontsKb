// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'workspace_search_controller.dart';
import 'workspace_shell.dart';

const double kDocumentSearchHeaderHeight = 28.0;
const double kDocumentSearchRowHeight = 52.0;

typedef DocumentSearchListRow = ({
  String? header,
  WorkspaceSearchEntry? entry,
  int? entryIndex,
});

List<DocumentSearchListRow> buildDocumentSearchRows(
  List<WorkspaceSearchEntry> entries,
) {
  final rows = <DocumentSearchListRow>[];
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

class DocumentSearchResultsList extends StatelessWidget {
  const DocumentSearchResultsList({
    super.key,
    required this.scrollController,
    required this.trailing,
    required this.loading,
    required this.error,
    required this.query,
    required this.entries,
    required this.selectedIndex,
    required this.wide,
    required this.onRetry,
    required this.onSearchAll,
    required this.onHoverIndex,
    required this.onChoose,
    required this.onPreview,
  });

  final ScrollController scrollController;
  final List<Widget> trailing;
  final bool loading;
  final String? error;
  final String query;
  final List<WorkspaceSearchEntry> entries;
  final int selectedIndex;
  final bool wide;
  final VoidCallback onRetry;
  final VoidCallback? onSearchAll;
  final ValueChanged<int> onHoverIndex;
  final ValueChanged<WorkspaceSearchEntry> onChoose;
  final ValueChanged<WorkspaceSearchEntry> onPreview;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (loading && entries.isEmpty) {
      return KbSkeleton(
        enabled: true,
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
          children: const <Widget>[
            SearchSkeletonRow(),
            SearchSkeletonRow(),
            SearchSkeletonRow(),
            SearchSkeletonRow(),
          ],
        ),
      );
    }

    if (entries.isEmpty) {
      if (query.isEmpty) return const SizedBox.shrink();
      final retry = error != null;
      final action = retry ? onRetry : onSearchAll;
      return Center(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              KbEmptyState(
                icon: retry ? LucideIcons.circleAlert : LucideIcons.search,
                title: error ?? '没有匹配结果',
                description: action == null ? '换个关键词试试。' : null,
                action: action == null
                    ? null
                    : ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: action,
                        child: Text(retry ? '重新搜索' : '在全部内容中搜索'),
                      ),
              ),
              ...trailing,
            ],
          ),
        ),
      );
    }

    final rows = buildDocumentSearchRows(entries);
    return ListView.builder(
      controller: scrollController,
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 10),
      itemCount: rows.length + trailing.length,
      itemBuilder: (context, index) {
        if (index >= rows.length) return trailing[index - rows.length];
        final row = rows[index];
        if (row.header case final header?) {
          return Container(
            height: kDocumentSearchHeaderHeight,
            padding: const EdgeInsets.fromLTRB(10, 8, 10, 2),
            alignment: Alignment.centerLeft,
            child: Text(
              header,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: kb.ink2,
              ),
            ),
          );
        }

        final item = row.entry!;
        final entryIndex = row.entryIndex!;
        final selected = entryIndex == selectedIndex;
        return CommandPaletteRow(
          key: ValueKey(
            'search-item-${item.choice.kind}-${item.choice.id}-${item.choice.blockId ?? ''}',
          ),
          item: item,
          query: query,
          selected: selected,
          showInlinePreview: !wide && item.choice.kind == 'document',
          onHover: wide ? () => onHoverIndex(entryIndex) : null,
          onTap: () => onChoose(item),
          onPreview: () => onPreview(item),
        );
      },
    );
  }
}

TextSpan _snippetSpan(String text, String query, Color highlight) {
  if (query.isEmpty) return TextSpan(text: text);
  final match = RegExp(
    RegExp.escape(query),
    caseSensitive: false,
    unicode: true,
  ).firstMatch(text);
  if (match == null) return TextSpan(text: text);
  final prefix = text.substring(0, match.start);
  final context = prefix.characters.takeLast(12).toString();
  return TextSpan(
    children: [
      TextSpan(text: prefix == context ? prefix : '…$context'),
      TextSpan(
        text: match.group(0),
        style: TextStyle(backgroundColor: highlight.withValues(alpha: 0.2)),
      ),
      TextSpan(text: text.substring(match.end)),
    ],
  );
}

class CommandPaletteRow extends StatefulWidget {
  const CommandPaletteRow({
    super.key,
    required this.item,
    required this.query,
    required this.selected,
    required this.showInlinePreview,
    required this.onTap,
    required this.onPreview,
    this.onHover,
  });

  final WorkspaceSearchEntry item;
  final String query;
  final bool selected;
  final bool showInlinePreview;
  final VoidCallback onTap;
  final VoidCallback onPreview;
  final VoidCallback? onHover;

  @override
  State<CommandPaletteRow> createState() => _CommandPaletteRowState();
}

class _CommandPaletteRowState extends State<CommandPaletteRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final active = widget.selected;
    final bg = active
        ? kb.well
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
          height: kDocumentSearchRowHeight,
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusRibbon,
          ),
          child: Row(
            children: <Widget>[
              const SizedBox(width: 12),
              Icon(
                widget.item.icon,
                size: 16,
                color: active ? kb.amber : kb.ink2,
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
                        fontSize: 13.5,
                        fontWeight: active ? FontWeight.w600 : FontWeight.w400,
                        height: 1.3,
                        color: kb.ink,
                      ),
                    ),
                    if (widget.item.snippet case final snippet?)
                      Padding(
                        padding: const EdgeInsets.only(top: 1),
                        child: Text.rich(
                          _snippetSpan(snippet, widget.query, kb.amber),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            height: 1.25,
                            color: kb.ink2,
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
                  size: 30,
                  iconSize: 15,
                  onPressed: widget.onPreview,
                ),
              ] else if (active) ...<Widget>[
                const SizedBox(width: 6),
                const KbKbd('↵', fontSize: 10),
              ],
              const SizedBox(width: 10),
            ],
          ),
        ),
      ),
    );
  }
}

class QuickCreateRow extends StatefulWidget {
  const QuickCreateRow({super.key, required this.query, required this.onTap});

  final String query;
  final VoidCallback onTap;

  @override
  State<QuickCreateRow> createState() => _QuickCreateRowState();
}

class _QuickCreateRowState extends State<QuickCreateRow> {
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
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(
            color: _hovered ? kb.well : Colors.transparent,
            borderRadius: kb.borderRadiusFull,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(LucideIcons.plus, size: 15, color: kb.amber),
              const SizedBox(width: 7),
              Flexible(
                child: Text(
                  '新建页面「${widget.query}」',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                    color: kb.ink,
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

class SearchSkeletonRow extends StatelessWidget {
  const SearchSkeletonRow({super.key});

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 8),
      child: Row(
        children: <Widget>[
          Icon(LucideIcons.fileText, size: 15, color: kb.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  '搜索结果加载占位标题',
                  style: kb.uiTextStyle(fontSize: 13.5, color: kb.ink),
                ),
                const SizedBox(height: 3),
                Text(
                  '正在从工作区检索匹配的文档与摘要内容',
                  style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
