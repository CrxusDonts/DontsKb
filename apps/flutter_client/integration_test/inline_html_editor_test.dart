import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart' show CancelToken;
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/data/session.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:provider/provider.dart';

const _assetId = 'f3aa46ab-4034-46d7-a342-47cd22db5350';

class _FixtureSession extends SessionController {
  _FixtureSession()
    : super(
        origin: Uri.parse('https://api.example.test'),
        store: _UnusedStore(),
      ) {
    switchAccount('first-account');
  }
  void switchAccount(String id, {bool expired = false}) {
    account = Account(id: id, username: id);
    reauthenticationRequired = expired;
    notifyListeners();
  }
}

class _UnusedStore extends Fake implements SessionStore {}

class _FixtureAssets extends AssetService {
  _FixtureAssets()
    : super(ApiClient(origin: Uri.parse('https://api.example.test')));
  final reads = <String>[];
  int? sizeLimit;
  Completer<Uint8List>? delayed;
  CancelToken? pending;
  @override
  Future<Uint8List> readWithLimit(
    String assetId,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    sizeLimit = maxBytes;
    reads.add(assetId);
    if (delayed case final reply?) {
      pending = cancelToken;
      return reply.future;
    }
    return Uint8List.fromList(
      utf8.encode('''
<style>html,body,button{margin:0;width:100%;height:100%}button{background:#D14F9D;color:white;font:24px sans-serif}</style>
<img id="pixel" hidden alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E">
<button id="control">Loading</button>
<script>
const b = document.getElementById('control');
document.getElementById('pixel').decode().then(() => b.textContent = 'Native inline diagram');
b.onclick = () => { b.style.background = '#37B08A'; b.textContent = 'Diagram updated'; };
</script>'''),
    );
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'visible HTML is fetched through the bounded native editor attachment reader',
    (tester) async {
      final assets = _FixtureAssets();
      final controller = EditorController();
      final session = _FixtureSession();
      final content = <String, dynamic>{
        'type': 'doc',
        'content': [
          {
            'type': 'htmlEmbed',
            'attrs': {
              'blockId': 'fixture-html',
              'assetId': _assetId,
              'filename': 'diagram.html',
              'mimeType': 'text/html',
              'size': 560,
              'title': '内嵌交互验收',
              'height': 300,
              'blockHeight': null,
              'externalResources': false,
            },
          },
          {
            'type': 'paragraph',
            'attrs': {'blockId': 'fixture-paragraph'},
            'content': [
              {'type': 'text', 'text': '正文编辑验收'},
            ],
          },
        ],
      };
      Future<void> show(String documentId) => tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<AssetService>.value(value: assets),
            ChangeNotifierProvider<SessionController>.value(value: session),
          ],
          child: MaterialApp(
            home: Scaffold(
              body: EditorView(
                documentId: documentId,
                title: '原始标题',
                onTitleChanged: (_) {},
                content: content,
                onChanged: (_) {},
                controller: controller,
              ),
            ),
          ),
        ),
      );
      await show('first');
      final deadline = DateTime.now().add(const Duration(seconds: 90));
      while ((!controller.isOpen || assets.reads.isEmpty) &&
          DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(assets.reads, [_assetId]);
      expect(assets.sizeLimit, 5 * 1024 * 1024);
      expect(
        (await tester.runAsync(controller.requestDocumentSnapshot))
            ?.content['content'],
        hasLength(2),
      );
      // Optional observation window for accessibility or WebView inspection on a device.
      const observe = int.fromEnvironment('DONTS_TEST_HTML_OBSERVE_SECONDS');
      if (observe > 0) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(seconds: observe)),
        );
      }
      expect(
        await tester.runAsync(() => controller.setTitle('未保存的草稿标题')),
        isTrue,
      );
      session.switchAccount('first-account', expired: true);
      await tester.pump();
      session.switchAccount('another-account');
      await tester.pump();
      await tester.runAsync(controller.requestDocumentSnapshot);
      expect(assets.reads, [_assetId]);
      session.switchAccount('first-account');
      await tester.pump();
      final restored = DateTime.now().add(const Duration(seconds: 12));
      while (assets.reads.length < 2 && DateTime.now().isBefore(restored)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(assets.reads, [_assetId, _assetId]);
      expect(
        (await tester.runAsync(controller.requestDocumentSnapshot))?.title,
        '未保存的草稿标题',
      );
      assets.delayed = Completer<Uint8List>();
      await show('second');
      final next = DateTime.now().add(const Duration(seconds: 15));
      while (assets.pending == null && DateTime.now().isBefore(next)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final pending = assets.pending!;
      expect(pending.isCancelled, isFalse);
      await tester.pumpWidget(const SizedBox.shrink());
      expect(pending.isCancelled, isTrue);
      assets.delayed!.complete(
        Uint8List.fromList(utf8.encode('<p>Old attachment</p>')),
      );
      await tester.pump();
    },
  );
}
