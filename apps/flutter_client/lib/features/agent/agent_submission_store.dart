import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract interface class AgentSubmissionStore {
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  );
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  );
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  );
}

class KeychainAgentSubmissionStore implements AgentSubmissionStore {
  const KeychainAgentSubmissionStore();

  static const _storage = FlutterSecureStorage(
    mOptions: MacOsOptions(
      accountName: 'com.ddonts.dontskb.flutter.agent-submissions',
      usesDataProtectionKeychain: false,
    ),
  );

  String _prefix(String origin, String owner, String conversation) =>
      'agent-submission.v1:${sha256.convert(utf8.encode(jsonEncode([origin, owner, conversation])))}:';

  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) => _storage.write(
    key: '${_prefix(origin, owner, conversation)}${body['operationId']}',
    value: jsonEncode(body),
  );

  @override
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  ) async {
    final prefix = _prefix(origin, owner, conversation);
    final entries = (await _storage.readAll()).entries.where(
      (entry) => entry.key.startsWith(prefix),
    );
    final result = <Map<String, dynamic>>[];
    for (final entry in entries) {
      try {
        final value = jsonDecode(entry.value);
        if (value is! Map ||
            value['operationId'] is! String ||
            value['content'] is! String) {
          throw const FormatException('待发送消息无效');
        }
        result.add(Map<String, dynamic>.from(value));
      } catch (_) {
        throw const FormatException('待发送消息无法读取');
      }
    }
    result.sort(
      (a, b) => '${a['_localCreatedAt'] ?? ''}'.compareTo(
        '${b['_localCreatedAt'] ?? ''}',
      ),
    );
    return result;
  }

  @override
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) => _storage.delete(
    key: '${_prefix(origin, owner, conversation)}$operationId',
  );
}
