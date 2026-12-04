// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';

const agentCompactionInstructionMaxLength = 500;

Future<Map<String, dynamic>?> showAgentCompactionDialog(
  BuildContext context, {
  required Future<Map<String, dynamic>?> Function({String? instruction})
  compact,
}) => showKbDialog<Map<String, dynamic>>(
  context: context,
  builder: (_) => _AgentCompactionDialog(compact: compact),
);

class _AgentCompactionDialog extends StatefulWidget {
  const _AgentCompactionDialog({required this.compact});

  final Future<Map<String, dynamic>?> Function({String? instruction}) compact;

  @override
  State<_AgentCompactionDialog> createState() => _AgentCompactionDialogState();
}

class _AgentCompactionDialogState extends State<_AgentCompactionDialog> {
  final _input = TextEditingController();
  bool _submitting = false;
  String? _error;

  int get _trimmedLength => _input.text.trim().runes.length;
  bool get _tooLong => _trimmedLength > agentCompactionInstructionMaxLength;
  bool get _canSubmit => !_submitting && !_tooLong;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final composing = _input.value.composing;
    if (!_canSubmit || (composing.isValid && !composing.isCollapsed)) return;
    final trimmed = _input.text.trim();
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final result = await widget.compact(
        instruction: trimmed.isEmpty ? null : trimmed,
      );
      if (mounted) Navigator.of(context).pop(result);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = switch (error) {
          ApiException(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          StateError(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          _ => '压缩上下文失败，请重试。',
        };
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: !_submitting,
        child: AlertDialog(
          title: const Text('压缩较早对话上下文'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  '将当前会话较早历史浓缩为交接摘要供后续任务使用，原对话记录仍保留可查。',
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  key: const ValueKey('agent-compaction-instruction-input'),
                  controller: _input,
                  readOnly: _submitting,
                  maxLines: 1,
                  textInputAction: TextInputAction.done,
                  decoration: InputDecoration(
                    labelText: '保留重点（可选）',
                    hintText: '例如：保留接口与架构决策',
                    helperText: _trimmedLength > 0
                        ? '$_trimmedLength / $agentCompactionInstructionMaxLength'
                        : '最多 $agentCompactionInstructionMaxLength 字，留空则自动提炼关键上下文',
                    errorText: _tooLong
                        ? '保留重点最多 $agentCompactionInstructionMaxLength 个字符'
                        : null,
                  ),
                  onChanged: (_) => setState(() => _error = null),
                  onSubmitted: (_) => _submit(),
                ),
                if (_error case final message?)
                  KbBanner(
                    message: message,
                    tone: KbStatusTone.danger,
                    margin: const EdgeInsets.only(top: 10),
                    rounded: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 9,
                    ),
                  ),
              ],
            ),
          ),
          actions: <Widget>[
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              enabled: !_submitting,
              onPressed: _submitting ? null : () => Navigator.of(context).pop(),
              child: const Text('取消'),
            ),
            ShadButton(
              key: const ValueKey('agent-compaction-confirm-button'),
              size: ShadButtonSize.sm,
              enabled: _canSubmit,
              onPressed: _canSubmit ? _submit : null,
              child: KbBusyLabel(
                busy: _submitting,
                label: '开始压缩',
                busyLabel: '正在压缩',
              ),
            ),
          ],
        ),
      ),
    );
  }
}
