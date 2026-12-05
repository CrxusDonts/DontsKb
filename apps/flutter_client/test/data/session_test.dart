import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_workspace_cache.dart';
import 'package:flutter_test/flutter_test.dart';

class _MemoryStore implements SessionStore {
  String? token = 'old-token';
  @override
  Future<String?> read(String origin) async => token;
  @override
  Future<void> write(String origin, String token) async => this.token = token;
  @override
  Future<void> delete(String origin) async => token = null;
}

void main() {
  test('expired credentials keep the current workspace and require the same account', () async {
    final dio = Dio();
    final store = _MemoryStore();
    var nextOwner = 'different-user';
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final path = options.uri.path;
          final value = switch (path) {
            '/api/v1/auth/me' => {'id': 'owner-1', 'username': 'writer'},
            '/api/v1/auth/login' => {
              'token': 'new-token',
              'tokenType': 'Bearer',
              'user': {'id': nextOwner, 'username': 'writer'},
            },
            _ => null,
          };
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: value == null ? 401 : 200,
              data: {
                'code': value == null ? 'unauthenticated' : 'success',
                'data': value,
              },
            ),
          );
        },
      ),
    );
    final session = SessionController(
      origin: Uri.parse('https://fixture.invalid'),
      store: store,
      dio: dio,
    );
    await session.restore();
    expect(session.account?.id, 'owner-1');
    await expectLater(
      session.api.get('/api/v1/document-tree'),
      throwsA(isA<ApiException>()),
    );
    expect(session.account?.id, 'owner-1');
    expect(session.reauthenticationRequired, isTrue);
    await session.signIn('writer', 'fixture-password');
    expect(session.reauthenticationRequired, isTrue);
    expect(store.token, isNull);
    nextOwner = 'owner-1';
    await session.signIn('writer', 'fixture-password');
    expect(session.reauthenticationRequired, isFalse);
    expect(store.token, 'new-token');
  });

  test('signOut, invalidation, and account switch clear private asset cache and reject stale writes', () async {
    final dio = Dio();
    final store = _MemoryStore();
    var currentUser = 'owner-1';
    var forceUnauthorized = false;
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final path = options.uri.path;
          if (forceUnauthorized && path == '/api/v1/document-tree') {
            handler.resolve(
              Response(
                requestOptions: options,
                statusCode: 401,
                data: {'code': 'unauthenticated', 'data': null},
              ),
            );
            return;
          }
          final value = switch (path) {
            '/api/v1/auth/me' => {'id': currentUser, 'username': currentUser},
            '/api/v1/auth/login' => {
              'token': 'token-$currentUser',
              'tokenType': 'Bearer',
              'user': {'id': currentUser, 'username': currentUser},
            },
            '/api/v1/auth/logout' => {'ok': true},
            '/api/v1/application' => {'webOrigin': 'https://web.example.test'},
            _ => {'ok': true},
          };
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: 200,
              data: {'code': 'success', 'data': value},
            ),
          );
        },
      ),
    );

    final session = SessionController(
      origin: Uri.parse('https://fixture.invalid'),
      store: store,
      dio: dio,
    );
    await session.restore();
    final cache = AgentAssetMemoryCache.forApi(session.api);
    final secretBytes = Uint8List.fromList([1, 2, 3, 4]);
    final preSignOutEpoch = cache.epoch;
    cache.put('private-asset', secretBytes);
    await AgentAssetMemoryCache.readWebOrigin(session.api);
    expect(cache.get('private-asset'), same(secretBytes));
    expect(AgentAssetMemoryCache.peekWebOrigin(session.api), isNotNull);

    // 1. Explicit signOut clears cached bytes + web origin and bumps epoch.
    await session.signOut();
    expect(cache.get('private-asset'), isNull);
    expect(AgentAssetMemoryCache.peekWebOrigin(session.api), isNull);
    expect(cache.epoch, greaterThan(preSignOutEpoch));
    // Stale in-flight read using pre-sign-out epoch cannot repopulate cache.
    cache.put('private-asset', secretBytes, expectedEpoch: preSignOutEpoch);
    expect(cache.get('private-asset'), isNull);

    // 2. Sign in as second account also clears any pre-existing cache entries.
    cache.put('stray-asset', secretBytes);
    currentUser = 'owner-2';
    await session.signIn('owner-2', 'fixture-password');
    expect(session.account?.id, 'owner-2');
    expect(cache.get('stray-asset'), isNull);

    // 3. 401 session invalidation immediately clears cached bytes.
    cache.put('owner-2-asset', secretBytes);
    expect(cache.get('owner-2-asset'), same(secretBytes));
    forceUnauthorized = true;
    await expectLater(
      session.api.get('/api/v1/document-tree'),
      throwsA(isA<ApiException>()),
    );
    expect(session.reauthenticationRequired, isTrue);
    expect(cache.get('owner-2-asset'), isNull);
  });
}
