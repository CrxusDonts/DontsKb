// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_ask_answers.dart';
import 'agent_protocol.dart';

class AgentUserInputQuestion extends StatelessWidget {
  const AgentUserInputQuestion({
    super.key,
    required this.question,
    required this.answers,
    required this.enabled,
    required this.index,
    required this.totalCount,
    required this.showShortcuts,
    required this.customController,
    required this.customFocusNode,
    required this.onToggleOption,
    required this.onCustomChanged,
  });

  final Map<String, dynamic> question;
  final AgentAskAnswers answers;
  final bool enabled;
  final int index;
  final int totalCount;
  final bool showShortcuts;
  final TextEditingController customController;
  final FocusNode customFocusNode;
  final ValueChanged<String> onToggleOption;
  final ValueChanged<String> onCustomChanged;

  @override
  Widget build(BuildContext context) {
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
                AgentUserInputOptionTile(
                  option: option,
                  checked: answers.isSelected(id, option['id']),
                  enabled: enabled,
                  multiple: multiple,
                  shortcutLabel:
                      !isCompactViewport(context) &&
                          showShortcuts &&
                          optionIndex < 9
                      ? '${optionIndex + 1}'
                      : null,
                  onTap: () => onToggleOption(option['id'] as String),
                ),
              ],
              if (question['allowCustomInput'] == true) ...<Widget>[
                Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                AgentUserInputCustomRow(
                  questionId: id,
                  placeholder: placeholder,
                  enabled: enabled,
                  hasOptions: true,
                  controller: customController,
                  focusNode: customFocusNode,
                  onChanged: onCustomChanged,
                ),
              ],
            ],
          ),
        ] else if (question['allowCustomInput'] == true)
          AgentUserInputCustomRow(
            questionId: id,
            placeholder: placeholder,
            enabled: enabled,
            hasOptions: false,
            controller: customController,
            focusNode: customFocusNode,
            onChanged: onCustomChanged,
          ),
      ],
    );
  }
}

class AgentUserInputCustomRow extends StatelessWidget {
  const AgentUserInputCustomRow({
    super.key,
    required this.questionId,
    required this.placeholder,
    required this.enabled,
    required this.hasOptions,
    required this.controller,
    required this.focusNode,
    required this.onChanged,
  });

  final String questionId;
  final String placeholder;
  final bool enabled;
  final bool hasOptions;
  final TextEditingController controller;
  final FocusNode focusNode;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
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
              onChanged: onChanged,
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

class AgentUserInputOptionTile extends StatefulWidget {
  const AgentUserInputOptionTile({
    super.key,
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
  State<AgentUserInputOptionTile> createState() =>
      _AgentUserInputOptionTileState();
}

class _AgentUserInputOptionTileState extends State<AgentUserInputOptionTile> {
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
