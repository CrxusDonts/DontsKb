import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';

const _id = 'a0000000-0000-4000-8000-000000000001';
const _receipt = {
  'id': _id,
  'revision': 1,
  'capture': {'id': _id, 'revision': 1},
};

void main() {
  test(
    'a malformed success receipt preserves the same capture operation',
    () async {
      final operations = <String>[];
      final responses = <Object?>[
        {},
        null,
        {'id': ' '},
        {'id': _id},
        {..._receipt, 'revision': 2},
        _receipt,
      ];
      var ids = 0;
      final repo = CaptureRepository(
        request: (_, _, {data, query}) async {
          operations.add((data as Map)['clientOperationId'] as String);
          return responses.removeAt(0);
        },
        operationId: () => 'op-${++ids}',
      );
      for (var i = 0; i < 5; i++) {
        await expectLater(repo.create(rawText: 'note'), throwsFormatException);
      }
      await repo.create(rawText: 'note');
      expect(operations, List.filled(6, 'op-1'));
    },
  );

  test(
    'unknown create outcome retries identical operation and input',
    () async {
      final calls = <Map<String, dynamic>>[];
      final repo = CaptureRepository(
        request: (method, path, {data, query}) async {
          calls.add(Map<String, dynamic>.from(data as Map));
          if (calls.length == 1) throw Exception('network');
          return _receipt;
        },
        operationId: () => 'operation',
      );
      await expectLater(repo.create(rawText: 'hello'), throwsException);
      await repo.create(rawText: 'hello');
      expect(calls[0], calls[1]);
      expect(calls[1]['clientOperationId'], 'operation');
    },
  );

  test('promotion retires the operation only after a valid receipt', () async {
    final operations = <String>[];
    var ids = 0;
    final repo = CaptureRepository(
      request: (method, path, {data, query}) async {
        operations.add((data as Map)['clientOperationId'] as String);
        if (operations.length == 1) throw Exception('network');
        if (operations.length == 2) return {'documentId': _id};
        if (operations.length == 3) return {'documentId': 'bad', 'title': '文章'};
        return {'documentId': _id, 'title': '文章'};
      },
      operationId: () => 'op-${++ids}',
    );
    await expectLater(repo.promote('capture'), throwsException);
    await expectLater(repo.promote('capture'), throwsFormatException);
    await expectLater(repo.promote('capture'), throwsFormatException);
    await repo.promote('capture');
    await repo.promote('capture');
    expect(operations, ['op-1', 'op-1', 'op-1', 'op-1', 'op-2']);
  });

  test('a late acknowledgement cannot retire a newer operation', () async {
    final operations = <String>[];
    final delayed = Completer<Object?>();
    const receipt = {'documentId': _id, 'title': '文章'};
    var ids = 0;
    final repo = CaptureRepository(
      request: (method, path, {data, query}) async {
        operations.add((data as Map)['clientOperationId'] as String);
        if (operations.length == 1) return delayed.future;
        if (operations.length == 3) throw Exception('network');
        return receipt;
      },
      operationId: () => 'op-${++ids}',
    );
    final first = repo.promote('capture');
    await repo.promote('capture');
    await expectLater(repo.promote('capture'), throwsException);
    delayed.complete(receipt);
    await first;
    await repo.promote('capture');
    expect(operations, ['op-1', 'op-1', 'op-2', 'op-2']);
  });

  test(
    'create includes uploaded assets and retains operation on retry',
    () async {
      final calls = <Map<String, dynamic>>[];
      final repo = CaptureRepository(
        request: (method, path, {data, query}) async {
          calls.add(Map<String, dynamic>.from(data as Map));
          if (calls.length == 1) throw Exception('network');
          return _receipt;
        },
        operationId: () => 'op',
      );
      await expectLater(
        repo.create(rawText: '', assetIds: ['asset']),
        throwsException,
      );
      await repo.create(rawText: '', assetIds: ['asset']);
      expect(calls.first, calls.last);
      expect(calls.last['assetIds'], ['asset']);
    },
  );
}
