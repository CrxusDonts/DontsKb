import 'dart:typed_data';

import 'package:dontskb_client/ui/core/ui_core.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'capture_images.dart';

/// Actions available on an individual capture card or detail view.
enum CaptureCardAction { pin, archive, trash, restore, delete }

/// Staged file attached to a quick-capture or full-form draft.
class CaptureDraftFile {
  CaptureDraftFile(this.file);

  final XFile file;
  final String operationId = const Uuid().v4();
  String? assetId;
  Uint8List? bytes;

  String get resolvedMimeType {
    final supplied = file.mimeType;
    if (supplied == null || supplied == 'application/octet-stream') {
      return captureMimeForFilename(file.name);
    }
    return supplied;
  }

  bool get isImage => resolvedMimeType.startsWith('image/');
}

/// Active undo/status toast displayed at the bottom center of the inbox.
@immutable
class CaptureToastNotice {
  const CaptureToastNotice({
    required this.id,
    required this.message,
    this.actionLabel,
    this.onAction,
    this.captureId,
  });

  final int id;
  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;
  final String? captureId;
}

String captureMimeForFilename(String name) {
  final lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

Uri? captureHttpUri(Object? value) {
  final uri = value is String ? Uri.tryParse(value.trim()) : null;
  return uri != null &&
          (uri.scheme == 'https' || uri.scheme == 'http') &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty
      ? uri
      : null;
}

CaptureImageAsset? captureSnapshotCover(Map<String, dynamic> item) {
  final snapshot = item['snapshot'];
  if (item['kind'] == 'link' &&
      snapshot is Map &&
      snapshot['coverAssetId'] is String &&
      (snapshot['coverAssetId'] as String).isNotEmpty) {
    return (
      id: snapshot['coverAssetId'] as String,
      width: snapshot['coverWidth'] as int?,
      height: snapshot['coverHeight'] as int?,
    );
  }
  return null;
}

bool captureHasReadableSnapshot(Map<String, dynamic> card) {
  final snapshot = card['snapshot'];
  return snapshot is Map &&
      snapshot['hasReadableContent'] == true &&
      snapshot['readableMarkdown'] is String &&
      (snapshot['readableMarkdown'] as String).trim().isNotEmpty;
}

const capturePollInterval = Duration(milliseconds: 2500);

bool captureIsPending(Map? card) =>
    (card?['snapshot'] as Map?)?['status'] == 'pending' ||
    (card?['enrichment'] as Map?)?['status'] == 'pending';

String captureKindLabel(Object? kind) => switch (kind) {
  'link' => '链接',
  'quote' => '摘录',
  'image' => '图片',
  _ => '想法',
};

IconData captureKindIcon(Object? kind) => switch (kind) {
  'link' => LucideIcons.link2,
  'quote' => LucideIcons.quote,
  'image' => LucideIcons.image,
  _ => LucideIcons.stickyNote,
};

String captureViewTitle(String view) => switch (view) {
  'pinned' => '星标置顶',
  'random' => '随便看看',
  'archived' => '已归档',
  'trashed' => '收集回收站',
  _ => '全部收藏',
};

({String label, KbStatusTone tone}) captureCardStateBadge(
  Map<String, dynamic> card,
) {
  if (card['trashedAt'] != null) {
    return (label: '回收站', tone: KbStatusTone.danger);
  }
  if (card['archived'] == true) {
    return (label: '已归档', tone: KbStatusTone.neutral);
  }
  return (label: '收集详情', tone: KbStatusTone.primary);
}

String? captureSourceHost(Map<String, dynamic> card) {
  final snapshot = card['snapshot'] as Map?;
  final source = captureHttpUri(card['sourceUrl']);
  return [snapshot?['siteName'], card['sourceHostname'], source?.host]
      .whereType<String>()
      .map((value) => value.trim())
      .where((value) => value.isNotEmpty)
      .firstOrNull;
}

String? captureFormatTimestamp(Object? iso) {
  if (iso is! String || iso.trim().isEmpty) return null;
  final parsed = DateTime.tryParse(iso)?.toLocal();
  if (parsed == null) return null;
  String two(int value) => value.toString().padLeft(2, '0');
  final now = DateTime.now();
  final hhmm = '${two(parsed.hour)}:${two(parsed.minute)}';
  if (parsed.year == now.year &&
      parsed.month == now.month &&
      parsed.day == now.day) {
    return '今天 $hhmm';
  }
  if (parsed.year == now.year) {
    return '${parsed.month}月${parsed.day}日 $hhmm';
  }
  return '${parsed.year}-${two(parsed.month)}-${two(parsed.day)} $hhmm';
}

List<({String id, String title})> captureLinkedDocuments(
  Map<String, dynamic> card,
) {
  final results = <({String id, String title})>[];
  final raw = card['linkedDocuments'] ?? card['documents'];
  if (raw is List) {
    for (final entry in raw.whereType<Map>()) {
      final id = entry['id'] ?? entry['documentId'];
      if (id is String && id.isNotEmpty) {
        final title = (entry['title'] as String?)?.trim();
        results.add((
          id: id,
          title: title != null && title.isNotEmpty ? title : '关联页面',
        ));
      }
    }
  }
  return results;
}
