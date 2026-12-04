// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_composer_submission.dart';
import 'agent_excerpt.dart';
import 'agent_protocol.dart';

typedef AgentAnswerInsert = Future<AgentInsertResult> Function(
  String markdown,
  AgentInsertMode mode,
  AgentExcerpt? excerpt,
);

/// Keeps insert and save-as-page actions consistent across the conversation.
class AgentAnswerActions extends ChangeNotifier {
  AgentAnswerActions(this._api, this._submission);

  final ApiClient _api;
  final AgentComposerSubmission _submission;
  final _pendingAnswerPages = <String, Map<String, dynamic>>{};
  final _createdAnswerPages = <String, String>{};
  bool _insertingAnswer = false;
  bool _disposed = false;

  void _setInserting(bool value) {
    _insertingAnswer = value;
    notifyListeners();
  }

  Widget? build(
    BuildContext context,
    Map<String, dynamic> task, {
    Widget? messageMenu,
    AgentAnswerInsert? insert,
    ValueChanged<String>? open,
    Future<bool> Function()? beforeSend,
  }) {
    final markdown = _completedAnswer(task);
    if (markdown == null) return messageMenu;
    final taskId = '${task['id']}';
    final kb = context.kb;
    return Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 2,
      runSpacing: 4,
      children: <Widget>[
        IconButton(
          tooltip: '复制回答',
          icon: Icon(LucideIcons.copy, size: 15, color: kb.fgMuted),
          onPressed: () async {
            var message = '已复制回答。';
            var failed = false;
            try {
              await Clipboard.setData(ClipboardData(text: markdown));
            } on PlatformException {
              message = '无法复制回答。';
              failed = true;
            }
            if (context.mounted && !_disposed) {
              showKbToast(
                context,
                message,
                tone: failed ? KbStatusTone.warning : KbStatusTone.neutral,
              );
            }
          },
        ),
        ?messageMenu,
        for (final (mode, label) in const [
          (AgentInsertMode.cursor, '插入光标'),
          (AgentInsertMode.append, '追加文末'),
          (AgentInsertMode.replace, '替换选区'),
        ])
          if (insert != null &&
              (mode != AgentInsertMode.replace ||
                  _submission.excerptForTask(taskId) != null))
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: _insertingAnswer
                  ? null
                  : () =>
                        _insertAnswer(context, taskId, markdown, mode, insert),
              child: Text(label),
            ),
        if (open != null)
          IconButton(
            tooltip: _createdAnswerPages.containsKey(taskId) ? '打开新页' : '存为新页',
            icon: Icon(
              _createdAnswerPages.containsKey(taskId)
                  ? LucideIcons.externalLink
                  : LucideIcons.filePlus2,
              size: 13,
              color: kb.fgMuted,
            ),
            onPressed: _insertingAnswer
                ? null
                : () => _createPageFromAnswer(
                    context,
                    taskId,
                    markdown,
                    open,
                    beforeSend,
                  ),
          ),
      ],
    );
  }

  Future<void> _insertAnswer(
    BuildContext context,
    String taskId,
    String markdown,
    AgentInsertMode mode,
    AgentAnswerInsert insert,
  ) async {
    if (_insertingAnswer || _disposed) return;
    _setInserting(true);
    try {
      final result = await insert(
        markdown,
        mode,
        _submission.excerptForTask(taskId),
      );
      if (!context.mounted || _disposed) return;
      if (mode == AgentInsertMode.replace &&
          (result == AgentInsertResult.staleSelection ||
              result == AgentInsertResult.inserted)) {
        _submission.removeTaskExcerpt(taskId);
      }
      final message = switch (result) {
        AgentInsertResult.inserted => '已插入正文。',
        AgentInsertResult.staleSelection => '原选区已更改或失效。可将回答插入光标或追加文末。',
        AgentInsertResult.unavailable => '请等待当前正文编辑或附件操作完成。',
        AgentInsertResult.invalid => '无法将这段回答插入正文。',
        AgentInsertResult.unknown => '未收到插入确认，请先检查正文。',
      };
      showKbToast(
        context,
        message,
        tone: result == AgentInsertResult.inserted
            ? KbStatusTone.success
            : KbStatusTone.warning,
      );
    } finally {
      if (!_disposed) _setInserting(false);
    }
  }

  Future<void> _createPageFromAnswer(
    BuildContext context,
    String taskId,
    String markdown,
    ValueChanged<String> open,
    Future<bool> Function()? beforeSend,
  ) async {
    if (_insertingAnswer || _disposed) return;
    if (_createdAnswerPages[taskId] case final pageId?) {
      open(pageId);
      return;
    }
    _setInserting(true);
    try {
      if (beforeSend case final save?) {
        if (!await save() || !context.mounted || _disposed) return;
      }
      var body = _pendingAnswerPages[taskId];
      if (body == null) {
        final preview = agentMap(
          await _api.post(
            '/api/v1/documents/markdown/preview',
            data: {'markdown': markdown.trim()},
          ),
        );
        if (!context.mounted || _disposed) return;
        final content = preview['content'];
        if (content is! Map) throw const FormatException('无法转换回答的正文');
        final heading = RegExp(
          r'^\s*#{1,6}\s+(.+)$',
          multiLine: true,
        ).firstMatch(markdown)?.group(1);
        final firstLine =
            heading ?? markdown.trimLeft().split(RegExp(r'\r?\n')).first;
        final title = firstLine
            .replaceFirst(RegExp(r'^[-*+>\s]+'), '')
            .replaceAll(RegExp(r'[`*_~\[\]]'), '')
            .trim();
        body = {
          'operationId': const Uuid().v4(),
          'title': title.isEmpty
              ? 'AI 生成页面'
              : String.fromCharCodes(title.runes.take(48)),
          'content': content,
        };
        _pendingAnswerPages[taskId] = body;
      }
      final created = agentMap(
        await _api.post('/api/v1/documents', data: body),
      );
      if (!context.mounted || _disposed) return;
      final id = created['id'];
      if (id is! String || id.isEmpty) {
        throw const FormatException('创建确认缺少新页标识');
      }
      _pendingAnswerPages.remove(taskId);
      _createdAnswerPages[taskId] = id;
      open(id);
    } catch (_) {
      if (context.mounted && !_disposed) {
        final message = _pendingAnswerPages.containsKey(taskId)
            ? '新页创建未确认，可再次点击存为新页以重试。'
            : '无法从回答创建页面，请重试。';
        showKbToast(context, message, tone: KbStatusTone.danger);
      }
    } finally {
      if (!_disposed) _setInserting(false);
    }
  }

  String? _completedAnswer(Map<String, dynamic> task) {
    final status = task['status'];
    final deliveries = agentList(task['deliveries']);
    final hasDeliveredAnswer = deliveries.any(
      (item) => item['kind'] == 'answer' && item['status'] == 'delivered',
    );
    if (status != 'completed' && !hasDeliveredAnswer) return null;
    final answer = task['answer'];
    return answer is String && answer.trim().isNotEmpty ? answer : null;
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
