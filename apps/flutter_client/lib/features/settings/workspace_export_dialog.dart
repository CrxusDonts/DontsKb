import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../platform/file_saver.dart';
import '../../ui/core/ui_core.dart';
import '../documents/document_tree_move.dart';
import 'settings_ui_helpers.dart';
import 'workspace_exchange.dart';

class WorkspaceExportDialog extends StatefulWidget {
  const WorkspaceExportDialog({
    super.key,
    required this.api,
    this.initialDocumentId,
    this.beforeExport,
    this.authenticatedScope,
    this.selectSavePath,
  });

  final ApiClient api;
  final String? initialDocumentId;
  final Future<String?> Function(Set<String> ids)? beforeExport;
  final Object? Function()? authenticatedScope;
  final Future<String?> Function()? selectSavePath;

  @override
  State<WorkspaceExportDialog> createState() => _WorkspaceExportDialogState();
}

class _WorkspaceExportDialogState extends State<WorkspaceExportDialog> {
  static const _maxPages = 100;
  static const _maxBytes = 20 * 1024 * 1024;
  final _rows = <DocumentTreeItem>[];
  final _paths = <String, String>{};
  final _selected = <String>{};
  final _request = CancelToken();
  late final _scope = widget.authenticatedScope?.call();
  Uint8List? _prepared;
  bool _includeDescendants = false, _loading = true, _busy = false;
  bool _treeFailed = false;
  String _query = '';
  String? _message;

  bool get _current =>
      mounted &&
      !_request.isCancelled &&
      (widget.authenticatedScope == null ||
          (_scope != null && widget.authenticatedScope!() == _scope));

  bool get _canDeliver =>
      _current && (ModalRoute.of(context)?.isCurrent ?? true);

  Set<String> get _effective {
    final ids = {..._selected};
    if (_includeDescendants) {
      for (final page in _rows) {
        if (ids.contains(page.parentId)) ids.add(page.id);
      }
    }
    return ids;
  }

  bool _canExport(Set<String> effective) =>
      !_loading &&
      !_busy &&
      !_treeFailed &&
      _selected.isNotEmpty &&
      effective.length <= _maxPages &&
      _selected.every(_paths.containsKey);

  @override
  void initState() {
    super.initState();
    if (widget.initialDocumentId case final id?) _selected.add(id);
    _load();
  }

