// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

/// Scheme prefix for canonical inline object references (`output:`, `doc:`,
/// `capture:`). Distinct from `dontskb-material:` inline citations.
const agentInlineRefPrefix = 'dontskb-ref:';

enum AgentInlineRefKind { output, document, capture }

/// Parsed canonical `dontskb-ref:` target.
@immutable
class AgentInlineRef {
  const AgentInlineRef.output({required this.taskId, required this.outputId})
    : kind = AgentInlineRefKind.output,
      documentId = null,
      captureId = null;

  const AgentInlineRef.document({required this.documentId})
    : kind = AgentInlineRefKind.document,
      taskId = null,
      outputId = null,
      captureId = null;

  const AgentInlineRef.capture({required this.captureId})
    : kind = AgentInlineRefKind.capture,
      taskId = null,
      outputId = null,
      documentId = null;

  final AgentInlineRefKind kind;
  final String? taskId;
  final String? outputId;
  final String? documentId;
  final String? captureId;

  String get key => switch (kind) {
    AgentInlineRefKind.output => 'output:$taskId/$outputId',
    AgentInlineRefKind.document => 'doc:$documentId',
    AgentInlineRefKind.capture => 'capture:$captureId',
  };

  Map<String, dynamic> toWorkRef() => switch (kind) {
    AgentInlineRefKind.output => <String, dynamic>{
      'refType': 'output',
      'sourceTaskId': taskId,
      'outputId': outputId,
    },
    AgentInlineRefKind.document => <String, dynamic>{
      'refType': 'document',
      'documentId': documentId,
    },
    AgentInlineRefKind.capture => <String, dynamic>{
      'refType': 'capture',
      'captureId': captureId,
    },
  };

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is AgentInlineRef &&
          kind == other.kind &&
          taskId == other.taskId &&
          outputId == other.outputId &&
          documentId == other.documentId &&
          captureId == other.captureId;

  @override
  int get hashCode =>
      Object.hash(kind, taskId, outputId, documentId, captureId);
}

final _whitespaceRe = RegExp(r'\s');

bool _isSafeRefSegment(String value) =>
    value.isNotEmpty &&
    value != '.' &&
    value != '..' &&
    !value.contains('/') &&
    !value.contains('\\') &&
    !_whitespaceRe.hasMatch(value) &&
    !value.codeUnits.any((unit) => unit < 32 || unit == 127);

/// Returns true when [url] uses the `dontskb-ref:` scheme (case-insensitive,
/// valid or invalid) so non-canonical variants degrade quietly instead of
/// falling through to external link launch.
bool isAgentInlineRefUrl(String url) {
  final trimmed = url.trim();
  return trimmed.length >= agentInlineRefPrefix.length &&
      trimmed.substring(0, agentInlineRefPrefix.length).toLowerCase() ==
          agentInlineRefPrefix;
}

/// Parses strictly lowercase canonical `dontskb-ref:` URIs:
/// - `dontskb-ref:output:<taskId>/<outputId>`
/// - `dontskb-ref:doc:<documentId>`
/// - `dontskb-ref:capture:<captureId>`
///
/// Returns `null` for uppercase schemes, path traversal segments (`.` / `..`),
/// or unverified/non-canonical forms (e.g. `dontskb-ref:o99`).
AgentInlineRef? parseAgentInlineRef(String url) {
  final trimmed = url.trim();
  if (!trimmed.startsWith(agentInlineRefPrefix)) return null;
  final rest = trimmed.substring(agentInlineRefPrefix.length);
  if (rest.isEmpty || _whitespaceRe.hasMatch(rest)) return null;

  if (rest.startsWith('output:')) {
    final body = rest.substring('output:'.length);
    final slash = body.indexOf('/');
    if (slash <= 0 ||
        slash >= body.length - 1 ||
        body.contains('/', slash + 1)) {
      return null;
    }
    final taskId = body.substring(0, slash);
    final outputId = body.substring(slash + 1);
    if (!_isSafeRefSegment(taskId) || !_isSafeRefSegment(outputId)) {
      return null;
    }
    return AgentInlineRef.output(taskId: taskId, outputId: outputId);
  }
  if (rest.startsWith('doc:')) {
    final id = rest.substring('doc:'.length);
    if (!_isSafeRefSegment(id)) return null;
    return AgentInlineRef.document(documentId: id);
  }
  if (rest.startsWith('capture:')) {
    final id = rest.substring('capture:'.length);
    if (!_isSafeRefSegment(id)) return null;
    return AgentInlineRef.capture(captureId: id);
  }
  return null;
}

