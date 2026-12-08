import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_task_deliveries.dart';
import 'agent_ui_kit.dart';

String? agentServiceActionTitle(Map<String, dynamic>? detail) {
  final service = detail?['beforeTitle'];
  if (service is! String || service.isEmpty) return null;
  final raw = detail?['afterMarkdown'];
  if (raw is! String) return service;
  Object? parsed;
  try {
    parsed = jsonDecode(raw);
  } on FormatException {
    return service;
  }
  if (parsed is! Map<String, dynamic>) return service;
  final repository = switch ((
    parsed['owner'],
    parsed['repo'],
    parsed['repository'],
  )) {
    (final String owner, final String repo, _)
        when owner.isNotEmpty && repo.isNotEmpty =>
      '$owner/$repo',
    (_, _, final String repo) when repo.isNotEmpty => repo,
    _ => null,
  };
  if (repository == null) return service;
  final issue = parsed['issue_number'] is int
      ? ' #${parsed['issue_number']}'
      : '';
  return switch ((service.split(' / ').last, parsed['method'])) {
    ('create_issue', _) ||
    ('issue_write', 'create') => '在 $repository 创建 Issue',
    ('update_issue', _) ||
    ('issue_write', 'update') => '在 $repository 更新 Issue$issue',
    ('add_issue_comment', _) => '在 $repository 为 Issue$issue 添加评论',
    _ => '$service · $repository',
  };
}

class AgentTaskProposalSummary extends StatefulWidget {
  const AgentTaskProposalSummary({
    super.key,
    required this.proposal,
    required this.onTap,
    this.articleTitle,
    this.onOpenArticle,
    required this.loadDetail,
  });

  final Map<String, dynamic> proposal;
  final VoidCallback onTap;
  final String? articleTitle;
  final VoidCallback? onOpenArticle;
  final Future<Map<String, dynamic>> Function(String) loadDetail;

  @override
  State<AgentTaskProposalSummary> createState() =>
      _AgentTaskProposalSummaryState();
}

class _AgentTaskProposalSummaryState extends State<AgentTaskProposalSummary> {
  bool _hovered = false;
  Future<Map<String, dynamic>>? _detail;

  void _loadAction() {
    final proposal = widget.proposal;
    _detail =
        ((proposal['kind'] == 'mcp_action' &&
                    proposal['status'] == 'pending') ||
                (appliedArticleRef(proposal) != null &&
                    widget.articleTitle == null)) &&
            proposal['id'] is String
        ? widget.loadDetail(proposal['id'] as String)
        : null;
  }

  @override
  void initState() {
    super.initState();
    _loadAction();
  }

