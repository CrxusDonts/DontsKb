import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:path_provider/path_provider.dart';

import '../features/documents/document_content.dart';

typedef DocumentDraftKey = ({
  String origin,
  String accountId,
  String documentId,
});

Map<String, dynamic> _freezeDraftMap(Map<dynamic, dynamic> value) =>
    Map<String, dynamic>.unmodifiable({
      for (final entry in value.entries)
        entry.key as String: _freezeDraftValue(entry.value),
    });

Object? _freezeDraftValue(Object? value) => switch (value) {
  Map() => _freezeDraftMap(value),
  List() => List<dynamic>.unmodifiable(value.map(_freezeDraftValue)),
  _ => value,
};

/// Unconfirmed local edit persisted before submission to the server.
class DocumentDraft {
  DocumentDraft({
    required this.baseRevision,
    required this.title,
    required Map<String, dynamic> content,
    required DateTime updatedAt,
    required this.draftRevision,
  }) : content = _freezeDraftMap(content),
       updatedAt = updatedAt.toUtc() {
    if (draftRevision < 1) {
      throw ArgumentError.value(draftRevision, 'draftRevision', '必须大于等于 1');
    }
    if (!isSupportedDocumentContent(this.content)) {
      throw const FormatException('不支持的草稿正文版本');
    }
  }

  factory DocumentDraft.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('本地文档草稿格式无效');
    }
    final baseRevision = raw['baseRevision'];
    final title = raw['title'];
    final content = raw['content'];
    final updatedAtRaw = raw['updatedAt'];
    final draftRevision = raw['draftRevision'];
    if (baseRevision is! int ||
        title is! String ||
        content is! Map ||
        updatedAtRaw is! String ||
        draftRevision is! int ||
        draftRevision < 1) {
      throw const FormatException('本地文档草稿字段无效');
    }
    final updatedAt = DateTime.tryParse(updatedAtRaw);
    if (updatedAt == null) {
      throw const FormatException('本地文档草稿时间无效');
    }
    final typedContent = Map<String, dynamic>.from(content);
    if (!isSupportedDocumentContent(typedContent)) {
      throw const FormatException('不支持的草稿正文版本');
    }
    return DocumentDraft(
      baseRevision: baseRevision,
      title: title,
      content: typedContent,
      updatedAt: updatedAt,
      draftRevision: draftRevision,
    );
  }

  final int baseRevision;
  final String title;
  final Map<String, dynamic> content;
  final DateTime updatedAt;
  final int draftRevision;

  Map<String, dynamic> toJson() => {
    'version': 1,
    'baseRevision': baseRevision,
    'title': title,
    'content': content,
    'updatedAt': updatedAt.toUtc().toIso8601String(),
    'draftRevision': draftRevision,
  };
}

abstract interface class DocumentDraftStore {
  Future<DocumentDraft?> read(DocumentDraftKey key);
  Future<void> write(DocumentDraftKey key, DocumentDraft draft);

  /// Deletes the stored draft only if its [DocumentDraft.draftRevision] matches.
  /// Returns `true` when the matching draft was removed.
  Future<bool> deleteIfMatching(
    DocumentDraftKey key, {
    required int draftRevision,
  });

  Future<void> delete(DocumentDraftKey key);
}

/// File-backed local document draft store isolated by `(origin, accountId, documentId)`.
class LocalDocumentDraftStore implements DocumentDraftStore {
  const LocalDocumentDraftStore({
    this.supportDirectory = getApplicationSupportDirectory,
  });

  final Future<Directory> Function() supportDirectory;
  static Future<void> _lastAccess = Future.value();

  // Dart file locks coordinate processes; serialize callers within this isolate too.
  Future<T> _access<T>(Future<T> Function(Directory) action) async {
    final previous = _lastAccess;
    final done = Completer<void>();
    _lastAccess = done.future;
    try {
      await previous;
      final base = await supportDirectory();
      final root = await Directory('${base.path}/document-drafts-v1')
          .create(recursive: true);
      final lock = await File('${root.path}/drafts.lock')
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

  String _scope(DocumentDraftKey key) => sha256
      .convert(
        utf8.encode(jsonEncode([key.origin, key.accountId, key.documentId])),
      )
      .toString();

  File _fileFor(Directory root, DocumentDraftKey key) =>
      File('${root.path}/${_scope(key)}.json');

  Future<DocumentDraft?> _readFile(File file) async {
    if (!await file.exists()) return null;
    try {
      return DocumentDraft.fromJson(jsonDecode(await file.readAsString()));
    } on FormatException {
      return null;
    } on TypeError {
      return null;
    }
  }

  Future<void> _replace(File file, Map<String, dynamic> data) async {
    final temp = File('${file.path}.tmp');
    await temp.writeAsString(jsonEncode(data), flush: true);
    await temp.rename(file.path);
  }

  @override
  Future<DocumentDraft?> read(DocumentDraftKey key) =>
      _access((root) => _readFile(_fileFor(root, key)));

  @override
  Future<void> write(DocumentDraftKey key, DocumentDraft draft) =>
      _access((root) async {
        final file = _fileFor(root, key);
        final existing = await _readFile(file);
        if (existing != null && existing.draftRevision > draft.draftRevision) {
          return;
        }
        await _replace(file, draft.toJson());
      });

  @override
  Future<bool> deleteIfMatching(
    DocumentDraftKey key, {
    required int draftRevision,
  }) => _access((root) async {
    final file = _fileFor(root, key);
    final existing = await _readFile(file);
    if (existing == null || existing.draftRevision != draftRevision) {
      return false;
    }
    if (await file.exists()) {
      await file.delete();
    }
    return true;
  });

  @override
  Future<void> delete(DocumentDraftKey key) => _access((root) async {
    final file = _fileFor(root, key);
    if (await file.exists()) {
      await file.delete();
    }
  });
}

/// In-memory [DocumentDraftStore] double for deterministic unit and widget tests.
class InMemoryDocumentDraftStore implements DocumentDraftStore {
  InMemoryDocumentDraftStore({this.onWrite});

  final FutureOr<void> Function(DocumentDraftKey key, DocumentDraft draft)?
  onWrite;
  final Map<DocumentDraftKey, DocumentDraft> _drafts = {};

  Map<DocumentDraftKey, DocumentDraft> get entries => Map.unmodifiable(_drafts);

  @override
  Future<DocumentDraft?> read(DocumentDraftKey key) async => _drafts[key];

  @override
  Future<void> write(DocumentDraftKey key, DocumentDraft draft) async {
    final existing = _drafts[key];
    if (existing != null && existing.draftRevision > draft.draftRevision) {
      return;
    }
    if (onWrite != null) {
      await onWrite!(key, draft);
    }
    final latest = _drafts[key];
    if (latest != null && latest.draftRevision > draft.draftRevision) {
      return;
    }
    _drafts[key] = draft;
  }

  @override
  Future<bool> deleteIfMatching(
    DocumentDraftKey key, {
    required int draftRevision,
  }) async {
    final existing = _drafts[key];
    if (existing == null || existing.draftRevision != draftRevision) {
      return false;
    }
    _drafts.remove(key);
    return true;
  }

  @override
  Future<void> delete(DocumentDraftKey key) async {
    _drafts.remove(key);
  }
}
