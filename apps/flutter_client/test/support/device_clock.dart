import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Widget tests using workspace activity have no platform device clock.
void mockDeviceClock() {
  setUp(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('dontskb/device_time'),
          (_) async => null,
        );
  });
}
