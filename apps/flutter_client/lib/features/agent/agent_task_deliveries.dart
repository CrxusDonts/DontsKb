// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

class AgentTaskDeliveries {
  const AgentTaskDeliveries._({
    required this.rawDeliveries,
    required this.outputs,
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
    final deliverables =
        agentList(task['workspaceOutputs'])
            .where(isWorkspaceDeliverable)
            .toList()
          ..sort((a, b) {
            final ca = classifyWorkspaceOutput(a, deliveries: rawDeliveries);
            final cb = classifyWorkspaceOutput(b, deliveries: rawDeliveries);
            return ca.index.compareTo(cb.index);
          });
    final deliverableIds = {
      for (final output in deliverables)
        if (output['id'] is String) output['id'] as String,
    };
    final extraOpenableDeliveries = rawDeliveries.where((item) {
      if (!const {'delivered', 'draft'}.contains(item['status'])) return false;
      final ref = agentMap(item['ref']);
      if (ref.isEmpty) return false;
      if (ref['refType'] == 'output' &&
          deliverableIds.contains(ref['outputId'])) {
        return false;
      }
      return true;
    }).toList();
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
    final requiresVerification =
        blockerCode == 'external_outcome_unknown' ||
        rawDeliveries.any((item) => item['status'] == 'unknown');
    final gapBannerMessage = showGaps
        ? _buildGapBannerMessage(
            gapDeliveries,
            status == 'completed' ? null : blockerCode,
            requiresVerification,
          )
        : null;
    return AgentTaskDeliveries._(
      rawDeliveries: rawDeliveries,
      outputs: deliverables,
      workRefs: extraOpenableDeliveries,
      gapMessage: gapBannerMessage,
      canResume: task['canResume'] == true,
      gapIsDanger:
          status == 'cancelled' ||
          (status == 'blocked' && blockerCode == 'model_execution_failed') ||
          gapDeliveries.any((delivery) => delivery['status'] == 'failed'),
    );
  }

  final List<Map<String, dynamic>> rawDeliveries;
  final List<Map<String, dynamic>> outputs;
  final List<Map<String, dynamic>> workRefs;
  final String? gapMessage;
  final bool canResume;
  final bool gapIsDanger;

  bool get hasOpenable => outputs.isNotEmpty || workRefs.isNotEmpty;

  static String? _buildGapBannerMessage(
    List<Map<String, dynamic>> gapDeliveries,
    String? blockerCode,
    bool requiresVerification,
  ) {
    if (gapDeliveries.isEmpty && blockerCode == null) return null;
    final headline = blockerCode != null
        ? agentBlockerLabel(blockerCode)
        : requiresVerification
        ? agentBlockerLabel('external_outcome_unknown')
        : null;
    final lines = [
      ?headline,
      for (final item in gapDeliveries)
        () {
          final label = '${item['label'] ?? '交付项'}';
          final status = agentDeliveryStatusMeta(item['status']).label;
          final reason =
              item['kind'] == 'answer' &&
                  item['reason'] == 'model_output_incomplete'
              ? null
              : agentKnownBlockerLabel(item['reason']);
          return '• $label（$status）${reason != null && reason != headline ? '：$reason' : ''}';
        }(),
    ];
    return lines.join('\n');
  }
}

class AgentTaskDeliveryEntries extends StatelessWidget {
  const AgentTaskDeliveryEntries({
    super.key,
    required this.deliveries,
    required this.onOpenWorkspaceOutput,
    required this.onOpenWorkRef,
    required this.onModifyOutput,
  });

  final AgentTaskDeliveries deliveries;
  final ValueChanged<String> onOpenWorkspaceOutput;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef;
  final ValueChanged<Map<String, dynamic>>? onModifyOutput;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (deliveries.outputs.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 10),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final twoCol =
                  constraints.maxWidth >= 560 && deliveries.outputs.length > 1;
              final cardWidth = twoCol
                  ? (constraints.maxWidth - 10) / 2
                  : constraints.maxWidth.clamp(0.0, 440.0);
              return Wrap(
                spacing: 10,
                runSpacing: 8,
                children: <Widget>[
                  for (final output in deliveries.outputs)
                    Builder(
                      builder: (context) {
                        final matchedDelivery = findMatchingOutputDelivery(
                          output,
                          deliveries.rawDeliveries,
                        );
                        final category = classifyWorkspaceOutput(
                          output,
                          deliveries: deliveries.rawDeliveries,
                        );
                        final statusBadge = matchedDelivery != null
                            ? agentDeliveryStatusMeta(matchedDelivery['status'])
                            : category == WorkspaceOutputCategory.draft
                            ? agentDeliveryStatusMeta('draft')
                            : null;
                        return SizedBox(
                          width: cardWidth,
                          child: _ArtifactEntryCard(
                            output: output,
                            deliveryStatus: statusBadge,
                            onTap: output['id'] is String
                                ? () => onOpenWorkspaceOutput(
                                    output['id'] as String,
                                  )
                                : null,
                            onModify:
                                onModifyOutput != null && output['id'] is String
                                ? () => onModifyOutput!(output)
                                : null,
                          ),
                        );
                      },
                    ),
                ],
              );
            },
          ),
        ),
      if (deliveries.workRefs.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Wrap(
            spacing: 8,
            runSpacing: 6,
            children: <Widget>[
              for (final item in deliveries.workRefs)
                _DeliveryRefEntryCard(
                  delivery: item,
                  onTap: onOpenWorkRef == null
                      ? null
                      : () => onOpenWorkRef!(agentMap(item['ref'])),
                ),
            ],
          ),
        ),
    ],
  );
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
    return AgentStatusBanner(
      message: deliveries.gapMessage!,
      tone: deliveries.gapIsDanger ? KbStatusTone.danger : KbStatusTone.warning,
      margin: const EdgeInsets.only(top: 10),
      action: deliveries.canResume
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: onResumeTask,
              leading: Icon(LucideIcons.play, size: 12, color: kb.primary),
              child: const Text('继续'),
            )
          : null,
    );
  }
}

