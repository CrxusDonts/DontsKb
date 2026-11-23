import 'dart:convert';

import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/platform/drawio_dialog.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class DrawioAssetsFixture extends AssetService {
  DrawioAssetsFixture()
    : super(ApiClient(origin: Uri.parse('http://localhost')));

  final requests = <(String, String?)>[];
  bool losePreviewReply = true;

  @override
  Future<Map<String, dynamic>> upload({
    required String filename,
    required String mimeType,
    required Uint8List bytes,
    required String kind,
    String? operationId,
  }) async {
    requests.add((filename, operationId));
    if (mimeType == 'image/png' && losePreviewReply) {
      losePreviewReply = false;
      throw const ApiException(message: '测试网络中断');
    }
    return {
      'id': mimeType == 'text/plain' ? 'stored-source' : 'stored-preview',
    };
  }
}

void main() {
  testWidgets(
    'retries the frozen diagram preview and reuses its stored source',
    (tester) async {
      final assets = DrawioAssetsFixture();
      final messenger = tester.binding.defaultBinaryMessenger;
      int? viewId;
      messenger.setMockMethodCallHandler(SystemChannels.platform_views, (
        call,
      ) async {
        if (call.method == 'create') {
          viewId = (call.arguments as Map)['id'] as int;
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(
          SystemChannels.platform_views,
          null,
        ),
      );
      DiagramAssets? saved;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () async {
                  saved = await showDialog<DiagramAssets>(
                    context: context,
                    builder: (_) => DrawioDialog(assets: assets),
                  );
                },
                child: const Text('编辑图表'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('编辑图表'));
      await tester.pumpAndSettle();
      expect(viewId, isNotNull);
      Future<void> event(
        String type, [
        Map<String, Object?> fields = const {},
      ]) => messenger.handlePlatformMessage(
        'dontskb/drawio-events',
        const StandardMethodCodec().encodeMethodCall(
          MethodCall('event', {
            'viewId': viewId,
            'json': jsonEncode({'type': type, ...fields}),
          }),
        ),
        (_) {},
      );
      await event('canvasReady');
      await event('exporting');
      await event('exported', {
        'xml': '<mxGraphModel><root/></mxGraphModel>',
        'png': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      });
      await tester.pumpAndSettle();
      expect(saved, isNull);
      expect(assets.requests.map((r) => r.$1), [
        'diagram.drawio',
        'diagram.png',
      ]);
      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      expect(assets.requests, [
        assets.requests.first,
        assets.requests[1],
        assets.requests[1],
      ]);
      expect(saved, (
        sourceAssetId: 'stored-source',
        previewAssetId: 'stored-preview',
      ));
    },
  );
}
