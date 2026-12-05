// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'document_content.dart';
import 'document_history_detail_pane.dart';
import 'document_history_version_list.dart';
import 'document_ui_helpers.dart';
import 'document_version_comparison.dart';

class DocumentHistoryDialog extends StatefulWidget {
  const DocumentHistoryDialog({
    super.key,
    required this.api,
    required this.documentId,
    required this.currentTitle,
    required this.currentContent,
    this.snapshotComplete = true,
    required this.onRestore,
  });
  final ApiClient api;
  final String documentId;
  final String currentTitle;
  final Map<String, dynamic> currentContent;
  final bool snapshotComplete;
  final ValueChanged<int> onRestore;
  @override
  State<DocumentHistoryDialog> createState() => _DocumentHistoryDialogState();
}

class _DocumentHistoryDialogState extends State<DocumentHistoryDialog> {
  final items = <dynamic>[];
  String? cursor;
  bool loading = false;
  String? error;
  int? selectedRevision;
  bool loadingVersion = false;
  bool versionReadFailed = false;
  Map<String, dynamic>? version;
  final Map<int, Map<String, dynamic>> _versionCache =
      <int, Map<String, dynamic>>{};
  bool comparing = true;
  bool _fullPreviewVisited = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (loading) return;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = Map<String, dynamic>.from(
        await widget.api.get(
          '/api/v1/documents/${widget.documentId}/versions',
          query: {'limit': 20, if (cursor != null) 'cursor': cursor},
        ) as Map,
      );
      if (mounted) {
        setState(() {
          items.addAll(result['items'] as List);
          cursor = result['nextCursor'] as String?;
        });
      }
    } catch (_) {
      if (mounted) setState(() => error = '加载历史失败');
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _select(int revision) async {
    if (_versionCache[revision] case final cached?) {
      generation++;
      setState(() {
        selectedRevision = revision;
        version = cached;
        loadingVersion = false;
        versionReadFailed = false;
        _fullPreviewVisited = !comparing;
      });
      return;
    }
    final token = ++generation;
    setState(() {
      selectedRevision = revision;
      loadingVersion = true;
      versionReadFailed = false;
    });
    try {
      final data = Map<String, dynamic>.from(
        await widget.api.get(
          '/api/v1/documents/${widget.documentId}/versions/$revision',
        ) as Map,
      );
      if (mounted && token == generation) {
        _versionCache[revision] = data;
        setState(() {
          version = data;
          loadingVersion = false;
          versionReadFailed = false;
          _fullPreviewVisited = !comparing;
        });
      }
    } catch (_) {
      if (mounted && token == generation) {
        setState(() {
          loadingVersion = false;
          versionReadFailed = true;
        });
      }
    }
  }

  void _clearSelection() {
    setState(() {
      generation++;
      selectedRevision = null;
      version = null;
      loadingVersion = false;
      versionReadFailed = false;
    });
  }

  @override
  void dispose() {
    generation++;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final target = version;
    final parsedEditor = extractEditorDoc(target?['content']);
    final supported = parsedEditor != null;
    final editor = parsedEditor ?? <String, dynamic>{};
    final changes = target == null
        ? <VersionBlockChange>[]
        : compareDocumentBlocks(widget.currentContent, editor);
    final assets = target == null || !supported
        ? const VersionAssetChanges(added: [], removed: [])
        : compareVersionAssets(widget.currentContent, editor);

    Widget buildVersionList({required bool fullWidth}) =>
        DocumentHistoryVersionList(
          fullWidth: fullWidth,
          items: items,
          selectedRevision: selectedRevision,
          loading: loading,
          cursor: cursor,
          error: error,
          onSelect: _select,
          onLoadMore: _load,
        );

    Widget buildDetailPane({required bool compact}) =>
        DocumentHistoryDetailPane(
          compact: compact,
          documentId: widget.documentId,
          currentTitle: widget.currentTitle,
          snapshotComplete: widget.snapshotComplete,
          selectedRevision: selectedRevision,
          loadingVersion: loadingVersion,
          versionReadFailed: versionReadFailed,
          target: target,
          supported: supported,
          editor: editor,
          changes: changes,
          assets: assets,
          comparing: comparing,
          fullPreviewVisited: _fullPreviewVisited,
          onRetrySelected: () => _select(selectedRevision!),
          onBackToList: _clearSelection,
          onComparingChanged: (next) => setState(() {
            comparing = next;
            if (!comparing) _fullPreviewVisited = true;
          }),
        );

    return DocumentDialogFrame(
      title: '历史版本',
      width: 980,
      height: 600,
      headerTrailing: DocumentIconButton(
        tooltip: '关闭',
        icon: LucideIcons.x,
        onPressed: () => Navigator.pop(context),
      ),
      body: LayoutBuilder(
        builder: (context, constraints) {
          final compact = constraints.maxWidth < 600;
          if (compact) {
            if (selectedRevision == null) {
              return buildVersionList(fullWidth: true);
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (target == null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      border: Border(
                        bottom: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: ShadButton.ghost(
                        key: const ValueKey('history-back-to-list'),
                        size: ShadButtonSize.sm,
                        onPressed: _clearSelection,
                        leading: const Icon(LucideIcons.arrowLeft, size: 14),
                        child: const Text('版本列表'),
                      ),
                    ),
                  ),
                Expanded(child: buildDetailPane(compact: true)),
              ],
            );
          }
          return Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              buildVersionList(fullWidth: false),
              Expanded(child: buildDetailPane(compact: false)),
            ],
          );
        },
      ),
      actions: [
        ShadButton.outline(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
        if (target != null)
          ShadButton(
            key: const ValueKey('history-restore-button'),
            enabled: supported && !loadingVersion && !versionReadFailed,
            onPressed: supported && !loadingVersion && !versionReadFailed
                ? () => widget.onRestore(target['revision'] as int)
                : null,
            child: const Text('恢复此版本'),
          ),
      ],
    );
  }
}
