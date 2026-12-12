import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:path_provider/path_provider.dart';

import 'document_content_schema.dart';
import 'document_snapshot.dart';

/// Current envelope version for local document draft files.
const int kDocumentDraftEnvelopeVersion = 1;

typedef DocumentDraftKey = ({
  String origin,
  String accountId,
  String documentId,
});

/// Thrown when a local draft was written by a newer client/content schema version.
/// Callers and storage operations must leave future-version drafts intact on disk.
class UnsupportedDocumentDraftVersionException implements Exception {
  const UnsupportedDocumentDraftVersionException({
    required this.documentId,
    this.envelopeVersion,
    this.contentSchemaVersion,
  });

  final String documentId;
  final int? envelopeVersion;
  final int? contentSchemaVersion;

  @override
  String toString() {
    if (envelopeVersion != null) {
      return '本地草稿格式版本（$envelopeVersion）高于当前客户端支持版本（$kDocumentDraftEnvelopeVersion），已原样保留。';
    }
    return '本地草稿正文版本（$contentSchemaVersion）高于当前客户端支持版本（$kDocumentSchemaVersion），已原样保留。';
  }
}

void _assertNotFutureDraftVersion(String documentId, Object? raw) {
  if (raw is! Map) return;
  final envelopeVersion = raw['version'];
  if (envelopeVersion is int &&
      envelopeVersion > kDocumentDraftEnvelopeVersion) {
    throw UnsupportedDocumentDraftVersionException(
      documentId: documentId,
      envelopeVersion: envelopeVersion,
    );
  }
  final content = raw['content'];
  if (content is Map) {
    final schemaVersion = content['schemaVersion'];
    if (schemaVersion is int && schemaVersion > kDocumentSchemaVersion) {
      throw UnsupportedDocumentDraftVersionException(
        documentId: documentId,
        contentSchemaVersion: schemaVersion,
      );
    }
  }
}

/// Unconfirmed local edit persisted before submission to the server.
class DocumentDraft {
  DocumentDraft({
    required int baseRevision,
    required String title,
    required Map<String, dynamic> content,
    required DateTime updatedAt,
    required int draftRevision,
  }) : this.fromSnapshot(
         baseRevision: baseRevision,
         snapshot: DocumentSnapshot(title: title, content: content),
         updatedAt: updatedAt,
         draftRevision: draftRevision,
       );

  DocumentDraft.fromSnapshot({
    required this.baseRevision,
    required this.snapshot,
    required DateTime updatedAt,
    required this.draftRevision,
  }) : updatedAt = updatedAt.toUtc() {
    if (draftRevision < 1) {
      throw ArgumentError.value(draftRevision, 'draftRevision', '必须大于等于 1');
    }
    if (!isSupportedDocumentContent(content)) {
      throw const FormatException('不支持的草稿正文版本');
    }
  }

