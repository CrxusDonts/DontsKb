import 'dart:convert';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/asset_service.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../documents/document_version_comparison.dart';
import 'agent_controller.dart';
import 'agent_proposal_artifact_report.dart';
import 'agent_task_proposal_summary.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

enum _ReviewSection { preview, difference, artifacts }

/// Split-view Document Diff & Proposal Review canvas:
/// - Clean header with document icon, title, version pill, `+N -M` counts,
///   and segmented `差异对比 | 全文预览` switcher.
/// - Soft moss-green / rose diff lines with `+` / `-` gutter indicators.
/// - Sticky bottom bar with `让助手调整…`, `放弃提案`, and primary terracotta
///   `确认写入文章` CTA while preserving all immutable verification boundaries.
class AgentProposalReview extends StatefulWidget {
  const AgentProposalReview({
    super.key,
    required this.controller,
    required this.proposal,
    required this.isScopeCurrent,
    required this.onClose,
    this.initialDetail,
    this.beforeDocumentWrite,
    this.onBusinessApplied,
    this.onOpenDocument,
    this.onAdjust,
    this.diagramBlockId,
    this.embedded = false,
  });

  final AgentController controller;
  final Map<String, dynamic> proposal;
  final Map<String, dynamic>? initialDetail;
  final bool Function() isScopeCurrent;
  final VoidCallback onClose;
  final Future<bool> Function(String)? beforeDocumentWrite;
  final VoidCallback? onBusinessApplied;
  final ValueChanged<String>? onOpenDocument;
  final VoidCallback? onAdjust;
  final String? diagramBlockId;
  final bool embedded;

  @override
  State<AgentProposalReview> createState() => _AgentProposalReviewState();
}

class _AgentProposalReviewState extends State<AgentProposalReview> {
  Map<String, dynamic>? _detail;
  String? _error;
  int _request = 0;
  int _previewAttempt = 0;
  bool _reading = false, _busy = false;
  _ReviewSection _section = _ReviewSection.preview;
  late final _assets = AssetService(widget.controller.api);
  final _artifactFailures = <String>{};
  bool _assetsReady = false, _previewReady = false, _previewFailed = false;
  bool _reportedApplied = false;
  bool _verifyRequired = false;

  String get _id => widget.proposal['id'] as String;
  Map<String, dynamic> get _proposal =>
      _detail == null ? widget.proposal : agentMap(_detail!['proposal']);
  bool get _current => mounted && widget.isScopeCurrent();

  @override
  void initState() {
    super.initState();
    _read(initial: widget.initialDetail);
  }

