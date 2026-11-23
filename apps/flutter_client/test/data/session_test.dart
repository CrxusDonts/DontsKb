import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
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
}