  @override
  void dispose() {
    _request.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _treeFailed = false;
    });
    try {
      if (!_current) return;
      final raw = await widget.api.get(
        '/api/v1/document-tree',
        cancelToken: _request,
      ) as List;
      if (!_current) return;
      final rows = flattenDocumentTree(raw);
      setState(() {
        _rows
          ..clear()
          ..addAll(rows);
        _paths.clear();
        for (final page in _rows) {
          final parent = _paths[page.parentId];
          _paths[page.id] = parent == null
              ? page.title
              : '$parent / ${page.title}';
        }
      });
    } catch (_) {
      if (_current) setState(() => _treeFailed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _changeSelection(VoidCallback update) => setState(() {
    update();
    _prepared = null;
    _message = null;
  });

  Future<String?> _chooseDestination() async {
    if (widget.selectSavePath case final pick?) return pick();
    return (await getSaveLocation(
      suggestedName: 'dontskb-export.zip',
      acceptedTypeGroups: [
        const XTypeGroup(label: 'ZIP', extensions: ['zip']),
      ],
    ))?.path;
  }

  Future<void> _export() async {
    final effective = _effective;
    if (!_canDeliver || !_canExport(effective)) return;
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      var bytes = _prepared;
      if (bytes == null) {
        final issue = await widget.beforeExport?.call(effective);
        if (!_canDeliver) return;
        if (issue != null) {
          setState(() => _message = issue);
          return;
        }
        bytes = await widget.api.postBytes(
          '/api/v1/exchange/exports',
          data: {
            'documentIds': [
              for (final page in _rows)
                if (_selected.contains(page.id)) page.id,
            ],
            'includeDescendants': _includeDescendants,
          },
          expectedContentType: 'application/zip',
          cancelToken: _request,
        );
        if (!_canDeliver) return;
        if (bytes.length > _maxBytes) {
          setState(() => _message = '导出 ZIP 超过 20 MiB，请减少页面后重试。');
          return;
        }
        _prepared = bytes;
      }
      if (widget.selectSavePath == null && Platform.isAndroid) {
        final saved = await saveUserFile(
          suggestedName: 'dontskb-export.zip',
          mimeType: 'application/zip',
          bytes: bytes,
        );
        if (!saved || !_canDeliver) return;
      } else {
        final path = await _chooseDestination();
        if (path == null || !_canDeliver) return;
        await writeNewArchive(File(path), bytes);
      }
      if (mounted && _canDeliver) {
        showKbToast(
          context,
          '已保存 ${effective.length} 个页面的 ZIP。',
          tone: KbStatusTone.success,
        );
        Navigator.pop(context);
      }
    } on FileSystemException {
      if (_current) setState(() => _message = '无法创建 ZIP，请选择新文件名或其他目录。');
    } on ApiException catch (error) {
      if (_current) {
        setState(
          () => _message = switch (error.statusCode) {
            404 => '所选页面或附件已不可用，请刷新页面列表。',
            413 => '导出超出页面、附件或 ZIP 大小上限，请缩小范围后重试。',
            _ => '导出失败，请重试。',
          },
        );
      }
    } catch (_) {
      if (_current) setState(() => _message = '导出失败，请重试。');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _buildPageRow(BuildContext context, DocumentTreeItem item) {
    final kb = context.kb;
    final path = _paths[item.id]!;
    final checked = _selected.contains(item.id);
    final indent = item.depth.clamp(0, 5) * 14.0;

    return MouseRegion(
      cursor: _busy ? SystemMouseCursors.basic : SystemMouseCursors.click,
      child: GestureDetector(
        key: ValueKey('export-page-${item.id}'),
        behavior: HitTestBehavior.opaque,
        onTap: _busy
            ? null
            : () => _changeSelection(() {
                if (checked) {
                  _selected.remove(item.id);
                } else {
                  _selected.add(item.id);
                }
              }),
        child: Padding(
          padding: EdgeInsets.fromLTRB(10 + indent, 8, 12, 8),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: ShadCheckbox(
                  value: checked,
                  enabled: !_busy,
                  onChanged: _busy
                      ? null
                      : (value) => _changeSelection(() {
                          if (value) {
                            _selected.add(item.id);
                          } else {
                            _selected.remove(item.id);
                          }
                        }),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      item.title,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (path != item.title)
                      Text(
                        path,
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final effective = _effective;
    final missing = _selected.any((id) => !_paths.containsKey(id));
    final visible = _rows
        .where((row) => _paths[row.id]!.toLowerCase().contains(_query))
        .toList();
    final canExport = _canExport(effective);

    return ensureKbShadTheme(
      context,
      child: ShadDialog(
        constraints: const BoxConstraints(maxWidth: 580),
        closeIcon: const SizedBox.shrink(),
        title: const Text('导出页面'),
        description: const Text('勾选需要导出的页面并生成 Markdown 与附件归档。'),
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            enabled: !_busy,
            onPressed: _busy ? null : () => Navigator.pop(context),
            child: const Text('关闭'),
          ),
          ShadButton(
            size: ShadButtonSize.sm,
            enabled: canExport,
            onPressed: canExport ? _export : null,
            child: KbBusyLabel(
              busy: _busy,
              label: _prepared == null ? '导出' : '保存 ZIP',
              busyLabel: '正在处理',
            ),
          ),
        ],
        child: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: SizedBox(
            height: (MediaQuery.sizeOf(context).height * 0.7).clamp(
              240.0,
              410.0,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                ShadInput(
                  key: const ValueKey('export-search-input'),
                  autofocus: true,
                  enabled: !_busy,
                  leading: Icon(
                    LucideIcons.search,
                    size: 15,
                    color: kb.fgMuted,
                  ),
                  placeholder: const Text('搜索页面'),
                  onChanged: (value) =>
                      setState(() => _query = value.trim().toLowerCase()),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 12,
                  runSpacing: 6,
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    ShadCheckbox(
                      value: _includeDescendants,
                      enabled: !_busy,
                      onChanged: _busy
                          ? null
                          : (value) => _changeSelection(
                              () => _includeDescendants = value,
                            ),
                      label: Text(
                        '包含子页面',
                        style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                      ),
                    ),
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        '已选择 ${_selected.length} 个页面，将导出 ${effective.length} 个页面',
                        style: kb
                            .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                            .copyWith(
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Expanded(
                  child: Container(
                    decoration: BoxDecoration(
                      color: kb.well.withValues(alpha: 0.4),
                      borderRadius: kb.borderRadiusTile,
                      border: Border.all(color: kb.hairline, width: 0.5),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: switch ((_loading, _treeFailed, visible.isEmpty)) {
                      (true, _, _) => KbSkeleton(
                        enabled: true,
                        child: ListView(
                          padding: const EdgeInsets.all(12),
                          children: const <Widget>[
                            Text('正在加载工作区页面目录…'),
                            SizedBox(height: 12),
                            Text('正在加载子页面结构…'),
                            SizedBox(height: 12),
                            Text('正在准备页面列表…'),
                          ],
                        ),
                      ),
                      (_, true, _) => KbEmptyState(
                        icon: LucideIcons.circleAlert,
                        title: '无法加载页面目录',
                        action: ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: _load,
                          child: const Text('重试加载页面'),
                        ),
                      ),
                      (_, _, true) => KbEmptyState(
                        icon: LucideIcons.fileText,
                        title: _rows.isEmpty ? '没有可导出的页面。' : '没有匹配的页面。',
                      ),
                      _ => ListView.separated(
                        itemCount: visible.length,
                        separatorBuilder: (_, _) => Divider(
                          height: 0.5,
                          thickness: 0.5,
                          color: kb.hairline,
                        ),
                        itemBuilder: (context, index) =>
                            _buildPageRow(context, visible[index]),
                      ),
                    },
                  ),
                ),
                if (!_loading && !_treeFailed && missing)
                  const SettingsNoticeBanner(
                    message: '所选页面已不在工作区。',
                    tone: KbStatusTone.warning,
                    margin: EdgeInsets.only(top: 10),
                  )
                else if (effective.length > _maxPages)
                  const SettingsNoticeBanner(
                    message: '每次最多导出 100 个页面。',
                    tone: KbStatusTone.warning,
                    margin: EdgeInsets.only(top: 10),
                  ),
                if (_message case final message?)
                  SettingsNoticeBanner(
                    message: message,
                    tone: KbStatusTone.danger,
                    margin: const EdgeInsets.only(top: 10),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
