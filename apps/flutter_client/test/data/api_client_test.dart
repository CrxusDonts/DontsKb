import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('sends a bearer only to the configured API and unwraps data', () async {
    final dio = Dio();
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          expect(options.uri.host, 'kb.invalid');
          expect(options.headers['Authorization'], 'Bearer test-token');
          expect(options.followRedirects, isFalse);
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: 200,
              data: {
                'code': 'success',
                'data': {'value': 1},
              },
            ),
          );
        },
      ),
    );
    final api = ApiClient(
      origin: Uri.parse('https://kb.invalid'),
      bearer: () => 'test-token',
      dio: dio,
    );
    expect(await api.get('/api/v1/auth/me'), {'value': 1});
    await expectLater(
      api.get('https://other.invalid/api/v1/auth/me'),
      throwsArgumentError,
    );
  });

  test('retains HTTP status and stable error code', () async {
    final dio = Dio();
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) => handler.resolve(
          Response(
            requestOptions: options,
            statusCode: 409,
            data: {'code': 'revision_conflict', 'desc': '版本冲突', 'data': null},
          ),
        ),
      ),
    );
    final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);
    await expectLater(
      api.put('/api/v1/documents/1', data: {}),
      throwsA(
        isA<ApiException>()
            .having((e) => e.statusCode, 'status', 409)
            .having((e) => e.code, 'code', 'revision_conflict'),
      ),
    );
  });

  test('archive downloads authenticate an origin-bound binary POST', () async {
    final dio = Dio();
    var mimeType = 'application/zip';
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          expect(options.uri.host, 'kb.invalid');
          expect(options.method, 'POST');
          expect(options.headers['Authorization'], 'Bearer test-token');
          expect(options.headers['Accept'], 'application/zip');
          expect(options.followRedirects, isFalse);
          expect(options.responseType, ResponseType.bytes);
          expect(options.data, {
            'documentIds': ['test-document'],
          });
          handler.resolve(
            Response<List<int>>(
              requestOptions: options,
              statusCode: 200,
              headers: Headers.fromMap({
                'content-type': [mimeType],
              }),
              data: [80, 75, 3, 4],
            ),
          );
        },
      ),
    );
    final api = ApiClient(
      origin: Uri.parse('https://kb.invalid'),
      bearer: () => 'test-token',
      dio: dio,
    );
    Future<List<int>> download() => api.postBytes(
      '/api/v1/exchange/exports',
      expectedContentType: 'application/zip',
      data: {
        'documentIds': ['test-document'],
      },
    );

    expect(await download(), [80, 75, 3, 4]);
    mimeType = 'text/html';
    await expectLater(download(), throwsA(isA<ApiException>()));
  });

  test(
    'bounded binary reads stop when actual streamed bytes exceed the limit',
    () async {
      final dio = Dio();
      var returnedBytes = [1, 2];
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            expect(options.responseType, ResponseType.stream);
            expect(options.headers['Accept'], '*/*');
            handler.resolve(
              Response<ResponseBody>(
                requestOptions: options,
                statusCode: 200,
                data: ResponseBody.fromBytes(returnedBytes, 200),
              ),
            );
          },
        ),
      );
      final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);
      const path = '/api/v1/assets/test/content';
      expect(await api.getBytesBounded(path, 2), [1, 2]);
      returnedBytes = [1, 2, 3];
      await expectLater(
        api.getBytesBounded(path, 2),
        throwsA(isA<ApiException>()),
      );
    },
  );

  test(
    'uses an extended receive timeout for conversation compaction requests',
    () async {
      final dio = Dio();
      final timeouts = <String, Duration?>{};
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            timeouts[options.uri.path] = options.receiveTimeout;
            handler.resolve(
              Response(
                requestOptions: options,
                statusCode: 201,
                data: {'code': 'success', 'data': <String, dynamic>{}},
              ),
            );
          },
        ),
      );
      final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);
      await api.post(
        '/api/v1/agent/conversations/c1/compactions',
        data: {'operationId': 'op-1'},
      );
      await api.get('/api/v1/agent/conversations');
      expect(
        timeouts['/api/v1/agent/conversations/c1/compactions'],
        const Duration(seconds: 105),
      );
      expect(
        timeouts['/api/v1/agent/conversations'],
        const Duration(seconds: 20),
      );
    },
  );

  test('applies 40s receive timeout to active proposal decision endpoints, cleans obsolete paths, and supports explicit receiveTimeout', () async {
    final dio = Dio();
    final timeouts = <String, Duration?>{};
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          timeouts[options.uri.path] = options.receiveTimeout;
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: 200,
              data: {'code': 'success', 'data': <String, dynamic>{}},
            ),
          );
        },
      ),
    );
    final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);

    for (final action in const [
      'confirm',
      'reject',
      'respond',
      'authorize-mcp',
    ]) {
      final path = '/api/v1/agent/proposals/p1/$action';
      await api.post(path, data: {'operationId': 'op-$action'});
      expect(
        timeouts[path],
        const Duration(seconds: 40),
        reason: '$path should use 40s timeout',
      );
    }

    // Obsolete drifted paths must no longer match the 40s special-case.
    for (final obsoletePath in const [
      '/api/v1/agent/proposals/p1/decision',
      '/api/v1/agent/mcp/servers',
      '/api/v1/agent/tool-services/ts1',
    ]) {
      await api.post(obsoletePath, data: <String, dynamic>{});
      expect(
        timeouts[obsoletePath],
        const Duration(seconds: 20),
        reason: '$obsoletePath should fall back to default 20s timeout',
      );
    }

    // Per-request explicit receiveTimeout overrides path defaults.
    await api.request(
      'POST',
      '/api/v1/documents',
      data: <String, dynamic>{},
      receiveTimeout: const Duration(seconds: 77),
    );
    expect(timeouts['/api/v1/documents'], const Duration(seconds: 77));

    // Instance-level optional receiveTimeout overrides defaults when set.
    final customTimeoutApi = ApiClient(
      origin: Uri.parse('https://kb.invalid'),
      dio: dio,
      receiveTimeout: const Duration(seconds: 33),
    );
    await customTimeoutApi.get('/api/v1/documents/d1');
    expect(timeouts['/api/v1/documents/d1'], const Duration(seconds: 33));
  });

  test(
    'maps 504/524 non-JSON HTML and upstream_timeout envelopes cleanly',
    () async {
      for (final status in [504, 524]) {
        final dio = Dio();
        dio.interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) => handler.resolve(
              Response<Object?>(
                requestOptions: options,
                statusCode: status,
                headers: Headers.fromMap({
                  'content-type': ['text/html; charset=utf-8'],
                }),
                data: '<!DOCTYPE html><html><title>$status</title></html>',
              ),
            ),
          ),
        );
        final api = ApiClient(
          origin: Uri.parse('https://kb.invalid'),
          dio: dio,
        );
        await expectLater(
          api.put('/api/v1/agent/skills/s1', data: {}),
          throwsA(
            isA<ApiException>()
                .having((e) => e.statusCode, 'status', status)
                .having((e) => e.code, 'code', upstreamTimeoutCode)
                .having((e) => e.message, 'message', upstreamTimeoutMessage),
          ),
        );
      }

      final workerDio = Dio();
      workerDio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) => handler.resolve(
            Response<Object?>(
              requestOptions: options,
              statusCode: 504,
              data: <String, Object?>{
                'code': upstreamTimeoutCode,
                'desc': upstreamTimeoutMessage,
                'data': null,
              },
            ),
          ),
        ),
      );
      final workerApi = ApiClient(
        origin: Uri.parse('https://kb.invalid'),
        dio: workerDio,
      );
      await expectLater(
        workerApi.get('/api/v1/agent/skills/s1'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'status', 504)
              .having((e) => e.code, 'code', upstreamTimeoutCode)
              .having((e) => e.message, 'message', upstreamTimeoutMessage),
        ),
      );

      final malformed524Dio = Dio();
      malformed524Dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) => handler.reject(
            DioException(
              requestOptions: options,
              response: Response<Object?>(
                requestOptions: options,
                statusCode: 524,
                data: '<html>524: A timeout occurred</html>',
              ),
              type: DioExceptionType.unknown,
              error: const FormatException('Unexpected character <'),
            ),
          ),
        ),
      );
      final malformedApi = ApiClient(
        origin: Uri.parse('https://kb.invalid'),
        dio: malformed524Dio,
      );
      await expectLater(
        malformedApi.put('/api/v1/agent/skills/s1', data: {}),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'status', 524)
              .having((e) => e.code, 'code', upstreamTimeoutCode)
              .having((e) => e.message, 'message', upstreamTimeoutMessage),
        ),
      );

      final emptyDescDio = Dio();
      emptyDescDio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) => handler.resolve(
            Response<Object?>(
              requestOptions: options,
              statusCode: 504,
              data: <String, Object?>{
                'code': upstreamTimeoutCode,
                'desc': '   ',
                'data': null,
              },
            ),
          ),
        ),
      );
      final emptyDescApi = ApiClient(
        origin: Uri.parse('https://kb.invalid'),
        dio: emptyDescDio,
      );
      await expectLater(
        emptyDescApi.get('/api/v1/agent/skills/s1'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'status', 504)
              .having((e) => e.code, 'code', upstreamTimeoutCode)
              .having((e) => e.message, 'message', upstreamTimeoutMessage),
        ),
      );
    },
  );
}
