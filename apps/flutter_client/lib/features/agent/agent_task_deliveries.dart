// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';
import 'agent_timeline_read.dart';

Map<String, dynamic>? appliedArticleRef(Map<String, dynamic> proposal) {
  final receipt = agentMap(proposal['receipt']);
  if (proposal['status'] != 'applied' ||
      !const {'document_edit', 'document_create'}.contains(proposal['kind']) ||
      receipt['action'] != proposal['kind'] ||
      receipt['operationId'] is! String ||
      (receipt['operationId'] as String).isEmpty ||
      (proposal['kind'] == 'document_edit' &&
          proposal['targetId'] != receipt['targetId'])) {
    return null;
  }
  if (receipt case {'targetId': final String id, 'revision': final int revision}
      when id.isNotEmpty && revision > 0) {
    return {'refType': 'document', 'documentId': id, 'revision': revision};
  }
  return null;
}

typedef AgentTaskFile = ({
  Map<String, dynamic>? output,
  Map<String, dynamic>? ref,
  String name,
  int? version,
  String? status,
  bool requiredDelivered,
});

class AgentTaskDeliveries {
  const AgentTaskDeliveries._({
    required this.files,
    required this.primaryFile,
    required this.workRefs,
    required this.gapMessage,
    required this.canResume,
    required this.gapIsDanger,
  });

  factory AgentTaskDeliveries.fromTask(Map<String, dynamic> task) {
    final status = task['status'];
    final showGaps = const {
      'blocked',
      'cancelled',
      'completed',
    }.contains(status);
    final rawDeliveries = agentList(task['deliveries']);
    final proposals = agentList(task['proposals']);
    final applied = [
      for (final proposal in proposals)
        if (appliedArticleRef(proposal) case final ref?)
          (
            kind: proposal['kind'],
            operation: agentMap(proposal['receipt'])['operationId'],
            ref: agentWorkRefKey(ref),
            deliveryId: proposal['deliveryId'],
          ),
    ];
    final files = <AgentTaskFile>[];
    final workRefs = <Map<String, dynamic>>[];
    final consumed = <Map<String, dynamic>>{};
    final referencedFiles = <(String, String?), AgentTaskFile>{};
    for (final output in agentList(
      task['workspaceOutputs'],
    ).where(isWorkspaceDeliverable)) {
      final version = output['version'] as int?;
      final matches = rawDeliveries.where(
        (d) => workspaceOutputMatchesDelivery(output, task['id'], d),
      );
      consumed.addAll(matches);
      files.add((
        output: output,
        ref: null,
        name: '${output['fileName'] ?? output['relativePath'] ?? '产物文件'}',
        version: version,
        status: matches.any((d) => d['status'] == 'delivered')
            ? 'delivered'
            : matches.any((d) => d['status'] == 'draft')
            ? 'draft'
            : null,
        requiredDelivered: matches.any(
          (d) => d['required'] == true && d['status'] == 'delivered',
        ),
      ));
    }
    for (final delivery in rawDeliveries) {
      if (consumed.contains(delivery) ||
          !const {'draft', 'delivered'}.contains(delivery['status'])) {
        continue;
      }
      final ref = agentMap(delivery['ref']);
      if (ref.isEmpty) continue;
      if (ref['refType'] == 'output' && delivery['kind'] == 'output') {
        final key = agentWorkRefKey(ref);
        if (key == null) continue;
        final versionKey = (key, ref['sha256'] as String?);
        final previous = referencedFiles[versionKey];
        if (previous?.requiredDelivered == true ||
            (previous?.status == 'delivered' &&
                delivery['status'] != 'delivered')) {
          continue;
        }
        final path = ref['relativePath'] as String?;
        referencedFiles[versionKey] = (
          output: null,
          ref: ref,
          name: path != null && path.isNotEmpty
              ? path.split('/').last
              : '${delivery['label'] ?? '产物文件'}',
          version: ref['version'] as int?,
          status: delivery['status'] as String?,
          requiredDelivered:
              delivery['required'] == true && delivery['status'] == 'delivered',
        );
      } else if (delivery['status'] != 'delivered' ||
          !applied.any(
            (p) =>
                p.kind == delivery['kind'] &&
                p.operation == delivery['receiptOperationId'] &&
                p.ref == agentWorkRefKey(ref) &&
                (p.deliveryId == null ||
                    delivery['deliveryId'] == null ||
                    p.deliveryId == delivery['deliveryId']),
          )) {
        workRefs.add(delivery);
      }
    }
    files.addAll(referencedFiles.values);
    final hasPrimaryDelivery =
        applied.isNotEmpty ||
        proposals.any(
          (p) =>
              const {'document_create', 'document_edit'}.contains(p['kind']) &&
              const {'pending', 'executing', 'unknown'}.contains(p['status']),
        ) ||
        workRefs.isNotEmpty;
    final primary = hasPrimaryDelivery
        ? null
        : files.length == 1
        ? files.single
        : files
              .where((f) => f.requiredDelivered && f.output != null)
              .singleOrNull;
    if (primary != null) files.remove(primary);
    final gapDeliveries = showGaps
        ? rawDeliveries.where((item) {
            return item['required'] == true &&
                const {
                  'pending',
                  'draft',
                  'incomplete',
                  'failed',
                  'unknown',
                }.contains(item['status']);
          }).toList()
        : <Map<String, dynamic>>[];
    final blockerCode = agentTaskBlockerCode(task);
    final rawBlockerMessage = task['blockerMessage'];
    final serverBlockerMessage =
        rawBlockerMessage is String && rawBlockerMessage.trim().isNotEmpty
        ? rawBlockerMessage.trim()
        : null;
    final requiresVerification =
        blockerCode == 'external_outcome_unknown' ||
        rawDeliveries.any((item) => item['status'] == 'unknown');
    final gapBannerMessage = showGaps
        ? _buildGapBannerMessage(
            gapDeliveries,
            status == 'completed' ? null : blockerCode,
            status == 'completed' ? null : serverBlockerMessage,
            requiresVerification,
            status == 'blocked' && blockerCode == 'model_request_timeout'
                ? _editProgressSummary(agentMap(task['editProgress']))
                : null,
          )
        : null;
    return AgentTaskDeliveries._(
      files: files,
      primaryFile: primary,
      workRefs: workRefs,
      gapMessage: gapBannerMessage,
      canResume: task['canResume'] == true,
      gapIsDanger:
          status == 'cancelled' ||
          (status == 'blocked' && blockerCode == 'model_execution_failed') ||
          gapDeliveries.any((delivery) => delivery['status'] == 'failed'),
    );
  }