/// Claude Artifacts-style clickable entry card for generated outputs.
class _ArtifactEntryCard extends StatefulWidget {
  const _ArtifactEntryCard({
    required this.output,
    this.deliveryStatus,
    this.onTap,
    this.onModify,
  });

  final Map<String, dynamic> output;
  final ({String label, KbStatusTone tone})? deliveryStatus;
  final VoidCallback? onTap;
  final VoidCallback? onModify;

  @override
  State<_ArtifactEntryCard> createState() => _ArtifactEntryCardState();
}

class _ArtifactEntryCardState extends State<_ArtifactEntryCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final output = widget.output;
    final id = output['id'];
    final fileName = '${output['fileName'] ?? '产物文件'}';
    final version = output['version'];
    final versionLabel = version is int && version >= 1 ? 'v$version' : null;
    final meta = _artifactTypeMeta(
      fileName: fileName,
      contentType: output['contentType'] as String?,
    );
    final sizeText = _formatByteSize(output['size']);
    final subtitle = sizeText == null
        ? meta.typeLabel
        : '${meta.typeLabel} · $sizeText';
    final interactive = widget.onTap != null;

    final card = AnimatedContainer(
      key: id is String ? ValueKey('agent-artifact-card-$id') : null,
      duration: KbMotion.fastOf(context),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: _hovered && interactive ? kb.shadowSurface : kb.shadowCard,
      ),
      child: Row(
        children: <Widget>[
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: kb.subtle,
              borderRadius: kb.borderRadiusControl,
            ),
            alignment: Alignment.center,
            child: Icon(meta.icon, size: 18, color: kb.fg),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        fileName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          height: 1.3,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    if (versionLabel != null) ...<Widget>[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: kb.subtle,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          versionLabel,
                          style: kb.monoTextStyle(
                            fontSize: 10.5,
                            height: 1.2,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                    if (widget.deliveryStatus case final status?) ...<Widget>[
                      const SizedBox(width: 6),
                      KbStatusPill(
                        label: status.label,
                        tone: status.tone,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1.5,
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    height: 1.3,
                    color: kb.fgMuted,
                  ),
                ),
              ],
            ),
          ),
          if (widget.onModify case final modify?) ...<Widget>[
            const SizedBox(width: 4),
            Tooltip(
              message: '基于此版本继续修改',
              child: InkResponse(
                key: id is String
                    ? ValueKey('agent-artifact-modify-$id')
                    : null,
                onTap: modify,
                radius: 16,
                child: Padding(
                  padding: const EdgeInsets.all(6),
                  child: Icon(
                    LucideIcons.gitBranch,
                    size: 14,
                    color: kb.fgMuted,
                  ),
                ),
              ),
            ),
          ],
          if (interactive) ...<Widget>[
            const SizedBox(width: 4),
            Icon(
              LucideIcons.chevronRight,
              size: 16,
              color: _hovered ? kb.primary : kb.fgFaint,
            ),
          ],
        ],
      ),
    );

    if (!interactive) return card;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusCard,
        child: InkWell(
          borderRadius: kb.borderRadiusCard,
          onTap: widget.onTap,
          child: card,
        ),
      ),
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
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: _hovered && interactive ? kb.subtle : kb.surface,
        borderRadius: kb.borderRadiusControl,
        boxShadow: kb.shadowCard,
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
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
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

String? _formatByteSize(Object? raw) {
  if (raw is! int || raw < 0) return null;
  if (raw < 1024) return '$raw B';
  if (raw < 1024 * 1024) {
    final kb = raw / 1024;
    return kb >= 10 ? '${kb.round()} KB' : '${kb.toStringAsFixed(1)} KB';
  }
  final mb = raw / (1024 * 1024);
  return '${mb.toStringAsFixed(1)} MB';
}
