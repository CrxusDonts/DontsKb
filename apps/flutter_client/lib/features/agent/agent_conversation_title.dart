// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';

Future<void> showAgentConversationTitleDialog(
  BuildContext context, {
  required String title,
  required Future<void> Function(String) save,
}) => showKbDialog<void>(
  context: context,
  builder: (_) => _ConversationTitleDialog(title: title, save: save),
);

class _ConversationTitleDialog extends StatefulWidget {
  const _ConversationTitleDialog({required this.title, required this.save});

  final String title;
  final Future<void> Function(String) save;

  @override
  State<_ConversationTitleDialog> createState() =>
      _ConversationTitleDialogState();
}

class _ConversationTitleDialogState extends State<_ConversationTitleDialog> {
  late final _input = TextEditingController.fromValue(
    TextEditingValue(
      text: widget.title,
      selection: TextSelection(
        baseOffset: 0,
        extentOffset: widget.title.length,
      ),
    ),
  );
  bool _saving = false;
  bool _failed = false;

  bool get _tooLong => _input.text.trim().runes.length > 80;
  bool get _canSave => !_saving && _input.text.trim().isNotEmpty && !_tooLong;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final composing = _input.value.composing;
    if (!_canSave || (composing.isValid && !composing.isCollapsed)) return;
    setState(() {
      _saving = true;
      _failed = false;
    });
    try {
      await widget.save(_input.text.trim());
    } catch (_) {
      if (mounted) {
        setState(() {
          _saving = false;
          _failed = true;
        });
      }
      return;
    }
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) => ensureKbShadTheme(
    context,
    child: PopScope(
      canPop: !_saving,
      child: AlertDialog(
        title: const Text('重命名对话'),
        content: SizedBox(
          width: 360,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                key: const ValueKey('agent-conversation-title-input'),
                controller: _input,
                autofocus: true,
                readOnly: _saving,
                decoration: InputDecoration(
                  labelText: '对话标题',
                  errorText: _tooLong ? '对话标题最多 80 个字符' : null,
                ),
                onChanged: (_) => setState(() => _failed = false),
                onSubmitted: (_) => _save(),
              ),
              if (_failed)
                const KbBanner(
                  message: '保存标题失败，请重试。',
                  tone: KbStatusTone.danger,
                  margin: EdgeInsets.only(top: 10),
                  rounded: true,
                  padding: EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                ),
            ],
          ),
        ),
        actions: [
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            enabled: !_saving,
            onPressed: _saving ? null : () => Navigator.of(context).pop(),
            child: const Text('取消'),
          ),
          ShadButton(
            size: ShadButtonSize.sm,
            enabled: _canSave,
            onPressed: _canSave ? _save : null,
            child: KbBusyLabel(busy: _saving, label: '保存', busyLabel: '正在保存'),
          ),
        ],
      ),
    ),
  );
}
