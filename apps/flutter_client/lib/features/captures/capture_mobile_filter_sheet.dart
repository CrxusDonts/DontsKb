// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_inbox_controller.dart';
import 'capture_repository.dart';
import 'capture_widgets.dart';

const _kFilterKinds = <(String, String)>[
  ('', '全部'),
  ('note', '文字'),
  ('link', '链接'),
  ('quote', '引用'),
  ('image', '图片'),
];

/// Opens the native mobile bottom sheet for in-inbox keyword, kind, and tag
/// filtering.
Future<void> showCaptureMobileFilterSheet({
  required BuildContext context,
  required CaptureInboxController inbox,
  required List<CaptureTagSummary> initialTags,
  Future<List<CaptureTagSummary>> Function()? loadTags,
}) {
  return showKbBottomSheet<void>(
    context: context,
    builder: (sheetContext) => _CaptureMobileFilterSheet(
      inbox: inbox,
      initialTags: initialTags,
      loadTags: loadTags,
    ),
  );
}

class _CaptureMobileFilterSheet extends StatefulWidget {
  const _CaptureMobileFilterSheet({
    required this.inbox,
    required this.initialTags,
    this.loadTags,
  });

  final CaptureInboxController inbox;
  final List<CaptureTagSummary> initialTags;
  final Future<List<CaptureTagSummary>> Function()? loadTags;

  @override
  State<_CaptureMobileFilterSheet> createState() =>
      _CaptureMobileFilterSheetState();
}

class _CaptureMobileFilterSheetState extends State<_CaptureMobileFilterSheet> {
  late final TextEditingController _queryController;
  late String _selectedKind;
  late String _selectedTag;
  late List<CaptureTagSummary> _tags;
  bool _loadingTags = false;

  @override
  void initState() {
    super.initState();
    _queryController = TextEditingController(text: widget.inbox.search.text);
    _selectedKind = widget.inbox.kind;
    _selectedTag = widget.inbox.tagFilter.text.trim();
    _tags = _mergeTags(widget.initialTags);
    if (widget.loadTags != null) {
      _refreshTags();
    }
  }

  @override
  void dispose() {
    _queryController.dispose();
    super.dispose();
  }

  Future<void> _refreshTags() async {
    setState(() => _loadingTags = true);
    try {
      final fetched = await widget.loadTags!.call();
      if (!mounted) return;
      setState(() {
        _tags = _mergeTags(fetched);
      });
    } catch (_) {
      // Fallback tags from loaded cards remain usable when the catalog fails.
    } finally {
      if (mounted) {
        setState(() => _loadingTags = false);
      }
    }
  }

  List<CaptureTagSummary> _mergeTags(List<CaptureTagSummary> catalog) {
    final seen = <String, CaptureTagSummary>{};
    for (final entry in catalog) {
      final key = entry.name.toLowerCase();
      seen[key] = entry;
    }
    if (seen.isEmpty) {
      for (final raw in widget.inbox.items.whereType<Map>()) {
        final tags = raw['tags'];
        if (tags is! List) continue;
        for (final item in tags) {
          final name = switch (item) {
            Map m when m['name'] is String => (m['name'] as String).trim(),
            String s => s.trim(),
            _ => '',
          };
          if (name.isEmpty) continue;
          final key = name.toLowerCase();
          final prev = seen[key];
          seen[key] = (name: prev?.name ?? name, count: (prev?.count ?? 0) + 1);
        }
      }
    }
    if (_selectedTag.isNotEmpty) {
      final key = _selectedTag.toLowerCase();
      seen.putIfAbsent(key, () => (name: _selectedTag, count: 0));
    }
    return seen.values.toList(growable: false);
  }

  bool get _hasDraftFilter =>
      _queryController.text.trim().isNotEmpty ||
      _selectedKind.isNotEmpty ||
      _selectedTag.isNotEmpty;

  bool get _queryTooLong =>
      _queryController.text.trim().runes.length >
      CaptureInboxController.maxSearchCodePoints;

  void _reset() {
    setState(() {
      _queryController.clear();
      _selectedKind = '';
      _selectedTag = '';
    });
    widget.inbox.applyFilters(
      query: '',
      kind: '',
      tag: '',
      clearSelection: true,
    );
  }

