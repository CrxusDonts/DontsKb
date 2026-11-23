import 'dart:convert';

import '../../data/api_client.dart';

/// Keeps the original request available for idempotent retries after a lost reply.
class HtmlPageCreation {
  HtmlPageCreation({
    required this.api,
    required this.operationId,
    this.parentId,
    required this.sameScope,
  });

  final ApiClient api;
  final String operationId;
  final String? parentId;
  final bool Function() sameScope;
  String? _body;
  String? _createdId;

  Future<String> submit(Map<String, dynamic> attributes) async {
    if (!sameScope()) throw StateError('账号已更改，请重新登录原账号后重试。');
    final title = attributes['title'];
    if (title is! String || title.trim().isEmpty) {
      throw const FormatException('HTML 标题不能为空。');
    }
    final body = jsonEncode({
      'operationId': operationId,
      'title': title.trim(),
      'parentId': parentId,
      'content': {
        'schemaVersion': 4,
        'editor': {
          'type': 'doc',
          'content': [
            {
              'type': 'htmlEmbed',
              'attrs': {...attributes, 'blockId': operationId},
            },
          ],
        },
      },
    });
    if (_body != null && _body != body) {
      throw StateError('上次创建结果尚未确认，请重试原内容。');
    }
    _body ??= body;
    if (_createdId != null) return _createdId!;
    final result = await api.post(
      '/api/v1/documents',
      data: jsonDecode(_body!),
    );
    if (!sameScope()) throw StateError('账号已更改，请重新登录原账号后重试。');
    if (result is! Map ||
        result['id'] is! String ||
        (result['id'] as String).isEmpty) {
      throw StateError('创建结果不完整，请重试以确认。');
    }
    return _createdId = result['id'] as String;
  }
}
