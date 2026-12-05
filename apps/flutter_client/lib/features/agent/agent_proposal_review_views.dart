import 'dart:typed_data';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/asset_service.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../documents/document_block_diff_card.dart';
import '../documents/document_version_comparison.dart';
import 'agent_proposal_artifact_report.dart';
import 'agent_proposal_review_helpers.dart';
import 'agent_protocol.dart';

class AgentProposalReviewArtifactsTray extends StatelessWidget {
  const AgentProposalReviewArtifactsTray({
    super.key,
    required this.request,
    required this.reports,
    required this.proposalStatus,
    required this.assets,
    required this.verifiedAssetBytes,
    required this.expanded,
    required this.hasArtifactFailures,
    required this.onToggleExpanded,
    required this.onResourceFailure,
  });

  final int request;
  final List<Map<String, dynamic>> reports;
  final Object? proposalStatus;
  final AssetService assets;
  final Map<String, Uint8List> verifiedAssetBytes;
  final bool expanded;
  final bool hasArtifactFailures;
  final VoidCallback onToggleExpanded;
  final void Function(String key, bool failed) onResourceFailure;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasBlocking =
        reports.any(artifactReportHasBlockingAlert) || hasArtifactFailures;
    final kindsSummary = {
      for (final r in reports)
        switch (r['kind']) {
          'drawio' => 'Draw.io',
          'mermaid' => 'Mermaid',
          'html' => 'HTML 作品',
          _ => '作品',
        },
    }.join(' · ');

