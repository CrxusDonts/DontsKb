// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_ask_answers.dart';
import 'agent_timeline_read.dart';

class AgentUserInputHeader extends StatelessWidget {
  const AgentUserInputHeader({
    super.key,
    required this.isApplied,
    required this.hasResponse,
    required this.interactive,
    required this.multiQuestion,
    required this.stepMode,
    required this.showAll,
    required this.activeStep,
    required this.questionCount,
    required this.status,
    required this.statusLabel,
    required this.statusTone,
    required this.titleText,
    required this.summaryText,
    required this.showSubtitle,
    required this.onToggleShowAll,
  });

  final bool isApplied;
  final bool hasResponse;
  final bool interactive;
  final bool multiQuestion;
  final bool stepMode;
  final bool showAll;
  final int activeStep;
  final int questionCount;
  final Object? status;
  final String statusLabel;
  final KbStatusTone statusTone;
  final String titleText;
  final String summaryText;
  final bool showSubtitle;
  final VoidCallback onToggleShowAll;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        18,
        14,
        18,
        isApplied && hasResponse ? 8 : 10,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            children: <Widget>[
              if (isApplied)
                Icon(LucideIcons.circleCheck, size: 13.5, color: kb.success)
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
                                ? '第 ${activeStep + 1} / $questionCount 题'
                                : '共 $questionCount 题',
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
                          onTap: () {
                            if (!showAll) {
                              const AgentTimelineRead().dispatch(context);
                            }
                            onToggleShowAll();
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 3,
                            ),
                            child: Text(
                              showAll ? '逐题作答' : '展开全部',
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
    );
  }
}

class AgentUserInputStepDots extends StatelessWidget {
  const AgentUserInputStepDots({
    super.key,
    required this.questions,
    required this.activeStep,
    required this.answers,
    required this.onSelectStep,
  });

  final List<Map<String, dynamic>> questions;
  final int activeStep;
  final AgentAskAnswers answers;
  final ValueChanged<int> onSelectStep;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Row(
      children: <Widget>[
        for (var i = 0; i < questions.length; i++) ...<Widget>[
          if (i > 0) const SizedBox(width: 6),
          InkWell(
            key: ValueKey('agent-ask-step-dot-$i'),
            borderRadius: BorderRadius.circular(999),
            onTap: () => onSelectStep(i),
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
                      : answers.isAnswered(questions[i])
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
}

class AgentUserInputFooter extends StatelessWidget {
  const AgentUserInputFooter({
    super.key,
    required this.questionCount,
    required this.canEdit,
    required this.stepMode,
    required this.activeStep,
    required this.onSkip,
    required this.onCancelTask,
    required this.onPreviousStep,
    required this.onNextStep,
    required this.onSubmit,
  });

  final int questionCount;
  final bool canEdit;
  final bool stepMode;
  final int activeStep;
  final VoidCallback onSkip;
  final VoidCallback onCancelTask;
  final VoidCallback onPreviousStep;
  final VoidCallback onNextStep;
  final VoidCallback onSubmit;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasNext = stepMode && activeStep < questionCount - 1;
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
              onPressed: canEdit ? onSkip : null,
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
              onPressed: canEdit ? onCancelTask : null,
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
                onPressed: canEdit ? onPreviousStep : null,
                child: const Text('上一题'),
              ),
            if (hasNext)
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: canEdit ? onNextStep : null,
                child: const Text('下一题 →'),
              )
            else
              ShadButton(
                size: ShadButtonSize.sm,
                onPressed: canEdit ? onSubmit : null,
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
}
