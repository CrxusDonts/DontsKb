import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:path_provider/path_provider.dart';

import 'legacy_agent_submissions.dart';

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

typedef AgentForkStorageKey = ({String origin, String owner, String anchor});

class LocalAgentSubmissionStore implements AgentSubmissionStore {
  const LocalAgentSubmissionStore({
    this.supportDirectory = getApplicationSupportDirectory,
  });

  final Future<Directory> Function() supportDirectory;
  static Future<void> _lastAccess = Future.value();

  // Dart file locks coordinate processes. Serialize callers in this isolate too.
  Future<T> _access<T>(Future<T> Function(Directory) action) async {
    final previous = _lastAccess;
    final done = Completer<void>();
    _lastAccess = done.future;
    try {
      await previous;
      final base = await supportDirectory();
      final root = await Directory('${base.path}/agent-outbox-v1')
          .create(recursive: true);
      final lock = await File('${root.path}/outbox.lock')
          .open(mode: FileMode.append);
      try {
        await lock.lock(FileLock.blockingExclusive);
        return await action(root);
      } finally {
        await lock.close();
      }
    } finally {
      done.complete();
    }
  }

  String _scope(String origin, String owner, String conversation) => sha256
      .convert(utf8.encode(jsonEncode([origin, owner, conversation])))
      .toString();

  // Fork receipts share the outbox lock, but only message files are replayed.
  File _forkFile(Directory root, AgentForkStorageKey key) => File(
    '${root.path}/fork-${_scope(key.origin, key.owner, key.anchor)}.json',
  );

  Future<String> prepareFork(
    AgentForkStorageKey key,
    String Function() createId,
  ) => _access((root) async {
    final file = _forkFile(root, key);
    if (await file.exists()) {
      return jsonDecode(await file.readAsString()) as String;
    }
    final id = createId();
    await _replace(file, id);
    return id;
  });

  Future<void> confirmFork(AgentForkStorageKey key, String operation) =>
      _access((root) async {
        final file = _forkFile(root, key);
        if (await file.exists() &&
            jsonDecode(await file.readAsString()) == operation) {
          await file.delete();
        }
      });

  Future<void> _replace(File file, Object data) async {
    final temp = File('${file.path}.tmp');
    await temp.writeAsString(jsonEncode(data), flush: true);
    await temp.rename(file.path);
  }

  Map<String, dynamic> _record(String id, Object? value) {
    if (id.isEmpty ||
        value is! Map<String, dynamic> ||
        value['operationId'] != id ||
        value['content'] is! String) {
      throw const FormatException('待发送消息无效');
    }
    return value;
  }

  Future<Map<String, Map<String, dynamic>>> _read(File file) async {
    if (!await file.exists()) return {};
    final raw = jsonDecode(await file.readAsString()) as Map<String, dynamic>;
    return raw.map((id, value) => MapEntry(id, _record(id, value)));
  }

  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) => _access((root) async {
    final file = File(
      '${root.path}/${_scope(origin, owner, conversation)}.json',
    );
    final records = await _read(file);
    final id = body['operationId'] as String;
    records[id] = _record(id, body);
    await _replace(file, records);
  });

  @override
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  ) => _access((root) async {
    final scope = _scope(origin, owner, conversation);
    final file = File('${root.path}/$scope.json');
    final records = await _read(file);
    await _importLegacy(
      File('${root.path}/legacy-keys.json'),
      scope,
      file,
      records,
    );
    return records.values.toList()..sort(
      (a, b) => '${a['_localCreatedAt'] ?? ''}'.compareTo(
        '${b['_localCreatedAt'] ?? ''}',
      ),
    );
  });

  Future<void> _importLegacy(
    File index,
    String scope,
    File file,
    Map<String, Map<String, dynamic>> records,
  ) async {
    // Discover old key names once per installation. Only read the active scope's payloads.
    final List<String> keys;
    if (await index.exists()) {
      keys = List<String>.from(jsonDecode(await index.readAsString()) as List);
    } else {
      keys = await LegacyAgentSubmissions.keys();
      await _replace(index, keys);
    }
    final prefix = '${LegacyAgentSubmissions.prefix}$scope:';
    final matched = keys.where((key) => key.startsWith(prefix)).toSet();
    if (matched.isEmpty) return;

    final copied = <String>[];
    for (final key in matched) {
      final raw = await LegacyAgentSubmissions.read(key);
      if (raw == null) continue;
      final id = key.substring(prefix.length);
      final record = _record(id, jsonDecode(raw));
      final existing = records[id];
      if (existing != null && jsonEncode(existing) != jsonEncode(record)) {
        throw const FormatException('同一待发送操作的本地记录不一致');
      }
      records[id] = record;
      copied.add(key);
    }
    if (copied.isNotEmpty) {
      await _replace(file, records);
      for (final key in copied) {
        await LegacyAgentSubmissions.remove(key);
      }
    }
    await _replace(index, keys.where((key) => !matched.contains(key)).toList());
  }

  @override
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) => _access((root) async {
    final file = File(
      '${root.path}/${_scope(origin, owner, conversation)}.json',
    );
    final records = await _read(file);
    if (records.remove(operationId) == null) return;
    if (records.isEmpty) {
      await file.delete();
    } else {
      await _replace(file, records);
    }
  });
}