    return Container(
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.35),
        border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            expanded: expanded,
            child: InkWell(
              onTap: onToggleExpanded,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Icon(
                      LucideIcons.layers,
                      size: 13.5,
                      color: hasBlocking ? kb.warning : kb.fgMuted,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '附带作品 (${reports.length})',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (kindsSummary.isNotEmpty) ...[
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          kindsSummary,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 11.5,
                            color: kb.fgFaint,
                          ),
                        ),
                      ),
                    ] else
                      const Spacer(),
                    KbStatusPill(
                      label: hasBlocking
                          ? '需处理'
                          : proposalStatus == 'applied'
                          ? '已附带'
                          : '全部就绪',
                      tone: hasBlocking
                          ? KbStatusTone.warning
                          : proposalStatus == 'applied'
                          ? KbStatusTone.neutral
                          : KbStatusTone.success,
                      showDot: hasBlocking || proposalStatus == 'pending',
                    ),
                    const SizedBox(width: 6),
                    Icon(
                      expanded
                          ? LucideIcons.chevronDown
                          : LucideIcons.chevronUp,
                      size: 14,
                      color: kb.fgMuted,
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (expanded)
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 300),
              child: ListView.separated(
                shrinkWrap: true,
                padding: const EdgeInsets.fromLTRB(12, 2, 12, 10),
                itemCount: reports.length,
                separatorBuilder: (_, _) => const SizedBox(height: 10),
                itemBuilder: (_, index) {
                  final report = reports[index];
                  return AgentProposalArtifactReport(
                    key: ValueKey((
                      request,
                      report['artifactId'],
                      report['artifactVersion'],
                    )),
                    report: report,
                    assets: assets,
                    index: reports.length > 1 ? index + 1 : null,
                    proposalStatus: proposalStatus,
                    cachedPages: verifiedAssetBytes,
                    onResourceFailure: onResourceFailure,
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

class AgentProposalReviewPreview extends StatelessWidget {
  const AgentProposalReviewPreview({
    super.key,
    required this.proposalId,
    required this.digest,
    required this.previewAttempt,
    required this.detail,
    required this.native,
    required this.diagramBlockId,
    required this.onAvailabilityChanged,
  });

  final String proposalId;
  final Object? digest;
  final int previewAttempt;
  final Map<String, dynamic> detail;
  final Map<String, dynamic>? native;
  final String? diagramBlockId;
  final ValueChanged<bool> onAvailabilityChanged;

  @override
  Widget build(BuildContext context) {
    if (native != null) {
      return AgentProposalReadOnlyEditor(
        proposalId: proposalId,
        digest: digest,
        previewAttempt: previewAttempt,
        document: native!,
        candidate: true,
        onAvailabilityChanged: onAvailabilityChanged,
      );
    }
    if (diagramBlockId != null) {
      return const KbEmptyState(
        icon: LucideIcons.circleAlert,
        title: '无法读取候选图表',
        description: '请重新生成提案后再预览。',
      );
    }
    return ListView(
      padding: const EdgeInsets.all(14),
      children: <Widget>[
        if (detail['afterContent'] != null)
          const KbBanner(
            message: '完整正文无法显示，请重新生成提案后再确认。',
            tone: KbStatusTone.warning,
            margin: EdgeInsets.only(bottom: 8),
            rounded: true,
            padding: EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          ),
        SelectableText('${detail['afterMarkdown'] ?? ''}'),
        for (final warning in agentList(detail['warnings']))
          if (warning['desc'] case final String message)
            KbBanner(
              message: message,
              tone: KbStatusTone.warning,
              margin: const EdgeInsets.only(top: 8),
              rounded: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
      ],
    );
  }
}

class AgentProposalReadOnlyEditor extends StatelessWidget {
  const AgentProposalReadOnlyEditor({
    super.key,
    required this.proposalId,
    required this.digest,
    required this.previewAttempt,
    required this.document,
    required this.candidate,
    this.onAvailabilityChanged,
  });

  final String proposalId;
  final Object? digest;
  final int previewAttempt;
  final Map<String, dynamic> document;
  final bool candidate;
  final ValueChanged<bool>? onAvailabilityChanged;

  @override
  Widget build(BuildContext context) => EditorView(
    key: ValueKey((proposalId, digest, previewAttempt, candidate)),
    documentId: '$proposalId:$digest:${candidate ? 'after' : 'before'}',
    content: document,
    readOnly: true,
    onChanged: (_) {},
    onAvailabilityChanged: !candidate ? null : onAvailabilityChanged,
  );
}

class AgentProposalReviewMcpActionView extends StatelessWidget {
  const AgentProposalReviewMcpActionView({
    super.key,
    required this.detail,
    required this.receipt,
  });

  final Map<String, dynamic> detail;
  final Map<String, dynamic> receipt;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final result = agentMap(receipt['externalResult']);
    final text = result['text'];
    final structured = result['structuredContent'];
    final mcpAction = detail['mcpAction'] is Map
        ? agentMap(detail['mcpAction'])
        : null;
    final connectionName = kbNonEmptyString(mcpAction?['connectionName']) ?? '';
    final toolName = kbNonEmptyString(mcpAction?['tool']) ?? '';
    final riskCode = kbNonEmptyString(mcpAction?['risk']) ?? '';
    final structuredArgs = mcpAction?['arguments'];
    final hasStructuredAction =
        mcpAction != null &&
        (connectionName.isNotEmpty ||
            toolName.isNotEmpty ||
            riskCode.isNotEmpty ||
            (structuredArgs is Map && structuredArgs.isNotEmpty));

    final ({String label, KbStatusTone tone})? riskBadge = switch (riskCode) {
      'write' => (label: '写入操作', tone: KbStatusTone.warning),
      'destructive' ||
      'delete' ||
      'high' => (label: '高风险操作', tone: KbStatusTone.danger),
      'read' || 'low' => (label: '只读操作', tone: KbStatusTone.neutral),
      '' => null,
      _ => (label: riskCode, tone: KbStatusTone.warning),
    };

    String? formattedArgs;
    if (hasStructuredAction) {
      if (structuredArgs is Map && structuredArgs.isNotEmpty) {
        formattedArgs = kbFormatPrettyJson(structuredArgs);
      }
    } else if (detail['afterMarkdown'] case final String rawArgs
        when rawArgs.trim().isNotEmpty) {
      formattedArgs = rawArgs;
    }

    final serviceLabel = hasStructuredAction
        ? [
            if (connectionName.isNotEmpty) connectionName,
            if (toolName.isNotEmpty) toolName,
          ].join(' · ')
        : (detail['beforeTitle'] as String?);
    final legacyRiskText = !hasStructuredAction
        ? (detail['beforeMarkdown'] as String?)
        : null;

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        if (serviceLabel != null && serviceLabel.isNotEmpty)
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SelectableText(
                '执行操作 · $serviceLabel',
                style: kb.uiTextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                  color: kb.fg,
                ),
              ),
              if (riskBadge != null)
                KbStatusPill(label: riskBadge.label, tone: riskBadge.tone),
            ],
          ),
        if (legacyRiskText != null && legacyRiskText.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            legacyRiskText,
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
          ),
        ],
        if (formattedArgs != null) ...[
          const SizedBox(height: 10),
          Text(
            '待批准的参数',
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: kb.fgMuted,
            ),
          ),
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.45),
              borderRadius: kb.borderRadiusTile,
              border: Border.all(color: kb.hairline, width: 0.5),
            ),
            child: SelectableText(
              formattedArgs,
              style: kb.monoTextStyle(fontSize: 12, height: 1.5, color: kb.fg),
            ),
          ),
        ],
        if (result.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text(
            '服务返回',
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: kb.fgMuted,
            ),
          ),
          const SizedBox(height: 6),
          if (text is List)
            for (final block in text.whereType<String>()) SelectableText(block),
          if (structured != null)
            SelectableText(kbFormatPrettyJson(structured)),
          for (final resource in agentList(result['resources']))
            if (resource['uri'] case final String uri)
              SelectableText(
                '${resource['title'] ?? resource['name'] ?? ''} · $uri',
              ),
        ],
      ],
    );
  }
}