/// Shared icon and concise type subtitle for workspace output artifacts.
({IconData icon, String typeLabel}) agentArtifactTypeMeta({
  required String fileName,
  String? contentType,
}) {
  final lower = fileName.toLowerCase();
  final mime = contentType?.toLowerCase() ?? '';
  if (lower.endsWith('.html') ||
      lower.endsWith('.htm') ||
      mime.contains('text/html')) {
    return (icon: LucideIcons.globe, typeLabel: 'HTML 交互页');
  }
  if (lower.endsWith('.svg') || mime.contains('image/svg+xml')) {
    return (icon: LucideIcons.shapes, typeLabel: 'SVG 矢量图');
  }
  if (lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp') ||
      lower.endsWith('.gif') ||
      mime.startsWith('image/')) {
    return (icon: LucideIcons.image, typeLabel: '图片');
  }
  if (lower.endsWith('.md') ||
      lower.endsWith('.markdown') ||
      mime.contains('markdown')) {
    return (icon: LucideIcons.fileText, typeLabel: 'Markdown 文档');
  }
  if (lower.endsWith('.csv') ||
      lower.endsWith('.tsv') ||
      mime.contains('csv') ||
      mime.contains('tab-separated')) {
    return (icon: LucideIcons.table, typeLabel: '数据表格');
  }
  if (lower.endsWith('.json') ||
      lower.endsWith('.yaml') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.xml') ||
      mime.contains('json')) {
    return (icon: LucideIcons.fileCode, typeLabel: '结构化数据');
  }
  if (lower.endsWith('.dart') ||
      lower.endsWith('.ts') ||
      lower.endsWith('.tsx') ||
      lower.endsWith('.js') ||
      lower.endsWith('.py') ||
      lower.endsWith('.java') ||
      lower.endsWith('.sh') ||
      lower.endsWith('.css') ||
      lower.endsWith('.sql')) {
    return (icon: LucideIcons.fileCode, typeLabel: '代码文件');
  }
  if (lower.endsWith('.pdf') || mime.contains('pdf')) {
    return (icon: LucideIcons.fileText, typeLabel: 'PDF 文档');
  }
  return (icon: LucideIcons.fileOutput, typeLabel: '产物文件');
}

Map<String, dynamic>? _findOutputInTaskWorkspace(
  Map<String, dynamic> task,
  String taskId,
  String outputId,
) {
  if (task['id'] != taskId) return null;
  Map<String, dynamic>? best;
  for (final item in agentList(task['workspaceOutputs'])) {
    if (item['id'] != outputId) continue;
    if (best == null) {
      best = item;
      continue;
    }
    final bestVersion = best['version'] is int ? best['version'] as int : -1;
    final nextVersion = item['version'] is int ? item['version'] as int : -1;
    if (nextVersion >= bestVersion) best = item;
  }
  return best;
}

Map<String, dynamic>? _findOutputInTaskDeliveries(
  Map<String, dynamic> task,
  String taskId,
  String outputId,
) {
  Map<String, dynamic>? bestDelivery;
  for (final delivery in agentList(task['deliveries'])) {
    if (delivery['kind'] != 'output') continue;
    final ref = agentMap(delivery['ref']);
    if (ref['refType'] != 'output' || ref['outputId'] != outputId) continue;
    final refTaskId = ref['sourceTaskId'];
    if (refTaskId is String && refTaskId.isNotEmpty && refTaskId != taskId) {
      continue;
    }
    if (bestDelivery == null ||
        (bestDelivery['status'] != 'delivered' &&
            delivery['status'] == 'delivered')) {
      bestDelivery = delivery;
    }
  }
  if (bestDelivery == null) return null;
  final ref = agentMap(bestDelivery['ref']);
  final path = ref['relativePath'] as String?;
  final fileName = path != null && path.isNotEmpty
      ? path.split('/').last
      : kbNonEmptyString(bestDelivery['label']);
  return <String, dynamic>{
    'id': outputId,
    'sourceTaskId': taskId,
    if (ref['version'] != null) 'version': ref['version'],
    if (ref['sha256'] != null) 'sha256': ref['sha256'],
    if (path != null && path.isNotEmpty) 'relativePath': path,
    'fileName': ?fileName,
  };
}

/// Resolves `output:<taskId>/<outputId>` against [currentTask] first, then
/// across [conversationTasks] (`workspaceOutputs`, then `deliveries`).
({String taskId, Map<String, dynamic> output})? resolveAgentInlineOutputRef(
  String taskId,
  String outputId, {
  Map<String, dynamic>? currentTask,
  List<Map<String, dynamic>> conversationTasks = const [],
}) {
  final orderedTasks = <Map<String, dynamic>>[
    ?currentTask,
    for (final task in conversationTasks)
      if (!identical(task, currentTask)) task,
  ];
  for (final task in orderedTasks) {
    final matched = _findOutputInTaskWorkspace(task, taskId, outputId);
    if (matched != null) return (taskId: taskId, output: matched);
  }
  for (final task in orderedTasks) {
    final matched = _findOutputInTaskDeliveries(task, taskId, outputId);
    if (matched != null) return (taskId: taskId, output: matched);
  }
  return null;
}

