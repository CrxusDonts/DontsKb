// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

class AgentUserInputCard extends StatefulWidget {
  const AgentUserInputCard({
    super.key,
    required this.controller,
    required this.proposal,
    this.initialDetail,
  });

  final AgentController controller;
  final Map<String, dynamic> proposal;
  final Map<String, dynamic>? initialDetail;

  @override
  State<AgentUserInputCard> createState() => _AgentUserInputCardState();
}

class _AgentUserInputCardState extends State<AgentUserInputCard> {
  final _selections = <String, Set<String>>{};
  final _customTexts = <String, String>{};
  Map<String, dynamic>? _detail;
  String? _loadError, _actionError, _validationError;
  bool _loading = false, _busy = false;
  int _readGeneration = 0;

  Map<String, dynamic> get _proposal =>
      _detail == null ? widget.proposal : agentMap(_detail!['proposal']);
  String get _id => widget.proposal['id'] as String;
  bool get _pending => widget.controller.hasPendingDecision(_id);

  @override
  void initState() {
    super.initState();
    _detail = widget.initialDetail;
    if (_detail == null) _load();
  }

  @override
  void didUpdateWidget(covariant AgentUserInputCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_busy) return;
    final latest = widget.proposal;
    if ((latest['status'] != oldWidget.proposal['status'] &&
            latest['status'] != _proposal['status']) ||
        latest['digest'] != oldWidget.proposal['digest']) {
      _load();
    }
  }

  Future<void> _load() async {
    final generation = ++_readGeneration;
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final detail = await widget.controller.proposal(_id);
      if (!mounted || generation != _readGeneration) return;
      setState(() => _detail = detail);
    } catch (e) {
      if (!mounted || generation != _readGeneration) return;
      setState(() => _loadError = '无法读取确认问题：$e');
    } finally {
      if (mounted && generation == _readGeneration) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _run(Future<Map<String, dynamic>?> Function() operation) async {
    if (_loading || _busy) return;
    setState(() {
      _busy = true;
      _actionError = null;
      _validationError = null;
    });
    try {
      final updated = await operation();
      if (!mounted) return;
      setState(() {
        if (updated != null) _detail = updated;
        if (_pending) _actionError = '尚无正式回执，请核实原操作。';
      });
    } catch (e) {
      if (mounted) setState(() => _actionError = '无法核实结果：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _decide(
    String action, {
    bool skipped = false,
    List<Map<String, dynamic>>? answers,
  }) {
    if (_pending || _proposal['status'] != 'pending') return;
    _run(() async {
      final proposal = _proposal;
      await widget.controller.decide(
        proposal,
        action,
        skipped: skipped,
        answers: answers,
      );
      if (_pending) return null;
      try {
        return await widget.controller.proposal(_id);
      } catch (e) {
        if (mounted) setState(() => _loadError = '无法读取确认回执：$e');
        return null;
      }
    });
  }

  void _submit(List<Map<String, dynamic>> questions) {
    final answers = <Map<String, dynamic>>[];
    for (final (index, question) in questions.indexed) {
      final id = question['id'] as String;
      final selected = _selections[id] ?? const <String>{};
      final custom = _customTexts[id]?.trim() ?? '';
      if (custom.length > 1000) {
        setState(() => _validationError = '第 ${index + 1} 题的补充说明超过长度限制。');
        return;
      }
      if (selected.isEmpty && custom.isEmpty) {
        if (question['required'] == true) {
          setState(
            () => _validationError = '请先完成第 ${index + 1} 题，或点击“跳过，由助手决定”。',
          );
          return;
        }
        continue;
      }
      answers.add({
        'questionId': id,
        'selectedOptionIds': selected.toList(),
        if (custom.isNotEmpty) 'customText': custom,
      });
    }
    _decide('respond', answers: answers);
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final proposal = _proposal;
    final input = agentMap(_detail?['userInput']);
    final questions = agentList(input['questions']);
    final response = agentMap(input['response']);
    final status = proposal['status'];
    final interactive =
        status == 'pending' && response.isEmpty && questions.isNotEmpty;
    final canEdit = !_busy && !_loading && !_pending && _loadError == null;
    final (statusLabel, statusTone) = switch (status) {
      'applied' => ('已回复', KbStatusTone.success),
      'rejected' => ('已取消任务', KbStatusTone.neutral),
      'expired' => ('已过期', KbStatusTone.neutral),
      'cancelled' => ('已取消', KbStatusTone.neutral),
      'conflicted' => ('已冲突', KbStatusTone.danger),
      'unknown' => ('结果未知', KbStatusTone.warning),
      'executing' => ('正在处理', KbStatusTone.primary),
      _ => ('等待回复', KbStatusTone.warning),
    };

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusGroup,
        border: Border.all(
          color: status == 'pending'
              ? kb.warning.withValues(alpha: 0.45)
              : kb.line,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(LucideIcons.circleHelp, size: 16, color: kb.primary),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '${input['title'] ?? proposal['summary'] ?? '向用户确认'}',
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    color: kb.fg,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              KbStatusPill(
                label: statusLabel,
                tone: statusTone,
                showDot: status == 'pending',
              ),
            ],
          ),
          if (input['context'] case final String contextText) ...<Widget>[
            const SizedBox(height: 6),
            Text(
              contextText,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                height: 1.5,
                color: kb.fgMuted,
              ),
            ),
          ],
          if (_loading)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                '正在读取确认问题…',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          if (_loadError case final error?) ...<Widget>[
            AgentStatusBanner(
              message: error,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.only(top: 8),
              action: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _busy ? null : _load,
                child: const Text('重新读取'),
              ),
            ),
          ],
          if (response.isNotEmpty)
            _response(questions, response)
          else if (interactive) ...<Widget>[
            for (final question in questions) _question(question, canEdit),
            if (_validationError case final error?)
              Semantics(
                liveRegion: true,
                child: AgentStatusBanner(
                  message: error,
                  tone: KbStatusTone.danger,
                  margin: const EdgeInsets.only(top: 8),
                ),
              ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: <Widget>[
                ShadButton(
                  size: ShadButtonSize.sm,
                  onPressed: canEdit ? () => _submit(questions) : null,
                  child: const Text('提交回复并继续'),
                ),
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: canEdit
                      ? () => _decide('respond', skipped: true)
                      : null,
                  child: const Text('跳过，由助手决定'),
                ),
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: canEdit ? () => _decide('reject') : null,
                  child: const Text('取消任务'),
                ),
              ],
            ),
          ],
          if (_actionError case final error?)
            Semantics(
              liveRegion: true,
              child: AgentStatusBanner(
                message: error,
                tone: KbStatusTone.danger,
                margin: const EdgeInsets.only(top: 8),
              ),
            ),
          if (_pending || status == 'unknown' || status == 'executing')
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(
                spacing: 8,
                children: <Widget>[
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: _busy || _loading
                        ? null
                        : () => _run(
                            () => widget.controller.checkDecision(proposal),
                          ),
                    child: const Text('核实结果'),
                  ),
                  if (_pending && status == 'pending')
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _busy || _loading
                          ? null
                          : () => _run(
                              () => widget.controller.retryDecision(proposal),
                            ),
                      child: const Text('重试原操作'),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _question(Map<String, dynamic> question, bool enabled) {
    final kb = context.kb;
    final id = question['id'] as String;
    final multiple = question['selectionMode'] == 'multiple';
    final options = agentList(question['options']);
    final prompt = '${question['prompt']}';
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            '$prompt${question['required'] == true ? ' *' : ''}',
            style: kb.uiTextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: kb.fg,
            ),
          ),
          const SizedBox(height: 4),
          for (final option in options)
            _option(id, option, enabled: enabled, multiple: multiple),
          if (question['allowCustomInput'] == true)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: TextFormField(
                key: ValueKey(id),
                initialValue: _customTexts[id],
                enabled: enabled,
                maxLength: 1000,
                minLines: options.isEmpty ? 2 : 1,
                maxLines: 4,
                decoration: InputDecoration(
                  labelText: '补充说明',
                  hintText: question['customInputPlaceholder'] as String?,
                  counterText: '',
                ),
                onChanged: (value) => setState(() {
                  _customTexts[id] = value;
                  _validationError = null;
                }),
              ),
            ),
        ],
      ),
    );
  }

  Widget _option(
    String questionId,
    Map<String, dynamic> option, {
    required bool enabled,
    required bool multiple,
  }) {
    final kb = context.kb;
    final id = option['id'] as String;
    final checked = _selections[questionId]?.contains(id) ?? false;
    final description = option['description'] as String?;

    void toggle() => setState(() {
      final selected = _selections.putIfAbsent(questionId, () => <String>{});
      _validationError = null;
      if (checked) {
        selected.remove(id);
      } else {
        if (!multiple) selected.clear();
        selected.add(id);
      }
    });

    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Material(
        color: checked ? kb.tint : kb.paper,
        borderRadius: kb.borderRadiusCard,
        child: InkWell(
          borderRadius: kb.borderRadiusCard,
          onTap: enabled ? toggle : null,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              borderRadius: kb.borderRadiusCard,
              border: Border.all(
                color: checked ? kb.primary.withValues(alpha: 0.45) : kb.line,
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(top: 1),
                  child: Icon(
                    multiple
                        ? (checked
                              ? LucideIcons.squareCheck
                              : LucideIcons.square)
                        : (checked
                              ? LucideIcons.circleDot
                              : LucideIcons.circle),
                    size: 16,
                    color: checked ? kb.primary : kb.fgFaint,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Wrap(
                        spacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          Text(
                            '${option['label']}',
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: checked
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: kb.fg,
                            ),
                          ),
                          if (option['recommended'] == true)
                            const ShadBadge(child: Text('推荐')),
                        ],
                      ),
                      if (description != null) ...<Widget>[
                        const SizedBox(height: 2),
                        Text(
                          description,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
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

  Widget _response(
    List<Map<String, dynamic>> questions,
    Map<String, dynamic> response,
  ) {
    final kb = context.kb;
    final answers = {
      for (final answer in agentList(response['answers']))
        answer['questionId']: answer,
    };
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (response['skipped'] == true)
            Text(
              '已跳过确认，交由助手结合上下文自行决定。',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
            )
          else
            for (final question in questions)
              _recordedAnswer(question, agentMap(answers[question['id']])),
        ],
      ),
    );
  }

  Widget _recordedAnswer(
    Map<String, dynamic> question,
    Map<String, dynamic> answer,
  ) {
    final kb = context.kb;
    final labels = {
      for (final option in agentList(question['options']))
        option['id']: '${option['label']}',
    };
    final selected = answer['selectedOptionIds'];
    final custom = (answer['customText'] as String?)?.trim();
    final text = <String>[
      if (selected is List && selected.isNotEmpty)
        selected.map((id) => labels[id] ?? '$id').join('、'),
      if (custom != null && custom.isNotEmpty) custom,
    ];
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            '${question['prompt']}',
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fgMuted,
            ),
          ),
          SelectableText(
            text.isEmpty ? '未作答' : text.join(' · '),
            style: kb.uiTextStyle(fontSize: 13, color: kb.fg),
          ),
        ],
      ),
    );
  }
}