  final List<AgentTaskFile> files;
  final AgentTaskFile? primaryFile;
  final List<Map<String, dynamic>> workRefs;
  final String? gapMessage;
  final bool canResume;
  final bool gapIsDanger;

  bool get hasOpenable =>
      files.isNotEmpty || primaryFile != null || workRefs.isNotEmpty;

  static String? _editProgressSummary(Map<String, dynamic> progress) {
    final saved = progress['savedSegments'];
    if (saved is! int || saved < 0) return null;
    final summary = StringBuffer();
    if (saved == 0) {
      summary.write(
        progress['readBeforeSave'] == true
            ? '本次已读取文章，尚无文章修改的保存回执'
            : '当前编辑目标尚无分段保存回执',
      );
    } else {
      summary.write('已保存 $saved 段');
      if (progress['lastSavedLabel'] case final String label
          when label.isNotEmpty) {
        summary.write('，最近保存「$label」');
      }
      if (progress['lastSavedRevision'] case final int revision) {
        summary.write('（版本 $revision）');
      }
    }
    summary.write('。');
    if (progress['nextSegmentLabel'] case final String next
        when next.isNotEmpty) {
      final lastDocument = progress['documentId'];
      final nextDocument = progress['nextDocumentId'];
      final anotherDocument =
          lastDocument is String &&
          lastDocument.isNotEmpty &&
          nextDocument is String &&
          nextDocument.isNotEmpty &&
          nextDocument != lastDocument;
      summary.write('${anotherDocument ? '另一篇文章的下一段' : '下一段'}是「$next」。');
    }
    return summary.toString();
  }

  static String? _buildGapBannerMessage(
    List<Map<String, dynamic>> gapDeliveries,
    String? blockerCode,
    String? serverBlockerMessage,
    bool requiresVerification,
    String? editProgress,
  ) {
    if (gapDeliveries.isEmpty &&
        blockerCode == null &&
        serverBlockerMessage == null) {
      return null;
    }
    final headline = serverBlockerMessage != null || blockerCode != null
        ? agentBlockerLabel(blockerCode, serverMessage: serverBlockerMessage)
        : requiresVerification
        ? agentBlockerLabel('external_outcome_unknown')
        : null;
    final lines = [
      ?headline,
      ?editProgress,
      for (final item in gapDeliveries)
        () {
          final label = '${item['label'] ?? '交付项'}';
          final status = agentDeliveryStatusMeta(item['status']).label;
          final code = item['reason'];
          final reason =
              item['kind'] == 'answer' && code == 'model_output_incomplete'
              ? null
              : agentKnownBlockerLabel(code);
          return '• $label（$status）${reason != null && reason != headline ? '：$reason' : ''}';
        }(),
    ];
    return lines.join('\n');
  }
}

