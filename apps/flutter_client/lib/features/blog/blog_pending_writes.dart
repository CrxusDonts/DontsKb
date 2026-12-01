import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';
import 'package:mime/mime.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../platform/editor_asset_transfers.dart';
import 'blog_api.dart';
import 'blog_metadata.dart';

class BlogDraftWrite {
  const BlogDraftWrite({
    required this.isSite,
    required this.baseRevision,
    required this.value,
  });

  final bool isSite;
  final int baseRevision;
  final Map<String, dynamic> value;

  Future<Map<String, dynamic>> submit(BlogApi api, {String? sourceId}) => isSite
      ? api.saveSite(baseRevision, value)
      : api.savePost(sourceId!, baseRevision, value);

  Future<(DraftReconciliation, Map<String, dynamic>?)> reconcile(
    BlogApi api, {
    String? sourceId,
  }) async {
    final remote = isSite
        ? await api.site()
        : (await api.source(sourceId!))['post'] as Map<String, dynamic>?;
    final resolution = reconcileBlogDraft(
      baseRevision: baseRevision,
      remoteRevision: remote?['revision'] as int? ?? 0,
      submitted: value,
      remoteValue: isSite ? (remote?['draft']) : (remote?['metadata']),
    );
    return (resolution, remote);
  }
}

bool isDefinitiveBlogWriteFailure(Object e) =>
    e is ApiException &&
    e.statusCode != null &&
    e.statusCode! >= 400 &&
    e.statusCode! < 500 &&
    e.statusCode != 408 &&
    e.statusCode != 429;

class BlogImageUpload {
  BlogImageUpload._({
    required this.isSite,
    required this.bytes,
    required this.name,
    required this.mime,
  });

  final bool isSite;
  final Uint8List bytes;
  final String name;
  final String mime;
  final String _operationId = const Uuid().v4();

  factory BlogImageUpload.cover(Uint8List bytes, String name) {
    final input = editorFileInput(bytes, name, EditorFileKind.image);
    return BlogImageUpload._(
      isSite: false,
      bytes: input.bytes,
      name: input.filename,
      mime: input.mimeType,
    );
  }

  static Future<BlogImageUpload?> pick({
    required bool isSite,
    required bool Function() isCurrent,
  }) async {
    final file = await openFile(
      acceptedTypeGroups: [
        const XTypeGroup(
          label: '图片',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'],
        ),
      ],
    );
    if (file == null || !isCurrent()) return null;
    final bytes = await file.readAsBytes();
    final mime = lookupMimeType(file.name, headerBytes: bytes);
    if (!const {
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/avif',
    }.contains(mime)) {
      throw const ApiException(message: '请选择支持的图片格式。');
    }
    if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
      throw const ApiException(message: '请选择不超过 6 MiB 的非空图片。');
    }
    return BlogImageUpload._(
      isSite: isSite,
      bytes: bytes,
      name: file.name,
      mime: mime!,
    );
  }

  Future<String> submit(AssetService assets) async {
    final asset = await assets.upload(
      filename: name,
      mimeType: mime,
      bytes: bytes,
      kind: 'image',
      operationId: _operationId,
    );
    return asset['id'] as String;
  }
}
