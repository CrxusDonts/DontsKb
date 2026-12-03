import 'dart:async';

import 'package:flutter_test/flutter_test.dart';

import '../../support/device_clock.dart';

Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  mockDeviceClock();
  await testMain();
}
