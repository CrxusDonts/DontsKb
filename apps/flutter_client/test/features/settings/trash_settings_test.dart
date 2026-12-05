import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/settings/trash_settings.dart';

class TrashApi extends ApiClient {
  TrashApi() : super(origin: Uri.parse('https://example.com'));
  final calls = <String>[];
  Object? body;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add('$path:${query?['cursor'] ?? query?['page'] ?? ''}');
    if (path == '/api/v1/trash') {
      return {
        'items': [
          {'id': 'doc', 'title': '页面甲', 'revision': 7, 'trashedAt': '2026'},
        ],
        'page': 1,
        'pageSize': 50,
        'total': 1,
      };
    }
    return {
      'items': query?['cursor'] == null
          ? [
              {
                'id': 'cap',
                'title': null,
                'displayTitle': '收集甲',
                'trashedAt': '2026',
              },
            ]
          : [],
      'nextCursor': query?['cursor'] == null ? 'next' : null,
    };
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    body = data;
    return {};
  }
}

void main() {
  testWidgets('lists and restores pages and captures with their own contracts', (
    tester,
  ) async {
    final api = TrashApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: TrashSettings(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('页面甲'), findsOneWidget);
    await tester.tap(find.text('恢复').first);
    await tester.pumpAndSettle();
    expect(api.calls, contains('/api/v1/trash/doc/restore'));
    expect(api.body, {'baseRevision': 7});
    await tester.tap(find.text('收集').last);
    await tester.pumpAndSettle();
    expect(find.text('收集甲'), findsOneWidget);
    await tester.tap(find.text('加载更多'));
    await tester.pumpAndSettle();
    expect(api.calls, contains('/api/v1/captures:next'));
    await tester.tap(find.text('恢复').first);
    await tester.pumpAndSettle();
    expect(api.calls, contains('/api/v1/captures/cap/restore'));
    expect(api.body, isNull);

    // Toggling back to 页面 and then to 收集 reuses cached lists with zero refetch.
    final callsBeforeToggle = api.calls.length;
    await tester.tap(find.text('页面').last);
    await tester.pump();
    expect(find.text('页面甲'), findsOneWidget);
    expect(api.calls.length, callsBeforeToggle);
    await tester.tap(find.text('收集').last);
    await tester.pump();
    expect(find.text('收集甲'), findsOneWidget);
    expect(api.calls.length, callsBeforeToggle);
  });
}
