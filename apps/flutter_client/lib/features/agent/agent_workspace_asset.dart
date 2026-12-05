import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../platform/file_saver.dart';
import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_cache.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_html.dart';
import 'agent_workspace_image.dart';
import 'agent_workspace_table.dart';
import 'agent_workspace_text.dart';

/// The preview, source mode, and file actions share the selected asset.
class AgentWorkspaceAsset extends ChangeNotifier {
  AgentWorkspaceAsset(this.repository);

  final AgentWorkspaceRepository repository;
  AgentAssetMemoryCache get _cache => repository.cache;
  bool _disposed = false;
  String? key;
  Uint8List? bytes;
  String? text;
  String? error;
  String? actionStatus;
  bool loading = false;
  bool downloading = false;
  bool showSource = false;
  bool copiedRecently = false;
  int _generation = 0;
  Timer? _copiedTimer;

  void select(
    Map<String, dynamic>? item, {
    String? taskId,
    Object? goalRevision,
    bool isOutput = false,
    bool force = false,
  }) {
    if (item == null || item['assetId'] is! String) {
      if (key != null || loading) {
        clear();
        notifyListeners();
      }
      return;
    }
    final nextKey =
        '$taskId|$goalRevision|${isOutput ? 'out' : 'file'}|${item['id'] ?? workspaceFilePath(item)}|${item['assetId']}|${item['sha256']}';
    if (!force && key == nextKey) return;
    key = nextKey;
    final assetId = item['assetId'] as String;
    final sha = item['sha256'] as String?;
    if (!force && workspaceCanPreview(item)) {
      final cached = _cache.get(assetId, sha256: sha);
      if (cached != null) {
        _generation++;
        loading = false;
        bytes = cached;
        text = _decodeText(item, cached);
        error = null;
        actionStatus = null;
        showSource = false;
        notifyListeners();
        return;
      }
    }
    unawaited(_load(item, nextKey, bypassCache: force));
  }

  void setShowSource(bool value) {
    if (showSource == value) return;
    showSource = value;
    notifyListeners();
  }

  Future<void> retry(Map<String, dynamic> item) async {
    if (key case final currentKey?) {
      await _load(item, currentKey, bypassCache: true);
    }
  }

  void clear() {
    _generation++;
    key = null;
    bytes = null;
    text = null;
    error = null;
    actionStatus = null;
    loading = false;
    downloading = false;
    showSource = false;
    copiedRecently = false;
  }

  bool supportsSourceToggle(Map<String, dynamic> item) =>
      !loading &&
      error == null &&
      bytes != null &&
      text != null &&
      (_isHtml(item) || _isSvg(item) || _isMarkdown(item) || _isTable(item));

