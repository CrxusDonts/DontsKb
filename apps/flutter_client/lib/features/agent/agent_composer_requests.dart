import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_excerpt.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workflow.dart';

/// Stages requests from other workspace surfaces in the conversation composer.
class AgentComposerRequests extends ChangeNotifier {
  AgentComposerRequests({
    required this.controller,
    required this.draft,
    required this.account,
    required this.isPreparingSend,
    required this.hasOtherContext,
    required this.hasArticleDraft,
    required this.canStage,
    required this.send,
    required this.focusComposer,
    required this.onNotice,
  });

  final AgentController controller;
  final AgentConversationDraft draft;
  final Object? Function() account;
  final bool Function() isPreparingSend, hasOtherContext, hasArticleDraft;
  final bool Function() canStage;
  final Future<void> Function() send;
  final VoidCallback focusComposer;
  final ValueChanged<String> onNotice;

  bool loadingCaptureSource = false;
  bool _disposed = false;

  bool get _sending =>
      !canStage() ||
      controller.busy ||
      controller.hasUnresolvedSubmission ||
      isPreparingSend();

  bool get _canSelectWorkflow =>
      !_sending &&
      !hasOtherContext() &&
      draft.documents.isEmpty &&
      draft.captures.isEmpty &&
      draft.skills.isEmpty &&
      draft.excerpt == null &&
      !hasArticleDraft() &&
      draft.target == null;

  void selectWorkflow(
    AgentWorkflow workflow, {
    String? prompt,
    bool autoSend = false,
  }) {
    if (!_canSelectWorkflow) {
      onNotice('请先完成当前发送，或移除已附加的选区、上下文和文件。');
      return;
    }
    final canFill = _fillPrompt(prompt);
    draft.workflow = workflow;
    notifyListeners();
    focusComposer();
    if (canFill && autoSend) unawaited(send());
  }

  void attachExcerpt(AgentExcerpt excerpt) {
    if (_sending || draft.workflow != null) {
      onNotice('请先完成当前发送，再附加新选区。');
      return;
    }
    final prompt = excerpt.prompt?.trim() ?? '';
    final canFill = prompt.isNotEmpty && _fillPrompt(prompt);
    draft.excerpt = excerpt.text.trim().isEmpty ? null : excerpt;
    notifyListeners();
    focusComposer();
    if (canFill && excerpt.autoSend && !hasArticleDraft()) unawaited(send());
  }

  bool _fillPrompt(String? prompt) {
    if (prompt == null ||
        (draft.input.text.trim().isNotEmpty && draft.input.text != prompt)) {
      return false;
    }
    draft.input.value = TextEditingValue(
      text: prompt,
      selection: TextSelection.collapsed(offset: prompt.length),
    );
    return true;
  }

  Future<void> organizeCapture(
    BuildContext context,
    String id, {
    Map<String, dynamic>? restart,
    bool supplement = false,
  }) async {
    if (loadingCaptureSource) return;
    if (!_canSelectWorkflow) {
      onNotice('请先完成当前发送，或移除已附加的选区、上下文和文件。');
      return;
    }
    final conversation = controller.id;
    final owner = account();
    bool current() =>
        !_disposed && controller.id == conversation && account() == owner;
    loadingCaptureSource = true;
    notifyListeners();
    try {
      final capture = agentMap(
        await controller.api.get('/api/v1/captures/${Uri.encodeComponent(id)}'),
      );
      if (!current()) return;
      final revision = capture['revision'];
      if (capture['id'] != id || revision is! int || revision < 1) {
        throw const FormatException('收集修订不可用');
      }
      String? providedText;
      if (supplement) {
        if (!context.mounted) return;
        final readable =
            agentMap(capture['snapshot'])['readableMarkdown'] as String?;
        final raw = (capture['rawText'] as String? ?? '').trim();
        final existing = readable?.trim().isNotEmpty == true
            ? readable!
            : (capture['kind'] == 'link' &&
                      RegExp(
                        r'^https?://\S+$',
                        caseSensitive: false,
                      ).hasMatch(raw)
                  ? ''
                  : raw);
        providedText = await showKbDialog<String>(
          context: context,
          builder: (context) => _CaptureSourceDialog(initialText: existing),
        );
        if (!current() || providedText == null) return;
      }
      selectWorkflow(
        OrganizeCapture(id, revision, providedText: providedText),
        prompt: restart?['goal'] as String? ?? '围绕这张卡片起草一篇文章',
        autoSend:
            restart != null &&
            agentTaskBlockerCode(restart) != 'proposal_rejected',
      );
    } catch (_) {
      if (current()) onNotice('无法读取当前卡片，请重试。');
    } finally {
      if (!_disposed) {
        loadingCaptureSource = false;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

class _CaptureSourceDialog extends StatefulWidget {
  const _CaptureSourceDialog({required this.initialText});
  final String initialText;

  @override
  State<_CaptureSourceDialog> createState() => _CaptureSourceDialogState();
}

class _CaptureSourceDialogState extends State<_CaptureSourceDialog> {
  late final controller = TextEditingController(text: widget.initialText);

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final outline = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.hairline, width: 0.5),
    );
    final focusedOutline = OutlineInputBorder(
      borderRadius: kb.borderRadiusTile,
      borderSide: BorderSide(color: kb.amber, width: 1.2),
    );
    return ensureKbShadTheme(
      context,
      child: AlertDialog(
        title: const Text('补充正文'),
        content: SizedBox(
          width: 520,
          child: TextField(
            controller: controller,
            autofocus: true,
            minLines: 5,
            maxLines: 12,
            maxLength: 20000,
            decoration: InputDecoration(
              labelText: '补充正文',
              border: outline,
              enabledBorder: outline,
              focusedBorder: focusedOutline,
            ),
            onChanged: (_) => setState(() {}),
          ),
        ),
        actions: <Widget>[
          ShadButton.ghost(
            onPressed: () => Navigator.pop(context),
            child: const Text('取消'),
          ),
          ShadButton(
            onPressed:
                controller.text.trim().isEmpty ||
                    controller.text.runes.length > 20000
                ? null
                : () => Navigator.pop(context, controller.text.trim()),
            child: const Text('用这段正文生成'),
          ),
        ],
      ),
    );
  }
}