  factory DocumentDraft.fromJson(Object? raw, {String documentId = ''}) {
    _assertNotFutureDraftVersion(documentId, raw);
    if (raw is! Map) {
      throw const FormatException('本地文档草稿格式无效');
    }
    final envelopeVersion = raw['version'];
    if (envelopeVersion != null &&
        envelopeVersion != kDocumentDraftEnvelopeVersion) {
      throw const FormatException('本地文档草稿信封版本无效');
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
  final DocumentSnapshot snapshot;
  String get title => snapshot.title;
  Map<String, dynamic> get content => snapshot.content;
  final DateTime updatedAt;
  final int draftRevision;

  Map<String, dynamic> toJson() => {
    'version': kDocumentDraftEnvelopeVersion,
    'baseRevision': baseRevision,
    'title': title,
    'content': content,
    'updatedAt': updatedAt.toUtc().toIso8601String(),
    'draftRevision': draftRevision,
  };
}

abstract interface class DocumentDraftStore {
  Future<DocumentDraft?> read(DocumentDraftKey key);

  /// Returns false when a newer draft has already superseded this write.
  Future<bool> write(DocumentDraftKey key, DocumentDraft draft);

  /// Deletes the stored draft only if its [DocumentDraft.draftRevision] matches.
  /// Returns `true` when the matching draft was removed. Never deletes a future-version draft.
  Future<bool> deleteIfMatching(
    DocumentDraftKey key, {
    required int draftRevision,
  });

  /// Deletes a current-version draft. Never deletes a future-version draft.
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

  Future<DocumentDraft?> _readFile(File file, String documentId) async {
    if (!await file.exists()) return null;
    final Object? decoded;
    try {
      decoded = jsonDecode(await file.readAsString());
    } on FormatException {
      return null;
    }
    _assertNotFutureDraftVersion(documentId, decoded);
    try {
      return DocumentDraft.fromJson(decoded, documentId: documentId);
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
      _access((root) => _readFile(_fileFor(root, key), key.documentId));

  @override
  Future<bool> write(DocumentDraftKey key, DocumentDraft draft) => _access((
    root,
  ) async {
    final file = _fileFor(root, key);
    // Throws UnsupportedDocumentDraftVersionException without touching the file
    // if a newer-version draft already exists on disk.
    final existing = await _readFile(file, key.documentId);
    if (existing != null && existing.draftRevision > draft.draftRevision) {
      return false;
    }
    await _replace(file, draft.toJson());
    return true;
  });

  @override
  Future<bool> deleteIfMatching(
    DocumentDraftKey key, {
    required int draftRevision,
  }) => _access((root) async {
    final file = _fileFor(root, key);
    final DocumentDraft? existing;
    try {
      existing = await _readFile(file, key.documentId);
    } on UnsupportedDocumentDraftVersionException {
      // Never delete a future-version draft.
      return false;
    }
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
    if (!await file.exists()) return;
    // Refuse to delete a future-version draft; leave its bytes untouched.
    await _readFile(file, key.documentId);
    await file.delete();
  });
}

/// In-memory [DocumentDraftStore] double for deterministic unit and widget tests.
class InMemoryDocumentDraftStore implements DocumentDraftStore {
  InMemoryDocumentDraftStore({this.onWrite});

  final FutureOr<void> Function(DocumentDraftKey key, DocumentDraft draft)?
  onWrite;
  final Map<DocumentDraftKey, Map<String, dynamic>> _rawDrafts = {};

  Map<DocumentDraftKey, Map<String, dynamic>> get rawEntries =>
      Map.unmodifiable(_rawDrafts);

  @visibleForTesting
  void seedRawDraft(DocumentDraftKey key, Map<String, dynamic> raw) {
    _rawDrafts[key] = Map<String, dynamic>.from(raw);
  }

  DocumentDraft? _parseExisting(DocumentDraftKey key) {
    final raw = _rawDrafts[key];
    if (raw == null) return null;
    _assertNotFutureDraftVersion(key.documentId, raw);
    try {
      return DocumentDraft.fromJson(raw, documentId: key.documentId);
    } on FormatException {
      return null;
    } on TypeError {
      return null;
    }
  }

  @override
  Future<DocumentDraft?> read(DocumentDraftKey key) async =>
      _parseExisting(key);

  @override
  Future<bool> write(DocumentDraftKey key, DocumentDraft draft) async {
    final existing = _parseExisting(key);
    if (existing != null && existing.draftRevision > draft.draftRevision) {
      return false;
    }
    if (onWrite != null) {
      await onWrite!(key, draft);
    }
    final latest = _parseExisting(key);
    if (latest != null && latest.draftRevision > draft.draftRevision) {
      return false;
    }
    _rawDrafts[key] = draft.toJson();
    return true;
  }

  @override
  Future<bool> deleteIfMatching(
    DocumentDraftKey key, {
    required int draftRevision,
  }) async {
    final DocumentDraft? existing;
    try {
      existing = _parseExisting(key);
    } on UnsupportedDocumentDraftVersionException {
      return false;
    }
    if (existing == null || existing.draftRevision != draftRevision) {
      return false;
    }
    _rawDrafts.remove(key);
    return true;
  }

  @override
  Future<void> delete(DocumentDraftKey key) async {
    if (!_rawDrafts.containsKey(key)) return;
    _parseExisting(key);
    _rawDrafts.remove(key);
  }
}