  Future<void> _load(
    Map<String, dynamic> item,
    String requestedKey, {
    bool bypassCache = false,
  }) async {
    final currentAssetGen = ++_generation;
    final assetId = item['assetId'] as String?;
    final sha = item['sha256'] as String?;
    if (bypassCache && assetId != null) {
      _cache.removeAsset(assetId);
    }
    loading = true;
    bytes = null;
    text = null;
    error = null;
    actionStatus = null;
    showSource = false;
    notifyListeners();
    try {
      if (!workspaceCanPreview(item)) {
        throw StateError('文件超过 6 MiB 预览上限。');
      }
      final content = await repository.asset(item);
      if (content.length > 6 * 1024 * 1024) {
        throw StateError('文件超过 6 MiB 预览上限。');
      }
      if (assetId != null) {
        _cache.put(assetId, content, sha256: sha);
      }
      if (_disposed || currentAssetGen != _generation || key != requestedKey) {
        return;
      }
      bytes = content;
      text = _decodeText(item, content);
      loading = false;
      notifyListeners();
    } catch (e) {
      if (!_disposed && currentAssetGen == _generation && key == requestedKey) {
        error = '$e';
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> save(Map<String, dynamic> item) async {
    if (downloading) return;
    final selectedKey = key;
    final assetId = item['assetId'] as String?;
    final sha = item['sha256'] as String?;
    final cachedBytes =
        bytes ?? (assetId != null ? _cache.get(assetId, sha256: sha) : null);
    downloading = true;
    notifyListeners();
    try {
      final raw = '${item['fileName'] ?? 'download'}';
      final name = raw.replaceAll(RegExp(r'[\\/\x00-\x1f]'), '_');
      if (Platform.isAndroid) {
        final bytes = cachedBytes ?? await repository.asset(item);
        await saveUserFile(suggestedName: name, bytes: bytes);
        return;
      }
      final location = await getSaveLocation(suggestedName: name);
      if (location == null) return;
      final bytes = cachedBytes ?? await repository.asset(item);
      await XFile.fromData(bytes, name: name).saveTo(location.path);
    } catch (e) {
      if (!_disposed && key == selectedKey) {
        error = '保存失败：$e';
        notifyListeners();
      }
    } finally {
      if (!_disposed) {
        downloading = false;
        notifyListeners();
      }
    }
  }

  Future<void> copy(String fallbackPath) async {
    final copiedText = text;
    final copiedKey = key;
    try {
      await Clipboard.setData(ClipboardData(text: copiedText ?? fallbackPath));
      if (_disposed || key != copiedKey) return;
      _copiedTimer?.cancel();
      copiedRecently = true;
      actionStatus = copiedText == null ? '已复制路径' : '已复制内容';
      notifyListeners();
      _copiedTimer = Timer(const Duration(seconds: 2), () {
        if (!_disposed) {
          copiedRecently = false;
          if (actionStatus == '已复制内容' || actionStatus == '已复制路径') {
            actionStatus = null;
          }
          notifyListeners();
        }
      });
    } catch (_) {
      if (!_disposed && key == copiedKey) {
        _copiedTimer?.cancel();
        actionStatus = '复制失败，请重试';
        notifyListeners();
        _copiedTimer = Timer(const Duration(seconds: 3), () {
          if (!_disposed && actionStatus == '复制失败，请重试') {
            actionStatus = null;
            notifyListeners();
          }
        });
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _copiedTimer?.cancel();
    super.dispose();
  }
}

String _lowerName(Map<String, dynamic> item) =>
    '${item['fileName'] ?? ''}'.toLowerCase();

String _mimeOf(Map<String, dynamic> item) =>
    '${item['contentType'] ?? ''}'.toLowerCase().split(';').first.trim();

bool _isRasterImage(Map<String, dynamic> item) {
  final name = _lowerName(item);
  final mime = _mimeOf(item);
  return ['.png', '.jpg', '.jpeg', '.gif', '.webp'].any(name.endsWith) ||
      ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].contains(mime);
}

bool _isSvg(Map<String, dynamic> item) =>
    _lowerName(item).endsWith('.svg') || _mimeOf(item) == 'image/svg+xml';

bool _isHtml(Map<String, dynamic> item) {
  final name = _lowerName(item);
  return name.endsWith('.html') ||
      name.endsWith('.htm') ||
      _mimeOf(item) == 'text/html';
}

bool _isMarkdown(Map<String, dynamic> item) {
  final name = _lowerName(item);
  return name.endsWith('.md') ||
      name.endsWith('.markdown') ||
      _mimeOf(item) == 'text/markdown';
}

bool _isTable(Map<String, dynamic> item) {
  final name = _lowerName(item);
  final mime = _mimeOf(item);
  return name.endsWith('.csv') ||
      name.endsWith('.tsv') ||
      mime == 'text/csv' ||
      mime == 'text/tab-separated-values';
}

String? _decodeText(Map<String, dynamic> item, Uint8List data) {
  if (_isRasterImage(item) && !_isSvg(item) && !_isHtml(item)) return null;
  try {
    final text = utf8.decode(data);
    return text.contains('\u0000') ? null : text;
  } on FormatException {
    return null;
  }
}

IconData agentWorkspaceAssetIcon(Map<String, dynamic> item) {
  if (_isHtml(item)) return LucideIcons.globe;
  if (_isSvg(item) || _isRasterImage(item)) return LucideIcons.image;
  if (_isTable(item)) return LucideIcons.table;
  if (_isMarkdown(item)) return LucideIcons.fileText;
  return LucideIcons.fileCode2;
}

class AgentWorkspaceAssetPreview extends StatelessWidget {
  const AgentWorkspaceAssetPreview({
    super.key,
    required this.asset,
    required this.item,
  });

  final AgentWorkspaceAsset asset;
  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (item['assetId'] is! String) {
      return const KbEmptyState(icon: LucideIcons.fileX, title: '暂无附件');
    }

    Widget inner;
    if (asset.loading) {
      inner = _buildTypedSkeleton(context, kb, item);
    } else if (asset.error != null) {
      final canRetry = workspaceCanPreview(item);
      inner = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(LucideIcons.circleAlert, size: 22, color: kb.danger),
              const SizedBox(height: 10),
              SelectableText(
                asset.error!,
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(fontSize: 13, color: kb.danger),
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: <Widget>[
                  if (canRetry)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: asset.downloading
                          ? null
                          : () => asset.retry(item),
                      child: const Text('重试预览'),
                    ),
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: asset.downloading
                        ? null
                        : () => asset.save(item),
                    leading: const Icon(LucideIcons.download, size: 13),
                    child: KbBusyLabel(
                      busy: asset.downloading,
                      label: '下载文件',
                      busyLabel: '正在下载文件',
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      );
    } else if (asset.bytes == null) {
      inner = const Center(child: AgentLoadingPlaceholder(lines: 3));
    } else {
      inner = _buildPreviewWidget(context, asset.bytes!, asset.text);
    }

    return Padding(
      padding: const EdgeInsets.all(14),
      child: Container(
        decoration: BoxDecoration(
          color: kb.readingSurfaceSolid,
          borderRadius: kb.borderRadiusTile,
          border: Border.all(color: kb.hairline, width: 0.5),
          boxShadow: kb.shadowGlass,
        ),
        clipBehavior: Clip.antiAlias,
        child: inner,
      ),
    );
  }

  Widget _buildPreviewWidget(
    BuildContext context,
    Uint8List bytes,
    String? decodedText,
  ) {
    final kb = context.kb;
    final html = _isHtml(item);
    final svg = _isSvg(item);
    final raster = _isRasterImage(item);
    if (!html && (svg || raster)) {
      if (svg && decodedText == null) {
        return Center(
          child: Text(
            'SVG 无法预览，可下载原文件。',
            style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
          ),
        );
      }
      return AgentWorkspaceImage(
        key: ValueKey(asset.key),
        bytes: bytes,
        fileName: '${item['fileName'] ?? '图像'}',
        svgSource: svg ? decodedText : null,
        showSource: svg ? asset.showSource : null,
        onShowSourceChanged: svg ? asset.setShowSource : null,
        framed: true,
      );
    }
    if (decodedText == null) {
      return Center(
        child: Text(
          '此文件类型暂不支持预览，可下载查看。',
          style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
        ),
      );
    }
    if (html) {
      return AgentWorkspaceHtml(
        key: ValueKey(asset.key),
        source: decodedText,
        api: asset.repository.api,
        repository: asset.repository,
        showSource: asset.showSource,
        onShowSourceChanged: asset.setShowSource,
        framed: true,
      );
    }
    if (_isMarkdown(item)) {
      return AgentWorkspaceMarkdown(
        key: ValueKey(asset.key),
        source: decodedText,
        showSource: asset.showSource,
        onShowSourceChanged: asset.setShowSource,
        framed: true,
      );
    }
    if (_isTable(item)) {
      final name = _lowerName(item);
      final mime = _mimeOf(item);
      return AgentWorkspaceTable(
        key: ValueKey(asset.key),
        source: decodedText,
        tsv: name.endsWith('.tsv') || mime == 'text/tab-separated-values',
        showSource: asset.showSource,
        onShowSourceChanged: asset.setShowSource,
        framed: true,
      );
    }
    return AgentWorkspaceSource(
      key: ValueKey(asset.key),
      source: decodedText,
      fileName: '${item['fileName'] ?? ''}',
      framed: true,
    );
  }

  Widget _buildTypedSkeleton(
    BuildContext context,
    KbTokens kb,
    Map<String, dynamic> item,
  ) {
    final isMedia = _isHtml(item) || _isSvg(item) || _isRasterImage(item);
    final isTable = _isTable(item);
    return Padding(
      padding: const EdgeInsets.all(20),
      child: KbSkeleton(
        enabled: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                Container(
                  height: 12,
                  width: isMedia ? 140 : 96,
                  decoration: BoxDecoration(
                    color: kb.line,
                    borderRadius: kb.borderRadiusMenuItem,
                  ),
                ),
                const Spacer(),
                Container(
                  height: 12,
                  width: 56,
                  decoration: BoxDecoration(
                    color: kb.line,
                    borderRadius: kb.borderRadiusMenuItem,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            if (isMedia)
              Expanded(
                child: Container(
                  width: double.infinity,
                  decoration: BoxDecoration(
                    color: kb.well,
                    borderRadius: kb.borderRadiusTile,
                  ),
                ),
              )
            else if (isTable) ...<Widget>[
              Container(
                height: 28,
                width: double.infinity,
                decoration: BoxDecoration(
                  color: kb.line,
                  borderRadius: kb.borderRadiusMenuItem,
                ),
              ),
              const SizedBox(height: 8),
              for (var i = 0; i < 4; i++) ...<Widget>[
                Container(
                  height: 22,
                  width: double.infinity,
                  decoration: BoxDecoration(
                    color: kb.subtle,
                    borderRadius: kb.borderRadiusMenuItem,
                  ),
                ),
                if (i < 3) const SizedBox(height: 6),
              ],
            ] else
              const AgentLoadingPlaceholder(lines: 5, padding: EdgeInsets.zero),
          ],
        ),
      ),
    );
  }
}
