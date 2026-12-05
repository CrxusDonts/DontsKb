import 'dart:typed_data';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import '../documents/document_version_comparison.dart';
import 'agent_controller.dart';
import 'agent_proposal_artifact_report.dart';
import 'agent_proposal_review_chrome.dart';
import 'agent_proposal_review_footer.dart';
import 'agent_proposal_review_helpers.dart';
import 'agent_proposal_review_views.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_cache.dart';

/// Split-view Document Diff & Proposal Review canvas:
/// - Embedded inside the workspace pane without a duplicate top header or
///   redundant back button; keeps standalone dialog header when `!embedded`.
/// - Keeps preview [EditorView] and diff view alive via [IndexedStack] so tab
///   switches never stall preview readiness or rebuild platform WebViews.
/// - Pre-verifies proposal attachments in parallel batches with shared memory
///   caching and renders a collapsible `附带作品 (N)` tray docked above footer.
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
  ({int added, int removed})? _cachedDiffStats;
  List<VersionBlockChange>? _cachedBlockChanges;
  String? _error;
  int _request = 0;
  int _previewAttempt = 0;
  bool _reading = false;
  bool _verifyingAssets = false;
  bool _busy = false;
  bool _artifactsExpanded = false;
  AgentProposalReviewSection _section = AgentProposalReviewSection.preview;
  late final _assets = AssetService(widget.controller.api);
  late final _cache = AgentAssetMemoryCache.forApi(widget.controller.api);
  final Map<String, Uint8List> _verifiedAssetBytes = {};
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
        _section = AgentProposalReviewSection.preview;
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
          _cachedDiffStats = null;
          _cachedBlockChanges = null;
          _verifyingAssets = false;
          _error = '无法读取完整提案，请重试。';
        });
      }
    } finally {
      if (_current && request == _request) setState(() => _reading = false);
    }
  }

  void _updateComputedDiff(Map<String, dynamic> detail) {
    final proposal = agentMap(detail['proposal']);
    final isEdit = proposal['kind'] == 'document_edit';
    final before = extractProposalEditorDoc(detail['beforeContent']);
    final after = extractProposalEditorDoc(detail['afterContent']);
    _cachedBlockChanges = before == null || after == null
        ? null
        : compareDocumentBlocks(before, after);
    _cachedDiffStats = isEdit && widget.diagramBlockId == null
        ? computeProposalDetailDiffCounts(
            detail,
            cachedChanges: _cachedBlockChanges,
          )
        : null;
  }

  Future<void> _show(Map<String, dynamic> detail, int request) async {
    final proposal = agentMap(detail['proposal']);
    final status = proposal['status'];
    final sameCandidate =
        _detail != null && proposal['digest'] == _proposal['digest'];
    final reports = agentList(detail['artifacts']);
    final hasBlockingArtifact = reports.any(artifactReportHasBlockingAlert);
    _updateComputedDiff(detail);
    setState(() {
      _detail = detail;
      _verifyRequired = false;
      _artifactFailures.clear();
      _verifiedAssetBytes.clear();
      if (!sameCandidate) {
        _section = AgentProposalReviewSection.preview;
        _previewReady = _previewFailed = false;
      }
      _artifactsExpanded = status == 'pending' && hasBlockingArtifact;
      _assetsReady = status != 'pending';
      _verifyingAssets = false;
    });
    if (status != 'pending') return;
    final verification = await verifyProposalPendingAssets(
      detail: detail,
      reports: reports,
      diagramBlockId: widget.diagramBlockId,
      assets: _assets,
      cache: _cache,
      verifiedAssetBytes: _verifiedAssetBytes,
      isActive: () => _current && request == _request,
      onStartVerifying: () => setState(() => _verifyingAssets = true),
    );
    if (!_current || request != _request) return;
    setState(() {
      _verifyingAssets = false;
      _assetsReady = verification.ready;
      if (verification.error != null) _error = verification.error;
      if (verification.expandArtifacts) _artifactsExpanded = true;
    });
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

  void _handlePreviewAvailability(bool ready) {
    if (_current) {
      setState(() {
        _previewReady = ready;
        _previewFailed = !ready;
      });
    }
  }

  void _handleArtifactResourceFailure(int request, String key, bool failed) {
    if (!_current || request != _request) return;
    final alreadyFailed = _artifactFailures.contains(key);
    if (alreadyFailed == failed && (!failed || _artifactsExpanded)) {
      return;
    }
    setState(() {
      if (failed) {
        _artifactFailures.add(key);
        _artifactsExpanded = true;
      } else {
        _artifactFailures.remove(key);
      }
    });
  }

  Widget _buildOriginalDiagram(Map<String, dynamic> detail, String blockId) {
    final document = extractProposalDiagramDoc(
      detail['beforeContent'],
      blockId,
    );
    return document == null
        ? const KbEmptyState(icon: LucideIcons.imageOff, title: '原图暂时无法读取')
        : AgentProposalReadOnlyEditor(
            proposalId: _id,
            digest: _proposal['digest'],
            previewAttempt: _previewAttempt,
            document: document,
            candidate: false,
          );
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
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
    final applied = status == 'applied';
    final unknown = widget.controller.hasPendingDecision(_id);
    final receipt = agentMap(proposal['receipt']);
    final diagram = widget.diagramBlockId;
    final native = diagram == null
        ? extractProposalEditorDoc(detail?['afterContent'])
        : extractProposalDiagramDoc(detail?['afterContent'], diagram);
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
    final diffStats = _cachedDiffStats;
    final request = _request;

    return ColoredBox(
      color: kb.readingSurfaceSolid,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (!widget.embedded) ...<Widget>[
            AgentProposalReviewStandaloneHeader(
              proposal: proposal,
              detail: detail,
              create: create,
              edit: edit,
              mcpAction: mcpAction,
              versionLabel: versionLabel,
              diffStats: edit ? null : diffStats,
              onClose: widget.onClose,
            ),
            Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          ],
          if (_error case final message?)
            KbBanner(
              message: message,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _reading || _busy ? null : _read,
                child: const Text('重新读取'),
              ),
              rounded: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
          if (edit && detail != null)
            AgentProposalReviewInlineViewBar(
              section: _section,
              diagram: diagram,
              diffStats: diffStats,
              onChanged: (next) => setState(() => _section = next),
            ),
          Expanded(
            child: detail == null
                ? AgentProposalReviewDetailPlaceholder(
                    reading: _reading,
                    hasError: _error != null,
                    busy: _busy,
                    onRetry: _read,
                  )
                : mcpAction
                ? AgentProposalReviewMcpActionView(
                    detail: detail,
                    receipt: receipt,
                  )
                : edit
                ? IndexedStack(
                    index: _section == AgentProposalReviewSection.preview
                        ? 0
                        : 1,
                    children: [
                      AgentProposalReviewPreview(
                        proposalId: _id,
                        digest: proposal['digest'],
                        previewAttempt: _previewAttempt,
                        detail: detail,
                        native: native,
                        diagramBlockId: diagram,
                        onAvailabilityChanged: _handlePreviewAvailability,
                      ),
                      diagram != null
                          ? _buildOriginalDiagram(detail, diagram)
                          : AgentProposalReviewDifferenceView(
                              detail: detail,
                              cachedBlockChanges: _cachedBlockChanges,
                            ),
                    ],
                  )
                : create
                ? AgentProposalReviewPreview(
                    proposalId: _id,
                    digest: proposal['digest'],
                    previewAttempt: _previewAttempt,
                    detail: detail,
                    native: native,
                    diagramBlockId: diagram,
                    onAvailabilityChanged: _handlePreviewAvailability,
                  )
                : AgentProposalReviewDifferenceView(
                    detail: detail,
                    cachedBlockChanges: _cachedBlockChanges,
                  ),
          ),
          if (detail != null && reports.isNotEmpty)
            AgentProposalReviewArtifactsTray(
              request: request,
              reports: reports,
              proposalStatus: status,
              assets: _assets,
              verifiedAssetBytes: _verifiedAssetBytes,
              expanded: _artifactsExpanded,
              hasArtifactFailures: _artifactFailures.isNotEmpty,
              onToggleExpanded: () =>
                  setState(() => _artifactsExpanded = !_artifactsExpanded),
              onResourceFailure: (key, failed) =>
                  _handleArtifactResourceFailure(request, key, failed),
            ),
          Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          AgentProposalReviewFooter(
            proposal: proposal,
            status: status,
            statusMeta: statusMeta,
            pending: pending,
            applied: applied,
            unknown: unknown,
            receipt: receipt,
            create: create,
            edit: edit,
            mcpAction: mcpAction,
            native: native,
            validPreview: validPreview,
            enabled: enabled,
            current: _current,
            reading: _reading,
            busy: _busy,
            verifyingAssets: _verifyingAssets,
            assetsReady: _assetsReady,
            previewReady: _previewReady,
            previewFailed: _previewFailed,
            verifyRequired: _verifyRequired,
            hasArtifactFailures: _artifactFailures.isNotEmpty,
            hasBeforeDocumentWrite: widget.beforeDocumentWrite != null,
            onClose: widget.onClose,
            onOpenDocument: widget.onOpenDocument,
            onAdjust: widget.onAdjust,
            onRead: _read,
            onDecide: _decide,
          ),
        ],
      ),
    );
  }
}
