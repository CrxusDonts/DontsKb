// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import '../captures/capture_repository.dart';
import 'agent_composer_submission.dart';
import 'agent_excerpt.dart';
import 'agent_protocol.dart';
import 'agent_slash_commands.dart';
import 'agent_ui_kit.dart';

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
  final _pendingAnswerCaptures = <String, Map<String, dynamic>>{};
  final _createdAnswerCaptures = <String, String>{};
  String? _savingCaptureTaskId;
  bool _insertingAnswer = false;
  bool _disposed = false;

  void _setInserting(bool value) {
    _insertingAnswer = value;
    notifyListeners();
  }

  void _setSavingCapture(String? taskId) {
    _savingCaptureTaskId = taskId;
    notifyListeners();
  }

  /// Extracts an optional leading Markdown `# heading` as capture `title` and
  /// returns the remaining body as `rawText` (falling back to the full answer
  /// when the answer consists solely of a heading).
  static ({String? title, String rawText}) extractCapturePayload(
    String markdown,
  ) {
    final trimmed = markdown.trim();
    final lines = trimmed.split(RegExp(r'\r?\n'));
    if (lines.isNotEmpty) {
      final match = RegExp(r'^\s*#{1,6}\s+(.+)$').firstMatch(lines.first);
      if (match != null) {
        final heading = match
            .group(1)!
            .replaceAll(RegExp(r'[`*_~\[\]]'), '')
            .trim();
        final rest = lines.skip(1).join('\n').trim();
        if (heading.isNotEmpty) {
          final safeTitle = String.fromCharCodes(heading.runes.take(120));
          final body = rest.isNotEmpty ? rest : trimmed;
          return (
            title: safeTitle,
            rawText: String.fromCharCodes(body.runes.take(20000)),
          );
        }
      }
    }
    return (
      title: null,
      rawText: String.fromCharCodes(trimmed.runes.take(20000)),
    );
  }

  Widget? build(
    BuildContext context,
    Map<String, dynamic> task, {
    Widget? messageMenu,
    AgentAnswerInsert? insert,
    ValueChanged<String>? open,
    ValueChanged<String>? onOpenCapture,
    ValueChanged<int>? onCaptureCreated,
    Future<bool> Function()? beforeSend,
    ValueChanged<String>? onQuickSend,
  }) {
    final markdown = _completedAnswer(task);
    if (markdown == null) return messageMenu;
    final taskId = '${task['id']}';
    final kb = context.kb;
    final savedCaptureId = _createdAnswerCaptures[taskId];
    final savingCapture = _savingCaptureTaskId == taskId;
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
        _AnswerSaveCaptureButton(
          key: ValueKey('agent-answer-save-capture-$taskId'),
          saved: savedCaptureId != null,
          saving: savingCapture,
          onTap: savingCapture || (_savingCaptureTaskId != null)
              ? null
              : () => _saveAnswerAsCapture(
                  context,
                  taskId,
                  markdown,
                  onOpenCapture: onOpenCapture,
                  onCaptureCreated: onCaptureCreated,
                ),
        ),
        ?messageMenu,
        if (onQuickSend != null)
          _AnswerVisualizeButton(taskId: taskId, onSelect: onQuickSend),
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

  Future<void> _saveAnswerAsCapture(
    BuildContext context,
    String taskId,
    String markdown, {
    ValueChanged<String>? onOpenCapture,
    ValueChanged<int>? onCaptureCreated,
  }) async {
    if (_savingCaptureTaskId != null || _disposed) return;
    if (_createdAnswerCaptures[taskId] case final cardId?) {
      if (onOpenCapture != null) {
        onOpenCapture(cardId);
      } else {
        final router = GoRouter.maybeOf(context);
        if (router != null) {
          router.go('/captures?id=${Uri.encodeComponent(cardId)}');
        }
      }
      return;
    }
    _setSavingCapture(taskId);
    try {
      final body = _pendingAnswerCaptures.putIfAbsent(taskId, () {
        final extracted = extractCapturePayload(markdown);
        return <String, dynamic>{
          'clientOperationId': const Uuid().v4(),
          'rawText': extracted.rawText,
          if (extracted.title != null && extracted.title!.isNotEmpty)
            'title': extracted.title,
        };
      });
      final raw = await _api.post('/api/v1/captures', data: body);
      if (!context.mounted || _disposed) return;
      final receipt = captureCreationReceipt(raw);
      final cardId = receipt['id'] as String;
      _pendingAnswerCaptures.remove(taskId);
      _createdAnswerCaptures[taskId] = cardId;
      onCaptureCreated?.call(1);
      showKbToast(context, '已存为收集卡片。', tone: KbStatusTone.success);
    } catch (_) {
      if (context.mounted && !_disposed) {
        showKbToast(context, '保存收集卡片失败，可再次点击重试。', tone: KbStatusTone.danger);
      }
    } finally {
      if (!_disposed) _setSavingCapture(null);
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

class _AnswerVisualizeButton extends StatefulWidget {
  const _AnswerVisualizeButton({required this.taskId, required this.onSelect});

  final String taskId;
  final ValueChanged<String> onSelect;

  @override
  State<_AnswerVisualizeButton> createState() => _AnswerVisualizeButtonState();
}

class _AnswerVisualizeButtonState extends State<_AnswerVisualizeButton> {
  bool _hovered = false;

  Future<void> _openCompactSheet(BuildContext context) async {
    final chosen = await showAgentAdaptiveSheet<String>(
      context: context,
      title: '转为图解',
      contentPadding: const EdgeInsets.fromLTRB(12, 6, 12, 14),
      builder: (sheetContext) {
        final kb = sheetContext.kb;
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (final option in agentAnswerVisualizeOptions)
              ListTile(
                key: ValueKey('agent-answer-visualize-option-${option.id}'),
                dense: true,
                shape: RoundedRectangleBorder(
                  borderRadius: kb.borderRadiusRibbon,
                ),
                leading: Icon(option.icon, size: 16, color: kb.amber),
                title: Text(
                  option.label,
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                    color: kb.ink,
                  ),
                ),
                subtitle: Text(
                  option.description,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
                ),
                onTap: () => Navigator.of(sheetContext).pop(option.prompt),
              ),
          ],
        );
      },
    );
    if (chosen != null && chosen.isNotEmpty) {
      widget.onSelect(chosen);
    }
  }

  Widget _buildPill(KbTokens kb) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(
      color: _hovered ? kb.hover : Colors.transparent,
      borderRadius: kb.borderRadiusFull,
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Icon(
          LucideIcons.sparkles,
          size: 13.5,
          color: _hovered ? kb.fg : kb.fgMuted,
        ),
        const SizedBox(width: 4),
        Text(
          '转为图解',
          style: kb.uiTextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w500,
            color: _hovered ? kb.fg : kb.fgMuted,
          ),
        ),
        const SizedBox(width: 2),
        Icon(
          LucideIcons.chevronDown,
          size: 12,
          color: _hovered ? kb.fg : kb.fgFaint,
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final buttonKey = ValueKey('agent-answer-visualize-${widget.taskId}');
    if (isCompactViewport(context)) {
      return Tooltip(
        message: '将本回答转为图解',
        child: InkWell(
          key: buttonKey,
          borderRadius: kb.borderRadiusFull,
          onTap: () => _openCompactSheet(context),
          child: _buildPill(kb),
        ),
      );
    }
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: PopupMenuButton<String>(
        key: buttonKey,
        tooltip: '将本回答转为图解',
        padding: EdgeInsets.zero,
        onSelected: widget.onSelect,
        itemBuilder: (menuContext) => <PopupMenuEntry<String>>[
          for (final option in agentAnswerVisualizeOptions)
            kbPopupMenuItem<String>(
              menuContext,
              value: option.prompt,
              icon: option.icon,
              label: option.label,
            ),
        ],
        child: _buildPill(kb),
      ),
    );
  }
}

