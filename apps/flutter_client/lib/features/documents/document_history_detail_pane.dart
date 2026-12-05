// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import 'document_block_diff_card.dart';
import 'document_version_comparison.dart';

class DocumentHistoryDetailPane extends StatelessWidget {
  const DocumentHistoryDetailPane({
    super.key,
    required this.compact,
    required this.documentId,
    required this.currentTitle,
    required this.snapshotComplete,
    required this.selectedRevision,
    required this.loadingVersion,
    required this.versionReadFailed,
    required this.target,
    required this.supported,
    required this.editor,
    required this.changes,
    required this.assets,
    required this.comparing,
    required this.fullPreviewVisited,
    required this.onRetrySelected,
    required this.onBackToList,
    required this.onComparingChanged,
  });

  final bool compact;
  final String documentId;
  final String currentTitle;
  final bool snapshotComplete;
  final int? selectedRevision;
  final bool loadingVersion;
  final bool versionReadFailed;
  final Map<String, dynamic>? target;
  final bool supported;
  final Map<String, dynamic> editor;
  final List<VersionBlockChange> changes;
  final VersionAssetChanges assets;
  final bool comparing;
  final bool fullPreviewVisited;
  final VoidCallback onRetrySelected;
  final VoidCallback onBackToList;
  final ValueChanged<bool> onComparingChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final currentTarget = target;
    return KbViewTransition(
      destination: (currentTarget?['revision'], comparing),
      enabled: currentTarget == null,
      child: versionReadFailed
          ? KbEmptyState(
              title: '读取修订 $selectedRevision 失败',
              action: ShadButton.outline(
                onPressed: onRetrySelected,
                child: const Text('重试'),
              ),
            )
          : currentTarget == null && selectedRevision != null
          ? SingleChildScrollView(
              child: KbDetailLoading(label: '正在读取修订 $selectedRevision…'),
            )
          : currentTarget == null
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
                              onPressed: onBackToList,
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
                              '修订 ${currentTarget['revision']} · ${currentTarget['title']}',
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
                              selectedRevision !=
                                  currentTarget['revision']) ...[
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
                        onChanged: onComparingChanged,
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
                              child: _HistoryDiffList(
                                compact: compact,
                                documentId: documentId,
                                revision: currentTarget['revision'] as int,
                                currentTitle: currentTitle,
                                targetTitle: currentTarget['title'],
                                snapshotComplete: snapshotComplete,
                                changes: changes,
                                assets: assets,
                              ),
                            ),
                            ExcludeFocus(
                              excluding: comparing,
                              child: fullPreviewVisited
                                  ? Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: KbReadingSheet(
                                        solid: true,
                                        radius: kb.radiusTile,
                                        showShadow: false,
                                        child: EditorView(
                                          key: ValueKey(
                                            'history-$documentId-${currentTarget['revision']}',
                                          ),
                                          documentId:
                                              '$documentId:history:${currentTarget['revision']}',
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
  }
}

class _HistoryDiffList extends StatelessWidget {
  const _HistoryDiffList({
    required this.compact,
    required this.documentId,
    required this.revision,
    required this.currentTitle,
    required this.targetTitle,
    required this.snapshotComplete,
    required this.changes,
    required this.assets,
  });

  final bool compact;
  final String documentId;
  final int revision;
  final String currentTitle;
  final Object? targetTitle;
  final bool snapshotComplete;
  final List<VersionBlockChange> changes;
  final VersionAssetChanges assets;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ListView(
      key: ValueKey('history-diff-$revision'),
      padding: EdgeInsets.all(compact ? 14 : 18),
      children: [
        Text(
          snapshotComplete
              ? '当前内容 → 所选版本。包含尚未保存的编辑；按顶层块比较，嵌套列表和表格作为整体展示。'
              : '编辑器快照不可用；当前对比可能不含尚未提交的输入。',
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
        ),
        if (currentTitle != targetTitle) ...[
          const SizedBox(height: 14),
          Text(
            '标题变更',
            style: kb.uiTextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            decoration: BoxDecoration(
              color: kb.dangerTint,
              borderRadius: kb.borderRadiusRibbon,
              border: Border(left: BorderSide(color: kb.danger, width: 3)),
            ),
            child: SelectableText(
              '当前：${currentTitle.isEmpty ? '无标题' : currentTitle}',
              style: kb.uiTextStyle(fontSize: 13),
            ),
          ),
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            decoration: BoxDecoration(
              color: kb.successTint,
              borderRadius: kb.borderRadiusRibbon,
              border: Border(left: BorderSide(color: kb.success, width: 3)),
            ),
            child: SelectableText(
              '恢复后：$targetTitle',
              style: kb.uiTextStyle(fontSize: 13),
            ),
          ),
        ],
        if (changes.isEmpty && currentTitle == targetTitle)
          Padding(
            padding: const EdgeInsets.only(top: 16),
            child: Text(
              '标题和正文与当前内容一致。',
              style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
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
                  label: '${changes.where((e) => e.kind == '新增').length} 个新增',
                  tone: KbStatusTone.success,
                ),
                KbStatusPill(
                  label: '${changes.where((e) => e.kind == '移除').length} 个移除',
                  tone: KbStatusTone.danger,
                ),
                KbStatusPill(
                  label: '${changes.where((e) => e.kind == '修改').length} 个修改',
                  tone: KbStatusTone.warning,
                ),
                KbStatusPill(
                  label: '${changes.where((e) => e.moved).length} 个移动',
                  tone: KbStatusTone.primary,
                ),
              ],
            ),
          ),
        for (var index = 0; index < changes.length; index++)
          _HistoryBlockChangeView(
            documentId: documentId,
            revision: revision,
            index: index,
            change: changes[index],
          ),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 16),
          child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
        ),
        Text(
          '附件引用',
          style: kb.uiTextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 6),
        if (assets.added.isEmpty && assets.removed.isEmpty)
          Text('没有变化。', style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted)),
        for (final asset in assets.added)
          Text(
            '新增引用：${asset.label}',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.success),
          ),
        for (final asset in assets.removed)
          Text(
            '移除引用：${asset.label}',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
          ),
        const SizedBox(height: 4),
        Text(
          '引用移除不会删除原始附件文件。',
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
        ),
      ],
    );
  }
}

class _HistoryBlockChangeView extends StatelessWidget {
  const _HistoryBlockChangeView({
    required this.documentId,
    required this.revision,
    required this.index,
    required this.change,
  });

  final String documentId;
  final int revision;
  final int index;
  final VersionBlockChange change;

  KbStatusTone _kindTone(String kind) => switch (kind) {
    '新增' => KbStatusTone.success,
    '移除' => KbStatusTone.danger,
    '修改' => KbStatusTone.warning,
    _ => KbStatusTone.primary,
  };

  @override
  Widget build(BuildContext context) {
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
                  key: ValueKey('history-$documentId-$revision-$index-$suffix'),
                  documentId: '$documentId:history:$revision:$index:$suffix',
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
}
