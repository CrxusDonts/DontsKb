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

  test('promotion retry retains operation id for the same capture', () async {
    final calls = <Map<String, dynamic>>[];
    final repo = CaptureRepository(
      request: (method, path, {data, query}) async {
        calls.add(Map<String, dynamic>.from(data as Map));
        if (calls.length == 1) throw Exception('network');
        return {'documentId': 'doc'};
      },
      operationId: () => 'operation',
    );
    await expectLater(repo.promote('capture'), throwsException);
    await repo.promote('capture');
    expect(calls[0], calls[1]);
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