class AgentTaskDeliveryEntries extends StatefulWidget {
  const AgentTaskDeliveryEntries({
    super.key,
    required this.deliveries,
    required this.onOpenWorkspaceOutput,
    required this.onOpenWorkRef,
    required this.onModifyOutput,
  });
  final AgentTaskDeliveries deliveries;
  final ValueChanged<Map<String, dynamic>> onOpenWorkspaceOutput;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef, onModifyOutput;
  @override
  State<AgentTaskDeliveryEntries> createState() =>
      _AgentTaskDeliveryEntriesState();
}

class _AgentTaskDeliveryEntriesState extends State<AgentTaskDeliveryEntries> {
  bool _expanded = false;
  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final group = widget.deliveries;
    final formats = <String, int>{};
    for (final file in group.files) {
      final extension =
          RegExp(r'\.([a-zA-Z0-9]{1,10})$')
              .firstMatch(file.name)
              ?.group(1)
              ?.toUpperCase() ??
          '文件';
      formats.update(extension, (n) => n + 1, ifAbsent: () => 1);
    }
    final formatSummary = formats.length > 2
        ? '${formats.length} 种格式'
        : formats.entries.map((e) => '${e.value} ${e.key}').join(' · ');
    Widget fileRow(AgentTaskFile file) {
      final output = file.output;
      final id = output?['id'];
      final type = _artifactTypeMeta(
        fileName: file.name,
        contentType: output?['contentType'] as String?,
      );
      final ref = file.ref;
      return Row(
        children: [
          Expanded(
            child: InkWell(
              key: id is String
                  ? ValueKey('agent-artifact-card-$id')
                  : ValueKey((agentWorkRefKey(ref ?? {}), ref?['sha256'])),
              onTap: id is String
                  ? () => widget.onOpenWorkspaceOutput(output!)
                  : ref != null && widget.onOpenWorkRef != null
                  ? () => widget.onOpenWorkRef!(ref)
                  : null,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 10,
                ),
                child: Row(
                  children: [
                    Icon(type.icon, color: kb.fgMuted, size: 16),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        file.name,
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                        ),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    if (file.status == 'draft')
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: Text(
                          '草稿',
                          style: kb.uiTextStyle(
                            fontSize: 11,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    if (file.version case final int version when version > 0)
                      Text(
                        'v$version',
                        style: kb.monoTextStyle(
                          fontSize: 11,
                          color: kb.fgMuted,
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
          if (id is String &&
              file.version != null &&
              file.version! > 0 &&
              widget.onModifyOutput != null)
            PopupMenuButton<String>(
              key: ValueKey('agent-artifact-modify-$id'),
              tooltip: '文件操作',
              iconSize: 16,
              icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.ink2),
              onSelected: (_) => widget.onModifyOutput!(output!),
              itemBuilder: (menuContext) => [
                kbPopupMenuItem<String>(
                  menuContext,
                  value: 'modify',
                  icon: LucideIcons.pencil,
                  label: '基于此版本继续修改',
                ),
              ],
            ),
        ],
      );
    }

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final item in group.workRefs)
            Align(
              alignment: Alignment.centerLeft,
              child: _DeliveryRefEntryCard(
                delivery: item,
                onTap: widget.onOpenWorkRef == null
                    ? null
                    : () => widget.onOpenWorkRef!(agentMap(item['ref'])),
              ),
            ),
          if (group.primaryFile case final primary?) fileRow(primary),
          if (group.files.isNotEmpty) ...[
            Semantics(
              button: true,
              expanded: _expanded,
              child: InkWell(
                onTap: () {
                  const AgentTimelineRead().dispatch(context);
                  setState(() => _expanded = !_expanded);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 10,
                  ),
                  child: Row(
                    children: [
                      Icon(LucideIcons.folder, size: 16, color: kb.fgMuted),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '任务文件（${group.files.length}）',
                          style: kb.uiTextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                      Flexible(
                        child: Text(
                          formatSummary,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Icon(
                        _expanded
                            ? LucideIcons.chevronUp
                            : LucideIcons.chevronDown,
                        size: 15,
                        color: kb.fgMuted,
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (_expanded)
              for (final file in group.files) fileRow(file),
          ],
        ],
      ),
    );
  }
}

class AgentTaskDeliveryGap extends StatelessWidget {
  const AgentTaskDeliveryGap({
    super.key,
    required this.deliveries,
    required this.onResumeTask,
  });

  final AgentTaskDeliveries deliveries;
  final VoidCallback onResumeTask;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbBanner(
      message: deliveries.gapMessage!,
      tone: deliveries.gapIsDanger ? KbStatusTone.danger : KbStatusTone.warning,
      margin: const EdgeInsets.only(top: 10),
      trailing: deliveries.canResume
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: onResumeTask,
              leading: Icon(LucideIcons.play, size: 12, color: kb.primary),
              child: const Text('继续'),
            )
          : null,
      rounded: true,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
    );
  }
}

class _DeliveryRefEntryCard extends StatefulWidget {
  const _DeliveryRefEntryCard({required this.delivery, this.onTap});

  final Map<String, dynamic> delivery;
  final VoidCallback? onTap;

  @override
  State<_DeliveryRefEntryCard> createState() => _DeliveryRefEntryCardState();
}

class _DeliveryRefEntryCardState extends State<_DeliveryRefEntryCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final delivery = widget.delivery;
    final ref = agentMap(delivery['ref']);
    final statusMeta = agentDeliveryStatusMeta(delivery['status']);
    final label = '${delivery['label'] ?? '交付结果'}';
    final version = ref['refType'] == 'output' && ref['version'] is int
        ? 'v${ref['version']}'
        : ref['refType'] == 'document' &&
              ref['revision'] is int &&
              (ref['revision'] as int) > 0
        ? 'r${ref['revision']}'
        : null;
    final icon = switch (ref['refType']) {
      'document' => LucideIcons.fileText,
      'material' => LucideIcons.bookOpen,
      'capture' => LucideIcons.inbox,
      'output' => LucideIcons.fileOutput,
      _ => LucideIcons.checkCircle2,
    };
    final interactive = widget.onTap != null;
    final chip = AnimatedContainer(
      key: delivery['deliveryId'] is String
          ? ValueKey('agent-delivery-ref-${delivery['deliveryId']}')
          : null,
      duration: KbMotion.fastOf(context),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(
        color: _hovered && interactive ? kb.well : kb.glassSolid,
        borderRadius: kb.borderRadiusFull,
        border: Border.all(color: kb.rimFlat, width: 0.5),
        boxShadow: kb.shadowGlass,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 14, color: kb.primary),
          const SizedBox(width: 7),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
          ),
          if (version != null) ...<Widget>[
            const SizedBox(width: 6),
            Text(
              version,
              style: kb.monoTextStyle(fontSize: 11, color: kb.fgMuted),
            ),
          ],
          const SizedBox(width: 6),
          KbStatusPill(
            label: statusMeta.label,
            tone: statusMeta.tone,
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
          ),
        ],
      ),
    );
    if (!interactive) return chip;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusFull,
        child: InkWell(
          borderRadius: kb.borderRadiusFull,
          onTap: widget.onTap,
          child: chip,
        ),
      ),
    );
  }
}

