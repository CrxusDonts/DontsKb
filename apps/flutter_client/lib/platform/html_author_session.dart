import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../data/asset_service.dart';
import '../ui/core/ui_core.dart';

const int htmlAuthorLimit = 5 * 1024 * 1024;

String unwrapHtmlSource(String source) =>
    RegExp(
      r'^\s*(`{3,}|~{3,})(?:html)?[^\S\n]*\n([\s\S]*?)\n\1\s*$',
      caseSensitive: false,
    ).firstMatch(source)?.group(2) ??
    source;

String suggestHtmlTitle(String source, String filename) {
  final raw = RegExp(
    r'<title\b[^>]*>([\s\S]*?)</title\s*>',
    caseSensitive: false,
  ).firstMatch(source)?.group(1);
  final decoded = raw
      ?.replaceAllMapped(
        RegExp(
          r'&(#(?:x[0-9a-f]+|[0-9]+)|amp|quot|apos|lt|gt|nbsp);',
          caseSensitive: false,
        ),
        (match) {
          final entity = match[1]!.toLowerCase();
          final named = const {
            'amp': '&',
            'quot': '"',
            'apos': "'",
            'lt': '<',
            'gt': '>',
            'nbsp': ' ',
          }[entity];
          if (named != null) return named;
          final hexadecimal = entity.startsWith('#x');
          final value = int.tryParse(
            entity.substring(hexadecimal ? 2 : 1),
            radix: hexadecimal ? 16 : 10,
          );
          return value == null ||
                  value <= 0 ||
                  value > 0x10ffff ||
                  (value >= 0xd800 && value <= 0xdfff)
              ? match[0]!
              : String.fromCharCode(value);
        },
      )
      .replaceAll(RegExp(r'\s+'), ' ');
  final fromFile = filename == 'embed.html'
      ? null
      : filename.replaceFirst(RegExp(r'\.html?$', caseSensitive: false), '');
  final title =
      kbNonEmptyString(decoded) ?? kbNonEmptyString(fromFile) ?? 'HTML 内容';
  if (title.length <= 200) return title;
  final end = title.codeUnitAt(199);
  return title.substring(0, end >= 0xd800 && end <= 0xdbff ? 199 : 200);
}

class HtmlCommitRejected implements Exception {
  const HtmlCommitRejected(this.message);
  final String message;
}

/// Keeps source bytes and upload receipts only for the lifetime of the dialog.
class HtmlAuthorSession {
  HtmlAuthorSession({
    required this.assets,
    Map<String, dynamic>? initialAttributes,
    Uint8List? initialSource,
    String? initialFilename,
    String Function()? operationId,
  }) : original = initialAttributes == null
           ? null
           : Map<String, dynamic>.from(initialAttributes),
       _operationId = operationId ?? const Uuid().v4,
       blockId = initialAttributes?['blockId'] as String? ?? const Uuid().v4(),
       filename =
           initialAttributes?['filename'] as String? ??
           initialFilename ??
           'embed.html' {
    if (initialSource != null) loadOriginal(initialSource);
  }

  final AssetService assets;
  final Map<String, dynamic>? original;
  final String Function() _operationId;
  final String blockId;
  final _operations = <String, String>{};
  final _uploaded = <String, String>{};
  Uint8List? _originalBytes;
  String? source;
  String filename;
  bool _changed = false;

  bool get hasSourceChanges => _changed;

  void loadOriginal(List<int> bytes) {
    final validated = _validateBytes(bytes);
    final decoded = utf8.decode(validated);
    _originalBytes = validated;
    if (!_changed) source = decoded;
  }

  void setSource(List<int> bytes, String name) {
    if (!RegExp(r'\.html?$', caseSensitive: false).hasMatch(name)) {
      throw const FormatException('请选择 .html 或 .htm 文件。');
    }
    final validated = _validateBytes(bytes);
    final decoded = utf8.decode(validated);
    source = decoded;
    filename = name;
    _changed = true;
  }

  void setText(String value) {
    source = value;
    _changed = true;
  }

  Uint8List _validateBytes(List<int> bytes) {
    if (bytes.isEmpty || bytes.length > htmlAuthorLimit) {
      throw const FormatException('HTML 必须为非空 UTF-8，且不超过 5 MiB。');
    }
    final copied = Uint8List.fromList(bytes);
    final String decoded;
    try {
      decoded = utf8.decode(copied);
    } on FormatException {
      throw const FormatException('HTML 文件必须使用有效的 UTF-8 编码。');
    }
    if (decoded.trim().isEmpty || decoded.contains('\u0000')) {
      throw const FormatException('HTML 内容为空或包含无效字符。');
    }
    return copied;
  }

  Future<Map<String, dynamic>> save({
    required String title,
    required String caption,
    required int height,
    required bool externalResources,
    bool Function()? isCurrent,
  }) async {
    bool current() => isCurrent?.call() ?? true;
    if (!current()) throw StateError('编辑会话已变化，请重新打开。');
    final cleanTitle = title.trim();
    if (cleanTitle.isEmpty || cleanTitle.length > 200) {
      throw const FormatException('标题不能为空且最多 200 字符。');
    }
    if (caption.length > 2000) throw const FormatException('说明最多 2000 字符。');
    if (height < 280 || height > 960) {
      throw const FormatException('高度须在 280 到 960 之间。');
    }
    final existingId = original?['assetId'];
    var reuse = existingId is String && existingId.isNotEmpty && !_changed;
    Uint8List? bytes;
    if (_changed || !reuse) {
      bytes = _validateBytes(utf8.encode(source ?? ''));
      if (existingId is String &&
          _originalBytes != null &&
          listEquals(bytes, _originalBytes) &&
          filename == original?['filename']) {
        reuse = true;
      }
    }
    String assetId;
    int size;
    if (reuse) {
      assetId = existingId as String;
      size = original!['size'] as int;
    } else {
      bytes ??= _validateBytes(utf8.encode(source ?? ''));
      final fingerprint = '${sha256.convert(bytes)}\u0000$filename';
      final saved = _uploaded[fingerprint];
      if (saved != null) {
        assetId = saved;
      } else {
        final operation = _operations.putIfAbsent(fingerprint, _operationId);
        final response = await assets.upload(
          filename: filename,
          mimeType: 'text/html',
          bytes: bytes,
          kind: 'attachment',
          operationId: operation,
        );
        if (!current()) throw StateError('编辑会话已变化，请重新打开。');
        assetId = response['id'] as String;
        _uploaded[fingerprint] = assetId;
      }
      size = bytes.length;
    }
    if (!current()) throw StateError('编辑会话已变化，请重新打开。');
    return {
      if (original?.containsKey('blockHeight') == true)
        'blockHeight': original!['blockHeight'],
      if (original?.containsKey('widthPercent') == true)
        'widthPercent': original!['widthPercent'],
      if (original?.containsKey('alignment') == true)
        'alignment': original!['alignment'],
      'blockId': blockId,
      'assetId': assetId,
      'filename': filename,
      'mimeType': 'text/html',
      'size': size,
      'title': cleanTitle,
      'caption': kbNonEmptyString(caption),
      'height': height,
      'externalResources': externalResources,
    };
  }
}
