import 'dart:typed_data';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/settings/workspace_exchange.dart';

class FakeExchangeApi extends ApiClient {
  FakeExchangeApi() : super(origin: Uri.parse('https://example.com'));
  final calls = <String>[];
  bool uncertain = true;
  bool failed = false;
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    if (path.endsWith('/preview')) {
      return {
        'digest': 'a' * 64,
        'documents': [],
        'assetCount': 0,
        'warnings': [],
      };
    }
    if (uncertain) throw const ApiException(message: 'network');
    return {
      'state': failed ? 'failed' : 'completed',
      'documents': [],
      'warnings': [],
      'uploadedAssetIds': [],
    };
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    if (uncertain) throw const ApiException(message: 'network');
    return {
      'state': 'completed',
      'documents': [],
      'warnings': [],
      'uploadedAssetIds': [],
    };
  }
}

void main() {
  test(
    'a rejected replacement selection invalidates the previous review',
    () async {
      final api = FakeExchangeApi();
      final exchange = WorkspaceExchange(api);
      await exchange.preview([ExchangeFile('old.md', Uint8List(1))]);
      await expectLater(
        exchange.preview([ExchangeFile('../changed.md', Uint8List(1))]),
        throwsFormatException,
      );
      expect(exchange.previewResult, isNull);
      await expectLater(exchange.confirm(), throwsStateError);
      expect(api.calls, ['/api/v1/exchange/imports/preview']);
    },
  );

  test(
    'unknown import retains operation and checks status without resubmitting',
    () async {
      final api = FakeExchangeApi();
      final exchange = WorkspaceExchange(api, operationId: () => 'operation');
      await exchange.preview([
        ExchangeFile('note.md', Uint8List.fromList([1])),
      ]);
      await expectLater(
        exchange.confirm(),
        throwsA(isA<ImportOutcomeUnknown>()),
      );
      expect(exchange.pendingOperation, 'operation');
      api.uncertain = false;
      final result = await exchange.recover();
      expect(result['state'], 'completed');
      expect(exchange.pendingOperation, isNull);
      expect(api.calls.where((x) => x.endsWith('/confirm')).length, 1);
    },
  );
  test(
    'confirmed failed operation clears pending state and reports failure',
    () async {
      final api = FakeExchangeApi()
        ..uncertain = false
        ..failed = true;
      final exchange = WorkspaceExchange(api, operationId: () => 'operation');
      await exchange.preview([
        ExchangeFile('note.md', Uint8List.fromList([1])),
      ]);
      await expectLater(exchange.confirm(), throwsA(isA<StateError>()));
      expect(exchange.pendingOperation, isNull);
    },
  );
  test('export never overwrites an existing file', () async {
    final dir = await Directory.systemTemp.createTemp('dontskb-export-test-');
    addTearDown(() => dir.delete(recursive: true));
    final file = File('${dir.path}/export.zip');
    await file.writeAsBytes([1, 2]);
    await expectLater(
      writeNewArchive(file, Uint8List.fromList([9])),
      throwsA(isA<FileSystemException>()),
    );
    expect(await file.readAsBytes(), [1, 2]);
    final fresh = File('${dir.path}/new.zip');
    await writeNewArchive(fresh, Uint8List.fromList([3, 4]));
    expect(await fresh.readAsBytes(), [3, 4]);
  });
  test(
    'a saved operation id can be checked without creating another import',
    () async {
      final api = FakeExchangeApi()..uncertain = false;
      final exchange = WorkspaceExchange(api);
      final result = await exchange.recoverOperation(
        '11111111-1111-4111-8111-111111111111',
      );
      expect(result['state'], 'completed');
      expect(api.calls, [
        '/api/v1/exchange/imports/11111111-1111-4111-8111-111111111111',
      ]);
    },
  );
}