  @override
  void didUpdateWidget(covariant AgentProposalReview oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_busy &&
        (widget.proposal['status'] != oldWidget.proposal['status'] ||
            widget.proposal['digest'] != oldWidget.proposal['digest'])) {
      _read();
    }
  }

  bool _accepts(Map<String, dynamic> detail) {
    final proposal = agentMap(detail['proposal']);
    return proposal['id'] == _id &&
        proposal['taskId'] == widget.proposal['taskId'] &&
        proposal['goalRevision'] == widget.proposal['goalRevision'];
  }

  Future<void> _read({Map<String, dynamic>? initial}) async {
    if (!_current) return;
    final request = ++_request;
    setState(() {
      _reading = true;
      _error = null;
      if (_previewFailed) {
        _previewAttempt++;
        _previewReady = _previewFailed = false;
        _section = _ReviewSection.preview;
      }
    });
    try {
      final detail = initial ?? await widget.controller.proposal(_id);
      if (!_current || request != _request) return;
      if (!_accepts(detail)) throw StateError('提案已变更');
      await _show(detail, request);
    } catch (_) {
      if (_current && request == _request) {
        setState(() {
          _detail = null;
          _error = '无法读取完整提案，请重试。';
        });
      }
    } finally {
      if (_current && request == _request) setState(() => _reading = false);
    }
  }

  Future<void> _show(Map<String, dynamic> detail, int request) async {
    final sameCandidate =
        _detail != null &&
        agentMap(detail['proposal'])['digest'] == _proposal['digest'];
    setState(() {
      _detail = detail;
      _verifyRequired = false;
      _artifactFailures.clear();
      if (!sameCandidate) {
        _section = _ReviewSection.preview;
        _previewReady = _previewFailed = false;
      }
      if (_section == _ReviewSection.artifacts &&
          agentList(detail['artifacts']).isEmpty) {
        _section = _ReviewSection.preview;
      }
      _assetsReady = false;
    });
    if (_proposal['status'] != 'pending') return;
    final reports = agentList(detail['artifacts']);
    if (reports.any(
      (report) =>
          !const {'ready', 'bound'}.contains(report['status']) ||
          report['sourceAssetId'] is! String ||
          (report['sourceAssetId'] as String).isEmpty,
    )) {
      setState(() => _error = '作品校验未通过，请检查报告后重新读取。');
      return;
    }
    final pages = {
      for (final report in reports)
        for (final page in agentList(report['pages'])) page['assetId'],
    };
    if (pages.any((id) => id is! String || id.isEmpty)) {
      setState(() => _error = '作品预览信息不完整，请重新读取提案。');
      return;
    }
    try {
      final candidate = widget.diagramBlockId == null
          ? detail['afterContent']
          : _diagramDocument(detail['afterContent'], widget.diagramBlockId!);
      final ids = _assetIds([candidate, detail['artifacts']]);
      for (final id in ids) {
        if (!_current || request != _request) return;
        final bytes = await _assets.read(id);
        if (!_current || request != _request) return;
        if (bytes.isEmpty) throw StateError('附件为空');
        if (pages.contains(id)) {
          await verifyArtifactPage(bytes);
        }
      }
      if (_current && request == _request) setState(() => _assetsReady = true);
    } catch (_) {
      if (_current && request == _request) {
        setState(() => _error = '附件无法读取，请重新读取提案。');
      }
    }
  }

  Future<void> _decide(String action, {bool retry = false}) async {
    if (_busy || !_current || _reading || _detail == null) return;
    final proposal = _proposal;
    final request = ++_request;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if ((action == 'confirm' || retry) &&
          proposal['kind'] == 'document_edit' &&
          !(await widget.beforeDocumentWrite?.call('${proposal['targetId']}') ??
              false)) {
        return;
      }
      if (!_current || request != _request) return;
      final Map<String, dynamic> detail;
      if (action == 'confirm' || action == 'reject') {
        final applied = await widget.controller.decide(proposal, action);
        if (!_current || request != _request) return;
        if (applied) _reportApplied();
        if (widget.controller.hasPendingDecision(_id)) {
          setState(() => _error = '结果未知，请核实后继续。');
          return;
        }
        detail = await widget.controller.proposal(_id);
      } else {
        detail = retry
            ? await widget.controller.retryDecision(proposal)
            : await widget.controller.checkDecision(proposal);
      }
      if (!_current || request != _request) return;
      if (!_accepts(detail)) throw StateError('提案已变更');
      await _show(detail, request);
      if (!_current || request != _request) return;
      if (_proposal['status'] == 'applied' && _proposal['receipt'] is Map) {
        _reportApplied();
      }
      if (_proposal['status'] == 'pending' &&
          widget.controller.hasPendingDecision(_id)) {
        setState(() => _error = '尚无正式回执，请稍后再次核实。');
      }
    } catch (_) {
      if (_current && request == _request) {
        setState(() {
          _verifyRequired = true;
          _error = '无法核实提案状态，请重新读取后继续。';
        });
      }
    } finally {
      if (_current && request == _request) setState(() => _busy = false);
    }
  }

  void _reportApplied() {
    if (_reportedApplied) return;
    _reportedApplied = true;
    widget.onBusinessApplied?.call();
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final proposal = _proposal;
    final detail = _detail;
    final create = proposal['kind'] == 'document_create';
    final edit = proposal['kind'] == 'document_edit';
    final mcpAction = proposal['kind'] == 'mcp_action';
    final status = proposal['status'];
    final pending = status == 'pending';
    final unknown = widget.controller.hasPendingDecision(_id);
    final receipt = agentMap(proposal['receipt']);
    final diagram = widget.diagramBlockId;
    final native = diagram == null
        ? _editor(detail?['afterContent'])
        : _diagramDocument(detail?['afterContent'], diagram);
    final validPreview =
        (diagram == null && detail?['afterContent'] == null) ||
        (native != null && _previewReady);
    final enabled = _current && !_reading && !_busy && detail != null;
    final reports = agentList(detail?['artifacts']);
    final statusMeta = agentProposalStatusMeta(status);
    final baseRevision = proposal['baseRevision'];
    final versionLabel = create
        ? '新文章'
        : edit && baseRevision is int && baseRevision > 0
        ? 'v$baseRevision'
        : null;
    final diffStats = detail != null && edit && diagram == null
        ? _computeDetailDiffCounts(detail)
        : null;

    return ColoredBox(
      color: kb.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 10, 8),
            child: Row(
              children: <Widget>[
                Icon(
                  create || edit
                      ? LucideIcons.fileDiff
                      : LucideIcons.shieldCheck,
                  size: 16,
                  color: kb.primary,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Row(
                    children: <Widget>[
                      Flexible(
                        child: Text(
                          mcpAction
                              ? agentServiceActionTitle(detail) ??
                                    '${proposal['summary'] ?? '外部服务操作'}'
                              : '${detail?['afterTitle'] ?? proposal['summary'] ?? '提案'}',
                          style: kb.uiTextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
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
                              fontSize: 11,
                              height: 1.2,
                              color: kb.fgMuted,
                            ),
                          ),
                        ),
                      ],
                      if (diffStats != null && diffStats.added > 0) ...<Widget>[
                        const SizedBox(width: 6),
                        _ReviewStatPill(
                          label: '+${diffStats.added}',
                          added: true,
                        ),
                      ],
                      if (diffStats != null &&
                          diffStats.removed > 0) ...<Widget>[
                        const SizedBox(width: 4),
                        _ReviewStatPill(
                          label: '-${diffStats.removed}',
                          added: false,
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: widget.onClose,
                  child: Text(widget.embedded ? '返回产物' : '关闭'),
                ),
              ],
            ),
          ),
          Divider(height: 1, color: kb.line),
          if (_reading || _busy)
            const AgentLoadingPlaceholder(
              lines: 1,
              padding: EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            ),
          if (_error case final message?)
            AgentStatusBanner(
              message: message,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            ),
          if ((edit || reports.isNotEmpty) && detail != null)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              decoration: BoxDecoration(
                color: kb.panel,
                border: Border(bottom: BorderSide(color: kb.line)),
              ),
              child: Center(
                child: ShadTabs<_ReviewSection>(
                  value: _section,
                  onChanged: (value) => setState(() => _section = value),
                  tabs: diagram != null
                      ? <ShadTab<_ReviewSection>>[
                          const ShadTab<_ReviewSection>(
                            value: _ReviewSection.preview,
                            child: Text('修改后'),
                          ),
                          if (edit)
                            const ShadTab<_ReviewSection>(
                              value: _ReviewSection.difference,
                              child: Text('原图'),
                            ),
                          if (reports.isNotEmpty)
                            const ShadTab<_ReviewSection>(
                              value: _ReviewSection.artifacts,
                              child: Text('作品校验'),
                            ),
                        ]
                      : <ShadTab<_ReviewSection>>[
                          if (edit)
                            const ShadTab<_ReviewSection>(
                              value: _ReviewSection.difference,
                              child: Text('差异对比'),
                            ),
                          const ShadTab<_ReviewSection>(
                            value: _ReviewSection.preview,
                            child: Text('全文预览'),
                          ),
                          if (reports.isNotEmpty)
                            const ShadTab<_ReviewSection>(
                              value: _ReviewSection.artifacts,
                              child: Text('作品校验'),
                            ),
                        ],
                ),
              ),
            ),
          Expanded(
            child: detail == null
                ? Center(
                    child: _reading
                        ? const Padding(
                            padding: EdgeInsets.all(24),
                            child: AgentLoadingPlaceholder(lines: 3),
                          )
                        : const KbEmptyState(
                            icon: LucideIcons.fileDiff,
                            title: '暂无提案内容',
                          ),
                  )
                : _section == _ReviewSection.artifacts
                ? _artifactReports(reports)
                : _section == _ReviewSection.difference && diagram != null
                ? _originalDiagram(detail, diagram)
                : mcpAction
                ? _mcpAction(detail, receipt)
                : _section == _ReviewSection.difference || (!create && !edit)
                ? _difference(detail)
                : _preview(detail, native),
          ),
          Divider(height: 1, color: kb.line),
          Container(
            color: kb.panel,
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    KbStatusPill(
                      label: statusMeta.label,
                      tone: statusMeta.tone,
                      showDot: pending,
                    ),
                    if (receipt.isNotEmpty) ...<Widget>[
                      const SizedBox(width: 8),
                      Expanded(
                        child: SelectableText(
                          mcpAction
                              ? '已收到外部服务回执'
                              : '回执：${receipt['action']} · ${receipt['targetId']} · 修订 ${receipt['revision']}',
                          style: kb.monoTextStyle(
                            fontSize: 11.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                if (mcpAction && status == 'unknown')
                  const Padding(
                    padding: EdgeInsets.only(top: 6),
                    child: Text('请到外部服务核对结果。'),
                  ),
                if (pending && edit && widget.beforeDocumentWrite == null)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      '请从支持文章编辑状态检查的入口确认。',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.warning),
                    ),
                  ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        if ((create || edit) &&
                            widget.onAdjust != null &&
                            (pending || status == 'conflicted'))
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: enabled && !unknown && !_verifyRequired
                                ? widget.onAdjust
                                : null,
                            child: Text(pending ? '让助手调整…' : '重新准备'),
                          ),
                        if (_error != null || _previewFailed)
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: _reading || _busy ? null : _read,
                            child: const Text('重新读取'),
                          ),
                        if (receipt['targetId'] is String &&
                            widget.onOpenDocument != null &&
                            (edit || create))
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: !_current
                                ? null
                                : () {
                                    widget.onClose();
                                    widget.onOpenDocument!(
                                      receipt['targetId'] as String,
                                    );
                                  },
                            leading: const Icon(
                              LucideIcons.externalLink,
                              size: 13,
                            ),
                            child: const Text('打开文章'),
                          ),
                        if (unknown ||
                            status == 'unknown' ||
                            status == 'executing')
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: enabled ? () => _decide('check') : null,
                            child: const Text('核实结果'),
                          ),
                        if (pending &&
                            unknown &&
                            proposal['kind'] != 'mcp_action')
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: enabled
                                ? () => _decide('check', retry: true)
                                : null,
                            child: const Text('重试原操作'),
                          ),
                      ],
                    ),
                    if (pending && !unknown)
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: enabled && !_verifyRequired
                                ? () => _decide('reject')
                                : null,
                            child: Text(
                              '放弃提案',
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w500,
                                color: kb.fgMuted,
                              ),
                            ),
                          ),
                          ShadButton(
                            size: ShadButtonSize.sm,
                            onPressed:
                                enabled &&
                                    !_verifyRequired &&
                                    _assetsReady &&
                                    _artifactFailures.isEmpty &&
                                    validPreview &&
                                    (!edit ||
                                        widget.beforeDocumentWrite != null)
                                ? () => _decide('confirm')
                                : null,
                            child: Text(create || edit ? '确认写入文章' : '确认执行'),
                          ),
                        ],
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _preview(Map<String, dynamic> detail, Map<String, dynamic>? native) {
    if (native != null) {
      return _readOnlyPreview(native, candidate: true);
    }
    if (widget.diagramBlockId != null) {
      return const Center(child: Text('无法读取候选图表，请重新生成提案。'));
    }
    return ListView(
      padding: const EdgeInsets.all(14),
      children: <Widget>[
        if (detail['afterContent'] != null)
          const AgentStatusBanner(
            message: '完整正文无法显示，请重新生成提案后再确认。',
            tone: KbStatusTone.warning,
            margin: EdgeInsets.only(bottom: 8),
          ),
        SelectableText('${detail['afterMarkdown'] ?? ''}'),
        for (final warning in agentList(detail['warnings']))
          if (warning['desc'] case final String message)
            AgentStatusBanner(
              message: message,
              tone: KbStatusTone.warning,
              margin: const EdgeInsets.only(top: 8),
            ),
      ],
    );
  }

  Widget _originalDiagram(Map<String, dynamic> detail, String blockId) {
    final document = _diagramDocument(detail['beforeContent'], blockId);
    return document == null
        ? const Center(child: Text('原图暂时无法读取。'))
        : _readOnlyPreview(document, candidate: false);
  }

  Widget _artifactReports(List<Map<String, dynamic>> reports) {
    final request = _request;
    return ListView(
      padding: const EdgeInsets.all(10),
      children: <Widget>[
        for (final report in reports)
          AgentProposalArtifactReport(
            key: ValueKey((
              request,
              report['artifactId'],
              report['artifactVersion'],
            )),
            report: report,
            assets: _assets,
            onResourceFailure: (key, failed) {
              if (!_current ||
                  request != _request ||
                  _artifactFailures.contains(key) == failed) {
                return;
              }
              setState(() {
                if (failed) {
                  _artifactFailures.add(key);
                } else {
                  _artifactFailures.remove(key);
                }
              });
            },
          ),
      ],
    );
  }

  Widget _readOnlyPreview(
    Map<String, dynamic> document, {
    required bool candidate,
  }) => EditorView(
    key: ValueKey((_id, _proposal['digest'], _previewAttempt, candidate)),
    documentId: '$_id:${_proposal['digest']}:${candidate ? 'after' : 'before'}',
    content: document,
    readOnly: true,
    onChanged: (_) {},
    onAvailabilityChanged: !candidate
        ? null
        : (ready) {
            if (_current) {
              setState(() {
                _previewReady = ready;
                _previewFailed = !ready;
              });
            }
          },
  );

  Widget _mcpAction(Map<String, dynamic> detail, Map<String, dynamic> receipt) {
    final result = agentMap(receipt['externalResult']);
    final text = result['text'];
    final structured = result['structuredContent'];
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        if (detail['beforeTitle'] case final String service)
          SelectableText('执行操作 · $service'),
        if (detail['beforeMarkdown'] case final String risk
            when risk.isNotEmpty)
          Text(risk),
        if (detail['afterMarkdown'] case final String args) ...[
          const SizedBox(height: 8),
          const Text('待批准的参数'),
          SelectableText(args),
        ],
        if (result.isNotEmpty) ...[
          const SizedBox(height: 12),
          const Text('服务返回'),
          if (text is List)
            for (final block in text.whereType<String>()) SelectableText(block),
          if (structured != null)
            SelectableText(
              const JsonEncoder.withIndent('  ').convert(structured),
            ),
          for (final resource in agentList(result['resources']))
            if (resource['uri'] case final String uri)
              SelectableText(
                '${resource['title'] ?? resource['name'] ?? ''} · $uri',
              ),
        ],
      ],
    );
  }

  Widget _difference(Map<String, dynamic> detail) {
    final kb = context.kb;
    final before = _editor(detail['beforeContent']);
    final after = _editor(detail['afterContent']);
    final changes = before == null || after == null
        ? null
        : compareDocumentBlocks(before, after);

    return ListView(
      padding: const EdgeInsets.all(14),
      children: <Widget>[
        if (detail['beforeTitle'] != detail['afterTitle'])
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: kb.paper,
              borderRadius: kb.borderRadiusCard,
              boxShadow: kb.shadowCard,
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
          _diffBlock(
            kb,
            marker: '-',
            text: '${detail['beforeMarkdown'] ?? ''}',
            bg: kb.dangerTint,
            accent: kb.danger,
            strike: true,
          ),
          const SizedBox(height: 8),
          _diffBlock(
            kb,
            marker: '+',
            text: '${detail['afterMarkdown'] ?? ''}',
            bg: kb.successTint,
            accent: kb.success,
          ),
        ] else if (changes.isEmpty)
          const KbEmptyState(icon: LucideIcons.check, title: '正文没有变化')
        else
          for (final change in changes)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              decoration: BoxDecoration(
                color: kb.paper,
                borderRadius: kb.borderRadiusCard,
                boxShadow: kb.shadowCard,
              ),
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Align(
                    alignment: Alignment.centerLeft,
                    child: KbStatusPill(
                      label: change.kind,
                      tone:
                          change.kind.contains('删') ||
                              change.kind.contains('移除')
                          ? KbStatusTone.danger
                          : change.kind.contains('增')
                          ? KbStatusTone.success
                          : KbStatusTone.primary,
                    ),
                  ),
                  if (change.before case final node?) ...<Widget>[
                    const SizedBox(height: 8),
                    _diffBlock(
                      kb,
                      marker: '-',
                      text: versionBlockText(node),
                      bg: kb.dangerTint,
                      accent: kb.danger,
                      strike: true,
                    ),
                  ],
                  if (change.after case final node?) ...<Widget>[
                    const SizedBox(height: 6),
                    _diffBlock(
                      kb,
                      marker: '+',
                      text: versionBlockText(node),
                      bg: kb.successTint,
                      accent: kb.success,
                    ),
                  ],
                ],
              ),
            ),
      ],
    );
  }

  Widget _diffBlock(
    KbTokens kb, {
    required String marker,
    required String text,
    required Color bg,
    required Color accent,
    bool strike = false,
  }) {
    return Container(
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusMenuItem,
        border: Border(left: BorderSide(color: accent, width: 3)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 14,
            child: Text(
              marker,
              style: kb.monoTextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                height: 1.55,
                color: accent,
              ),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: SelectableText(
              text,
              style: kb
                  .uiTextStyle(fontSize: 13, height: 1.55, color: kb.fg)
                  .copyWith(
                    decoration: strike ? TextDecoration.lineThrough : null,
                    decorationColor: accent,
                  ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ReviewStatPill extends StatelessWidget {
  const _ReviewStatPill({required this.label, required this.added});

  final String label;
  final bool added;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = added ? kb.successTint : kb.dangerTint;
    final fg = added ? kb.success : kb.danger;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 5.5, vertical: 1.5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(5),
      ),
      child: Text(
        label,
        style: kb.monoTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          height: 1.2,
          color: fg,
        ),
      ),
    );
  }
}

({int added, int removed})? _computeDetailDiffCounts(
  Map<String, dynamic> detail,
) {
  final before = _editor(detail['beforeContent']);
  final after = _editor(detail['afterContent']);
  if (before != null && after != null) {
    final changes = compareDocumentBlocks(before, after);
    var added = 0;
    var removed = 0;
    for (final change in changes) {
      if (change.after != null) added++;
      if (change.before != null) removed++;
    }
    if (added > 0 || removed > 0) return (added: added, removed: removed);
    return null;
  }
  final beforeText = (detail['beforeMarkdown'] as String? ?? '').trim();
  final afterText = (detail['afterMarkdown'] as String? ?? '').trim();
  if (beforeText == afterText) return null;
  final beforeLines = beforeText.isEmpty
      ? const <String>[]
      : beforeText.split(RegExp(r'\r?\n'));
  final afterLines = afterText.isEmpty
      ? const <String>[]
      : afterText.split(RegExp(r'\r?\n'));
  final beforeSet = beforeLines.toSet();
  final afterSet = afterLines.toSet();
  final added = afterLines.where((line) => !beforeSet.contains(line)).length;
  final removed = beforeLines.where((line) => !afterSet.contains(line)).length;
  if (added == 0 && removed == 0) {
    return (added: afterLines.length, removed: beforeLines.length);
  }
  return (added: added, removed: removed);
}

Map<String, dynamic>? _editor(Object? value) {
  final editor = agentMap(agentMap(value)['editor']);
  return editor['type'] == 'doc' ? editor : null;
}

Map<String, dynamic>? _diagramDocument(Object? value, String blockId) {
  if (agentMap(value)['schemaVersion'] != 4) return null;
  final document = _editor(value);
  if (document == null) return null;
  Map<String, dynamic>? find(Map<String, dynamic> node) {
    if (node['type'] == 'diagram' &&
        agentMap(node['attrs'])['blockId'] == blockId) {
      return node;
    }
    for (final child in agentList(node['content'])) {
      if (find(child) case final match?) return match;
    }
    return null;
  }

  final block = find(document);
  return block == null
      ? null
      : {
          ...document,
          'content': [block],
        };
}

Set<String> _assetIds(Object? value) {
  final ids = <String>{};
  void visit(Object? node) {
    if (node is List) {
      node.forEach(visit);
    } else if (node is Map) {
      for (final MapEntry(:key, :value) in node.entries) {
        if (key is String &&
            (key == 'assetId' || key.endsWith('AssetId')) &&
            value is String &&
            value.isNotEmpty) {
          ids.add(value);
        } else {
          visit(value);
        }
      }
    }
  }

  visit(value);
  return ids;
}
