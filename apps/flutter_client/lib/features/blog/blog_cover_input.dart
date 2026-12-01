import 'dart:io';

import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';

import '../../data/asset_service.dart';
import '../../platform/pasteboard.dart';
import 'blog_pending_writes.dart';

Future<BlogImageUpload?> pickBlogCover() async {
  final file = await openFile(
    acceptedTypeGroups: [
      const XTypeGroup(
        label: '封面图片',
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'],
        mimeTypes: [
          'image/png',
          'image/jpeg',
          'image/webp',
          'image/gif',
          'image/avif',
        ],
      ),
    ],
  );
  return file == null ? null : _readCover(file);
}

Future<BlogImageUpload> _readCover(XFile file) async {
  final length = await file.length();
  if (length <= 0 || length > AssetService.maxUploadBytes) {
    throw const FormatException('请选择不超过 6 MiB 的非空图片。');
  }
  return BlogImageUpload.cover(await file.readAsBytes(), file.name);
}

Future<BlogImageUpload?> dropBlogCover(List<DropItem> items) async {
  if (items.length != 1 || items.first is! DropItemFile) {
    throw const FormatException('请拖入一张图片文件。');
  }
  final file = items.single;
  final bookmark = file.extraAppleBookmark;
  final access =
      Platform.isMacOS &&
      bookmark != null &&
      bookmark.isNotEmpty &&
      await DesktopDrop.instance.startAccessingSecurityScopedResource(
        bookmark: bookmark,
      );
  try {
    return await _readCover(file);
  } finally {
    if (access) {
      await DesktopDrop.instance.stopAccessingSecurityScopedResource(
        bookmark: bookmark,
      );
    }
  }
}

Future<BlogImageUpload?> pasteBlogCover() async {
  final file = await readClipboardCoverFile();
  if (file != null) return BlogImageUpload.cover(file.bytes, file.filename);
  if (Platform.isMacOS) {
    final input = (await Clipboard.getData(Clipboard.kTextPlain))?.text?.trim();
    if (input != null &&
        (input.startsWith('/') ||
            input.startsWith('~/') ||
            input.startsWith('file:'))) {
      final fromPath = await readMacCoverFileAtPath(input);
      return fromPath == null
          ? null
          : BlogImageUpload.cover(fromPath.bytes, fromPath.filename);
    }
  }
  throw const FormatException('剪贴板中没有可用的图片。');
}
