// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

class AgentAskReceipt extends StatelessWidget {
  const AgentAskReceipt({
    super.key,
    required this.questions,
    required this.response,
    this.topSpacing = 0,
  });

  final List<Map<String, dynamic>> questions;
  final Map<String, dynamic> response;
  final double topSpacing;

  @override
  Widget build(BuildContext context) {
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
              _recordedAnswer(
                context,
                question,
                agentMap(answers[question['id']]),
              ),
            ],
        ],
      ),
    );
  }

  Widget _recordedAnswer(
    BuildContext context,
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
