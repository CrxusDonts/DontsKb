// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_ask_answers.dart';
import 'agent_ask_decision.dart';
import 'agent_ask_receipt.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';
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
  final _answers = AgentAskAnswers();
  final _customControllers = <String, TextEditingController>{};
  final _customFocusNodes = <String, FocusNode>{};
  final _cardFocusNode = FocusNode(debugLabel: 'agent-ask-card');
  late final AgentAskDecision _decision;
  String? _validationError;
  bool _showAll = false;
  int _currentStep = 0;

  bool get _isEditingCustomInput =>
      _customFocusNodes.values.any((node) => node.hasFocus);

  @override
  void initState() {
    super.initState();
    _decision = AgentAskDecision(
      widget.controller,
      widget.proposal,
      detail: widget.initialDetail,
      onActionStarted: () => _validationError = null,
    )..addListener(_decisionChanged);
    if (_decision.detail == null) _decision.load();
  }

  @override
  void didUpdateWidget(covariant AgentUserInputCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    _decision.update(widget.controller, widget.proposal);
  }

  void _decisionChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _decision.dispose();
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
        () => TextEditingController(text: _answers.customText(questionId)),
      );

  FocusNode _focusNodeFor(String questionId) =>
      _customFocusNodes.putIfAbsent(questionId, () {
        final node = FocusNode(debugLabel: 'ask-custom-$questionId');
        node.addListener(() {
          if (mounted) setState(() {});
        });
        return node;
      });

  void _toggleOption(
    Map<String, dynamic> question,
    String optionId, {
    bool requestCardFocus = true,
  }) {
    setState(() {
      _answers.toggleOption(question, optionId);
      _validationError = null;
    });
    if (requestCardFocus) _cardFocusNode.requestFocus();
  }

  void _submit(List<Map<String, dynamic>> questions) {
    switch (_answers.prepare(questions)) {
      case AgentAskValidationFailure(:final questionIndex, :final message):
        setState(() {
          if (!_showAll && questions.length > 1) _currentStep = questionIndex;
          _validationError = message;
        });
      case AgentAskPreparedAnswers(:final answers):
        _decision.decide('respond', answers: answers);
    }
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
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final proposal = _decision.proposal;
    final input = agentMap(_decision.detail?['userInput']);
    final questions = agentList(input['questions']);
    final response = agentMap(input['response']);
    final status = proposal['status'];
    final interactive =
        status == 'pending' && response.isEmpty && questions.isNotEmpty;
    final canEdit =
        !_decision.busy &&
        !_decision.loading &&
        !_decision.pending &&
        _decision.loadError == null;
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
              color: kb.glassSolid,
              borderRadius: kb.borderRadiusPanel,
              border: Border.all(color: kb.rimFlat, width: 0.5),
              boxShadow: kb.shadowGlass,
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
                            Icon(
                              LucideIcons.messageCircleQuestionMark,
                              size: 16,
                              color: kb.fgMuted,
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
                          const SizedBox(width: 8),
                          Expanded(
                            child: Align(
                              alignment: Alignment.centerRight,
                              child: Wrap(
                                alignment: WrapAlignment.end,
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
                                      key: const ValueKey(
                                        'agent-ask-toggle-all',
                                      ),
                                      borderRadius: kb.borderRadiusMenuItem,
                                      onTap: () {
                                        if (!_showAll) {
                                          const AgentTimelineRead().dispatch(
                                            context,
                                          );
                                        }
                                        setState(() {
                                          _showAll = !_showAll;
                                          _validationError = null;
                                        });
                                      },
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
                            ),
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
                Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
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
                      if (_decision.loading)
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
                      if (_decision.loadError case final error?)
                        KbBanner(
                          message: error,
                          tone: KbStatusTone.danger,
                          margin: EdgeInsets.only(
                            top: contextText.isNotEmpty || _decision.loading
                                ? 8
                                : 0,
                          ),
                          trailing: ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: _decision.busy ? null : _decision.load,
                            child: const Text('重新读取'),
                          ),
                          rounded: true,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 9,
                          ),
                        ),
                      if (response.isNotEmpty)
                        AgentAskReceipt(
                          questions: questions,
                          response: response,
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
                            child: KbBanner(
                              message: error,
                              tone: KbStatusTone.danger,
                              margin: const EdgeInsets.only(top: 10),
                              rounded: true,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 9,
                              ),
                            ),
                          ),
                        _footer(
                          questions,
                          canEdit: canEdit,
                          stepMode: stepMode,
                          activeStep: activeStep,
                        ),
                      ],
                      if (_decision.actionError case final error?)
                        Semantics(
                          liveRegion: true,
                          child: KbBanner(
                            message: error,
                            tone: KbStatusTone.danger,
                            margin: const EdgeInsets.only(top: 10),
                            rounded: true,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 9,
                            ),
                          ),
                        ),
                      if (_decision.pending ||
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
                                onPressed: _decision.busy || _decision.loading
                                    ? null
                                    : _decision.check,
                                child: const Text('核实结果'),
                              ),
                              if (_decision.pending && status == 'pending')
                                ShadButton.outline(
                                  size: ShadButtonSize.sm,
                                  onPressed: _decision.busy || _decision.loading
                                      ? null
                                      : _decision.retry,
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
                      ? kb.amber
                      : _answers.isAnswered(questions[i])
                      ? kb.success
                      : kb.hairline,
                  borderRadius: kb.borderRadiusFull,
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
        border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final leftActions = <Widget>[
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: canEdit
                  ? () => _decision.decide('respond', skipped: true)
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
              onPressed: canEdit ? () => _decision.decide('reject') : null,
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
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                _OptionTile(
                  option: option,
                  checked: _answers.isSelected(id, option['id']),
                  enabled: enabled,
                  multiple: multiple,
                  shortcutLabel:
                      !isCompactViewport(context) &&
                          showShortcuts &&
                          optionIndex < 9
                      ? '${optionIndex + 1}'
                      : null,
                  onTap: () => _toggleOption(question, option['id'] as String),
                ),
              ],
              if (question['allowCustomInput'] == true) ...<Widget>[
                Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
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
                _answers.setCustomText(questionId, value);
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
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          decoration: BoxDecoration(
            color: focusNode.hasFocus ? kb.readingSurfaceSolid : kb.well,
            borderRadius: kb.borderRadiusTile,
            border: Border.all(
              color: focusNode.hasFocus ? kb.amber : kb.hairline,
              width: focusNode.hasFocus ? 1.2 : 0.5,
            ),
            boxShadow: focusNode.hasFocus ? kb.shadowGlass : null,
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
                                borderRadius: kb.borderRadiusFull,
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
