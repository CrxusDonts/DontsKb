import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:dontskb_client/app/workspace_shad_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/blog/blog_shares_pane.dart';
import 'package:dontskb_client/features/blog/document_share_dialog.dart';

class _FakeShareApi extends ApiClient {
  _FakeShareApi() : super(origin: Uri.parse('https://kb.ddonts.com'));

  Map<String, dynamic>? share;
  List<Map<String, dynamic>> items = [];
  int upsertCalls = 0;
  int rotateCalls = 0;
  int deleteCalls = 0;
  Map<String, dynamic>? lastBody;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/shares') return items;
    if (path.startsWith('/api/v1/shares/documents/')) return share;
    return null;
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    upsertCalls++;
    lastBody = Map<String, dynamic>.from(data! as Map);
    final rev = ((share?['revision'] as int?) ?? 0) + 1;
    share = {
      'id': 'share-1',
      'documentId': 'doc-1',
      'token': 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
      'url': 'https://kb.ddonts.com/s/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
      'enabled': lastBody!['enabled'] as bool,
      'expired': false,
      'expiresAt': lastBody!['expirationPolicy'] == 'until'
          ? lastBody!['expiresAt']
          : null,
      'revision': rev,
      'createdAt': '2026-12-07T08:00:00Z',
      'updatedAt': '2026-12-07T08:00:00Z',
    };
    return share;
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    rotateCalls++;
    final rev = ((share?['revision'] as int?) ?? 1) + 1;
    share = {
      ...?share,
      'token': 'ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponml_9',
      'url': 'https://kb.ddonts.com/s/ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponml_9',
      'revision': rev,
    };
    return share;
  }

  @override
  Future<Object?> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    deleteCalls++;
    share = null;
    items = [];
    return null;
  }
}

Widget _wrap(Widget child) => MaterialApp(
  home: Builder(
    builder: (context) => ensureKbShadTheme(context, child: Scaffold(body: child)),
  ),
);

void main() {
  testWidgets('DocumentShareDialog enables, rotates, and deletes share', (
    tester,
  ) async {
    final api = _FakeShareApi();
    var flushed = false;
    await tester.pumpWidget(
      _wrap(
        Builder(
          builder: (context) => TextButton(
            onPressed: () => showDocumentShareDialog(
              context,
              api: api,
              documentId: 'doc-1',
              documentTitle: '设计文档',
              beforeShare: () async {
                flushed = true;
                return true;
              },
            ),
            child: const Text('打开分享'),
          ),
        ),
      ),
    );

    await tester.tap(find.text('打开分享'));
    await tester.pumpAndSettle();

    expect(find.text('分享文章'), findsOneWidget);
    expect(find.text('未分享'), findsOneWidget);

    await tester.tap(find.byType(ShadSwitch));
    await tester.pumpAndSettle();

    expect(flushed, isTrue);
    expect(api.upsertCalls, 1);
    expect(find.text('分享中'), findsOneWidget);
    expect(
      find.text(
        'https://kb.ddonts.com/s/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
      ),
      findsOneWidget,
    );

    await tester.tap(find.text('重置链接'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认重置'));
    await tester.pumpAndSettle();

    expect(api.rotateCalls, 1);
    expect(
      find.text(
        'https://kb.ddonts.com/s/ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponml_9',
      ),
      findsOneWidget,
    );

    await tester.tap(find.text('删除'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认删除'));
    await tester.pumpAndSettle();

    expect(api.deleteCalls, 1);
    expect(find.text('未分享'), findsOneWidget);
  });

  testWidgets('BlogSharesPane renders share items and toggles active share', (
    tester,
  ) async {
    final api = _FakeShareApi()
      ..items = [
        {
          'id': 'share-1',
          'documentId': 'doc-1',
          'documentTitle': '周报总结',
          'documentActive': true,
          'token': 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
          'url':
              'https://kb.ddonts.com/s/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno_0',
          'enabled': true,
          'expired': false,
          'expiresAt': null,
          'revision': 1,
          'createdAt': '2026-12-07T08:00:00Z',
          'updatedAt': '2026-12-07T08:00:00Z',
        },
      ];

    await tester.pumpWidget(_wrap(BlogSharesPane(api: api, active: true)));
    await tester.pumpAndSettle();

    expect(find.text('周报总结'), findsOneWidget);
    expect(find.text('分享中'), findsOneWidget);

    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();

    expect(api.upsertCalls, 1);
    expect(api.lastBody?['enabled'], isFalse);
    expect(find.text('已关闭'), findsOneWidget);
  });
}
