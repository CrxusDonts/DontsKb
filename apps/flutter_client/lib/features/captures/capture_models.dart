import 'dart:io' show Platform;
import 'dart:typed_data';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'capture_images.dart';

/// Responsive viewport tiers for the captures workbench across cover phone,
/// foldable portrait, wide-foldable split-pane, and desktop surfaces.
enum CaptureViewportMode {
  compact,
  foldablePortrait,
  foldableWide,
  desktop;

  bool get isMobileSinglePane =>
      this == compact || this == foldablePortrait;

  bool get isTouchLayout => this != desktop;
}

/// Resolves whether the captures workbench should use touch-mobile layout rules.
bool resolveCaptureTouchMobile({bool? isMobileOverride}) {
  if (isMobileOverride != null) return isMobileOverride;
  if (kIsWeb) return false;
  return Platform.isAndroid || Platform.isIOS;
}

/// Resolves the active [CaptureViewportMode] from viewport width and platform.
CaptureViewportMode captureViewportModeOf(
  BuildContext context, {
  bool? isMobileOverride,
}) {
  final width = MediaQuery.sizeOf(context).width;
  final touchMobile = isTouchMobileDevice(
    context,
    isMobileOverride: isMobileOverride,
  );
  if (touchMobile) {
    if (width >= 720) return CaptureViewportMode.foldableWide;
    if (width >= 600) return CaptureViewportMode.foldablePortrait;
    return CaptureViewportMode.compact;
  }
  return width < kCompactViewportBreakpoint
      ? CaptureViewportMode.compact
      : CaptureViewportMode.desktop;
}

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
      kbNonEmptyString(snapshot['readableMarkdown']) != null;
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

String captureFilterKindLabel(Object? kind) => switch (kind) {
  'note' => '文字',
  'link' => '链接',
  'quote' => '引用',
  'image' => '图片',
  _ => '全部',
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
  return [
    snapshot?['siteName'],
    card['sourceHostname'],
    source?.host,
  ].map(kbNonEmptyString).nonNulls.firstOrNull;
}

String? captureFormatTimestamp(Object? iso) {
  final text = kbNonEmptyString(iso);
  if (text == null) return null;
  final parsed = DateTime.tryParse(text)?.toLocal();
  if (parsed == null) return null;
  final now = DateTime.now();
  final hhmm = kbFormatTimeHm(parsed);
  if (parsed.year == now.year &&
      parsed.month == now.month &&
      parsed.day == now.day) {
    return '今天 $hhmm';
  }
  if (parsed.year == now.year) {
    return '${parsed.month}月${parsed.day}日 $hhmm';
  }
  return '${kbFormatIsoDate(parsed)} $hhmm';
}

bool captureIsComposing(TextEditingController controller) {
  final range = controller.value.composing;
  return range.isValid && !range.isCollapsed;
}
