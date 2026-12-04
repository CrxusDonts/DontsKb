import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

Future<Map<String, dynamic>?> showAgentContextPicker(
  BuildContext context, {
  required ApiClient api,
  required String type,
  String? title,
}) {
  final isCapture = type == 'capture';
  final sheetTitle = title ?? (isCapture ? '添加收集卡片' : '添加页面');
  return showAgentAdaptiveSheet<Map<String, dynamic>>(
    context: context,
    title: sheetTitle,
    maxDialogWidth: 500,
    maxDialogHeight: 540,
    contentPadding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
    headerTrailing: ShadButton.ghost(
      size: ShadButtonSize.sm,
      onPressed: () => Navigator.of(context).pop(),
      child: const Text('关闭'),
    ),
    builder: (sheetContext) => _ContextPickerBody(api: api, type: type),
  );
}

class _ContextPickerBody extends StatefulWidget {
  const _ContextPickerBody({required this.api, required this.type});
  final ApiClient api;
  final String type;

  @override
  State<_ContextPickerBody> createState() => _ContextPickerBodyState();
}

class _ContextPickerBodyState extends State<_ContextPickerBody> {
  final query = TextEditingController();
  Timer? _debounce;
  List<Map<String, dynamic>> items = [];
  String? cursor, error;
  bool loading = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    unawaited(_search());
  }

  @override
  void dispose() {
    _debounce?.cancel();
    generation++;
    query.dispose();
    super.dispose();
  }

  void _onQueryChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 220), () {
      if (mounted) unawaited(_search());
    });
  }

  Future<void> _search({bool more = false}) async {
    _debounce?.cancel();
    final value = query.text.trim();
    final request = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = switch (widget.type) {
        'document' when value.isEmpty => await widget.api.get(
          '/api/v1/documents',
          query: {'limit': 24},
        ),
        'document' => await widget.api.get(
          '/api/v1/agent/context-documents',
          query: {'q': value},
        ),
        'capture' => await widget.api.get(
          '/api/v1/captures',
          query: {
            'view': 'all',
            'limit': 24,
            if (value.isNotEmpty) 'q': value,
            if (more && cursor != null) 'cursor': cursor,
          },
        ),
        _ => throw ArgumentError.value(widget.type, 'type'),
      };
      if (!mounted || request != generation) return;
      final page = agentMap(result);
      final found = widget.type == 'capture'
          ? agentList(page['items'])
          : result is List
          ? agentList(result)
          : agentList(page['items']);
      setState(() {
        items = more ? [...items, ...found] : found;
        cursor = widget.type == 'capture'
            ? page['nextCursor'] as String?
            : null;
        loading = false;
      });
    } catch (e) {
      if (mounted && request == generation) {
        setState(() {
          if (widget.type == 'document' && value.isEmpty) {
            items = [];
            error = null;
          } else {
            error = '$e';
          }
          loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final isCapture = widget.type == 'capture';

    Widget row(Map<String, dynamic> item) {
      final title =
          '${item['title'] ?? item['displayTitle'] ?? item['name'] ?? '未命名'}';
      final desc = '${item['snippet'] ?? item['description'] ?? ''}'.trim();
      return InkWell(
        borderRadius: kb.borderRadiusMenuItem,
        onTap: () => Navigator.pop(context, item),
        child: Container(
          constraints: BoxConstraints(minHeight: compact ? 48 : 0),
          padding: EdgeInsets.symmetric(
            horizontal: 10,
            vertical: compact ? 10 : 8,
          ),
          alignment: Alignment.centerLeft,
          child: Row(
            children: <Widget>[
              Icon(
                isCapture ? LucideIcons.inbox : LucideIcons.fileText,
                size: 15,
                color: kb.fgMuted,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (desc.isNotEmpty)
                      Text(
                        desc,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
    }

    final viewport = MediaQuery.sizeOf(context);
    return SizedBox(
      height: (viewport.height * (compact ? 0.56 : 0.60)).clamp(240.0, 420.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          TextField(
            controller: query,
            autofocus: !compact,
            onChanged: _onQueryChanged,
            onSubmitted: (_) => _search(),
            decoration: InputDecoration(
              hintText: widget.type == 'document' ? '搜索页面标题或内容' : '搜索',
              prefixIcon: Icon(LucideIcons.search, size: 15, color: kb.fgFaint),
              suffixIcon: IconButton(
                tooltip: '搜索',
                icon: Icon(
                  LucideIcons.cornerDownLeft,
                  size: 15,
                  color: kb.fgMuted,
                ),
                onPressed: _search,
              ),
            ),
          ),
          const SizedBox(height: 10),
          if (loading) const AgentLoadingPlaceholder(lines: 3),
          if (error != null)
            KbBanner(
              message: error!,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.only(bottom: 8),
              rounded: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
          Expanded(
            child: ListView(
              children: <Widget>[
                for (final item in items) row(item),
                if (cursor != null)
                  Center(
                    child: ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: loading ? null : () => _search(more: true),
                      child: const Text('加载更多'),
                    ),
                  ),
                if (items.isEmpty && !loading && error == null)
                  KbEmptyState(
                    icon: LucideIcons.search,
                    title: widget.type == 'document' && query.text.isEmpty
                        ? '输入关键词搜索页面'
                        : '没有找到结果',
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
