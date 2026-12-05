import 'dart:convert';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../platform/html_editor_dialog.dart';
import '../../ui/core/ui_core.dart';
import 'document_session.dart';
import 'document_ui_helpers.dart';
import 'html_page_creation.dart';

enum DocumentImportFormat { markdown, html }

/// Owns the active import and the payload needed to retry an uncertain create.
class DocumentTransfers {
  DocumentTransfers({
    required this.canLeave,
    required this.refreshDocuments,
    required this.onOpenDocument,
    required this.onError,
  });

  final Future<bool> Function({bool keepLocked}) canLeave;
  final Future<void> Function() refreshDocuments;
  final ValueChanged<String> onOpenDocument;
  final Future<void> Function(String message, Object error) onError;
  bool _importing = false;
  ({ApiClient api, Object? account, Map<String, dynamic> body})?
  _pendingMarkdown;

  bool get importing => _importing;

  Future<void> importDocument(
    BuildContext context, {
    required ApiClient api,
    required Object? account,
    required DocumentImportFormat format,
    required bool Function() isCurrent,
  }) async {
    if (_importing ||
        !isCurrent() ||
        !await canLeave() ||
        !context.mounted ||
        !isCurrent() ||
        _importing) {
      return;
    }
    _importing = true;
    String? id;
    try {
      if (format == DocumentImportFormat.markdown) {
        id = await _importMarkdown(context, api, account, isCurrent);
      } else {
        id = await _importHtml(context, api, isCurrent);
      }
      if (id == null || !isCurrent()) return;
      await refreshDocuments();
    } catch (error) {
      if (isCurrent()) {
        final message = switch (format) {
          DocumentImportFormat.markdown =>
            _pendingMarkdown == null ? '导入失败' : '导入结果未知，再次选择导入以核对重试',
          DocumentImportFormat.html => '导入 HTML 失败',
        };
        await onError(message, error);
      }
      return;
    } finally {
      _importing = false;
    }
    if (isCurrent() && await canLeave(keepLocked: true) && isCurrent()) {
      onOpenDocument(id);
    }
  }

