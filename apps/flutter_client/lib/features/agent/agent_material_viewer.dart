import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/responsive_layout.dart';
import '../../data/session.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

String agentMaterialSourceTaskId(
  String fallbackTaskId,
  Map<String, dynamic> material,
  List<Map<String, dynamic>> visibleRefs,
) {
  final direct = material['sourceTaskId'];
  if (direct is String && direct.isNotEmpty) return direct;
  final materialId = material['id'];
  if (materialId is String) {
    for (final summary in visibleRefs) {
      final ref = agentMap(summary['ref']);
      if (ref['refType'] == 'material' &&
          ref['materialId'] == materialId &&
          ref['sourceTaskId'] is String &&
          (ref['sourceTaskId'] as String).isNotEmpty) {
        return ref['sourceTaskId'] as String;
      }
    }
  }
  return fallbackTaskId;
}

Future<void> showAgentMaterial(
  BuildContext context, {
  required AgentWorkspaceRepository repository,
  required String taskId,
  required Map<String, dynamic> material,
  bool Function()? isScopeCurrent,
  ValueChanged<String>? onOpenDocument,
}) async {
  final id = material['id'];
  if (id is! String || id.isEmpty) return;
  final session = context.read<SessionController?>();
  final account = session?.account;
  bool current() =>
      context.mounted &&
      (isScopeCurrent?.call() ?? true) &&
      (session == null ||
          (account != null &&
              identical(session.account, account) &&
              !session.reauthenticationRequired));
  if (!current()) return;
  final compact = isCompactViewport(context);
  final documentId = compact
      ? await showModalBottomSheet<String>(
          context: context,
          useRootNavigator: true,
          isScrollControlled: true,
          useSafeArea: true,
          backgroundColor: context.kb.surface,
          barrierColor: context.kb.scrim,
          shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
          ),
          builder: (_) => _MaterialViewer(
            repository: repository,
            taskId: taskId,
            materialId: id,
            material: material,
            session: session,
            isScopeCurrent: current,
            canOpenDocument: onOpenDocument != null,
            asBottomSheet: true,
          ),
        )
      : await showDialog<String>(
          context: context,
          builder: (_) => _MaterialViewer(
            repository: repository,
            taskId: taskId,
            materialId: id,
            material: material,
            session: session,
            isScopeCurrent: current,
            canOpenDocument: onOpenDocument != null,
          ),
        );
  if (documentId != null && current()) onOpenDocument?.call(documentId);
}

class _MaterialViewer extends StatefulWidget {
  const _MaterialViewer({
    required this.repository,
    required this.taskId,
    required this.materialId,
    required this.material,
    required this.session,
    required this.isScopeCurrent,
    required this.canOpenDocument,
    this.asBottomSheet = false,
  });

  final AgentWorkspaceRepository repository;
  final String taskId, materialId;
  final Map<String, dynamic> material;
  final SessionController? session;
  final bool Function() isScopeCurrent;
  final bool canOpenDocument;
  final bool asBottomSheet;

  @override
  State<_MaterialViewer> createState() => _MaterialViewerState();
}

class _MaterialViewerState extends State<_MaterialViewer> {
  Map<String, dynamic>? _source;
  Map<String, dynamic> _card = const {};
  String _text = '';
  int? _nextOffset = 0;
  bool _loading = false, _failed = false, _showOriginal = false;
  final _request = CancelToken();

  bool get _current => !_request.isCancelled && widget.isScopeCurrent();

  @override
  void initState() {
    super.initState();
    widget.session?.addListener(_checkScope);
    _read();
  }

  @override
  void dispose() {
    widget.session?.removeListener(_checkScope);
    _request.cancel();
    super.dispose();
  }

  bool _checkScope() {
    if (_current) return true;
    if (!_request.isCancelled) {
      _request.cancel();
      setState(() {
        _source = null;
        _card = const {};
        _text = '';
        _nextOffset = null;
      });
    }
    return false;
  }

