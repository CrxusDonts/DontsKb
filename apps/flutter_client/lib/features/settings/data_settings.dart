import 'package:file_selector/file_selector.dart';
import 'package:provider/provider.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../data/session.dart';
import '../../ui/core/ui_core.dart';
import 'exchange_files.dart';
import 'settings_ui_helpers.dart';
import 'workspace_exchange.dart';
import 'workspace_export_dialog.dart';

class DataSettings extends StatefulWidget {
  const DataSettings({
    super.key,
    required this.api,
    this.selectSavePath,
    this.selectImportFiles,
    this.selectImportDirectory,
    this.onImported,
  });
  final ApiClient api;
  final Future<String?> Function()? selectSavePath;
  final Future<List<XFile>> Function()? selectImportFiles;
  final Future<String?> Function()? selectImportDirectory;
  final VoidCallback? onImported;
  @override
  State<DataSettings> createState() => _DataSettingsState();
}

class _DataSettingsState extends State<DataSettings> {
  late final WorkspaceExchange exchange = WorkspaceExchange(widget.api);

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ensureKbShadTheme(
      context,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          const SettingsSectionHeader(
            title: '数据管理',
            description: '导入外部 Markdown/HTML/ZIP 内容，或导出页面为可迁移归档。',
          ),
          SettingsGroup(
            title: '导入与导出',
            children: <Widget>[
              SettingsRow(
                leading: Icon(LucideIcons.upload, size: 16, color: kb.fgMuted),
                title: '导入 Markdown、HTML、文件夹或 ZIP',
                description: '提交前预览页面和附件。',
                trailing: ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () async {
                    await showDialog<void>(
                      context: context,
                      barrierDismissible: false,
                      barrierColor: kb.scrim,
                      builder: (_) => _ImportDialog(
                        exchange: exchange,
                        pickFiles: widget.selectImportFiles,
                        pickDirectory: widget.selectImportDirectory,
                        onImported: widget.onImported,
                      ),
                    );
                    exchange.discardPreview();
                  },
                  child: const Text('导入…'),
                ),
              ),
              SettingsRow(
                leading: Icon(
                  LucideIcons.folderArchive,
                  size: 16,
                  color: kb.fgMuted,
                ),
                title: '导出 Markdown 与附件',
                description: '选择页面并下载可迁移 ZIP；不包含服务器完整备份。',
                trailing: ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () {
                    final session = context.read<SessionController?>();
                    showDialog<void>(
                      context: context,
                      barrierColor: kb.scrim,
                      builder: (_) => WorkspaceExportDialog(
                        api: widget.api,
                        selectSavePath: widget.selectSavePath,
                        authenticatedScope: session == null
                            ? null
                            : () => session.reauthenticationRequired
                                  ? null
                                  : session.account?.id,
                      ),
                    );
                  },
                  child: const Text('导出…'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ImportDialog extends StatefulWidget {
  const _ImportDialog({
    required this.exchange,
    this.pickFiles,
    this.pickDirectory,
    this.onImported,
  });
  final WorkspaceExchange exchange;
  final Future<List<XFile>> Function()? pickFiles;
  final Future<String?> Function()? pickDirectory;
  final VoidCallback? onImported;
  @override
  State<_ImportDialog> createState() => _ImportDialogState();
}

class _ImportDialogState extends State<_ImportDialog> {
  List<ExchangeFile> files = [];
  final recoveryId = TextEditingController();
  bool busy = false;
  String? message;
  bool messageSuccess = false;
  bool directorySelection = false;

  Map<String, dynamic>? get preview => widget.exchange.previewResult;

  @override
  void dispose() {
    recoveryId.dispose();
    super.dispose();
  }

  Future<void> choose({required bool directory}) async {
    if (busy || widget.exchange.pendingOperation != null) return;
    setState(() {
      busy = true;
      message = null;
      messageSuccess = false;
    });
    try {
      final List<ExchangeFile> collected;
      if (directory) {
        final root =
            await (widget.pickDirectory?.call() ??
                getDirectoryPath(
                  confirmButtonText: '选择文件夹',
                  canCreateDirectories: false,
                ));
        if (root == null || !mounted) return;
        _clearSelection();
        collected = await readExchangeDirectory(root);
      } else {
        final selected =
            await (widget.pickFiles?.call() ??
                openFiles(
                  acceptedTypeGroups: [
                    const XTypeGroup(
                      label: 'Markdown、HTML 或 ZIP',
                      extensions: ['md', 'html', 'htm', 'zip'],
                    ),
                  ],
                ));
        if (selected.isEmpty || !mounted) return;
        _clearSelection();
        collected = await readExchangeFiles(selected);
      }
      if (mounted) {
        setState(() {
          files = collected;
          directorySelection = directory;
        });
      }
    } on FormatException catch (failure) {
      if (mounted) setState(() => message = failure.message);
    } catch (_) {
      if (mounted) setState(() => message = '未能读取所选文件，请重新选择。');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void _clearSelection() {
    widget.exchange.discardPreview();
    setState(() => files = []);
  }

  Future<void> requestPreview() async {
    if (busy || files.isEmpty || widget.exchange.pendingOperation != null) {
      return;
    }
    setState(() {
      busy = true;
      message = null;
      messageSuccess = false;
    });
    try {
      await widget.exchange.preview(files, directory: directorySelection);
    } on ApiException catch (failure) {
      if (mounted) setState(() => message = '预览失败。${failure.message}');
    } catch (_) {
      if (mounted) setState(() => message = '预览失败，可重试。');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> submit() async {
    if (busy) return;
    setState(() {
      busy = true;
      message = null;
      messageSuccess = false;
    });
    try {
      final result = widget.exchange.pendingOperation == null
          ? await widget.exchange.confirm()
          : await widget.exchange.recover();
      if (!mounted) return;
      setState(() {
        files = [];
        message = '已导入 ${(result['documents'] as List).length} 个页面。';
        messageSuccess = true;
      });
      widget.onImported?.call();
    } catch (e) {
      if (mounted) setState(() => message = '$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> checkExisting() async {
    if (busy || recoveryId.text.trim().isEmpty) return;
    setState(() {
      busy = true;
      message = null;
      messageSuccess = false;
    });
    try {
      final result = await widget.exchange.recoverOperation(recoveryId.text);
      if (mounted) {
        setState(() {
          files = [];
          message = '该操作已完成，导入 ${(result['documents'] as List).length} 个页面。';
          messageSuccess = true;
        });
        widget.onImported?.call();
      }
    } catch (e) {
      if (mounted) setState(() => message = '$e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final pending = widget.exchange.pendingOperation;

    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: !busy,
        child: ShadDialog(
          constraints: const BoxConstraints(maxWidth: 580, maxHeight: 680),
          closeIcon: const SizedBox.shrink(),
          title: const Text('导入工作区内容'),
          description: const Text(
            '可选择多份 Markdown 或 HTML、一份 ZIP，或一个包含页面与附件的文件夹。',
          ),
          actions: <Widget>[
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: !busy,
              onPressed: busy ? null : () => Navigator.pop(context),
              child: const Text('关闭'),
            ),
            if (pending == null && preview == null && files.isNotEmpty)
              ShadButton(
                size: ShadButtonSize.sm,
                enabled: !busy,
                onPressed: busy ? null : requestPreview,
                child: KbBusyLabel(
                  busy: busy,
                  label: '预览导入',
                  busyLabel: '正在准备预览',
                ),
              )
            else
              ShadButton(
                size: ShadButtonSize.sm,
                enabled: !busy && (preview != null || pending != null),
                onPressed: busy || (preview == null && pending == null)
                    ? null
                    : submit,
                child: KbBusyLabel(
                  busy: busy,
                  label: pending != null ? '核对状态' : '确认导入',
                  busyLabel: '正在处理',
                ),
              ),
          ],
          child: Padding(
            padding: const EdgeInsets.only(top: 12),
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: <Widget>[
                      ShadButton.outline(
                        size: ShadButtonSize.sm,
                        enabled: !busy && pending == null,
                        onPressed: busy || pending != null
                            ? null
                            : () => choose(directory: false),
                        leading: const Icon(LucideIcons.filePlus, size: 14),
                        child: const Text('选择文件'),
                      ),
                      ShadButton.outline(
                        size: ShadButtonSize.sm,
                        enabled: !busy && pending == null,
                        onPressed: busy || pending != null
                            ? null
                            : () => choose(directory: true),
                        leading: const Icon(LucideIcons.folderOpen, size: 14),
                        child: const Text('选择文件夹'),
                      ),
                    ],
                  ),
                  if (files.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: kb.well.withValues(alpha: 0.55),
                        borderRadius: kb.borderRadiusTile,
                        border: Border.all(color: kb.hairline, width: 0.5),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            '已选择 ${files.length} 个文件',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          ),
                          if (directorySelection) ...<Widget>[
                            const SizedBox(height: 2),
                            Text(
                              '预览会上传以下文件。隐藏文件和符号链接已跳过。',
                              style: kb.uiTextStyle(
                                fontSize: 11.5,
                                color: kb.fgMuted,
                              ),
                            ),
                          ],
                          const SizedBox(height: 6),
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxHeight: 132),
                            child: ListView(
                              shrinkWrap: true,
                              primary: false,
                              children: <Widget>[
                                for (final file in files)
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 2,
                                    ),
                                    child: Text(
                                      file.name,
                                      style: kb.monoTextStyle(
                                        fontSize: 11.5,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  if (preview case final result?) _ImportPreview(data: result),
                  if (pending == null) ...<Widget>[
                    const SizedBox(height: 14),
                    const SettingsFieldLabel('核对已有导入操作号'),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: ShadInput(
                            controller: recoveryId,
                            enabled: !busy,
                            placeholder: const Text('粘贴导入操作 UUID'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          enabled: !busy,
                          onPressed: busy ? null : checkExisting,
                          child: const Text('核对'),
                        ),
                      ],
                    ),
                  ],
                  if (pending != null) ...<Widget>[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: kb.warningTint,
                        borderRadius: kb.borderRadiusRibbon,
                        border: Border.all(
                          color: kb.warning.withValues(alpha: 0.28),
                          width: 0.5,
                        ),
                      ),
                      child: SelectableText(
                        '待核对操作：$pending\n请保留此操作号。结果未知时不要重新导入。',
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          height: 1.5,
                          color: kb.warning,
                        ),
                      ),
                    ),
                  ],
                  if (message != null)
                    SettingsNoticeBanner(
                      message: message!,
                      tone: messageSuccess
                          ? KbStatusTone.success
                          : KbStatusTone.danger,
                      margin: const EdgeInsets.only(top: 12),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ImportPreview extends StatelessWidget {
  const _ImportPreview({required this.data});
  final Map<String, dynamic> data;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final documents = (data['documents'] as List).whereType<Map>().toList();
    final paths = {
      for (final document in documents) document['id']: document['path'],
    };

    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SettingsGroup(
            title: '${documents.length} 个页面 · ${data['assetCount']} 个附件',
            margin: EdgeInsets.zero,
            children: <Widget>[
              for (final document in documents)
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 9,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        '${document['title']}',
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '${document['path']}',
                        style: kb.monoTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                      if (paths[document['parentId']] case final parent?)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            '上级 $parent',
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              color: kb.fgFaint,
                            ),
                          ),
                        ),
                      if (document['tags'] case final List tags
                          when tags.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            children: <Widget>[
                              for (final tag in tags)
                                KbStatusPill(
                                  label: '$tag',
                                  tone: KbStatusTone.primary,
                                ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
            ],
          ),
          if (data['warnings'] case final List warnings
              when warnings.isNotEmpty) ...<Widget>[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: kb.warningTint,
                borderRadius: kb.borderRadiusRibbon,
                border: Border.all(
                  color: kb.warning.withValues(alpha: 0.28),
                  width: 0.5,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    '导入提醒',
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: kb.warning,
                    ),
                  ),
                  const SizedBox(height: 4),
                  for (final warning in warnings.whereType<Map>())
                    Text(
                      '${warning['path']} · ${warning['desc']}',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.45,
                        color: kb.warning,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
