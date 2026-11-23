import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';

void main() {
  test(
    'unknown create outcome retries identical operation and input',
    () async {
      final calls = <Map<String, dynamic>>[];
      final repo = CaptureRepository(
        request: (method, path, {data, query}) async {
          calls.add(Map<String, dynamic>.from(data as Map));
          if (calls.length == 1) throw Exception('network');
          return {'id': 'capture'};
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
          return {'id': 'capture'};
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
