import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_protocol.dart';

String agentExecutionItemsPath(String taskId) =>
    '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/execution-items';

class AgentExecutionHistory {
  AgentExecutionHistory(this.onChanged);

  final VoidCallback onChanged;
  var _items = <String, Map<String, dynamic>>{};
  CancelToken? _request;

  bool loaded = false;
  bool failed = false;
  String? nextCursor, failedCursor;

  bool get loading => _request != null;

  void invalidate() {
    loaded = false;
  }

  void cancel() {
    _request?.cancel();
    _request = null;
  }

  Map<String, Map<String, dynamic>> withLiveItems(
    List<Map<String, dynamic>> liveItems,
  ) {
    final merged = Map.of(_items);
    for (final item in liveItems) {
      mergeExecutionItem(merged, item);
    }
    return merged;
  }

  Future<void> load(ApiClient api, String taskId, {String? cursor}) async {
    cancel();
    final request = CancelToken();
    _request = request;
    failed = false;
    onChanged();
    try {
      final page = agentMap(
        await api.get(
          agentExecutionItemsPath(taskId),
          query: cursor == null ? null : {'cursor': cursor},
          cancelToken: request,
        ),
      );
      if (request.isCancelled) return;
      // The API returns newest first. Retain ordinal order even when multiple
      // items have the same timestamp, including across page boundaries.
      final pageItems = agentList(page['items']).reversed
          .where((item) => item['taskId'] == taskId)
          .toList();
      final keepCursor =
          cursor == null &&
          page['nextCursor'] is String &&
          pageItems.isNotEmpty &&
          _items.containsKey(pageItems.first['id']);
      if (cursor == null) {
        for (final item in pageItems) {
          mergeExecutionItem(_items, item);
        }
      } else {
        final merged = <String, Map<String, dynamic>>{};
        for (final item in [...pageItems, ..._items.values]) {
          mergeExecutionItem(merged, item);
        }
        _items = merged;
      }
      if (!keepCursor) {
        nextCursor = page['nextCursor'] is String
            ? page['nextCursor'] as String
            : null;
      }
      loaded = true;
    } on Exception {
      if (!request.isCancelled) {
        failed = true;
        failedCursor = cursor;
      }
    } finally {
      if (!request.isCancelled) {
        _request = null;
        onChanged();
      }
    }
  }
}
