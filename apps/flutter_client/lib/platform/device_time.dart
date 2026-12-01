import 'package:flutter/services.dart';

Future<String?> readDeviceTimeZone() async {
  try {
    final zone = await const MethodChannel('dontskb/device_time')
        .invokeMethod<String>('timeZone');
    return zone == null || zone.isEmpty ? null : zone;
  } on MissingPluginException {
    return null;
  } on PlatformException {
    return null;
  }
}
