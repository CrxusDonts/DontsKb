// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'settings_ui_helpers.dart';

class TrashSettings extends StatefulWidget {
  const TrashSettings({super.key, required this.api, this.onRestored});
  final ApiClient api;
  final ValueChanged<bool>? onRestored;

  @override
  State<TrashSettings> createState() => _TrashSettingsState();
}

class _TrashSettingsState extends State<TrashSettings> {
  bool captures = false, loading = false, restoring = false;
  List<Map<String, dynamic>> items = [];
  int page = 0, total = 0;
  String? cursor, error;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load({bool append = false}) async {
    if (loading) return;
    final version = ++generation, selected = captures;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = Map<String, dynamic>.from(
        await widget.api.get(
          selected ? '/api/v1/captures' : '/api/v1/trash',
          query: selected
              ? {
                  'view': 'trashed',
                  'limit': 50,
                  if (append && cursor != null) 'cursor': cursor,
                }
              : {'page': append ? page + 1 : 1, 'pageSize': 50},
        ) as Map,
      );
      if (!mounted || version != generation) return;
      final list = (result['items'] as List)
          .map((item) => Map<String, dynamic>.from(item as Map))
          .toList();
      setState(() {
        items = append ? [...items, ...list] : list;
        if (selected) {
          cursor = result['nextCursor'] as String?;
        } else {
          page = result['page'] as int;
          total = result['total'] as int;
        }
      });
    } catch (e) {
      if (mounted && version == generation) {
        setState(() => error = '加载失败，请重试：$e');
      }
    } finally {
      if (mounted && version == generation) setState(() => loading = false);
    }
  }

  void select(bool value) {
    if (value == captures || restoring) return;
    setState(() {
      generation++;
      captures = value;
      items = [];
      page = 0;
      total = 0;
      cursor = null;
      loading = false;
      error = null;
    });
    load();
  }

  Future<void> restore(Map<String, dynamic> item) async {
    if (restoring || loading) return;
    setState(() {
      restoring = true;
      error = null;
    });
    try {
      final id = Uri.encodeComponent(item['id'] as String);
      await widget.api.post(
        captures ? '/api/v1/captures/$id/restore' : '/api/v1/trash/$id/restore',
        data: captures ? null : {'baseRevision': item['revision']},
      );
      if (!mounted) return;
      setState(() => restoring = false);
      widget.onRestored?.call(captures);
      await load();
    } catch (e) {
      if (mounted) {
        setState(() {
          restoring = false;
          error = '恢复失败，请刷新后核对：$e';
        });
      }
    }
  }

  String _itemTitle(Map<String, dynamic> item) {
    for (final key
        in captures ? ['title', 'displayTitle', 'rawText'] : ['title']) {
      final text = item[key];
      if (text is String && text.trim().isNotEmpty) return text.trim();
    }
    return captures ? '无标题卡片' : '无标题';
  }

  String _itemTime(Map<String, dynamic> item) {
    final raw = item['trashedAt'] ?? item['updatedAt'];
    final formatted = formatChineseDateTime(raw);
    return formatted.isEmpty ? '' : '移入于 $formatted';
  }

  Widget _buildSkeleton() => KbSkeleton(
    enabled: true,
    child: SettingsGroup(
      children: <Widget>[
        for (var i = 0; i < 3; i++)
          const SettingsRow(
            title: '正在读取已删除项目名称',
            description: '移入于 2026年11月24日 12:00',
            trailing: SizedBox(width: 52, height: 26),
          ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasMore = captures ? cursor != null : page * 50 < total;

    return ensureKbShadTheme(
      context,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SettingsSectionHeader(
            title: '回收站',
            description: captures
                ? '恢复后的卡片会回到收集箱，保留来源、标签与追记。'
                : '恢复后的页面位于工作区顶层，子页面不会重新挂回。已发布博客需单独撤回。',
            trailing: KbSegmentedControl<bool>(
              value: captures,
              enabled: !restoring,
              fontSize: 12.5,
              itemPadding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 4.5,
              ),
              options: const [
                KbSegmentedOption(value: false, label: '页面'),
                KbSegmentedOption(value: true, label: '收集'),
              ],
              onChanged: select,
            ),
          ),
          if (error case final message?)
            SettingsNoticeBanner(
              message: message,
              tone: KbStatusTone.danger,
              action: ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: !loading,
                onPressed: loading ? null : () => load(),
                child: const Text('重试'),
              ),
            ),
          if (loading && items.isEmpty)
            _buildSkeleton()
          else if (items.isEmpty && error == null)
            Container(
              decoration: BoxDecoration(
                color: kb.surface,
                borderRadius: kb.borderRadiusGroup,
                boxShadow: kb.shadowCard,
              ),
              child: KbEmptyState(
                icon: LucideIcons.trash2,
                title: '回收站为空',
                description: captures ? '没有已移入回收站的收集卡片。' : '没有已移入回收站的页面。',
              ),
            )
          else if (items.isNotEmpty)
            SettingsGroup(
              title: captures ? '已删除收集卡片' : '已删除页面',
              children: <Widget>[
                for (final item in items)
                  SettingsRow(
                    leading: Icon(
                      captures ? LucideIcons.inbox : LucideIcons.fileText,
                      size: 16,
                      color: kb.fgMuted,
                    ),
                    title: _itemTitle(item),
                    description: _itemTime(item).isEmpty
                        ? null
                        : _itemTime(item),
                    trailing: ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: !restoring && !loading,
                      onPressed: restoring || loading
                          ? null
                          : () => restore(item),
                      leading: const Icon(LucideIcons.rotateCcw, size: 13),
                      child: const Text('恢复'),
                    ),
                  ),
              ],
            ),
          if (hasMore)
            Align(
              alignment: Alignment.centerLeft,
              child: ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: !loading && !restoring,
                onPressed: loading || restoring
                    ? null
                    : () => load(append: true),
                child: KbBusyLabel(
                  busy: loading,
                  label: '加载更多',
                  busyLabel: '正在加载',
                ),
              ),
            ),
        ],
      ),
    );
  }
}
