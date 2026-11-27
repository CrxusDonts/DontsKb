// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import 'document_session.dart';
import 'document_ui_helpers.dart';
import 'document_version_comparison.dart';

typedef DocumentConflictResolution = ({DocumentSession? server, String? copy});

class DocumentConflictDialog extends StatefulWidget {
  const DocumentConflictDialog({
    super.key,
    required this.session,
    required this.isCurrent,
  });

  final DocumentSession session;
  final bool Function() isCurrent;

  @override
  State<DocumentConflictDialog> createState() => _DocumentConflictDialogState();
}

class _DocumentConflictDialogState extends State<DocumentConflictDialog> {
  late DocumentSnapshot? _server = widget.session.serverVersion;
  bool _showDiff = false;
  bool _busy = false;
  String? _message;

  Future<void> _run(Future<void> Function() action, String error) async {
    if (_busy || !widget.isCurrent()) return;
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      await action();
    } catch (_) {
      if (mounted) setState(() => _message = error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _readServer({required bool use}) async {
    final server = await widget.session.readLatest();
    if (!mounted || !widget.isCurrent()) {
      server.dispose();
      return;
    }
    if (use) {
      Navigator.pop<DocumentConflictResolution>(context, (
        server: server,
        copy: null,
      ));
    } else {
      setState(() => _server = server.current);
      server.dispose();
    }
  }

  Future<void> _createCopy() async {
    final result = await widget.session.createConflictCopy();
    if (!mounted || !widget.isCurrent()) return;
    if (result.includesCurrent) {
      Navigator.pop<DocumentConflictResolution>(context, (
        server: null,
        copy: result.id,
      ));
    } else {
      setState(() {
        _message = '上一次提交的副本已确认。之后的修改仍留在当前窗口，可以再另存一份。';
      });
    }
  }

  Map<String, dynamic> _editor(DocumentSnapshot snapshot) =>
      Map<String, dynamic>.from(snapshot.content['editor'] as Map);

  String _title(DocumentSnapshot snapshot) =>
      snapshot.title.isEmpty ? '无标题' : snapshot.title;

  KbStatusTone _kindTone(String kind) => switch (kind) {
    '新增' => KbStatusTone.success,
    '移除' => KbStatusTone.danger,
    '修改' => KbStatusTone.warning,
    _ => KbStatusTone.primary,
  };

  Widget _preview(String scope, String label, DocumentSnapshot snapshot) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            KbStatusPill(
              label: label,
              tone: scope == 'local'
                  ? KbStatusTone.primary
                  : KbStatusTone.neutral,
            ),
          ],
        ),
        const SizedBox(height: 6),
        SelectableText(
          _title(snapshot),
          style: kb.uiTextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        Expanded(
          child: Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: kb.paper,
              borderRadius: kb.borderRadiusCard,
              border: Border.all(color: kb.line.withValues(alpha: 0.65)),
            ),
            child: EditorView(
              key: ObjectKey(snapshot),
              documentId: '${widget.session.id}:conflict:$scope',
              content: _editor(snapshot),
              showTitle: false,
              readOnly: true,
              onChanged: (_) {},
            ),
          ),
        ),
      ],
    );
  }

  Widget _diffBlock({
    required String label,
    required String text,
    required Color bg,
    required Color accent,
    bool strikethrough = false,
  }) {
    final kb = context.kb;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 6),
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 9),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusCard,
        border: Border(left: BorderSide(color: accent, width: 3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w500,
              color: accent,
            ),
          ),
          const SizedBox(height: 3),
          SelectableText(
            text.isEmpty ? '空块' : text,
            style: kb
                .uiTextStyle(fontSize: 13, height: 1.55)
                .copyWith(
                  decoration: strikethrough
                      ? TextDecoration.lineThrough
                      : TextDecoration.none,
                  decorationColor: accent,
                ),
          ),
        ],
      ),
    );
  }

  Widget _compare(DocumentSnapshot local, DocumentSnapshot server) {
    final kb = context.kb;
    final before = _editor(server);
    final after = _editor(local);
    final changes = compareDocumentBlocks(before, after);
    final assets = compareVersionAssets(before, after);
    return ListView(
      children: [
        if (server.title != local.title) ...[
          Text(
            '标题变更',
            style: kb.uiTextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
          _diffBlock(
            label: '服务器',
            text: _title(server),
            bg: kb.dangerTint,
            accent: kb.danger,
          ),
          _diffBlock(
            label: '当前窗口',
            text: _title(local),
            bg: kb.successTint,
            accent: kb.success,
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Divider(height: 1, thickness: 1, color: kb.line),
          ),
        ],
        if (changes.isEmpty && server.title == local.title)
          Text(
            '两份版本的标题和正文一致。',
            style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
          ),
        for (final change in changes)
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    KbStatusPill(
                      label:
                          '${change.kind}${change.moved && change.kind != '移动' ? '并移动' : ''}',
                      tone: _kindTone(change.kind),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        [
                          if (change.beforePosition case final position?)
                            '服务器第 $position 块',
                          if (change.afterPosition case final position?)
                            '当前窗口第 $position 块',
                        ].join(' · '),
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ),
                  ],
                ),
                if (change.before case final node?)
                  _diffBlock(
                    label: '服务器',
                    text: versionBlockText(node),
                    bg: kb.dangerTint,
                    accent: kb.danger,
                    strikethrough: change.kind == '移除',
                  ),
                if (change.after case final node?)
                  _diffBlock(
                    label: '当前窗口',
                    text: versionBlockText(node),
                    bg: kb.successTint,
                    accent: kb.success,
                  ),
              ],
            ),
          ),
        if (assets.added.isNotEmpty || assets.removed.isNotEmpty) ...[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Divider(height: 1, thickness: 1, color: kb.line),
          ),
          Text(
            '附件引用',
            style: kb.uiTextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 6),
          for (final item in assets.added)
            Text(
              '新增引用：${item.label}',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.success),
            ),
          for (final item in assets.removed)
            Text(
              '移除引用：${item.label}',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
            ),
        ],
      ],
    );
  }

  Widget _full(DocumentSnapshot local, DocumentSnapshot? server) {
    final kb = context.kb;
    return LayoutBuilder(
      builder: (context, constraints) {
        final localPreview = _preview('local', '当前窗口的修改', local);
        final serverPreview = server == null
            ? Container(
                decoration: BoxDecoration(
                  color: kb.paper,
                  borderRadius: kb.borderRadiusCard,
                  border: Border.all(color: kb.line.withValues(alpha: 0.65)),
                ),
                child: KbEmptyState(
                  icon: LucideIcons.cloudOff,
                  title: '服务器版本暂不可用',
                  action: ShadButton.outline(
                    size: ShadButtonSize.sm,
                    enabled: !_busy,
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () => _readServer(use: false),
                            '无法读取服务器版本，当前修改已保留。',
                          ),
                    child: const Text('重试读取'),
                  ),
                ),
              )
            : _preview('server', '服务器已保存版本', server);
        return constraints.maxWidth >= 620
            ? Row(
                children: [
                  Expanded(child: localPreview),
                  const SizedBox(width: 16),
                  Expanded(child: serverPreview),
                ],
              )
            : ListView(
                children: [
                  SizedBox(height: 240, child: localPreview),
                  const SizedBox(height: 16),
                  SizedBox(height: 240, child: serverPreview),
                ],
              );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final local = widget.session.current;
    final server = _server;
    return PopScope(
      canPop: !_busy,
      child: DocumentDialogFrame(
        title: '保存冲突',
        subtitle: '原页面保留服务器内容。你可以另存当前修改，或读取服务器版本。',
        width: 880,
        height: 560,
        headerTrailing: DocumentSegmentedToggle<bool>(
          value: _showDiff,
          options: [
            const (value: false, label: '全文', enabled: true),
            (value: true, label: '差异', enabled: server != null),
          ],
          onChanged: (value) => setState(() => _showDiff = value),
        ),
        body: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: _showDiff && server != null
                    ? _compare(local, server)
                    : _full(local, server),
              ),
              if (_busy) ...[
                const SizedBox(height: 10),
                const Row(
                  children: [
                    KbStatusPill(
                      label: '正在处理…',
                      tone: KbStatusTone.primary,
                      breathing: true,
                    ),
                  ],
                ),
              ],
              if (_message case final message?) ...[
                const SizedBox(height: 10),
                Semantics(
                  liveRegion: true,
                  child: Text(
                    message,
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
                  ),
                ),
              ],
            ],
          ),
        ),
        actions: [
          ShadButton.ghost(
            enabled: !_busy,
            onPressed: _busy ? null : () => Navigator.pop(context),
            child: const Text('稍后处理'),
          ),
          ShadButton.outline(
            enabled: !_busy,
            onPressed: _busy
                ? null
                : () =>
                      _run(() => _readServer(use: true), '无法读取服务器版本，当前修改已保留。'),
            child: const Text('放弃当前修改并使用服务器版本'),
          ),
          ShadButton(
            enabled: !_busy,
            onPressed: _busy
                ? null
                : () => _run(_createCopy, '副本创建未确认，当前修改已保留，可重试。'),
            child: Text(
              widget.session.hasPendingConflictCopy ? '重试另存' : '将当前修改另存为新页面',
            ),
          ),
        ],
      ),
    );
  }
}