/// Routes a tapped canonical [AgentInlineRef] to [onOpenWorkspaceOutput] (when
/// an `output:` ref resolves in current/conversation outputs or deliveries) or
/// [onOpenWorkRef].
void dispatchAgentInlineRef(
  AgentInlineRef ref, {
  Map<String, dynamic>? currentTask,
  List<Map<String, dynamic>> conversationTasks = const [],
  void Function(String taskId, Map<String, dynamic> output)?
  onOpenWorkspaceOutput,
  ValueChanged<Map<String, dynamic>>? onOpenWorkRef,
}) {
  switch (ref.kind) {
    case AgentInlineRefKind.output:
      final resolved = resolveAgentInlineOutputRef(
        ref.taskId!,
        ref.outputId!,
        currentTask: currentTask,
        conversationTasks: conversationTasks,
      );
      if (resolved != null && onOpenWorkspaceOutput != null) {
        onOpenWorkspaceOutput(resolved.taskId, resolved.output);
        return;
      }
      if (resolved != null && onOpenWorkRef != null) {
        final output = resolved.output;
        onOpenWorkRef(<String, dynamic>{
          ...ref.toWorkRef(),
          if (output['version'] != null) 'version': output['version'],
          if (output['sha256'] != null) 'sha256': output['sha256'],
          if (output['relativePath'] != null)
            'relativePath': output['relativePath'],
        });
        return;
      }
      onOpenWorkRef?.call(ref.toWorkRef());
    case AgentInlineRefKind.document:
    case AgentInlineRefKind.capture:
      onOpenWorkRef?.call(ref.toWorkRef());
  }
}

/// Compact inline file/object pill for `dontskb-ref:` Markdown links.
class AgentInlineRefChip extends StatefulWidget {
  const AgentInlineRefChip({
    super.key,
    required this.ref,
    required this.label,
    this.outputMeta,
    this.textStyle,
    this.onTap,
  });

  final AgentInlineRef ref;
  final String label;
  final Map<String, dynamic>? outputMeta;
  final TextStyle? textStyle;
  final VoidCallback? onTap;

  @override
  State<AgentInlineRefChip> createState() => _AgentInlineRefChipState();
}

class _AgentInlineRefChipState extends State<AgentInlineRefChip> {
  bool _hovered = false;

  IconData _iconForRef() {
    switch (widget.ref.kind) {
      case AgentInlineRefKind.document:
        return LucideIcons.fileText;
      case AgentInlineRefKind.capture:
        return LucideIcons.inbox;
      case AgentInlineRefKind.output:
        final metaName = kbNonEmptyString(widget.outputMeta?['fileName']);
        final fileName =
            metaName != null &&
                metaName.contains('.') &&
                !widget.label.contains('.')
            ? metaName
            : widget.label;
        return agentArtifactTypeMeta(
          fileName: fileName,
          contentType: widget.outputMeta?['contentType'] as String?,
        ).icon;
    }
  }

  String _displayLabel() {
    final trimmed = widget.label.trim();
    if (trimmed.isNotEmpty) return trimmed;
    return switch (widget.ref.kind) {
      AgentInlineRefKind.output =>
        kbNonEmptyString(widget.outputMeta?['fileName']) ?? '产物文件',
      AgentInlineRefKind.document => '知识库文章',
      AgentInlineRefKind.capture => '收集卡片',
    };
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.onTap != null;
    final displayText = _displayLabel();
    final baseFontSize = widget.textStyle?.fontSize ?? 14.0;
    final chipFontSize = (baseFontSize - 1.5).clamp(11.5, 13.5);
    final icon = _iconForRef();

    final chip = AnimatedContainer(
      duration: KbMotion.fastOf(context),
      margin: const EdgeInsets.symmetric(horizontal: 2),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
      constraints: const BoxConstraints(maxWidth: 260),
      decoration: BoxDecoration(
        color: _hovered && interactive ? kb.hover : kb.well,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(
          color: _hovered && interactive ? kb.lineStrong : kb.hairline,
          width: 0.5,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(
            icon,
            size: 12,
            color: _hovered && interactive ? kb.fg : kb.fgMuted,
          ),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              displayText,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: chipFontSize,
                fontWeight: FontWeight.w500,
                height: 1.2,
                color: kb.fg,
              ),
            ),
          ),
        ],
      ),
    );

    final target = MouseRegion(
      cursor: interactive ? SystemMouseCursors.click : MouseCursor.defer,
      onEnter: interactive ? (_) => setState(() => _hovered = true) : null,
      onExit: interactive ? (_) => setState(() => _hovered = false) : null,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: chip,
      ),
    );

    return Semantics(
      button: interactive,
      label: displayText,
      child: KeyedSubtree(
        key: ValueKey('agent-inline-ref-${widget.ref.key}'),
        child: target,
      ),
    );
  }
}