class _AnswerSaveCaptureButton extends StatefulWidget {
  const _AnswerSaveCaptureButton({
    super.key,
    required this.saved,
    required this.saving,
    required this.onTap,
  });

  final bool saved;
  final bool saving;
  final VoidCallback? onTap;

  @override
  State<_AnswerSaveCaptureButton> createState() =>
      _AnswerSaveCaptureButtonState();
}

class _AnswerSaveCaptureButtonState extends State<_AnswerSaveCaptureButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final label = widget.saving
        ? '保存中…'
        : widget.saved
        ? '查看卡片'
        : '存为收集卡片';
    final fg = widget.saved
        ? kb.amber
        : _hovered
        ? kb.fg
        : kb.fgMuted;
    return Tooltip(
      message: widget.saved ? '查看已保存的收集卡片' : '将本回答存为收集卡片',
      child: MouseRegion(
        cursor: widget.onTap == null
            ? SystemMouseCursors.basic
            : SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: InkWell(
          borderRadius: kb.borderRadiusFull,
          onTap: widget.onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: widget.saved
                  ? kb.glow.withValues(alpha: 0.18)
                  : _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusFull,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (widget.saving)
                  KbSpinner(color: kb.amber, label: '正在保存收集卡片')
                else
                  Icon(
                    widget.saved ? LucideIcons.check : LucideIcons.inbox,
                    size: 13.5,
                    color: fg,
                  ),
                const SizedBox(width: 4),
                Text(
                  label,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: widget.saved
                        ? FontWeight.w600
                        : FontWeight.w500,
                    color: fg,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
