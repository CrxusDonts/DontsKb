// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// Interactive progressive ASK Clarification Card (Linear / Claude benchmark):
/// - Single sleek `kb.surface` card (`maxWidth: 600`) with zero nested box clutter.
/// - Integrated compact header with step pill (`第 1 / N 题`) + `展开全部` /
///   `逐题作答` toggle (`ValueKey('agent-ask-toggle-all')`) defaulting to focused
///   single-question step mode.
/// - Clean divided option rows inside one grouped `kb.paper` container with
///   `1..9` keycap hints and `推荐` micro-tag.
/// - Collapsed single-line `+` custom-input trigger that expands smoothly on
///   tap/focus (or direct input box when `options.isEmpty`).
/// - Calm compact Q&A summary once `status == 'applied'`.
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
  final _customControllers = <String, TextEditingController>{};
  final _customFocusNodes = <String, FocusNode>{};
  final _cardFocusNode = FocusNode(debugLabel: 'agent-ask-card');
  Map<String, dynamic>? _detail;
  String? _loadError, _actionError, _validationError;
  bool _loading = false, _busy = false;
  bool _showAll = false;
  int _currentStep = 0;
  int _readGeneration = 0;

  Map<String, dynamic> get _proposal =>
      _detail == null ? widget.proposal : agentMap(_detail!['proposal']);
  String get _id => widget.proposal['id'] as String;
  bool get _pending => widget.controller.hasPendingDecision(_id);

  bool get _isEditingCustomInput =>
      _customFocusNodes.values.any((node) => node.hasFocus);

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

  @override
  void dispose() {
    for (final controller in _customControllers.values) {
      controller.dispose();
    }
    for (final node in _customFocusNodes.values) {
      node.dispose();
    }
    _cardFocusNode.dispose();
    super.dispose();
  }

  TextEditingController _controllerFor(String questionId) =>
      _customControllers.putIfAbsent(
        questionId,
        () => TextEditingController(text: _customTexts[questionId] ?? ''),
      );

  FocusNode _focusNodeFor(String questionId) =>
      _customFocusNodes.putIfAbsent(questionId, () {
        final node = FocusNode(debugLabel: 'ask-custom-$questionId');
        node.addListener(() {
          if (mounted) setState(() {});
        });
        return node;
      });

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

  bool _isQuestionAnswered(Map<String, dynamic> question) {
    final id = question['id'] as String;
    final selected = _selections[id] ?? const <String>{};
    final custom = _customTexts[id]?.trim() ?? '';
    return selected.isNotEmpty || custom.isNotEmpty;
  }

  void _toggleOption(
    Map<String, dynamic> question,
    String optionId, {
    bool requestCardFocus = true,
  }) {
    final id = question['id'] as String;
    final multiple = question['selectionMode'] == 'multiple';
    setState(() {
      final selected = _selections.putIfAbsent(id, () => <String>{});
      _validationError = null;
      if (selected.contains(optionId)) {
        selected.remove(optionId);
      } else {
        if (!multiple) selected.clear();
        selected.add(optionId);
      }
    });
    if (requestCardFocus) {
      _cardFocusNode.requestFocus();
    }
  }

  void _submit(List<Map<String, dynamic>> questions) {
    final answers = <Map<String, dynamic>>[];
    for (final (index, question) in questions.indexed) {
      final id = question['id'] as String;
      final selected = _selections[id] ?? const <String>{};
      final custom = _customTexts[id]?.trim() ?? '';
      if (custom.length > 1000) {
        setState(() {
          if (!_showAll && questions.length > 1) _currentStep = index;
          _validationError = '第 ${index + 1} 题的补充说明超过长度限制。';
        });
        return;
      }
      if (selected.isEmpty && custom.isEmpty) {
        if (question['required'] == true) {
          setState(() {
            if (!_showAll && questions.length > 1) _currentStep = index;
            _validationError = '请先完成第 ${index + 1} 题，或点击“跳过，由助手决定”。';
          });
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

  KeyEventResult _handleKeyEvent(
    KeyEvent event,
    List<Map<String, dynamic>> questions, {
    required bool interactive,
    required bool canEdit,
  }) {
    if (!interactive || !canEdit || event is! KeyDownEvent) {
      return KeyEventResult.ignored;
    }
    if (_isEditingCustomInput) return KeyEventResult.ignored;

    final key = event.logicalKey;
    final stepMode = !_showAll && questions.length > 1;
    final clampedStep = _currentStep.clamp(0, questions.length - 1);

    const digitKeys = <LogicalKeyboardKey>[
      LogicalKeyboardKey.digit1,
      LogicalKeyboardKey.digit2,
      LogicalKeyboardKey.digit3,
      LogicalKeyboardKey.digit4,
      LogicalKeyboardKey.digit5,
      LogicalKeyboardKey.digit6,
      LogicalKeyboardKey.digit7,
      LogicalKeyboardKey.digit8,
      LogicalKeyboardKey.digit9,
    ];
    final digitIndex = digitKeys.indexOf(key);
    if (digitIndex >= 0 && (stepMode || questions.length == 1)) {
      final question = questions[clampedStep];
      final options = agentList(question['options']);
      if (digitIndex < options.length) {
        final optionId = options[digitIndex]['id'];
        if (optionId is String) {
          _toggleOption(question, optionId, requestCardFocus: false);
          return KeyEventResult.handled;
        }
      }
    }

    if (key == LogicalKeyboardKey.enter ||
        key == LogicalKeyboardKey.numpadEnter) {
      if (stepMode && clampedStep < questions.length - 1) {
        setState(() {
          _currentStep = clampedStep + 1;
          _validationError = null;
        });
      } else {
        _submit(questions);
      }
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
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
    final multiQuestion = questions.length > 1;
    final stepMode = interactive && multiQuestion && !_showAll;
    final activeStep = questions.isEmpty
        ? 0
        : _currentStep.clamp(0, questions.length - 1);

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

    final titleText = '${input['title'] ?? proposal['summary'] ?? '需要你确认'}';
    final summaryText = proposal['summary'] is String
        ? (proposal['summary'] as String).trim()
        : '';
    final showSubtitle = summaryText.isNotEmpty && summaryText != titleText;
    final contextText = input['context'] is String
        ? (input['context'] as String).trim()
        : '';

    final isApplied = status == 'applied';

    return Focus(
      focusNode: _cardFocusNode,
      onKeyEvent: (_, event) => _handleKeyEvent(
        event,
        questions,
        interactive: interactive,
        canEdit: canEdit,
      ),
      child: Align(
        alignment: Alignment.centerLeft,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: Container(
            margin: const EdgeInsets.symmetric(vertical: 4),
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusDialog,
              boxShadow: kb.shadowSurface,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    18,
                    14,
                    18,
                    isApplied && response.isNotEmpty ? 8 : 10,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          if (isApplied)
                            Icon(
                              LucideIcons.circleCheck,
                              size: 13.5,
                              color: kb.success,
                            )
                          else
                            KbBreathingDot(
                              color: kb.accent,
                              size: 6.5,
                              breathing: status == 'pending',
                            ),
                          const SizedBox(width: 7),
                          Text(
                            isApplied ? '已确认' : '需要你的确认',
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: isApplied ? kb.success : kb.accentFg,
                            ),
                          ),
                          const Spacer(),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              if (interactive && multiQuestion) ...<Widget>[
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.subtle,
                                    borderRadius: kb.borderRadiusMenuItem,
                                  ),
                                  child: Text(
                                    stepMode
                                        ? '第 ${activeStep + 1} / ${questions.length} 题'
                                        : '共 ${questions.length} 题',
                                    style: kb.uiTextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w500,
                                      height: 1.2,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                                InkWell(
                                  key: const ValueKey('agent-ask-toggle-all'),
                                  borderRadius: kb.borderRadiusMenuItem,
                                  onTap: () => setState(() {
                                    _showAll = !_showAll;
                                    _validationError = null;
                                  }),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 6,
                                      vertical: 3,
                                    ),
                                    child: Text(
                                      _showAll ? '逐题作答' : '展开全部',
                                      style: kb.uiTextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w500,
                                        color: kb.accent,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                              KbStatusPill(
                                label: statusLabel,
                                tone: status == 'pending'
                                    ? KbStatusTone.primary
                                    : statusTone,
                                showDot: false,
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        titleText,
                        style: kb.uiTextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          height: 1.35,
                          color: kb.fg,
                        ),
                      ),
                      if (showSubtitle) ...<Widget>[
                        const SizedBox(height: 3),
                        Text(
                          summaryText,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            height: 1.45,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                Divider(height: 1, color: kb.line.withValues(alpha: 0.7)),
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    18,
                    isApplied && response.isNotEmpty ? 12 : 14,
                    18,
                    isApplied && response.isNotEmpty ? 14 : 16,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (contextText.isNotEmpty)
                        Text(
                          contextText,
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            height: 1.55,
                            color: kb.fgMuted,
                          ),
                        ),
                      if (_loading)
                        Padding(
                          padding: EdgeInsets.only(
                            top: contextText.isNotEmpty ? 8 : 0,
                          ),
                          child: Semantics(
                            label: '正在读取确认问题',
                            child: const ExcludeSemantics(
                              child: AgentLoadingPlaceholder(
                                lines: 3,
                                padding: EdgeInsets.symmetric(vertical: 4),
                              ),
                            ),
                          ),
                        ),
                      if (_loadError case final error?)
                        AgentStatusBanner(
                          message: error,
                          tone: KbStatusTone.danger,
                          margin: EdgeInsets.only(
                            top: contextText.isNotEmpty || _loading ? 8 : 0,
                          ),
                          action: ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: _busy ? null : _load,
                            child: const Text('重新读取'),
                          ),
                        ),
                      if (response.isNotEmpty)
                        _response(
                          questions,
                          response,
                          topSpacing: contextText.isNotEmpty ? 8 : 0,
                        )
                      else if (interactive) ...<Widget>[
                        if (stepMode) ...<Widget>[
                          if (contextText.isNotEmpty) const SizedBox(height: 8),
                          _stepDots(questions, activeStep),
                          const SizedBox(height: 10),
                          _question(
                            questions[activeStep],
                            enabled: canEdit,
                            index: activeStep,
                            totalCount: questions.length,
                            showShortcuts: true,
                          ),
                        ] else
                          for (final (index, question)
                              in questions.indexed) ...<Widget>[
                            if (index > 0)
                              const SizedBox(height: 16)
                            else if (contextText.isNotEmpty)
                              const SizedBox(height: 10),
                            _question(
                              question,
                              enabled: canEdit,
                              index: index,
                              totalCount: questions.length,
                              showShortcuts: questions.length == 1,
                            ),
                          ],
                        if (_validationError case final error?)
                          Semantics(
                            liveRegion: true,
                            child: AgentStatusBanner(
                              message: error,
                              tone: KbStatusTone.danger,
                              margin: const EdgeInsets.only(top: 10),
                            ),
                          ),
                        _footer(
                          questions,
                          canEdit: canEdit,
                          stepMode: stepMode,
                          activeStep: activeStep,
                        ),
                      ],
                      if (_actionError case final error?)
                        Semantics(
                          liveRegion: true,
                          child: AgentStatusBanner(
                            message: error,
                            tone: KbStatusTone.danger,
                            margin: const EdgeInsets.only(top: 10),
                          ),
                        ),
                      if (_pending ||
                          status == 'unknown' ||
                          status == 'executing')
                        Padding(
                          padding: const EdgeInsets.only(top: 10),
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            children: <Widget>[
                              ShadButton.outline(
                                size: ShadButtonSize.sm,
                                onPressed: _busy || _loading
                                    ? null
                                    : () => _run(
                                        () => widget.controller.checkDecision(
                                          proposal,
                                        ),
                                      ),
                                child: const Text('核实结果'),
                              ),
                              if (_pending && status == 'pending')
                                ShadButton.outline(
                                  size: ShadButtonSize.sm,
                                  onPressed: _busy || _loading
                                      ? null
                                      : () => _run(
                                          () => widget.controller.retryDecision(
                                            proposal,
                                          ),
                                        ),
                                  child: const Text('重试原操作'),
                                ),
                            ],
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
    );
  }

  Widget _stepDots(List<Map<String, dynamic>> questions, int activeStep) {
    final kb = context.kb;
    return Row(
      children: <Widget>[
        for (var i = 0; i < questions.length; i++) ...<Widget>[
          if (i > 0) const SizedBox(width: 6),
          InkWell(
            key: ValueKey('agent-ask-step-dot-$i'),
            borderRadius: BorderRadius.circular(999),
            onTap: () => setState(() {
              _currentStep = i;
              _validationError = null;
            }),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                height: 5,
                width: i == activeStep ? 22 : 8,
                decoration: BoxDecoration(
                  color: i == activeStep
                      ? kb.primary
                      : _isQuestionAnswered(questions[i])
                      ? kb.success
                      : kb.lineStrong,
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _footer(
    List<Map<String, dynamic>> questions, {
    required bool canEdit,
    required bool stepMode,
    required int activeStep,
  }) {
    final kb = context.kb;
    final hasNext = stepMode && activeStep < questions.length - 1;
    final hasPrev = stepMode && activeStep > 0;

    return Container(
      margin: const EdgeInsets.only(top: 14),
      padding: const EdgeInsets.only(top: 12),
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: kb.line.withValues(alpha: 0.8))),
      ),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final leftActions = <Widget>[
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: canEdit
                  ? () => _decide('respond', skipped: true)
                  : null,
              child: Text(
                '跳过，由助手决定',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  color: kb.fgMuted,
                ),
              ),
            ),
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: canEdit ? () => _decide('reject') : null,
              child: Text(
                '取消任务',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  color: kb.fgMuted,
                ),
              ),
            ),
          ];
          final rightActions = <Widget>[
            if (hasPrev)
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: canEdit
                    ? () => setState(() {
                        _currentStep = activeStep - 1;
                        _validationError = null;
                      })
                    : null,
                child: const Text('上一题'),
              ),
            if (hasNext)
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: canEdit
                    ? () => setState(() {
                        _currentStep = activeStep + 1;
                        _validationError = null;
                      })
                    : null,
                child: const Text('下一题 →'),
              )
            else
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: canEdit ? () => _submit(questions) : null,
                child: const Text('提交回复并继续'),
              ),
          ];

          if (constraints.maxWidth < 430) {
            return Wrap(
              spacing: 8,
              runSpacing: 6,
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: <Widget>[...rightActions, ...leftActions],
            );
          }

          return Row(
            children: <Widget>[
              Wrap(
                spacing: 4,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: leftActions,
              ),
              const Spacer(),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: rightActions,
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _question(
    Map<String, dynamic> question, {
    required bool enabled,
    required int index,
    required int totalCount,
    required bool showShortcuts,
  }) {
    final kb = context.kb;
    final id = question['id'] as String;
    final multiple = question['selectionMode'] == 'multiple';
    final requiredQuestion = question['required'] == true;
    final options = agentList(question['options']);
    final prompt = '${question['prompt']}';
    final description = question['description'] is String
        ? (question['description'] as String).trim()
        : '';
    final rawPlaceholder = (question['customInputPlaceholder'] as String?)
        ?.trim();
    final placeholder = rawPlaceholder != null && rawPlaceholder.isNotEmpty
        ? rawPlaceholder
        : '其他要求或补充说明…';
    final metaParts = <String>[
      if (multiple) '可多选',
      if (!requiredQuestion) '选填',
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: <Widget>[
            Expanded(
              child: Text.rich(
                TextSpan(
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    height: 1.45,
                    color: kb.fg,
                  ),
                  children: <InlineSpan>[
                    if (totalCount > 1) TextSpan(text: '${index + 1}. '),
                    TextSpan(text: prompt),
                    if (requiredQuestion)
                      TextSpan(
                        text: ' *',
                        style: kb.uiTextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: kb.primary,
                        ),
                      ),
                  ],
                ),
              ),
            ),
            if (metaParts.isNotEmpty) ...<Widget>[
              const SizedBox(width: 8),
              Text(
                metaParts.join(' · '),
                style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
              ),
            ],
          ],
        ),
        if (description.isNotEmpty) ...<Widget>[
          const SizedBox(height: 3),
          Text(
            description,
            style: kb.uiTextStyle(
              fontSize: 12,
              height: 1.45,
              color: kb.fgMuted,
            ),
          ),
        ],
        if (options.isNotEmpty) ...<Widget>[
          const SizedBox(height: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              for (final (optionIndex, option) in options.indexed) ...<Widget>[
                if (optionIndex > 0)
                  Divider(
                    height: 1,
                    thickness: 1,
                    color: kb.line.withValues(alpha: 0.65),
                  ),
                _OptionTile(
                  option: option,
                  checked: _selections[id]?.contains(option['id']) ?? false,
                  enabled: enabled,
                  multiple: multiple,
                  shortcutLabel: showShortcuts && optionIndex < 9
                      ? '${optionIndex + 1}'
                      : null,
                  onTap: () => _toggleOption(question, option['id'] as String),
                ),
              ],
              if (question['allowCustomInput'] == true) ...<Widget>[
                Divider(
                  height: 1,
                  thickness: 1,
                  color: kb.line.withValues(alpha: 0.65),
                ),
                _inlineCustomInputRow(
                  questionId: id,
                  placeholder: placeholder,
                  enabled: enabled,
                  hasOptions: true,
                ),
              ],
            ],
          ),
        ] else if (question['allowCustomInput'] == true)
          _inlineCustomInputRow(
            questionId: id,
            placeholder: placeholder,
            enabled: enabled,
            hasOptions: false,
          ),
      ],
    );
  }

  Widget _inlineCustomInputRow({
    required String questionId,
    required String placeholder,
    required bool enabled,
    required bool hasOptions,
  }) {
    final kb = context.kb;
    final controller = _controllerFor(questionId);
    final focusNode = _focusNodeFor(questionId);
    final active = focusNode.hasFocus || controller.text.trim().isNotEmpty;

    final field = AnimatedSize(
      duration: KbMotion.fastOf(context),
      curve: KbMotion.curve,
      alignment: Alignment.topCenter,
      child: Row(
        crossAxisAlignment: active || !hasOptions
            ? CrossAxisAlignment.start
            : CrossAxisAlignment.center,
        children: <Widget>[
          Padding(
            padding: EdgeInsets.only(top: active || !hasOptions ? 6 : 0),
            child: Icon(
              active || !hasOptions ? LucideIcons.pencil : LucideIcons.plus,
              size: 13.5,
              color: focusNode.hasFocus ? kb.primary : kb.fgMuted,
            ),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: TextField(
              key: ValueKey(questionId),
              controller: controller,
              focusNode: focusNode,
              enabled: enabled,
              maxLength: 1000,
              minLines: hasOptions ? 1 : 2,
              maxLines: active || !hasOptions ? 3 : 1,
              style: kb.uiTextStyle(fontSize: 13, height: 1.45, color: kb.fg),
              decoration: InputDecoration(
                hintText: placeholder,
                hintStyle: kb.uiTextStyle(
                  fontSize: 12.5,
                  color: active || !hasOptions ? kb.fgFaint : kb.fgMuted,
                ),
                counterText: '',
                isDense: true,
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                disabledBorder: InputBorder.none,
                contentPadding: const EdgeInsets.symmetric(vertical: 6),
              ),
              onChanged: (value) => setState(() {
                _customTexts[questionId] = value;
                _validationError = null;
              }),
            ),
          ),
        ],
      ),
    );

    if (!hasOptions) {
      return Padding(
        padding: const EdgeInsets.only(top: 10),
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          constraints: const BoxConstraints(minHeight: 56),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: focusNode.hasFocus ? kb.surface : kb.subtle,
            borderRadius: kb.borderRadiusControl,
            boxShadow: focusNode.hasFocus ? kb.shadowCard : null,
          ),
          child: field,
        ),
      );
    }

    return AnimatedContainer(
      duration: KbMotion.fastOf(context),
      decoration: BoxDecoration(
        color: focusNode.hasFocus
            ? kb.subtle.withValues(alpha: 0.65)
            : active
            ? kb.subtle.withValues(alpha: 0.4)
            : Colors.transparent,
        borderRadius: kb.borderRadiusMenuItem,
      ),
      padding: EdgeInsets.symmetric(horizontal: 8, vertical: active ? 5 : 3),
      child: field,
    );
  }

  Widget _response(
    List<Map<String, dynamic>> questions,
    Map<String, dynamic> response, {
    double topSpacing = 0,
  }) {
    final kb = context.kb;
    final answers = {
      for (final answer in agentList(response['answers']))
        answer['questionId']: answer,
    };
    return Padding(
      padding: EdgeInsets.only(top: topSpacing),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (response['skipped'] == true)
            Text(
              '已跳过确认，交由助手结合上下文自行决定。',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
            )
          else
            for (final (index, question) in questions.indexed) ...<Widget>[
              if (index > 0)
                Divider(height: 14, color: kb.line.withValues(alpha: 0.65)),
              _recordedAnswer(question, agentMap(answers[question['id']])),
            ],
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
    return Row(
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: <Widget>[
        Expanded(
          flex: 2,
          child: Text(
            '${question['prompt']}',
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fgMuted,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          flex: 3,
          child: Align(
            alignment: Alignment.centerRight,
            child: SelectableText(
              text.isEmpty ? '未作答' : text.join(' · '),
              textAlign: TextAlign.right,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _OptionTile extends StatefulWidget {
  const _OptionTile({
    required this.option,
    required this.checked,
    required this.enabled,
    required this.multiple,
    this.shortcutLabel,
    required this.onTap,
  });

  final Map<String, dynamic> option;
  final bool checked;
  final bool enabled;
  final bool multiple;
  final String? shortcutLabel;
  final VoidCallback onTap;

  @override
  State<_OptionTile> createState() => _OptionTileState();
}

class _OptionTileState extends State<_OptionTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final description = widget.option['description'] as String?;
    final recommended = widget.option['recommended'] == true;
    final bgColor = widget.checked
        ? kb.subtle.withValues(alpha: 0.68)
        : (_hovered && widget.enabled)
        ? kb.hover
        : Colors.transparent;

    return MouseRegion(
      cursor: widget.enabled
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: kb.borderRadiusMenuItem,
          onTap: widget.enabled ? widget.onTap : null,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 120),
            curve: Curves.easeOut,
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
            decoration: BoxDecoration(
              color: bgColor,
              borderRadius: kb.borderRadiusMenuItem,
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(top: 1.5),
                  child: Container(
                    width: 16,
                    height: 16,
                    decoration: BoxDecoration(
                      shape: widget.multiple
                          ? BoxShape.rectangle
                          : BoxShape.circle,
                      borderRadius: widget.multiple
                          ? BorderRadius.circular(4)
                          : null,
                      color: widget.checked ? kb.primary : Colors.transparent,
                      border: Border.all(
                        color: widget.checked
                            ? kb.primary
                            : kb.fgFaint.withValues(alpha: 0.65),
                        width: 1.25,
                      ),
                    ),
                    alignment: Alignment.center,
                    child: widget.checked
                        ? Icon(LucideIcons.check, size: 10, color: kb.onPrimary)
                        : null,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          Text(
                            '${widget.option['label']}',
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: widget.checked
                                  ? FontWeight.w500
                                  : FontWeight.w400,
                              height: 1.35,
                              color: kb.fg,
                            ),
                          ),
                          if (recommended)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 1.5,
                              ),
                              decoration: BoxDecoration(
                                color: kb.accentSoft,
                                borderRadius: BorderRadius.circular(5),
                              ),
                              child: Text(
                                '推荐',
                                style: kb.uiTextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w500,
                                  height: 1.2,
                                  color: kb.accentFg,
                                ),
                              ),
                            ),
                        ],
                      ),
                      if (description != null &&
                          description.trim().isNotEmpty) ...<Widget>[
                        const SizedBox(height: 2.5),
                        Text(
                          description,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            height: 1.45,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (widget.shortcutLabel case final shortcut?
                    when widget.enabled) ...<Widget>[
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5.5,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: widget.checked
                          ? kb.surface.withValues(alpha: 0.85)
                          : kb.subtle,
                      borderRadius: BorderRadius.circular(5),
                    ),
                    child: Text(
                      shortcut,
                      style: kb.monoTextStyle(
                        fontSize: 10.5,
                        height: 1.15,
                        color: kb.fgFaint,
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
