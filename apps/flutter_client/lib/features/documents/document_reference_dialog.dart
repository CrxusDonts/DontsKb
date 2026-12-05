import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api_client.dart';
import '../../data/session.dart';
import '../../platform/editor_view.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_reference.dart';
import 'document_ui_helpers.dart';

class DocumentReferenceDialog extends StatefulWidget {
  const DocumentReferenceDialog({
    super.key,
    required this.api,
    required this.target,
    required this.pathFor,
    this.authenticatedScope,
  });

  final ApiClient api;
  final DocumentReference target;
  final FutureOr<String> Function(String) pathFor;
  final Object? Function()? authenticatedScope;

  @override
  State<DocumentReferenceDialog> createState() =>
      _DocumentReferenceDialogState();
}

class _DocumentReferenceDialogState extends State<DocumentReferenceDialog> {
  late var _target = widget.target;
  late final _owner = widget.authenticatedScope?.call();
  CancelToken? _request;
  DocumentReferenceSnapshot? _document;
  String _path = '个人空间';
  List<String> _tags = [];
  int _characters = 0;
  bool _failed = false;
  bool _unavailable = false;

  bool get _authorized =>
      widget.authenticatedScope == null ||
      (_owner != null && widget.authenticatedScope!() == _owner);

  @override
  void initState() {
    super.initState();
    unawaited(_load(_target));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    context.watch<SessionController?>();
    if (!_authorized) _request?.cancel();
  }

  Future<void> _load(DocumentReference next) async {
    if (!_authorized) return;
    if (next.documentId == _target.documentId && _document != null) {
      setState(() => _target = next);
      return;
    }
    _request?.cancel();
    final request = _request = CancelToken();
    bool current() =>
        mounted && _authorized && _request == request && !request.isCancelled;
    setState(() {
      _target = next;
      _document = null;
      _path = '个人空间';
      _failed = false;
      _unavailable = false;
      _tags = [];
    });
    unawaited(_loadPath(next.documentId, current));
    try {
      final document = await DocumentReferenceSnapshot.read(
        widget.api,
        next.documentId,
        request,
      );
      if (!current()) return;
      setState(() {
        _document = document;
        _characters = document.characterCount;
      });
    } catch (error) {
      if (current()) {
        setState(() {
          _failed = true;
          _unavailable =
              error is ApiException &&
              const {403, 404, 410}.contains(error.statusCode);
        });
      }
      return;
    }
    try {
      final result = await widget.api.get(
        '/api/v1/documents/${Uri.encodeComponent(next.documentId)}/tags',
        cancelToken: request,
      );
      if (current() && result is List) {
        setState(
          () => _tags = [
            for (final tag in result.whereType<Map>())
              if (tag['name'] case final String label) label,
          ],
        );
      }
    } catch (_) {
      // The article remains readable if optional metadata cannot be fetched.
    }
  }

  Future<void> _loadPath(String documentId, bool Function() current) async {
    try {
      final path = await widget.pathFor(documentId);
      if (current()) setState(() => _path = path);
    } on Exception {
      // The page can be read when its location is temporarily unavailable.
    }
  }

  @override
  void dispose() {
    _request?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final document = _authorized ? _document : null;
    final updated = document?.updatedAt;
    final preferSerif = EditorAppearance.of(context)?.serif ?? false;

    return ensureKbShadTheme(
      context,
      child: Dialog(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        insetPadding: const EdgeInsets.all(20),
        child: SizedBox(
          width: 820,
          height: 760,
          child: KbGlassPanel.reading(
            radius: kb.radiusHeroPanel,
            shadows: kb.shadowOverlay,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  height: kMacTitlebarHeight,
                  padding: const EdgeInsets.fromLTRB(18, 0, 12, 0),
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: kb.hairline, width: 0.5),
                    ),
                  ),
                  child: Row(
                    children: [
                      Icon(LucideIcons.fileText, size: 15, color: kb.ink2),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _authorized ? _path : '个人空间',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ShadButton.outline(
                        size: ShadButtonSize.sm,
                        enabled: _authorized && document != null,
                        onPressed: _authorized && document != null
                            ? () => Navigator.pop(context, _target)
                            : null,
                        child: const Text('在当前页打开'),
                      ),
                      const SizedBox(width: 6),
                      DocumentIconButton(
                        tooltip: '关闭预览',
                        onPressed: () => Navigator.pop(context),
                        icon: LucideIcons.x,
                      ),
                    ],
                  ),
                ),
                if (document != null) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(28, 20, 28, 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          document.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: preferSerif
                              ? kb.serifTextStyle(
                                  fontSize: 24,
                                  fontWeight: FontWeight.w600,
                                  height: 1.25,
                                  color: kb.ink,
                                )
                              : kb.uiTextStyle(
                                  fontSize: 24,
                                  fontWeight: FontWeight.w700,
                                  letterSpacing: -0.4,
                                  height: 1.25,
                                  color: kb.ink,
                                ),
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              [
                                '$_characters 字',
                                if (updated != null)
                                  '更新于 ${MaterialLocalizations.of(context).formatShortDate(updated)}',
                              ].join(' · '),
                              style: kb.tabularTextStyle(
                                fontSize: 12,
                                color: kb.ink2,
                              ),
                            ),
                            for (final tag in _tags)
                              KbStatusPill(
                                label: '#$tag',
                                tone: KbStatusTone.neutral,
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                  Expanded(
                    child: ColoredBox(
                      color: kb.readingSurfaceSolid,
                      child: EditorView(
                        key: ValueKey(_target.documentId),
                        documentId: _target.documentId,
                        initialBlockId: _target.blockId,
                        content: document.editor,
                        showTitle: false,
                        readOnly: true,
                        onChanged: (_) {},
                        onOpenLink: (uri) => launchUrl(
                          uri,
                          mode: LaunchMode.externalApplication,
                        ),
                        onInternalLink: (id, block) =>
                            unawaited(_load((documentId: id, blockId: block))),
                      ),
                    ),
                  ),
                ] else
                  Expanded(
                    child: switch ((_authorized, _failed)) {
                      (false, _) => const KbEmptyState(
                        icon: LucideIcons.lock,
                        title: '当前会话已失效',
                        description: '请重新登录后再查看页面预览。',
                      ),
                      (_, true) => KbEmptyState(
                        icon: LucideIcons.fileWarning,
                        title: _unavailable ? '文章已删除或无权访问' : '无法预览此页面',
                        action: ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: () => _load(_target),
                          child: const Text('重试加载'),
                        ),
                      ),
                      _ => KbSkeleton(
                        enabled: true,
                        child: Padding(
                          padding: const EdgeInsets.all(28),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '正在加载页面预览标题',
                                style: kb.uiTextStyle(
                                  fontSize: 24,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 10),
                              Text(
                                '120 字 · 更新于今天',
                                style: kb.tabularTextStyle(
                                  fontSize: 12,
                                  color: kb.ink2,
                                ),
                              ),
                              const SizedBox(height: 24),
                              Text(
                                '正在加载页面预览… 正文内容占位文本，保持安静阅读节奏。',
                                style: kb.uiTextStyle(
                                  fontSize: 15,
                                  height: 1.8,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    },
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
