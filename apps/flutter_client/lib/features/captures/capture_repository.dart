import 'dart:convert';
import 'dart:math';

import '../../ui/core/kb_formatters.dart';

typedef CaptureRequest = Future<Object?> Function(
  String method,
  String path, {
  Object? data,
  Map<String, dynamic>? query,
});
typedef CaptureTagSummary = ({String name, int count});

final _uuidPattern = RegExp(
  r'^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$',
);

Map<String, dynamic> captureCreationReceipt(Object? receipt) {
  if (receipt
      case {
        'id': final String id,
        'revision': final int revision,
        'capture': {
          'id': final String cardId,
          'revision': final int cardRevision,
        },
      }
      when _uuidPattern.hasMatch(id) &&
          id == cardId &&
          revision > 0 &&
          revision == cardRevision) {
    return Map<String, dynamic>.from(receipt as Map);
  }
  throw const FormatException('收集创建回执无效。');
}

class CaptureRepository {
  CaptureRepository({required this.request, String Function()? operationId})
    : _operationId = operationId ?? _uuid;
  final CaptureRequest request;
  final String Function() _operationId;
  final Map<String, String> _createOperations = {};
  final Map<String, String> _promotions = {};

  Future<Map<String, dynamic>> list(Map<String, dynamic> query) async =>
      Map<String, dynamic>.from(
        await request('GET', '/api/v1/captures', query: query) as Map,
      );
  Future<Map<String, dynamic>> get(String id) async =>
      Map<String, dynamic>.from(
        await request('GET', '/api/v1/captures/${Uri.encodeComponent(id)}')
            as Map,
      );
  Future<List<CaptureTagSummary>> listTags() async {
    final result = await request('GET', '/api/v1/captures/tags') as Map;
    return [
      for (final tag in (result['items'] as List).cast<Map>())
        (name: tag['name'] as String, count: tag['count'] as int),
    ];
  }

  Future<Map<String, int>> stats() async => Map<String, int>.from(
    await request('GET', '/api/v1/captures/stats') as Map,
  );

  Future<Map<String, dynamic>> create({
    required String rawText,
    String? sourceUrl,
    String? title,
    String? entry,
    List<String> assetIds = const [],
    List<String> tags = const [],
  }) async {
    final body = <String, dynamic>{
      if (rawText.isNotEmpty) 'rawText': rawText,
      if (sourceUrl != null && sourceUrl.isNotEmpty) 'sourceUrl': sourceUrl,
      if (title != null && title.isNotEmpty) 'title': title,
      if (entry != null && entry.isNotEmpty) 'entry': entry,
      if (assetIds.isNotEmpty) 'assetIds': assetIds,
      if (tags.isNotEmpty) 'tags': tags,
    };
    return _withOperation(_createOperations, jsonEncode(body), (
      operation,
    ) async {
      final result = await request(
        'POST',
        '/api/v1/captures',
        data: {...body, 'clientOperationId': operation},
      );
      return captureCreationReceipt(result);
    });
  }

  Future<String> promote(String id) =>
      _withOperation(_promotions, id, (operation) async {
        final result = await request(
          'POST',
          '/api/v1/captures/${Uri.encodeComponent(id)}/promote-document',
          data: {'clientOperationId': operation},
        );
        if (result
            case {
              'documentId': final String documentId,
              'title': final String title,
            }
            when _uuidPattern.hasMatch(documentId) &&
                title.trim().isNotEmpty &&
                title.runes.length <= 200) {
          return documentId;
        }
        throw const FormatException('收集转正回执无效。');
      });

  Future<T> _withOperation<T>(
    Map<String, String> pending,
    String key,
    Future<T> Function(String) submit,
  ) async {
    final operation = pending.putIfAbsent(key, _operationId);
    final receipt = await submit(operation);
    // 只有有效回执才能结束本次操作。迟到的回执不能清掉下一次提交的操作号。
    if (pending[key] == operation) pending.remove(key);
    return receipt;
  }

  Future<Map<String, dynamic>> mutate(
    String method,
    String id,
    String suffix, [
    Object? data,
  ]) async => Map<String, dynamic>.from(
    await request(
      method,
      '/api/v1/captures/${Uri.encodeComponent(id)}$suffix',
      data: data,
    ) as Map,
  );

  Future<void> deletePermanently(String id) async {
    final response = await request(
      'DELETE',
      '/api/v1/captures/${Uri.encodeComponent(id)}',
    );
    if (response != null) throw const FormatException('删除响应格式不正确。');
  }
}

String _uuid() {
  final random = Random.secure();
  final bytes = List<int>.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  final hex = kbBytesToHex(bytes);
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

String captureTimeGroup(String iso, DateTime now) {
  final date = DateTime.tryParse(iso)?.toLocal();
  if (date == null) return '更早';
  final today = DateTime.utc(now.year, now.month, now.day);
  final day = DateTime.utc(date.year, date.month, date.day);
  final difference = today.difference(day).inDays;
  if (difference <= 0) return '今天';
  if (difference == 1) return '昨天';
  if (difference < 7) return '本周';
  if (date.year == now.year && date.month == now.month) return '本月';
  return '更早';
}
