import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/captures/android_share_inbox.dart';
import 'package:dontskb_client/platform/android_share_bridge.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _MemorySessionStore implements SessionStore {
  String? token = 'fixture-token';
  @override
  Future<void> delete(String origin) async => token = null;
  @override
  Future<String?> read(String origin) async => token;
  @override
  Future<void> write(String origin, String token) async => this.token = token;
}

class _FakeShareBridge implements AndroidShareBridge {
  _FakeShareBridge(this.shares);

  final List<AndroidShareItem> shares;
  final List<AndroidShareCheckpoint> updates = <AndroidShareCheckpoint>[];
  final List<String> completedIds = <String>[];

  @override
  bool get supported => true;

  @override
  void setSharesChangedHandler(VoidCallback? onChanged) {}

  @override
  Future<List<AndroidShareItem>> listShares({
    required String origin,
    required String owner,
  }) async => shares;

  @override
  Future<Uint8List> readShareFile({
    required String id,
    required String fileId,
    required String owner,
    required String origin,
  }) async => Uint8List.fromList(const <int>[1, 2, 3, 4]);

  @override
  Future<void> updateShare({
    required String id,
    required String owner,
    required String origin,
    required AndroidShareCheckpoint submission,
  }) async {
    updates.add(submission);
  }

  @override
  Future<void> completeShare({
    required String id,
    required String owner,
    required String origin,
  }) async {
    completedIds.add(id);
    shares.removeWhere((item) => item.id == id);
  }
}

void main() {
  testWidgets(
    'displays pending Android share, persists checkpoint, uploads asset, creates capture, and completes share',
    (tester) async {
      const id = 'a0000000-0000-4000-8000-000000000003';
      var uploadCount = 0;
      final postedCaptures = <Map<String, dynamic>>[];
      final dio = Dio();
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) {
            if (request.uri.path == '/api/v1/auth/me') {
              handler.resolve(
                Response(
                  requestOptions: request,
                  statusCode: 200,
                  data: {
                    'code': 'success',
                    'data': {'id': 'user-1', 'username': 'writer'},
                  },
                ),
              );
              return;
            }
            if (request.uri.path == '/api/v1/assets/uploads') {
              uploadCount++;
              final body = request.data as Map<String, dynamic>;
              handler.resolve(
                Response(
                  requestOptions: request,
                  statusCode: 200,
                  data: {
                    'code': 'success',
                    'data': {
                      'status': 'completed',
                      'asset': {
                        'id': 'asset-1',
                        'fileName': body['fileName'],
                        'size': body['size'],
                        'sha256': body['sha256'],
                      },
                    },
                  },
                ),
              );
              return;
            }
            if (request.uri.path == '/api/v1/captures' &&
                request.method == 'POST') {
              postedCaptures.add(
                Map<String, dynamic>.from(request.data as Map),
              );
              handler.resolve(
                Response(
                  requestOptions: request,
                  statusCode: 200,
                  data: {
                    'code': 'success',
                    'data': postedCaptures.length == 1
                        ? {}
                        : {
                            'id': id,
                            'revision': 1,
                            'capture': {'id': id, 'revision': 1},
                          },
                  },
                ),
              );
              return;
            }
            handler.reject(DioException(requestOptions: request));
          },
        ),
      );

      final session = SessionController(
        origin: Uri.parse('https://test.invalid'),
        store: _MemorySessionStore(),
        dio: dio,
      );
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);

      final bridge = _FakeShareBridge([
        const AndroidShareItem(
          id: 'share-uuid-1',
          text: '来自系统分享的正文片段',
          title: '分享标题',
          receivedAt: 1700000000,
          owner: null,
          origin: null,
          files: [
            AndroidShareFile(
              id: 'file-uuid-1',
              name: 'photo.png',
              mimeType: 'image/png',
              size: 4,
            ),
          ],
          submission: null,
        ),
      ]);

      var savedCallbackCount = 0;
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            home: Scaffold(
              body: AndroidShareInbox(
                session: session,
                assets: AssetService(session.api),
                bridge: bridge,
                onSaved: () => savedCallbackCount++,
                child: const SizedBox.shrink(),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('收集分享内容'), findsOneWidget);
      expect(find.text('分享标题'), findsOneWidget);
      expect(find.text('来自系统分享的正文片段'), findsOneWidget);
      expect(find.text('photo.png'), findsOneWidget);

      await tester.tap(find.text('保存到收集箱'));
      await tester.pumpAndSettle();

      expect(bridge.completedIds, isEmpty);
      expect(savedCallbackCount, 0);
      expect(find.text('收集分享内容'), findsOneWidget);
      await tester.tap(find.text('保存到收集箱'));
      await tester.pumpAndSettle();

      expect(bridge.updates.length, greaterThanOrEqualTo(3));
      expect(bridge.updates.last.body, {
        'clientOperationId': 'share-uuid-1',
        'rawText': '来自系统分享的正文片段',
        'title': '分享标题',
        'assetIds': ['asset-1'],
      });
      expect(uploadCount, 1);
      expect(postedCaptures, hasLength(2));
      expect(postedCaptures.first, postedCaptures.last);
      expect(postedCaptures.last['clientOperationId'], 'share-uuid-1');
      expect(bridge.completedIds, ['share-uuid-1']);
      expect(savedCallbackCount, 1);
      expect(find.text('收集分享内容'), findsNothing);
    },
  );
}