  Future<void> _read() async {
    final offset = _nextOffset;
    if (!_checkScope() || offset == null || _loading) return;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final page = await widget.repository.material(
        widget.taskId,
        widget.materialId,
        offset,
        cancelToken: _request,
      );
      if (!mounted || !_checkScope()) return;
      final material = agentMap(page['material']);
      final next = page['nextOffset'];
      final text = page['text'];
      final previous = _source;
      if (page['offset'] != offset ||
          material['id'] != widget.materialId ||
          material['revision'] is! int ||
          material['sha256'] is! String ||
          (previous != null &&
              (material['revision'] != previous['revision'] ||
                  material['sha256'] != previous['sha256'])) ||
          (next != null && (next is! int || next <= offset)) ||
          text is! String) {
        throw StateError('冻结材料版本或分页游标无效');
      }
      setState(() {
        _source = material;
        _card = agentMap(
          page['card'] ??
              material['card'] ??
              (previous == null ? widget.material['card'] : _card),
        );
        _text += text;
        _nextOffset = next as int?;
      });
    } catch (_) {
      if (mounted && _checkScope()) setState(() => _failed = true);
    } finally {
      if (mounted && _current) setState(() => _loading = false);
    }
  }

  Future<void> _openLink(Uri url) async {
    if (!_checkScope()) return;
    try {
      if (await launchUrl(url, mode: LaunchMode.externalApplication)) return;
    } on Exception {
      // A failed external launch leaves the material open.
    }
    if (!mounted || !_checkScope()) return;
    showKbToast(context, '无法打开来源链接。', tone: KbStatusTone.warning);
  }

  Widget _wrapShell(
    BuildContext context, {
    required double maxWidth,
    required double maxHeight,
    required Widget child,
  }) {
    final kb = context.kb;
    if (widget.asBottomSheet) {
      final size = MediaQuery.sizeOf(context);
      return SafeArea(
        top: false,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: size.height * 0.88),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  margin: const EdgeInsets.only(top: 10, bottom: 4),
                  decoration: BoxDecoration(
                    color: kb.lineStrong,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              Flexible(fit: FlexFit.loose, child: child),
            ],
          ),
        ),
      );
    }
    return Dialog(
      backgroundColor: kb.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusDialog,
        side: BorderSide(color: kb.line),
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth, maxHeight: maxHeight),
        child: child,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final close = ShadButton.outline(
      size: ShadButtonSize.sm,
      onPressed: () => Navigator.pop(context),
      child: const Text('关闭'),
    );
    if (!_current) {
      return _wrapShell(
        context,
        maxWidth: 420,
        maxHeight: 360,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 15, 18, 10),
              child: Text(
                '材料无法继续查看',
                style: kb.uiTextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                  color: kb.fg,
                ),
              ),
            ),
            Divider(height: 1, color: kb.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 14, 18, 14),
              child: Text(
                '登录或会话已变化，请关闭后重新打开。',
                style: kb.uiTextStyle(
                  fontSize: 13,
                  height: 1.5,
                  color: kb.fgMuted,
                ),
              ),
            ),
            Divider(height: 1, color: kb.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 10, 18, 12),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: <Widget>[close],
              ),
            ),
          ],
        ),
      );
    }
    final source = _source;
    final subtitle = _nonempty(_card['subtitle']);
    final summary = _nonempty(_card['summary']);
    final url = _sourceUrl(_card['url']);
    final items = agentList(_card['items'])
        .where(
          (item) =>
              _nonempty(item['title']) != null ||
              _nonempty(item['domain']) != null ||
              _nonempty(item['snippet']) != null ||
              _sourceUrl(item['url']) != null,
        )
        .toList();
    final hasCard =
        subtitle != null || summary != null || url != null || items.isNotEmpty;
    final documentId = _nonempty((source ?? widget.material)['documentId']);
    final titleText =
        '${source?['title'] ?? widget.material['title'] ?? '参考材料'}';
    final initialLoading =
        source == null && _text.isEmpty && !hasCard && _loading;

    return _wrapShell(
      context,
      maxWidth: initialLoading ? 480 : 620,
      maxHeight: 560,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 14, 18, 12),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    titleText,
                    style: kb.uiTextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      height: 1.35,
                      color: kb.fg,
                    ),
                  ),
                ),
                if (source?['revision'] case final int revision) ...<Widget>[
                  const SizedBox(width: 10),
                  KbStatusPill(
                    label: '冻结版本 v$revision',
                    tone: KbStatusTone.neutral,
                  ),
                ],
              ],
            ),
          ),
          Divider(height: 1, color: kb.line),
          Flexible(
            fit: FlexFit.loose,
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(18, 14, 18, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                spacing: 12,
                children: <Widget>[
                  if (subtitle != null || url != null)
                    Wrap(
                      spacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        if (subtitle != null)
                          Text(
                            subtitle,
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.fgMuted,
                            ),
                          ),
                        if (url != null)
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: () => _openLink(url),
                            leading: const Icon(
                              LucideIcons.externalLink,
                              size: 13,
                            ),
                            child: const Text('打开链接'),
                          ),
                      ],
                    ),
                  if (summary != null)
                    SelectableText(
                      summary,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        height: 1.6,
                        color: kb.fg,
                      ),
                    ),
                  for (final item in items) _sourceItem(item),
                  if (_text.isNotEmpty) ...<Widget>[
                    if (hasCard)
                      ShadButton.ghost(
                        size: ShadButtonSize.sm,
                        onPressed: () =>
                            setState(() => _showOriginal = !_showOriginal),
                        leading: Icon(
                          _showOriginal
                              ? LucideIcons.chevronUp
                              : LucideIcons.chevronDown,
                          size: 14,
                        ),
                        child: Text(_showOriginal ? '收起冻结原文' : '查看冻结原文'),
                      ),
                    if (!hasCard || _showOriginal)
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: kb.paper,
                          borderRadius: kb.borderRadiusCard,
                          border: Border.all(color: kb.line),
                        ),
                        child: SelectableText(
                          _text,
                          style: kb.uiTextStyle(
                            fontSize: 13,
                            height: 1.65,
                            color: kb.fg,
                          ),
                        ),
                      ),
                  ] else if (source != null && !hasCard)
                    Text(
                      '这份材料暂无可显示内容',
                      style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
                    ),
                  if (_loading)
                    Semantics(
                      label: '正在读取材料',
                      child: ExcludeSemantics(
                        child: AgentLoadingPlaceholder(
                          lines: initialLoading ? 3 : 2,
                          padding: const EdgeInsets.symmetric(vertical: 6),
                        ),
                      ),
                    ),
                  if (_failed)
                    Semantics(
                      liveRegion: true,
                      child: KbBanner(
                        message: source == null ? '无法加载这份材料' : '剩余内容未能加载',
                        tone: KbStatusTone.danger,
                        margin: EdgeInsets.zero,
                        rounded: true,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 9,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          Divider(height: 1, color: kb.line),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 10, 18, 12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                if (!_loading && _nextOffset != null) ...<Widget>[
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: _read,
                    child: Text(_failed ? '重试' : '继续读取材料'),
                  ),
                  const SizedBox(width: 8),
                ],
                if (widget.canOpenDocument && documentId != null) ...<Widget>[
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: () {
                      if (_checkScope()) Navigator.pop(context, documentId);
                    },
                    child: const Text('打开文章'),
                  ),
                  const SizedBox(width: 8),
                ],
                close,
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _sourceItem(Map<String, dynamic> item) {
    final kb = context.kb;
    final title = _nonempty(item['title']);
    final domain = _nonempty(item['domain']);
    final snippet = _nonempty(item['snippet']);
    final url = _sourceUrl(item['url']);
    return Container(
      decoration: BoxDecoration(
        color: kb.paper,
        border: Border.all(color: kb.line),
        borderRadius: kb.borderRadiusCard,
      ),
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: <Widget>[
                if (domain != null)
                  Text(
                    domain,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: kb.fgMuted,
                    ),
                  ),
                if (title != null)
                  Text(
                    title,
                    style: kb.uiTextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                if (snippet != null)
                  SelectableText(
                    snippet,
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      height: 1.5,
                      color: kb.fgMuted,
                    ),
                  ),
                if (title == null &&
                    domain == null &&
                    snippet == null &&
                    url != null)
                  Text(url.host),
              ],
            ),
          ),
          if (url != null)
            IconButton(
              onPressed: () => _openLink(url),
              icon: Icon(LucideIcons.externalLink, size: 15, color: kb.primary),
              tooltip: '打开原网页',
            ),
        ],
      ),
    );
  }
}

String? _nonempty(Object? raw) {
  final value = raw is String ? raw.trim() : null;
  return value?.isNotEmpty == true ? value : null;
}

Uri? _sourceUrl(Object? raw) {
  if (raw is! String) return null;
  final uri = Uri.tryParse(raw.trim());
  return uri != null &&
          const {'http', 'https'}.contains(uri.scheme) &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty
      ? uri
      : null;
}