  @override
  void didUpdateWidget(AgentTaskProposalSummary oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.proposal['id'] != widget.proposal['id'] ||
        oldWidget.proposal['digest'] != widget.proposal['digest'] ||
        oldWidget.proposal['status'] != widget.proposal['status'] ||
        oldWidget.articleTitle != widget.articleTitle) {
      _loadAction();
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final proposal = widget.proposal;
    final ref = appliedArticleRef(proposal);
    final meta =
        const {'document_create', 'document_edit'}.contains(proposal['kind']) &&
            proposal['status'] == 'applied' &&
            ref == null
        ? (label: '回执待核对', tone: KbStatusTone.warning)
        : agentProposalStatusMeta(proposal['status']);
    final kind = proposal['kind'];
    final isDocument = kind == 'document_create' || kind == 'document_edit';
    final icon = switch (kind) {
      'document_create' || 'document_edit' => LucideIcons.filePenLine,
      'capture_create' || 'capture_note' => LucideIcons.inbox,
      'mcp_action' => LucideIcons.plug,
      'system_action' => LucideIcons.slidersHorizontal,
      _ => LucideIcons.shieldCheck,
    };
    final pending = proposal['status'] == 'pending';
    final summary = '${proposal['summary'] ?? '提案'}';
    final action = switch (kind) {
      'document_create' => '新建文章',
      'document_edit' => '修改文章',
      'capture_note' => '写入收集箱',
      'mcp_action' => '外部服务操作',
      'system_action' => '系统操作',
      _ => '操作提案',
    };
    if (ref != null) {
      return DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: kb.borderRadiusTile,
          boxShadow: kb.shadowGlass,
        ),
        child: Material(
          color: kb.glassSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusTile,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: Row(
            children: [
              Expanded(
                child: InkWell(
                  onTap: widget.onOpenArticle ?? widget.onTap,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 13,
                    ),
                    child: Row(
                      children: [
                        Icon(LucideIcons.fileText, size: 20, color: kb.amber),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              FutureBuilder<Map<String, dynamic>>(
                                future: _detail,
                                builder: (context, snapshot) {
                                  final confirmed = agentMap(
                                    snapshot.data?['proposal'],
                                  );
                                  final verified =
                                      confirmed['id'] == proposal['id'] &&
                                      confirmed['digest'] ==
                                          proposal['digest'] &&
                                      agentWorkRefKey(
                                            appliedArticleRef(confirmed) ?? {},
                                          ) ==
                                          agentWorkRefKey(ref);
                                  final title = verified
                                      ? (snapshot.data?['afterTitle'])
                                      : null;
                                  return Text(
                                    widget.articleTitle ??
                                        (title is String &&
                                                title.trim().isNotEmpty
                                            ? title
                                            : summary),
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb.uiTextStyle(
                                      fontSize: 14.5,
                                      fontWeight: FontWeight.w600,
                                      color: kb.ink,
                                    ),
                                  );
                                },
                              ),
                              Text(
                                '${kind == 'document_create' ? '已创建文章' : '已更新文章'} · v${ref['revision']}',
                                style: kb.tabularTextStyle(
                                  fontSize: 12,
                                  color: kb.ink2,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              if (proposal['autoApproved'] == true)
                const Padding(
                  padding: EdgeInsets.only(right: 4),
                  child: KbStatusPill(
                    label: 'Bypass',
                    tone: KbStatusTone.warning,
                    padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  ),
                ),
              PopupMenuButton<String>(
                tooltip: '文章操作',
                icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.ink2),
                onSelected: (_) => widget.onTap(),
                itemBuilder: (menuContext) => [
                  kbPopupMenuItem<String>(
                    menuContext,
                    value: 'review',
                    icon: LucideIcons.fileDiff,
                    label: '查看本次变更',
                  ),
                ],
              ),
            ],
          ),
        ),
      );
    }
    final preview = proposal['preview'] is String
        ? (proposal['preview'] as String).trim()
        : null;
    final diffStats = _extractProposalDiffCounts(proposal);
    final baseRevision = proposal['baseRevision'];
    final showRevision =
        kind == 'document_edit' && baseRevision is int && baseRevision > 0;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusTile,
        child: InkWell(
          borderRadius: kb.borderRadiusTile,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: _hovered
                  ? Color.alphaBlend(kb.hover, kb.glassSolid)
                  : kb.glassSolid,
              borderRadius: kb.borderRadiusTile,
              border: Border.all(color: kb.rimFlat, width: 0.5),
              boxShadow: kb.shadowGlass,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    SizedBox(
                      width: 28,
                      child: Center(
                        child: Icon(
                          pending ? LucideIcons.shieldQuestion : icon,
                          size: 19,
                          color: pending ? kb.amber : kb.ink2,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          FutureBuilder<Map<String, dynamic>>(
                            future: _detail,
                            builder: (context, snapshot) {
                              final verified = agentMap(
                                snapshot.data?['proposal'],
                              );
                              final title =
                                  _detail != null &&
                                      verified['id'] == proposal['id'] &&
                                      verified['digest'] == proposal['digest']
                                  ? agentServiceActionTitle(snapshot.data)
                                  : null;
                              return Text(
                                title ?? summary,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w600,
                                  height: 1.35,
                                  color: kb.fg,
                                ),
                              );
                            },
                          ),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              Text(
                                action,
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  color: kb.fgMuted,
                                ),
                              ),
                              KbStatusPill(
                                label: meta.label,
                                tone: pending
                                    ? KbStatusTone.primary
                                    : meta.tone,
                                showDot: pending,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                              ),
                              if (proposal['autoApproved'] == true)
                                const KbStatusPill(
                                  label: 'Bypass',
                                  tone: KbStatusTone.warning,
                                  padding: EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                ),
                              if (showRevision)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.well,
                                    borderRadius: kb.borderRadiusFull,
                                  ),
                                  child: Text(
                                    'v$baseRevision',
                                    style: kb.monoTextStyle(
                                      fontSize: 11,
                                      height: 1.2,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                              if (diffStats != null && diffStats.added > 0)
                                KbDiffStatPill(
                                  label: '+${diffStats.added}',
                                  added: true,
                                ),
                              if (diffStats != null && diffStats.removed > 0)
                                KbDiffStatPill(
                                  label: '-${diffStats.removed}',
                                  added: false,
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (pending)
                      ShadButton(
                        size: ShadButtonSize.sm,
                        onPressed: widget.onTap,
                        child: Text(
                          isDocument
                              ? '查看差异'
                              : kind == 'mcp_action'
                              ? '查看参数'
                              : '审阅',
                        ),
                      )
                    else
                      Icon(
                        LucideIcons.chevronRight,
                        size: 16,
                        color: _hovered ? kb.fgMuted : kb.fgFaint,
                      ),
                  ],
                ),
                if (preview != null && preview.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: kb.well.withValues(alpha: 0.5),
                      borderRadius: kb.borderRadiusRibbon,
                    ),
                    child: Text(
                      preview,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.45,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

({int added, int removed})? _extractProposalDiffCounts(
  Map<String, dynamic> proposal,
) {
  final preview = proposal['preview'];
  if (preview is String && preview.isNotEmpty) {
    var added = 0;
    var removed = 0;
    for (final line in preview.split(RegExp(r'\r?\n'))) {
      if (line.startsWith('+') && !line.startsWith('+++')) {
        added++;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        removed++;
      }
    }
    if (added > 0 || removed > 0) return (added: added, removed: removed);
  }
  return null;
}
