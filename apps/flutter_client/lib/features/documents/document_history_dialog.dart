// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../settings/settings_ui_helpers.dart';
import 'document_block_diff_card.dart';
import 'document_content.dart';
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

  KbStatusTone _kindTone(String kind) => switch (kind) {
    '新增' => KbStatusTone.success,
    '移除' => KbStatusTone.danger,
    '修改' => KbStatusTone.warning,
    _ => KbStatusTone.primary,
  };

  Widget _changeView(VersionBlockChange change, int index, int revision) {
    final kb = context.kb;
    final beforePosition = change.beforePosition == null
        ? ''
        : '当前第 ${change.beforePosition} 块';
    final afterPosition = change.afterPosition == null
        ? ''
        : '恢复后第 ${change.afterPosition} 块';
    final positions = beforePosition.isNotEmpty && afterPosition.isNotEmpty
        ? '$beforePosition → $afterPosition'
        : '$beforePosition$afterPosition';

    Widget richBlock(String label, Map<String, dynamic> node, String suffix) =>
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Text(
                label,
                style: kb.uiTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: kb.fgMuted,
                ),
              ),
            ),
            SizedBox(
              height: 200,
              child: KbReadingSheet(
                solid: true,
                radius: kb.radiusTile,
                showShadow: false,
                child: EditorView(
                  key: ValueKey(
                    'history-${widget.documentId}-$revision-$index-$suffix',
                  ),
                  documentId:
                      '${widget.documentId}:history:$revision:$index:$suffix',
                  content: {
                    'type': 'doc',
                    'content': [node],
                  },
                  showTitle: false,
                  readOnly: true,
                  onChanged: (_) {},
                ),
              ),
            ),
          ],
        );

    return DocumentBlockDiffCard(
      change: change,
      badgeLabel:
          '${change.kind}${change.moved && change.kind != '移动' ? '并移动' : ''}',
      badgeTone: _kindTone(change.kind),
      positionsLabel: positions,
      beforeLabel: '当前',
      afterLabel: '恢复后',
      strikeModifiedBefore: false,
      framed: false,
      margin: const EdgeInsets.only(top: 14),
      footer:
          change.kind == '修改' && change.before != null && change.after != null
          ? Theme(
              data: Theme.of(context)
                  .copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(
                key: ValueKey('history-structure-$revision-$index'),
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(bottom: 8),
                title: Text(
                  '查看格式与结构变化',
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: kb.fgMuted,
                  ),
                ),
                children: [
                  richBlock('当前格式与结构', change.before!, 'before'),
                  richBlock('恢复后格式与结构', change.after!, 'after'),
                ],
              ),
            )
          : null,
    );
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

    Widget buildVersionList({required bool fullWidth}) => Container(
      width: fullWidth ? null : 256,
      decoration: BoxDecoration(
        color: fullWidth ? Colors.transparent : kb.well.withValues(alpha: 0.45),
        border: fullWidth
            ? null
            : Border(right: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: ListView(
        padding: const EdgeInsets.all(10),
        children: [
          for (final item in items)
            _VersionRow(
              title: '修订 ${item['revision']} · ${item['title'] ?? '无标题'}',
              savedAt: '${item['savedAt'] ?? ''}',
              selected: selectedRevision == item['revision'],
              onTap: () => _select(item['revision'] as int),
            ),
          if (loading)
            KbSkeleton(
              enabled: true,
              child: Column(
                children: [
                  for (var i = 0; i < 3; i++)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 8,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('修订版本标题占位', style: kb.uiTextStyle(fontSize: 13)),
                          const SizedBox(height: 4),
                          Text(
                            '2026-01-01 12:00',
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
            )
          else if (cursor != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _load,
                child: const Text('加载更多'),
              ),
            ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: _load,
                child: Text('$error，点击重试'),
              ),
            ),
        ],
      ),
    );

    Widget buildDetailPane({required bool compact}) => KbViewTransition(
      destination: (target?['revision'], comparing),
      enabled: target == null,
      child: versionReadFailed
          ? KbEmptyState(
              title: '读取修订 $selectedRevision 失败',
              action: ShadButton.outline(
                onPressed: () => _select(selectedRevision!),
                child: const Text('重试'),
              ),
            )
          : target == null && selectedRevision != null
          ? SingleChildScrollView(
              child: KbDetailLoading(label: '正在读取修订 $selectedRevision…'),
            )
          : target == null
          ? const KbEmptyState(
              icon: LucideIcons.history,
              title: '选择一个历史版本',
              description: '在左侧点击任意历史修订，查看变更差异或完整内容。',
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  padding: EdgeInsets.fromLTRB(
                    compact ? 12 : 18,
                    10,
                    compact ? 12 : 16,
                    10,
                  ),
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: kb.hairline, width: 0.5),
                    ),
                  ),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (compact) ...[
                            ShadButton.ghost(
                              key: const ValueKey('history-back-to-list'),
                              size: ShadButtonSize.sm,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 4,
                              ),
                              onPressed: () => setState(() {
                                generation++;
                                selectedRevision = null;
                                version = null;
                                loadingVersion = false;
                                versionReadFailed = false;
                              }),
                              leading: const Icon(
                                LucideIcons.arrowLeft,
                                size: 14,
                              ),
                              child: const Text('版本列表'),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Flexible(
                            child: Text(
                              '修订 ${target['revision']} · ${target['title']}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          if (loadingVersion &&
                              selectedRevision != null &&
                              selectedRevision != target['revision']) ...[
                            const SizedBox(width: 10),
                            KbLoadingStatus(
                              '正在读取修订 $selectedRevision…',
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.fgMuted,
                              ),
                            ),
                          ],
                        ],
                      ),
                      KbSegmentedControl<bool>(
                        value: comparing,
                        compact: true,
                        semanticLabel: '历史版本查看模式',
                        options: const <KbSegmentedOption<bool>>[
                          KbSegmentedOption<bool>(value: true, label: '查看对比'),
                          KbSegmentedOption<bool>(value: false, label: '查看全文'),
                        ],
                        onChanged: (next) => setState(() {
                          comparing = next;
                          if (!comparing) _fullPreviewVisited = true;
                        }),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: !supported
                      ? const KbEmptyState(
                          icon: LucideIcons.triangleAlert,
                          title: '此历史正文版本不受支持，原内容已保留。',
                        )
                      : IndexedStack(
                          index: comparing ? 0 : 1,
                          children: [
                            ExcludeFocus(
                              excluding: !comparing,
                              child: ListView(
                                key: ValueKey(
                                  'history-diff-${target['revision']}',
                                ),
                                padding: EdgeInsets.all(compact ? 14 : 18),
                                children: [
                                  Text(
                                    widget.snapshotComplete
                                        ? '当前内容 → 所选版本。包含尚未保存的编辑；按顶层块比较，嵌套列表和表格作为整体展示。'
                                        : '编辑器快照不可用；当前对比可能不含尚未提交的输入。',
                                    style: kb.uiTextStyle(
                                      fontSize: 12,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                  if (widget.currentTitle !=
                                      target['title']) ...[
                                    const SizedBox(height: 14),
                                    Text(
                                      '标题变更',
                                      style: kb.uiTextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Container(
                                      padding: const EdgeInsets.fromLTRB(
                                        12,
                                        8,
                                        12,
                                        8,
                                      ),
                                      decoration: BoxDecoration(
                                        color: kb.dangerTint,
                                        borderRadius: kb.borderRadiusRibbon,
                                        border: Border(
                                          left: BorderSide(
                                            color: kb.danger,
                                            width: 3,
                                          ),
                                        ),
                                      ),
                                      child: SelectableText(
                                        '当前：${widget.currentTitle.isEmpty ? '无标题' : widget.currentTitle}',
                                        style: kb.uiTextStyle(fontSize: 13),
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Container(
                                      padding: const EdgeInsets.fromLTRB(
                                        12,
                                        8,
                                        12,
                                        8,
                                      ),
                                      decoration: BoxDecoration(
                                        color: kb.successTint,
                                        borderRadius: kb.borderRadiusRibbon,
                                        border: Border(
                                          left: BorderSide(
                                            color: kb.success,
                                            width: 3,
                                          ),
                                        ),
                                      ),
                                      child: SelectableText(
                                        '恢复后：${target['title']}',
                                        style: kb.uiTextStyle(fontSize: 13),
                                      ),
                                    ),
                                  ],
                                  if (changes.isEmpty &&
                                      widget.currentTitle == target['title'])
                                    Padding(
                                      padding: const EdgeInsets.only(top: 16),
                                      child: Text(
                                        '标题和正文与当前内容一致。',
                                        style: kb.uiTextStyle(
                                          fontSize: 13,
                                          color: kb.fgMuted,
                                        ),
                                      ),
                                    ),
                                  if (changes.isNotEmpty)
                                    Padding(
                                      padding: const EdgeInsets.only(top: 14),
                                      child: Wrap(
                                        spacing: 6,
                                        runSpacing: 6,
                                        children: [
                                          KbStatusPill(
                                            label:
                                                '${changes.where((e) => e.kind == '新增').length} 个新增',
                                            tone: KbStatusTone.success,
                                          ),
                                          KbStatusPill(
                                            label:
                                                '${changes.where((e) => e.kind == '移除').length} 个移除',
                                            tone: KbStatusTone.danger,
                                          ),
                                          KbStatusPill(
                                            label:
                                                '${changes.where((e) => e.kind == '修改').length} 个修改',
                                            tone: KbStatusTone.warning,
                                          ),
                                          KbStatusPill(
                                            label:
                                                '${changes.where((e) => e.moved).length} 个移动',
                                            tone: KbStatusTone.primary,
                                          ),
                                        ],
                                      ),
                                    ),
                                  for (
                                    var index = 0;
                                    index < changes.length;
                                    index++
                                  )
                                    _changeView(
                                      changes[index],
                                      index,
                                      target['revision'] as int,
                                    ),
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 16,
                                    ),
                                    child: Divider(
                                      height: 0.5,
                                      thickness: 0.5,
                                      color: kb.hairline,
                                    ),
                                  ),
                                  Text(
                                    '附件引用',
                                    style: kb.uiTextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  if (assets.added.isEmpty &&
                                      assets.removed.isEmpty)
                                    Text(
                                      '没有变化。',
                                      style: kb.uiTextStyle(
                                        fontSize: 13,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                                  for (final asset in assets.added)
                                    Text(
                                      '新增引用：${asset.label}',
                                      style: kb.uiTextStyle(
                                        fontSize: 12.5,
                                        color: kb.success,
                                      ),
                                    ),
                                  for (final asset in assets.removed)
                                    Text(
                                      '移除引用：${asset.label}',
                                      style: kb.uiTextStyle(
                                        fontSize: 12.5,
                                        color: kb.danger,
                                      ),
                                    ),
                                  const SizedBox(height: 4),
                                  Text(
                                    '引用移除不会删除原始附件文件。',
                                    style: kb.uiTextStyle(
                                      fontSize: 12,
                                      color: kb.fgFaint,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            ExcludeFocus(
                              excluding: comparing,
                              child: _fullPreviewVisited
                                  ? Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: KbReadingSheet(
                                        solid: true,
                                        radius: kb.radiusTile,
                                        showShadow: false,
                                        child: EditorView(
                                          key: ValueKey(
                                            'history-${widget.documentId}-${target['revision']}',
                                          ),
                                          documentId:
                                              '${widget.documentId}:history:${target['revision']}',
                                          content: editor,
                                          showTitle: false,
                                          readOnly: true,
                                          onChanged: (_) {},
                                        ),
                                      ),
                                    )
                                  : const SizedBox.shrink(),
                            ),
                          ],
                        ),
                ),
              ],
            ),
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
                        onPressed: () => setState(() {
                          generation++;
                          selectedRevision = null;
                          version = null;
                          loadingVersion = false;
                          versionReadFailed = false;
                        }),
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

class _VersionRow extends StatefulWidget {
  const _VersionRow({
    required this.title,
    required this.savedAt,
    required this.selected,
    required this.onTap,
  });

  final String title;
  final String savedAt;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_VersionRow> createState() => _VersionRowState();
}

class _VersionRowState extends State<_VersionRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            decoration: BoxDecoration(
              color: widget.selected
                  ? kb.well
                  : (_hovered ? kb.hover : Colors.transparent),
              borderRadius: kb.borderRadiusRibbon,
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (widget.selected) ...[
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: kb.amber,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: widget.selected
                              ? FontWeight.w600
                              : FontWeight.w500,
                          color: kb.ink,
                        ),
                      ),
                      if (widget.savedAt.isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(
                          formatChineseDateTime(widget.savedAt),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.tabularTextStyle(
                            fontSize: 11.5,
                            color: kb.ink2,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
