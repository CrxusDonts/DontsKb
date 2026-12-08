import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_system_action_model.dart';
import 'agent_ui_kit.dart';

export 'agent_system_action_model.dart';

class AgentSystemActionCard extends StatefulWidget {
  const AgentSystemActionCard({
    super.key,
    required this.controller,
    required this.proposal,
    this.initialDetail,
    this.onOpenWorkRef,
    this.onOpenDocument,
    this.onOpenCapture,
    this.onApplied,
  });

  final AgentController controller;
  final Map<String, dynamic> proposal;
  final Map<String, dynamic>? initialDetail;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef;
  final ValueChanged<String>? onOpenDocument;
  final ValueChanged<String>? onOpenCapture;
  final ValueChanged<String?>? onApplied;

  @override
  State<AgentSystemActionCard> createState() => _AgentSystemActionCardState();
}

class _AgentSystemActionCardState extends State<AgentSystemActionCard> {
  Map<String, dynamic> _detail = {};
  String? _error;
  bool _busy = true;
  bool _reportedApplied = false;
  int _generation = 0;
  Object? _initialOwner;
  late final bool Function()? _sessionGuard;

  bool _isActive(int generation) =>
      mounted &&
      generation == _generation &&
      widget.controller.goalOwner?.call() == _initialOwner &&
      (_sessionGuard == null || _sessionGuard());

  Map<String, dynamic> get _proposal => _detail['proposal'] is Map
      ? agentMap(_detail['proposal'])
      : widget.proposal;
  AgentSystemActionDetail? get _systemAction =>
      AgentSystemActionDetail.tryFromJson(_detail['systemAction']);
  String get _id => widget.proposal['id'] as String;
  bool get _unknown => widget.controller.hasPendingDecision(_id);

  @override
  void initState() {
    super.initState();
    _initialOwner = widget.controller.goalOwner?.call();
    final guard = widget.controller.api.sessionGuard();
    _sessionGuard = guard() ? guard : null;
    unawaited(_load(widget.initialDetail));
  }

