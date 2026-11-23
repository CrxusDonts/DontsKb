import 'dart:typed_data';
import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/platform/html_editor_dialog.dart';

class FakeHtmlAssets extends AssetService {
  FakeHtmlAssets() : super(ApiClient(origin: Uri.parse('https://example.com')));
  final operations = <String?>[];
  final payloads = <Uint8List>[];
  bool fail = false;
  Completer<Map<String, dynamic>>? delayed;
  @override
  Future<Map<String, dynamic>> upload({
    required String filename,
    required String mimeType,
    required Uint8List bytes,
    required String kind,
    String? operationId,
  }) async {
    operations.add(operationId);
    payloads.add(Uint8List.fromList(bytes));
    if (fail) {
      fail = false;
      throw Exception('network');
    }
    if (delayed != null) return delayed!.future;
    return {'id': 'new-asset'};
  }
}

void main() {
  test('metadata-only edits reuse original immutable asset', () async {
    final assets = FakeHtmlAssets();
    final session = HtmlAuthorSession(
      assets: assets,
      initialAttributes: {
        'blockId': 'block',
        'assetId': 'original',
        'filename': 'page.html',
        'mimeType': 'text/html',
        'size': 12,
        'title': '旧标题',
        'caption': null,
        'height': 420,
        'externalResources': true,
      },
    );
    final result = await session.save(
      title: '新标题',
      caption: '',
      height: 420,
      externalResources: true,
    );
    expect(result['assetId'], 'original');
    expect(result['title'], '新标题');
    expect(assets.operations, isEmpty);
  });
  test('unknown upload retries exact operation and bytes', () async {
    final assets = FakeHtmlAssets()..fail = true;
    final session = HtmlAuthorSession(assets: assets, operationId: () => 'op');
    session.setSource(utf8.encode('<p>内容</p>'), 'page.html');
    await expectLater(
      session.save(
        title: '标题',
        caption: '',
        height: 420,
        externalResources: false,
      ),
      throwsException,
    );
    final result = await session.save(
      title: '标题',
      caption: '',
      height: 420,
      externalResources: false,
    );
    expect(assets.operations, ['op', 'op']);
    expect(assets.payloads[0], assets.payloads[1]);
    expect(result['assetId'], 'new-asset');
  });
  test('invalid UTF8 and byte limit reject without replacing source', () {
    final session = HtmlAuthorSession(assets: FakeHtmlAssets());
    session.setSource(utf8.encode('old'), 'old.html');
    expect(() => session.setSource([0xff], 'bad.html'), throwsFormatException);
    expect(
      () => session.setSource(utf8.encode('  \n'), 'empty.html'),
      throwsFormatException,
    );
    expect(
      () => session.setSource(utf8.encode('<p>\u0000</p>'), 'invalid.html'),
      throwsFormatException,
    );
    expect(
      () => session.setSource(Uint8List(5 * 1024 * 1024 + 1), 'big.html'),
      throwsFormatException,
    );
    expect(session.source, 'old');
  });
  testWidgets('failed submission locks draft and retries identical asset', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1200, 1000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final assets = FakeHtmlAssets();
    final requests = <Map<String, dynamic>>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => showDialog<Map<String, dynamic>>(
                context: context,
                barrierDismissible: false,
                builder: (_) => HtmlEditorDialog(
                  assets: assets,
                  initialSource: Uint8List.fromList(
                    utf8.encode(
                      '```html\n<title>AT&amp;T &#x1f4c4;</title><p>draft</p>\n```',
                    ),
                  ),
                  initialFilename: 'draft.html',
                  onSubmit: (attrs) async {
                    requests.add(attrs);
                    if (requests.length == 1) throw Exception('unknown');
                  },
                ),
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('保存'));
    await tester.pumpAndSettle();
    expect(find.textContaining('提交结果未确认'), findsOneWidget);
    expect(assets.operations, hasLength(1));
    expect(requests.single['title'], 'AT&T 📄');
    expect(
      utf8.decode(assets.payloads.single),
      '<title>AT&amp;T &#x1f4c4;</title><p>draft</p>',
    );
    expect(
      tester.widget<TextField>(find.byType(TextField).last).readOnly,
      isTrue,
    );
    await tester.tap(find.text('重试提交'));
    await tester.pumpAndSettle();
    expect(requests, hasLength(2));
    expect(requests[1], requests[0]);
    expect(assets.operations, hasLength(1));
    expect(find.byType(HtmlEditorDialog), findsNothing);
  });
  test('account change during upload blocks completion', () async {
    final assets = FakeHtmlAssets()
      ..delayed = Completer<Map<String, dynamic>>();
    final session = HtmlAuthorSession(assets: assets);
    session.setSource(utf8.encode('content'), 'draft.html');
    var current = true;
    final future = session.save(
      title: '标题',
      caption: '',
      height: 420,
      externalResources: false,
      isCurrent: () => current,
    );
    current = false;
    assets.delayed!.complete({'id': 'new-asset'});
    await expectLater(future, throwsStateError);
  });
}
