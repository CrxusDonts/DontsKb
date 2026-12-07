import 'dart:io';

import 'package:flutter/widgets.dart';

import '../../app/responsive_layout.dart';

/// Viewport layout tier used within the Documents feature.
enum DocumentViewportMode { compact, foldablePortrait, foldableWide, desktop }

/// Width threshold for unfolded wide-foldable split-pane documents (`~840x590dp`).
const double kDocumentsFoldableWideBreakpoint = 720.0;

/// Width threshold for unfolded portrait foldable layout (`~590x840dp`).
const double kDocumentsFoldablePortraitBreakpoint = 600.0;

/// Whether the current device should use touch-first mobile document UX.
///
/// Matches `DontsKbApp.isMobile` (`Platform.isAndroid || Platform.isIOS`) while
/// allowing tests and callers to override explicitly via [isMobile].
bool isDocumentTouchMobile({bool? isMobile}) =>
    isMobile ?? (Platform.isAndroid || Platform.isIOS);

/// Resolves the active [DocumentViewportMode] for the current viewport.
DocumentViewportMode documentViewportModeOf(
  BuildContext context, {
  bool? isMobile,
}) {
  final touch = isTouchMobileDevice(context, isMobileOverride: isMobile);
  final width = MediaQuery.sizeOf(context).width;
  if (!touch && width >= kCompactViewportBreakpoint) {
    return DocumentViewportMode.desktop;
  }
  if (touch && width >= kDocumentsFoldableWideBreakpoint) {
    return DocumentViewportMode.foldableWide;
  }
  if (touch && width >= kDocumentsFoldablePortraitBreakpoint) {
    return DocumentViewportMode.foldablePortrait;
  }
  return DocumentViewportMode.compact;
}

/// Whether single-pane mobile chrome (`< 720dp` touch or narrow compact window)
/// is active.
bool isDocumentMobileSinglePane(BuildContext context, {bool? isMobile}) {
  final mode = documentViewportModeOf(context, isMobile: isMobile);
  return mode == DocumentViewportMode.compact ||
      mode == DocumentViewportMode.foldablePortrait;
}

/// Whether touch drag-and-drop must be completely disabled on document tree rows
/// so vertical scrolling is never intercepted by `Draggable<String>`.
bool isDocumentTouchDragDisabled(BuildContext context, {bool? isMobile}) =>
    isTouchMobileDevice(context, isMobileOverride: isMobile) ||
    isCompactViewport(context);

/// Formats an ISO-8601 timestamp into a concise Chinese relative label for
/// recent document lists.
String formatDocumentRelativeTime(Object? value, DateTime now) {
  final date = value is String ? DateTime.tryParse(value)?.toLocal() : null;
  if (date == null) return '';
  final diff = now.difference(date);
  if (diff.isNegative || diff.inMinutes < 1) return '刚刚';
  if (diff.inHours < 1) return '${diff.inMinutes} 分钟前';
  if (diff.inDays < 1) return '${diff.inHours} 小时前';
  if (diff.inDays < 7) return '${diff.inDays} 天前';
  return '${date.month} 月 ${date.day} 日';
}