({IconData icon, String typeLabel}) _artifactTypeMeta({
  required String fileName,
  String? contentType,
}) {
  final lower = fileName.toLowerCase();
  final mime = contentType?.toLowerCase() ?? '';
  if (lower.endsWith('.html') ||
      lower.endsWith('.htm') ||
      mime.contains('text/html')) {
    return (icon: LucideIcons.globe, typeLabel: 'HTML 页面');
  }
  if (lower.endsWith('.svg') || mime.contains('image/svg+xml')) {
    return (icon: LucideIcons.shapes, typeLabel: 'SVG 矢量图');
  }
  if (lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp') ||
      lower.endsWith('.gif') ||
      mime.startsWith('image/')) {
    return (icon: LucideIcons.image, typeLabel: '图片');
  }
  if (lower.endsWith('.md') ||
      lower.endsWith('.markdown') ||
      mime.contains('markdown')) {
    return (icon: LucideIcons.fileText, typeLabel: 'Markdown 文档');
  }
  if (lower.endsWith('.csv') ||
      lower.endsWith('.tsv') ||
      mime.contains('csv') ||
      mime.contains('tab-separated')) {
    return (icon: LucideIcons.table, typeLabel: '数据表格');
  }
  if (lower.endsWith('.json') ||
      lower.endsWith('.yaml') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.xml') ||
      mime.contains('json')) {
    return (icon: LucideIcons.fileCode, typeLabel: '结构化数据');
  }
  if (lower.endsWith('.dart') ||
      lower.endsWith('.ts') ||
      lower.endsWith('.tsx') ||
      lower.endsWith('.js') ||
      lower.endsWith('.py') ||
      lower.endsWith('.java') ||
      lower.endsWith('.sh') ||
      lower.endsWith('.css') ||
      lower.endsWith('.sql')) {
    return (icon: LucideIcons.fileCode, typeLabel: '代码文件');
  }
  if (lower.endsWith('.pdf') || mime.contains('pdf')) {
    return (icon: LucideIcons.fileText, typeLabel: 'PDF 文档');
  }
  return (icon: LucideIcons.fileOutput, typeLabel: '产物文件');
}
