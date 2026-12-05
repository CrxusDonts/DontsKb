// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_goal_operation.dart';
import 'agent_ui_kit.dart';

Future<void> showAgentQueuedGoalEditor(
  BuildContext context, {
  required AgentController controller,
  required Map<String, dynamic> task,
  required Object? account,
  required bool Function(String?, Object?) isCurrent,
  required bool canChooseSendMode,
}) async {
  final pending = controller.pendingEdit('${task['id']}');
  final target = pending?.target ?? agentGoalTarget(task);
  final conversation = controller.id;
  bool current() => isCurrent(conversation, account);
  if (target == null ||
      !current() ||
      !canChooseSendMode ||
      (pending == null && !controller.canEditGoal(task))) {
    return;
  }
  await showKbDialog<void>(
    context: context,
    builder: (_) => AgentQueuedGoalEditor(
      goal: pending?.instruction ?? '${task['goal'] ?? ''}',
      pending: pending != null,
      save: (text) => current()
          ? controller.changeGoal(AgentGoalKind.edit, target, text)
          : Future.value(AgentGoalOutcome.rejected),
    ),
  );
}

class AgentQueuedGoalEditor extends StatefulWidget {
  const AgentQueuedGoalEditor({
    super.key,
    required this.goal,
    required this.pending,
    required this.save,
  });

  final String goal;
  final bool pending;
  final Future<AgentGoalOutcome> Function(String) save;

  @override
  State<AgentQueuedGoalEditor> createState() => _AgentQueuedGoalEditorState();
}

class _AgentQueuedGoalEditorState extends State<AgentQueuedGoalEditor> {
  late final _input = TextEditingController(text: widget.goal);
  late bool _frozen = widget.pending;
  bool _saving = false, _rejected = false;
  bool get _validLength => _input.text.trim().length <= agentGoalLimit;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final value = _input.value;
    if (_saving ||
        value.text.trim().isEmpty ||
        !_validLength ||
        (value.composing.isValid && !value.composing.isCollapsed)) {
      return;
    }
    setState(() => _saving = true);
    final result = await widget.save(value.text);
    if (!mounted) return;
    setState(() {
      _saving = false;
      _frozen = result == AgentGoalOutcome.unknown;
      _rejected = result == AgentGoalOutcome.rejected;
    });
    if (result == AgentGoalOutcome.acknowledged) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final multilineBorder = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.hairline, width: 0.5),
    );
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: !_saving,
        child: AlertDialog(
          title: const Text('编辑消息'),
          content: SizedBox(
            width: 540,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                TextField(
                  key: const ValueKey('agent-queued-goal'),
                  controller: _input,
                  autofocus: true,
                  readOnly: _frozen || _saving,
                  minLines: 3,
                  maxLines: 8,
                  inputFormatters: <TextInputFormatter>[
                    LengthLimitingTextInputFormatter(agentGoalLimit),
                  ],
                  decoration: InputDecoration(
                    labelText: '新的排队目标',
                    border: multilineBorder,
                    enabledBorder: multilineBorder,
                    focusedBorder: multilineBorder.copyWith(
                      borderSide: BorderSide(color: kb.amber, width: 1.5),
                    ),
                  ),
                  onChanged: (_) => setState(() {}),
                ),
                if (_frozen)
                  const KbBanner(
                    message: '上次编辑尚未确认。重试将使用原目标版本和操作标识。',
                    tone: KbStatusTone.warning,
                    margin: EdgeInsets.only(top: 10),
                    rounded: true,
                    padding: EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                  ),
                if (_rejected)
                  const KbBanner(
                    message: '未能更新排队目标。已保留输入，请检查任务状态和目标版本。',
                    tone: KbStatusTone.danger,
                    margin: EdgeInsets.only(top: 10),
                    rounded: true,
                    padding: EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                  ),
                if (!_validLength)
                  const KbBanner(
                    message: '排队目标最多 18000 个字符。',
                    tone: KbStatusTone.danger,
                    margin: EdgeInsets.only(top: 10),
                    rounded: true,
                    padding: EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                  ),
              ],
            ),
          ),
          actions: <Widget>[
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: _saving ? null : () => Navigator.pop(context),
              child: const Text('关闭'),
            ),
            ShadButton(
              size: ShadButtonSize.sm,
              onPressed: _saving || !_validLength || _input.text.trim().isEmpty
                  ? null
                  : _save,
              child: Text(_frozen ? '核实并重试' : '保存'),
            ),
          ],
        ),
      ),
    );
  }
}