  @override
  void didUpdateWidget(covariant AgentSystemActionCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.proposal['id'] != oldWidget.proposal['id'] ||
        widget.proposal['status'] != oldWidget.proposal['status'] ||
        widget.proposal['digest'] != oldWidget.proposal['digest']) {
      if (widget.proposal['id'] != oldWidget.proposal['id']) {
        _reportedApplied = false;
      }
      unawaited(_load());
    }
  }

  Future<void> _load([Map<String, dynamic>? initial]) async {
    final generation = ++_generation;
    try {
      final detail = initial ?? await widget.controller.proposal(_id);
      if (!_isActive(generation)) return;
      final proposal = agentMap(detail['proposal']);
      if (proposal['id'] != _id || proposal['kind'] != 'system_action') {
        throw StateError('系统操作提案已变更。');
      }
      setState(() {
        _detail = detail;
        _error = null;
      });
    } catch (_) {
      if (_isActive(generation)) {
        setState(() => _error = '无法读取操作详情，请重新读取。');
      }
    } finally {
      if (_isActive(generation)) setState(() => _busy = false);
    }
  }

  void _reportAppliedIfNeeded() {
    if (_reportedApplied) return;
    _reportedApplied = true;
    widget.onApplied?.call(_systemAction?.domain);
  }

  Future<void> _decide(String action) async {
    if (_busy || !_isActive(_generation)) return;
    final generation = ++_generation;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (action == 'check' || action == 'retry') {
        final detail = action == 'retry'
            ? await widget.controller.retryDecision(_proposal)
            : await widget.controller.checkDecision(_proposal);
        if (!_isActive(generation)) return;
        setState(() => _detail = detail);
        if (_proposal['status'] == 'applied' && _proposal['receipt'] is Map) {
          _reportAppliedIfNeeded();
        }
      } else {
        final applied = await widget.controller.decide(_proposal, action);
        if (!_isActive(generation)) return;
        if (applied) _reportAppliedIfNeeded();
        if (_unknown) {
          setState(() => _error = '结果尚未确认，请检查或重试原决定。');
          return;
        }
        await _load();
        if (mounted &&
            _proposal['status'] == 'applied' &&
            _proposal['receipt'] is Map) {
          _reportAppliedIfNeeded();
        }
      }
    } catch (_) {
      if (_isActive(generation)) {
        setState(() => _error = '无法核实操作状态，请重试。');
      }
    } finally {
      if (mounted && (_sessionGuard == null || _sessionGuard())) {
        setState(() => _busy = false);
      }
    }
  }

  VoidCallback? _buildTargetOpenHandler(AgentSystemActionDetail action) {
    final ref = action.targetRef;
    if (ref == null) return null;
    final refType = ref['refType'];
    if (refType == 'document' &&
        ref['documentId'] is String &&
        (ref['documentId'] as String).isNotEmpty &&
        widget.onOpenDocument != null) {
      return () => widget.onOpenDocument!(ref['documentId'] as String);
    }
    if (refType == 'capture' &&
        ref['captureId'] is String &&
        (ref['captureId'] as String).isNotEmpty &&
        widget.onOpenCapture != null) {
      return () => widget.onOpenCapture!(ref['captureId'] as String);
    }
    return widget.onOpenWorkRef == null
        ? null
        : () => widget.onOpenWorkRef!(ref);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final proposal = _proposal;
    final status = proposal['status'];
    final pending = status == 'pending';
    final autoApproved = proposal['autoApproved'] == true;
    final action = _systemAction;
    final domain = action?.domain ?? 'workspace';
    final title =
        action?.title ?? kbNonEmptyString(proposal['summary']) ?? '系统操作';
    final summary = action?.summary ?? '';
    final riskMeta = action != null
        ? agentSystemActionRiskMeta(action.riskLevel)
        : null;
    final statusMeta = agentProposalStatusMeta(status);
    final explicitApproval = action?.requiresExplicitApproval == true;
    final highEmphasis = explicitApproval || action?.riskLevel == 'high';
    final onOpenTarget = action == null ? null : _buildTargetOpenHandler(action);
    final targetDisplay =
        action?.targetLabel ??
        (action?.targetRef?['refType'] == 'document'
            ? '关联文章'
            : action?.targetRef?['refType'] == 'capture'
            ? '关联收集卡片'
            : null);

    return DecoratedBox(
      key: ValueKey('agent-system-action-card-$_id'),
      decoration: BoxDecoration(
        color: kb.glassSolid,
        border: Border.all(
          color: pending && highEmphasis
              ? kb.danger.withValues(alpha: 0.45)
              : kb.rimFlat,
          width: pending && highEmphasis ? 1 : 0.5,
        ),
        borderRadius: kb.borderRadiusTile,
        boxShadow: kb.shadowGlass,
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Icon(
                    pending && highEmphasis
                        ? LucideIcons.shieldAlert
                        : agentSystemActionDomainIcon(domain),
                    size: 18,
                    color: pending && highEmphasis
                        ? kb.danger
                        : pending
                        ? kb.amber
                        : kb.ink2,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        title,
                        style: kb.uiTextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          height: 1.35,
                          color: kb.ink,
                        ),
                      ),
                      const SizedBox(height: 5),
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          Text(
                            agentSystemActionDomainLabel(domain),
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
                            ),
                          ),
                          if (riskMeta != null)
                            KbStatusPill(
                              key: ValueKey(
                                'agent-system-action-risk-${action!.riskLevel}',
                              ),
                              label: riskMeta.label,
                              tone: riskMeta.tone,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 2,
                              ),
                            ),
                          KbStatusPill(
                            label: statusMeta.label,
                            tone: pending
                                ? KbStatusTone.primary
                                : statusMeta.tone,
                            showDot: pending,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                          ),
                          if (autoApproved)
                            const KbStatusPill(
                              key: ValueKey('agent-system-action-bypass'),
                              label: 'Bypass',
                              tone: KbStatusTone.warning,
                              padding: EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 2,
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (pending && explicitApproval) ...<Widget>[
              const SizedBox(height: 10),
              Container(
                key: const ValueKey('agent-system-action-explicit-approval'),
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: kb.dangerTint,
                  borderRadius: kb.borderRadiusRibbon,
                ),
                child: Row(
                  children: <Widget>[
                    Icon(LucideIcons.shieldAlert, size: 14, color: kb.danger),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '对外公开操作 · 即使处于自动执行模式仍需人工确认',
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                          color: kb.danger,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            if (summary.isNotEmpty) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                summary,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  height: 1.5,
                  color: kb.fgMuted,
                ),
              ),
            ],
            if (targetDisplay != null) ...<Widget>[
              const SizedBox(height: 8),
              Align(
                alignment: Alignment.centerLeft,
                child: Material(
                  color: kb.well,
                  borderRadius: kb.borderRadiusRibbon,
                  child: InkWell(
                    key: const ValueKey('agent-system-action-target'),
                    borderRadius: kb.borderRadiusRibbon,
                    onTap: onOpenTarget,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 5,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Icon(
                            agentSystemActionDomainIcon(domain),
                            size: 12.5,
                            color: kb.fgMuted,
                          ),
                          const SizedBox(width: 5),
                          Flexible(
                            child: Text(
                              targetDisplay,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                                color: onOpenTarget != null
                                    ? kb.primary
                                    : kb.ink,
                              ),
                            ),
                          ),
                          if (onOpenTarget != null) ...<Widget>[
                            const SizedBox(width: 4),
                            Icon(
                              LucideIcons.arrowUpRight,
                              size: 12,
                              color: kb.primary,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
            if (action != null && action.changes.isNotEmpty) ...<Widget>[
              const SizedBox(height: 10),
              AgentSystemActionChangesList(changes: action.changes),
            ],
            if (!pending) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                switch (status) {
                  'applied' =>
                    autoApproved ? '已由自动执行模式应用，原任务继续执行。' : '已确认执行，原任务继续执行。',
                  'rejected' => '已拒绝，原任务继续执行。',
                  _ => '此操作提案已失效。',
                },
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ] else if (action != null) ...<Widget>[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                alignment: WrapAlignment.end,
                children: <Widget>[
                  if (!_unknown) ...[
                    ShadButton.ghost(
                      key: const ValueKey('agent-system-action-reject'),
                      size: ShadButtonSize.sm,
                      onPressed: _busy ? null : () => _decide('reject'),
                      child: const Text('拒绝'),
                    ),
                    if (highEmphasis)
                      ShadButton.destructive(
                        key: const ValueKey('agent-system-action-confirm'),
                        size: ShadButtonSize.sm,
                        onPressed: _busy ? null : () => _decide('confirm'),
                        child: Text(explicitApproval ? '确认公开执行' : '确认执行'),
                      )
                    else
                      ShadButton(
                        key: const ValueKey('agent-system-action-confirm'),
                        size: ShadButtonSize.sm,
                        onPressed: _busy ? null : () => _decide('confirm'),
                        child: const Text('确认'),
                      ),
                  ] else ...[
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _busy ? null : () => _decide('check'),
                      child: const Text('检查结果'),
                    ),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _busy ? null : () => _decide('retry'),
                      child: const Text('重试原决定'),
                    ),
                  ],
                ],
              ),
            ],
            if (_busy) ...<Widget>[
              const SizedBox(height: 8),
              const KbLoadingStatus('正在读取操作详情…'),
            ],
            if (_error case final String error) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                error,
                style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
              ),
              if (!_busy && action == null)
                Align(
                  alignment: Alignment.centerLeft,
                  child: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    onPressed: () => _load(),
                    child: const Text('重新读取'),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