  void _applyAndClose() {
    if (_queryTooLong) return;
    widget.inbox.applyFilters(
      query: _queryController.text,
      kind: _selectedKind,
      tag: _selectedTag,
      clearSelection: true,
    );
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final viewInsets = MediaQuery.viewInsetsOf(context);
    final safeBottom = MediaQuery.paddingOf(context).bottom;
    final maxSheetHeight = MediaQuery.sizeOf(context).height * 0.85;

    final capsuleBorder = OutlineInputBorder(
      borderRadius: kb.borderRadiusFull,
      borderSide: BorderSide(color: kb.hairline, width: 0.75),
    );
    final focusedBorder = OutlineInputBorder(
      borderRadius: kb.borderRadiusFull,
      borderSide: BorderSide(color: kb.amber, width: 1.0),
    );

    return ConstrainedBox(
      key: const ValueKey('capture-mobile-filter-sheet'),
      constraints: BoxConstraints(maxHeight: maxSheetHeight),
      child: Padding(
        padding: EdgeInsets.only(bottom: viewInsets.bottom),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const KbSheetGrabber(),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 2, 16, 12),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '筛选收集',
                      style: kb.uiTextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                        color: kb.ink,
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: Icon(LucideIcons.x, size: 18, color: kb.ink2),
                    tooltip: '关闭筛选',
                    visualDensity: VisualDensity.compact,
                    constraints: const BoxConstraints(
                      minWidth: 36,
                      minHeight: 36,
                    ),
                    padding: EdgeInsets.zero,
                  ),
                ],
              ),
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _SectionLabel(label: '箱内搜索'),
                    const SizedBox(height: 8),
                    ValueListenableBuilder<TextEditingValue>(
                      valueListenable: _queryController,
                      builder: (context, value, _) {
                        final tooLong =
                            (!value.composing.isValid ||
                                value.composing.isCollapsed) &&
                            value.text.trim().runes.length >
                                CaptureInboxController.maxSearchCodePoints;
                        return TextField(
                          key: const ValueKey(
                            'capture-mobile-filter-search-input',
                          ),
                          controller: _queryController,
                          textInputAction: TextInputAction.search,
                          onSubmitted: (_) => _applyAndClose(),
                          style: kb.uiTextStyle(fontSize: 15, color: kb.ink),
                          decoration: InputDecoration(
                            hintText: '搜索标题、正文或链接…',
                            hintStyle: kb.uiTextStyle(
                              fontSize: 15,
                              color: kb.ink3,
                            ),
                            isDense: true,
                            filled: true,
                            fillColor: kb.well,
                            border: capsuleBorder,
                            enabledBorder: capsuleBorder,
                            focusedBorder: focusedBorder,
                            prefixIcon: Icon(
                              LucideIcons.search,
                              size: 16,
                              color: kb.ink2,
                            ),
                            prefixIconConstraints: const BoxConstraints(
                              minWidth: 40,
                              minHeight: 42,
                            ),
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 11,
                            ),
                            errorText: tooLong ? '搜索最多 200 字。' : null,
                            suffixIcon: value.text.isEmpty
                                ? null
                                : IconButton(
                                    icon: Icon(
                                      LucideIcons.x,
                                      size: 15,
                                      color: kb.ink2,
                                    ),
                                    tooltip: '清空关键词',
                                    onPressed: () => setState(
                                      () => _queryController.clear(),
                                    ),
                                    visualDensity: VisualDensity.compact,
                                    constraints: const BoxConstraints(
                                      minWidth: 34,
                                      minHeight: 34,
                                    ),
                                    padding: EdgeInsets.zero,
                                  ),
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 20),
                    _SectionLabel(label: '内容类型'),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final (value, label) in _kFilterKinds)
                          _FilterChoiceChip(
                            key: ValueKey(
                              'capture-mobile-filter-kind-${value.isEmpty ? 'all' : value}',
                            ),
                            label: label,
                            selected: _selectedKind == value,
                            onTap: () => setState(() => _selectedKind = value),
                          ),
                      ],
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        const _SectionLabel(label: '标签'),
                        if (_loadingTags) ...[
                          const SizedBox(width: 8),
                          KbSpinner(color: kb.ink3, label: '正在加载标签'),
                        ],
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (_tags.isEmpty)
                      Text(
                        '暂无可用标签',
                        style: kb.uiTextStyle(fontSize: 13.5, color: kb.ink3),
                      )
                    else
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final tag in _tags)
                            _FilterChoiceChip(
                              key: ValueKey(
                                'capture-mobile-filter-tag-${tag.name}',
                              ),
                              label: '#${tag.name}',
                              count: tag.count > 0 ? tag.count : null,
                              selected:
                                  _selectedTag.toLowerCase() ==
                                  tag.name.toLowerCase(),
                              onTap: () => setState(() {
                                _selectedTag =
                                    _selectedTag.toLowerCase() ==
                                        tag.name.toLowerCase()
                                    ? ''
                                    : tag.name;
                              }),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
            Container(
              padding: EdgeInsets.fromLTRB(20, 12, 20, 16 + safeBottom),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
              ),
              child: Row(
                children: [
                  CaptureActionButton(
                    key: const ValueKey('capture-mobile-filter-reset'),
                    label: '重置',
                    onPressed: _hasDraftFilter || widget.inbox.hasActiveFilter
                        ? _reset
                        : null,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: SizedBox(
                      height: 44,
                      child: CaptureActionButton(
                        key: const ValueKey('capture-mobile-filter-done'),
                        label: '完成',
                        primary: true,
                        onPressed: _queryTooLong ? null : _applyAndClose,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Text(
      label,
      style: kb.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
        color: kb.ink2,
      ),
    );
  }
}

class _FilterChoiceChip extends StatelessWidget {
  const _FilterChoiceChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.count,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final int? count;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          constraints: const BoxConstraints(minHeight: 36),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
          decoration: BoxDecoration(
            color: selected ? kb.accentSoft : kb.well,
            borderRadius: kb.borderRadiusFull,
            border: Border.all(
              color: selected
                  ? kb.amber.withValues(alpha: 0.45)
                  : Colors.transparent,
              width: 0.75,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: kb.uiTextStyle(
                  fontSize: 13.5,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                  height: 1.25,
                  color: selected ? kb.amber : kb.ink,
                ),
              ),
              if (count != null) ...[
                const SizedBox(width: 5),
                Text(
                  '$count',
                  style: kb.tabularTextStyle(
                    fontSize: 12,
                    color: selected ? kb.amber : kb.ink3,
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
