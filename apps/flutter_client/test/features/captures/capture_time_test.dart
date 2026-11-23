import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';

void main() {
  test('uses Web date buckets in local calendar days', () {
    final now = DateTime(2026, 11, 23, 12);
    expect(captureTimeGroup('2026-11-23T01:00:00', now), '今天');
    expect(captureTimeGroup('2026-11-22T12:00:00', now), '昨天');
    expect(captureTimeGroup('2026-11-19T12:00:00', now), '本周');
    expect(captureTimeGroup('2026-11-02T12:00:00', now), '本月');
    expect(captureTimeGroup('bad', now), '更早');
  });
}
