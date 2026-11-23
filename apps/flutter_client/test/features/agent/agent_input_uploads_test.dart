import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/features/agent/agent_input_uploads.dart';

class UploadApi extends ApiClient {
  UploadApi() : super(origin: Uri.parse('https://kb.invalid'));
  final operations = <String>[];
  Map<String, dynamic>? asset;
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/assets/uploads') {
      final body = Map<String, dynamic>.from(data as Map);
      operations.add(body['operationId'] as String);
      asset = {
        'id': 'asset-id',
        'fileName': body['fileName'],
        'size': body['size'],
        'sha256': body['sha256'],
      };
      return {
        'asset': asset,
        'status': 'pending',
        'url': 'https://storage.invalid/object',
        'method': 'PUT',
        'headers': <String, dynamic>{'content-type': body['contentType']},
      };
    }
    expect(path, '/api/v1/assets/uploads/asset-id/complete');
    return asset;
  }
}

void main() {
  test('failed upload retries same operation and preserves bytes', () async {
    final calls = <({String operationId, List<int> bytes})>[];
    final uploads = AgentInputUploads(
      upload:
          ({
            required filename,
            required mimeType,
            required bytes,
            required operationId,
          }) async {
            calls.add((operationId: operationId, bytes: List.of(bytes)));
            if (calls.length == 1) throw StateError('offline');
            return {
              'id': 'asset',
              'fileName': filename,
              'size': bytes.length,
              'sha256': 'hash',
            };
          },
    );
    final id = uploads.add(
      'note.txt',
      'text/plain',
      Uint8List.fromList([1, 2, 3]),
    );
    await uploads.start(id);
    expect(uploads.entries.single.status, AgentUploadStatus.failed);
    await uploads.start(id);
    expect(calls[1].operationId, calls[0].operationId);
    expect(calls[1].bytes, calls[0].bytes);
    expect(uploads.entries.single.assetId, 'asset');
    uploads.dispose();
  });
  test(
    'upload state uses asset prepare, isolated PUT and complete on retry',
    () async {
      final api = UploadApi();
      var puts = 0;
      final storage = Dio()
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) {
              puts++;
              expect(options.uri.host, 'storage.invalid');
              expect(
                options.headers.keys.map((e) => e.toLowerCase()),
                isNot(contains('authorization')),
              );
              handler.resolve(
                Response<void>(
                  requestOptions: options,
                  statusCode: puts == 1 ? 500 : 200,
                ),
              );
            },
          ),
        );
      final service = AssetService(api, storage: storage);
      final uploads = AgentInputUploads(
        upload:
            ({
              required filename,
              required mimeType,
              required bytes,
              required operationId,
            }) => service.upload(
              filename: filename,
              mimeType: mimeType,
              bytes: bytes,
              kind: 'attachment',
              operationId: operationId,
            ),
      );
      final id = uploads.add(
        'file.txt',
        'text/plain',
        Uint8List.fromList([1, 2, 3]),
      );
      await uploads.start(id);
      expect(uploads.entries.single.status, AgentUploadStatus.failed);
      await uploads.start(id);
      expect(uploads.assetIds, ['asset-id']);
      expect(api.operations, hasLength(2));
      expect(api.operations[1], api.operations[0]);
      uploads.dispose();
    },
  );
  test('removed upload ignores late completion', () async {
    final pending = Completer<Map<String, dynamic>>();
    final uploads = AgentInputUploads(
      upload: ({
        required filename,
        required mimeType,
        required bytes,
        required operationId,
      }) => pending.future,
    );
    final id = uploads.add('note.txt', 'text/plain', Uint8List.fromList([1]));
    final result = uploads.start(id);
    uploads.remove(id);
    pending.complete({'id': 'asset'});
    await result;
    expect(uploads.entries, isEmpty);
    uploads.dispose();
  });
  test('rejects empty and oversized files and limits count', () {
    final uploads = AgentInputUploads(
      upload: ({
        required filename,
        required mimeType,
        required bytes,
        required operationId,
      }) async => {},
    );
    expect(
      () => uploads.add('empty', 'text/plain', Uint8List(0)),
      throwsArgumentError,
    );
    expect(
      () => uploads.add('large', 'text/plain', Uint8List(6 * 1024 * 1024 + 1)),
      throwsArgumentError,
    );
    for (var i = 0; i < 5; i++) {
      uploads.add('$i', 'text/plain', Uint8List(1));
    }
    expect(
      () => uploads.add('6', 'text/plain', Uint8List(1)),
      throwsStateError,
    );
    uploads.dispose();
  });
}
