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

class _TrashTabState {
  List<Map<String, dynamic>> items = [];
  int page = 0;
  int total = 0;
  String? cursor;
  String? error;
  bool loaded = false;
  bool loading = false;
  int generation = 0;
}

class _TrashSettingsState extends State<TrashSettings> {
  final _pages = _TrashTabState();
  final _captures = _TrashTabState();
  bool captures = false, restoring = false;

  _TrashTabState _bucket(bool isCaptures) => isCaptures ? _captures : _pages;

  @override
  void initState() {
    super.initState();
    load(forCaptures: false);
  }

  Future<void> load({bool append = false, bool? forCaptures}) async {
    final selected = forCaptures ?? captures;
    final state = _bucket(selected);
    if (state.loading) return;
    final version = ++state.generation;
    setState(() {
      state.loading = true;
      state.error = null;
    });
    try {
      final result = Map<String, dynamic>.from(
        await widget.api.get(
          selected ? '/api/v1/captures' : '/api/v1/trash',
          query: selected
              ? {
                  'view': 'trashed',
                  'limit': 50,
                  if (append && state.cursor != null) 'cursor': state.cursor,
                }
              : {'page': append ? state.page + 1 : 1, 'pageSize': 50},
        ) as Map,
      );
      if (!mounted || version != state.generation) return;
      final list = (result['items'] as List)
          .map((item) => Map<String, dynamic>.from(item as Map))
          .toList();
      setState(() {
        state.items = append ? [...state.items, ...list] : list;
        state.loaded = true;
        if (selected) {
          state.cursor = result['nextCursor'] as String?;
        } else {
          state.page = result['page'] as int;
          state.total = result['total'] as int;
        }
      });
    } catch (e) {
      if (mounted && version == state.generation) {
        setState(() => state.error = '加载失败，请重试：$e');
      }
    } finally {
      if (mounted && version == state.generation) {
        setState(() => state.loading = false);
      }
    }
  }

  void select(bool value) {
    if (value == captures || restoring) return;
    setState(() => captures = value);
    final next = _bucket(value);
    if (!next.loaded && !next.loading && next.error == null) {
      load(forCaptures: value);
    }
  }

  Future<void> restore(
    Map<String, dynamic> item, {
    required bool isCaptures,
  }) async {
    final state = _bucket(isCaptures);
    if (restoring || state.loading) return;
    setState(() {
      restoring = true;
      state.error = null;
    });
    try {
      final id = Uri.encodeComponent(item['id'] as String);
      await widget.api.post(
        isCaptures
            ? '/api/v1/captures/$id/restore'
            : '/api/v1/trash/$id/restore',
        data: isCaptures ? null : {'baseRevision': item['revision']},
      );
      if (!mounted) return;
      setState(() => restoring = false);
      widget.onRestored?.call(isCaptures);
      await load(forCaptures: isCaptures);
    } catch (e) {
      if (mounted) {
        setState(() {
          restoring = false;
          state.error = '恢复失败，请刷新后核对：$e';
        });
      }
    }
  }

  String _itemTitle(Map<String, dynamic> item, {required bool isCaptures}) {
    for (final key
        in isCaptures ? ['title', 'displayTitle', 'rawText'] : ['title']) {
      final text = item[key];
      if (text is String && text.trim().isNotEmpty) return text.trim();
    }
    return isCaptures ? '无标题卡片' : '无标题';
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

  Widget _buildTabBody(BuildContext context, {required bool isCaptures}) {
    final kb = context.kb;
    final state = _bucket(isCaptures);
    final hasMore = isCaptures
        ? state.cursor != null
        : state.page * 50 < state.total;
    return ExcludeFocus(
      excluding: captures != isCaptures,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (state.error case final message?)
            SettingsNoticeBanner(
              message: message,
              tone: KbStatusTone.danger,
              action: ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: !state.loading,
                onPressed: state.loading
                    ? null
                    : () => load(forCaptures: isCaptures),
                child: const Text('重试'),
              ),
            ),
          if (state.loading && state.items.isEmpty)
            _buildSkeleton()
          else if (state.items.isEmpty && state.error == null)
            KbGlassPanel(
              radius: kb.radiusPanel,
              enableBlur: false,
              child: KbEmptyState(
                icon: LucideIcons.trash2,
                title: '回收站为空',
                description: isCaptures ? '没有已移入回收站的收集卡片。' : '没有已移入回收站的页面。',
              ),
            )
          else if (state.items.isNotEmpty)
            SettingsGroup(
              title: isCaptures ? '已删除收集卡片' : '已删除页面',
              trailing: state.loading
                  ? KbLoadingStatus(
                      '正在更新…',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    )
                  : null,
              children: <Widget>[
                for (final item in state.items)
                  SettingsRow(
                    leading: Icon(
                      isCaptures ? LucideIcons.inbox : LucideIcons.fileText,
                      size: 16,
                      color: kb.fgMuted,
                    ),
                    title: _itemTitle(item, isCaptures: isCaptures),
                    description: _itemTime(item).isEmpty
                        ? null
                        : _itemTime(item),
                    trailing: ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: !restoring && !state.loading,
                      onPressed: restoring || state.loading
                          ? null
                          : () => restore(item, isCaptures: isCaptures),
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
                enabled: !state.loading && !restoring,
                onPressed: state.loading || restoring
                    ? null
                    : () => load(append: true, forCaptures: isCaptures),
                child: KbBusyLabel(
                  busy: state.loading,
                  label: '加载更多',
                  busyLabel: '正在加载',
                ),
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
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
          KbAnimatedIndexedStack(
            index: captures ? 1 : 0,
            sizeToActive: true,
            children: <Widget>[
              _buildTabBody(context, isCaptures: false),
              _buildTabBody(context, isCaptures: true),
            ],
          ),
        ],
      ),
    );
  }
}