class AgentProposalReviewDifferenceView extends StatelessWidget {
  const AgentProposalReviewDifferenceView({
    super.key,
    required this.detail,
    required this.cachedBlockChanges,
  });

  final Map<String, dynamic> detail;
  final List<VersionBlockChange>? cachedBlockChanges;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final before = extractProposalEditorDoc(detail['beforeContent']);
    final after = extractProposalEditorDoc(detail['afterContent']);
    final changes = before == null || after == null ? null : cachedBlockChanges;

    return ListView(
      padding: const EdgeInsets.all(14),
      children: <Widget>[
        if (detail['beforeTitle'] != detail['afterTitle'])
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: kb.glassSolid,
              borderRadius: kb.borderRadiusTile,
              border: Border.all(color: kb.rimFlat, width: 0.5),
              boxShadow: kb.shadowGlass,
            ),
            child: SelectableText(
              '${detail['beforeTitle'] ?? ''} → ${detail['afterTitle'] ?? ''}',
              style: kb.uiTextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
          ),
        if (changes == null) ...<Widget>[
          DocumentDiffBlockLine(
            marker: '-',
            text: '${detail['beforeMarkdown'] ?? ''}',
            bg: kb.dangerTint,
            accent: kb.danger,
            strike: true,
          ),
          const SizedBox(height: 8),
          DocumentDiffBlockLine(
            marker: '+',
            text: '${detail['afterMarkdown'] ?? ''}',
            bg: kb.successTint,
            accent: kb.success,
          ),
        ] else if (changes.isEmpty)
          const KbEmptyState(icon: LucideIcons.check, title: '正文没有变化')
        else
          for (final change in changes)
            DocumentBlockDiffCard(
              change: change,
              badgeTone: change.kind.contains('删') || change.kind.contains('移除')
                  ? KbStatusTone.danger
                  : change.kind.contains('增')
                  ? KbStatusTone.success
                  : KbStatusTone.primary,
            ),
      ],
    );
  }
}
