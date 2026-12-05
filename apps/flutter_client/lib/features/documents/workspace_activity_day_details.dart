import 'dart:async';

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
  int _requestSequence = 0;
  WorkspaceActivityPage? _latest;
  bool _loading = false;
  Object? _error;
  CancelToken? _request;

  @override
  void initState() {
    super.initState();
    unawaited(_startLoad());
  }

  Future<void> _startLoad() async {
    final sequence = ++_requestSequence;
    _request?.cancel();
    final request = _request = CancelToken();
    _loading = true;
    _error = null;
    if (!widget.authorized()) {
      if (mounted && sequence == _requestSequence) {
        setState(() {
          _loading = false;
          _error = const ApiException(message: '当前工作区不可用。');
        });
      }
      return;
    }
    try {
      final page = WorkspaceActivityPage.fromJson(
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
      if (!mounted ||
          sequence != _requestSequence ||
          request.isCancelled ||
          !widget.authorized()) {
        return;
      }
      setState(() {
        _latest = page;
        _loading = false;
        _error = null;
      });
    } catch (error) {
      if (!mounted ||
          sequence != _requestSequence ||
          request.isCancelled ||
          !widget.authorized()) {
        return;
      }
      setState(() {
        _loading = false;
        _error = error;
      });
    }
  }

  void _goTo(int page) {
    setState(() {
      _page = page;
      unawaited(_startLoad());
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
    final data = _latest;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 10),
        Divider(color: kb.hairline, height: 0.5, thickness: 0.5),
        Padding(
          padding: const EdgeInsets.only(top: 10, bottom: 4),
          child: Row(
            children: [
              Expanded(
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
              if (_loading && data != null)
                KbSpinner(size: 13, color: kb.ink2, label: '正在加载当天活动'),
            ],
          ),
        ),
        if (!widget.authorized())
          const SizedBox.shrink()
        else if (data != null) ...[
          if (_error != null && !_loading)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: WorkspaceActivityRetry(
                label: '暂时无法刷新当天活动',
                onRetry: () => _goTo(_page),
              ),
            ),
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
                    onPressed: data.hasNext ? () => _goTo(data.page + 1) : null,
                  ),
                ],
              ),
            ),
        ] else if (_error != null)
          WorkspaceActivityRetry(
            label: '暂时无法加载当天活动',
            onRetry: () => _goTo(_page),
          )
        else
          const WorkspaceActivityLoading('正在加载当天活动'),
      ],
    );
  }
}
