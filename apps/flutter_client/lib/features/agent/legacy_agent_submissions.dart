import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Imports requests that older clients wrote to secure storage.
abstract final class LegacyAgentSubmissions {
  static const prefix = 'agent-submission.v1:';
  static const _service = 'com.ddonts.dontskb.flutter.agent-submissions';
  static const _storage = FlutterSecureStorage(
    mOptions: MacOsOptions(
      accountName: _service,
      usesDataProtectionKeychain: false,
    ),
  );
  static const _channel = MethodChannel('dontskb/legacy-agent-submissions');

  static Future<List<String>> keys() async {
    if (Platform.isMacOS) {
      final keys = await _channel.invokeListMethod<String>('listKeys');
      if (keys == null) throw const FormatException('无法读取旧版消息索引');
      return keys;
    }
    return (await _storage.readAll()).keys
        .where((key) => key.startsWith(prefix))
        .toList();
  }

  static Future<String?> read(String key) => _storage.read(key: key);
  static Future<void> remove(String key) => _storage.delete(key: key);
}