  Future<String?> _importHtml(
    BuildContext context,
    ApiClient api,
    bool Function() isCurrent,
  ) async {
    final tree = await api.get('/api/v1/document-tree') as List;
    if (!context.mounted || !isCurrent()) return null;
    final destinations = <String, Map>{
      for (final item in tree)
        if (item is Map && item['id'] is String) item['id'] as String: item,
    };
    String destinationTitle(Map item) {
      final parts = <String>[];
      final seen = <String>{};
      Map? current = item;
      while (current != null) {
        final id = current['id'];
        if (id is! String || !seen.add(id)) break;
        final title = current['title'];
        parts.insert(0, title is String && title.isNotEmpty ? title : '无标题');
        current = destinations[current['parentId']];
      }
      return parts.join(' / ');
    }

    String? parentId;
    var selectedDestination = '';
    final destinationOptions = <KbSelectOption<String>>[
      const KbSelectOption<String>(value: '', label: '根目录'),
      for (final item in tree)
        if (item is Map && item['id'] is String)
          KbSelectOption<String>(
            value: item['id'] as String,
            label: destinationTitle(item),
          ),
    ];
    final choice = await showKbDialog<bool>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '选择保存位置',
        width: 460,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: StatefulBuilder(
            builder: (context, setDialogState) => KbSelect<String>(
              key: const ValueKey('html-import-destination'),
              label: '保存位置',
              value: selectedDestination,
              options: destinationOptions,
              onChanged: (value) {
                final next = value ?? '';
                setDialogState(() {
                  selectedDestination = next;
                  parentId = next.isEmpty ? null : next;
                });
              },
            ),
          ),
        ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('取消'),
          ),
          ShadButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('继续'),
          ),
        ],
      ),
    );
    if (choice != true || !context.mounted || !isCurrent()) return null;
    final creation = HtmlPageCreation(
      api: api,
      operationId: const Uuid().v4(),
      parentId: parentId,
      sameScope: isCurrent,
    );
    String? createdId;
    await showKbDialog<Map<String, dynamic>>(
      context: context,
      barrierDismissible: false,
      containsPlatformView: true,
      builder: (_) => HtmlEditorDialog(
        assets: AssetService(api),
        isCurrent: isCurrent,
        onSubmit: (attrs) async {
          createdId = await creation.submit(attrs);
        },
      ),
    );

    return createdId;
  }

  Future<String?> _importMarkdown(
    BuildContext context,
    ApiClient api,
    Object? account,
    bool Function() isCurrent,
  ) async {
    final pending = _pendingMarkdown;
    if (pending != null && (pending.api != api || pending.account != account)) {
      _pendingMarkdown = null;
    }
    var body = _pendingMarkdown?.body;
    if (body == null) {
      final file = await openFile(
        acceptedTypeGroups: [
          const XTypeGroup(
            label: 'Markdown',
            extensions: ['md', 'markdown', 'txt'],
          ),
        ],
      );
      if (file == null || !isCurrent()) return null;
      final markdown = await file.readAsString();
      if (!isCurrent()) return null;
      final preview = Map<String, dynamic>.from(
        await api.post(
          '/api/v1/documents/markdown/preview',
          data: {'markdown': markdown},
        ) as Map,
      );
      if (!context.mounted || !isCurrent()) return null;
      final warnings = (preview['warnings'] as List)
          .map((w) => w['desc'])
          .join('\n');
      final accept = await showKbDialog<bool>(
        context: context,
        builder: (context) => DocumentDialogFrame(
          title: '导入 Markdown',
          width: 440,
          body: Padding(
            padding: const EdgeInsets.all(20),
            child: Text(
              warnings.isEmpty ? '将创建一篇新文档。' : '将创建一篇新文档。转换提示：\n$warnings',
              style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
            ),
          ),
          actions: [
            ShadButton.outline(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('取消'),
            ),
            ShadButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('创建文档'),
            ),
          ],
        ),
      );
      if (accept != true || !isCurrent()) return null;
      // Keep the same operation and payload on an uncertain create outcome.
      body = {
        'operationId': const Uuid().v4(),
        'title': file.name.replaceFirst(RegExp(r'\.[^.]+$'), ''),
        'content': preview['content'],
      };
      _pendingMarkdown = (api: api, account: account, body: body);
    }
    final doc = Map<String, dynamic>.from(
      await api.post('/api/v1/documents', data: body) as Map,
    );
    _pendingMarkdown = null;
    return doc['id'] as String;
  }
}

Future<void> exportDocumentMarkdown(
  BuildContext context,
  DocumentSession session, {
  required bool Function() isCurrent,
}) async {
  await session.save();
  if (session.dirty || session.status != SaveStatus.saved || !isCurrent()) {
    return;
  }
  final data = Map<String, dynamic>.from(
    await session.api.get('/api/v1/documents/${session.id}/markdown') as Map,
  );
  final warnings = (data['warnings'] as List).map((w) => w['desc']).join('\n');
  if (!context.mounted || !isCurrent()) return;
  if (warnings.isNotEmpty) {
    await showKbDialog<void>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '导出提示',
        width: 440,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            warnings,
            style: context.kb.uiTextStyle(fontSize: 13, height: 1.55),
          ),
        ),
        actions: [
          ShadButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('继续'),
          ),
        ],
      ),
    );
  }
  final location = await getSaveLocation(
    suggestedName: 'document.md',
    acceptedTypeGroups: [
      const XTypeGroup(label: 'Markdown', extensions: ['md']),
    ],
  );
  if (location != null) {
    await XFile.fromData(
      utf8.encode(data['markdown'] as String),
      mimeType: 'text/markdown',
    ).saveTo(location.path);
  }
}
