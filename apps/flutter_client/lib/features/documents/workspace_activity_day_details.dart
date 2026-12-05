import 'package:dio/dio.dart' show CancelToken;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart' show LucideIcons;

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'workspace_activity_controls.dart';
import 'workspace_activity_data.dart';

class WorkspaceActivityDayDetails extends StatefulWidget {
  const WorkspaceActivityDayDetails({
    super.key,
    required this.api,
    required this.date,
    required this.dateLabel,
    required this.timeZone,
    required this.authorized,
    required this.openItem,
  });

  final ApiClient api;
  final DateTime date;
  final String dateLabel;
  final String timeZone;
  final bool Function() authorized;
  final VoidCallback? Function(WorkspaceActivityItem) openItem;

  @override
  State<WorkspaceActivityDayDetails> createState() => _ActivityDayState();
}

class _ActivityDayState extends State<WorkspaceActivityDayDetails> {
  int _page = 1;
  late Future<WorkspaceActivityPage> _loading;
  CancelToken? _request;

  @override
  void initState() {
    super.initState();
    _startLoad();
  }

  void _startLoad() {
    final loading = _load();
    // A second page change can cancel this request before the next frame.
    loading.ignore();
    _loading = loading;
  }

  Future<WorkspaceActivityPage> _load() async {
    _request?.cancel();
    final request = _request = CancelToken();
    if (!widget.authorized()) {
      throw const ApiException(message: '当前工作区不可用。');
    }
    return WorkspaceActivityPage.fromJson(
      await widget.api.get(
        '/api/v1/workspace/activity/day',
        query: {
          'date': activityDateKey(widget.date),
          'timeZone': widget.timeZone,
          'page': _page,
        },
        cancelToken: request,
      ),
    );
  }

  void _goTo(int page) {
    setState(() {
      _page = page;
      _startLoad();
    });
  }

  @override
  void dispose() {
    _request?.cancel();
    super.dispose();
  }

  Widget _item(WorkspaceActivityItem item) {
    return KbListRow(
      key: ValueKey('workspace-activity-item-${item.kind.name}-${item.id}'),
      dense: true,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
      icon: switch (item.kind) {
        WorkspaceActivityKind.document => LucideIcons.fileText,
        WorkspaceActivityKind.capture => LucideIcons.inbox,
        WorkspaceActivityKind.conversation => LucideIcons.messagesSquare,
      },
      title: item.title.trim().isEmpty ? '未命名${item.kind.label}' : item.title,
      subtitle: item.kind.label,
      showChevron: true,
      onTap: widget.authorized() ? widget.openItem(item) : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 10),
        Divider(color: kb.hairline, height: 0.5, thickness: 0.5),
        Padding(
          padding: const EdgeInsets.only(top: 10, bottom: 4),
          child: Semantics(
            header: true,
            child: Text(
              '${widget.dateLabel}活动明细',
              style: kb.uiTextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
                color: kb.ink,
              ),
            ),
          ),
        ),
        FutureBuilder<WorkspaceActivityPage>(
          future: _loading,
          builder: (context, snapshot) {
            if (!widget.authorized()) return const SizedBox.shrink();
            if (snapshot.connectionState != ConnectionState.done) {
              return const WorkspaceActivityLoading('正在加载当天活动');
            }
            if (snapshot.hasError) {
              return WorkspaceActivityRetry(
                label: '暂时无法加载当天活动',
                onRetry: () => _goTo(_page),
              );
            }
            final data = snapshot.requireData;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (data.items.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Text(
                      '当天暂无活动。',
                      style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                    ),
                  ),
                if (data.items.isNotEmpty)
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 264),
                    child: ListView.separated(
                      key: ValueKey(data.page),
                      shrinkWrap: true,
                      primary: false,
                      padding: EdgeInsets.zero,
                      itemCount: data.items.length,
                      separatorBuilder: (_, _) => Divider(
                        height: 0.5,
                        thickness: 0.5,
                        indent: 48,
                        color: kb.hairline,
                      ),
                      itemBuilder: (context, index) => _item(data.items[index]),
                    ),
                  ),
                if (data.page > 1 || data.hasNext)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '第 ${data.page} / ${data.totalPages} 页 · 共 ${data.total} 项',
                            style: kb.tabularTextStyle(
                              fontSize: 11.5,
                              color: kb.ink2,
                            ),
                          ),
                        ),
                        WorkspaceActivityArrow(
                          label: '上一页',
                          icon: LucideIcons.chevronLeft,
                          onPressed: data.page > 1
                              ? () => _goTo(data.page - 1)
                              : null,
                        ),
                        WorkspaceActivityArrow(
                          label: '下一页',
                          icon: LucideIcons.chevronRight,
                          onPressed: data.hasNext
                              ? () => _goTo(data.page + 1)
                              : null,
                        ),
                      ],
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}
