// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'blog_screen_dialogs.dart';
import 'document_share_api.dart';
import 'document_share_dialog.dart';

/// Centralized private share links management tab inside [BlogScreen].
class BlogSharesPane extends StatefulWidget {
  const BlogSharesPane({
    super.key,
    required this.api,
    required this.active,
    this.onOpenDocument,
  });

  final ApiClient api;
  final bool active;
  final void Function(String documentId)? onOpenDocument;

  @override
  State<BlogSharesPane> createState() => _BlogSharesPaneState();
}

class _BlogSharesPaneState extends State<BlogSharesPane> {
  late DocumentShareApi _service = DocumentShareApi(widget.api);
  List<DocumentShareItem> _items = const [];
  bool _loaded = false;
  bool _loading = false;
  String? _busyId;
  String? _copiedId;
  String? _error;
  String _query = '';

  @override
  void initState() {
    super.initState();
    if (widget.active) _load();
  }

  @override
  void didUpdateWidget(covariant BlogSharesPane oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.api != widget.api) {
      _service = DocumentShareApi(widget.api);
      _loaded = false;
    }
    if (widget.active && (!oldWidget.active || !_loaded)) {
      _load();
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await _service.list();
      if (!mounted) return;
      setState(() {
        _items = list;
        _loaded = true;
      });
    } catch (e) {
      if (mounted) setState(() => _error = '读取分享链接失败：$e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleItem(DocumentShareItem item) async {
    if (_busyId != null) return;
    if (item.expired) {
      await _openDialog(item);
      return;
    }
    setState(() {
      _busyId = item.id;
      _error = null;
    });
    try {
      final saved = await _service.upsert(
        item.documentId,
        enabled: !item.enabled,
        expirationPolicy: 'keep',
        baseRevision: item.revision,
      );
      if (!mounted) return;
      setState(() {
        _items = _items
            .map((e) => e.id == item.id ? e.copyWithView(saved) : e)
            .toList(growable: false);
      });
    } catch (e) {
      if (mounted) setState(() => _error = '更新分享状态失败：$e');
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _deleteItem(DocumentShareItem item) async {
    if (_busyId != null) return;
    final title = item.documentTitle.trim().isEmpty
        ? '未命名页面'
        : item.documentTitle.trim();
    final ok = await showBlogConfirmDialog(
      context,
      '删除「$title」的分享链接后，原链接将立即失效且无法恢复。',
      destructive: true,
    );
    if (!ok || !mounted) return;
    setState(() {
      _busyId = item.id;
      _error = null;
    });
    try {
      await _service.delete(item.documentId);
      if (!mounted) return;
      setState(() {
        _items = _items.where((e) => e.id != item.id).toList(growable: false);
      });
    } catch (e) {
      if (mounted) setState(() => _error = '删除分享链接失败：$e');
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _openDialog(DocumentShareItem item) {
    return showDocumentShareDialog(
      context,
      api: widget.api,
      documentId: item.documentId,
      documentTitle: item.documentTitle,
      disabledReason: item.documentActive ? null : '原文档位于回收站，请先恢复后再开启分享。',
      onChanged: (updated) {
        if (!mounted) return;
        setState(() {
          if (updated == null) {
            _items = _items
                .where((e) => e.documentId != item.documentId)
                .toList(growable: false);
          } else {
            _items = _items
                .map(
                  (e) => e.documentId == item.documentId
                      ? e.copyWithView(updated)
                      : e,
                )
                .toList(growable: false);
          }
        });
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final keyword = _query.trim().toLowerCase();
    final filtered = _items
        .where((item) {
          if (keyword.isEmpty) return true;
          final title = item.documentTitle.trim().isEmpty
              ? '未命名页面'
              : item.documentTitle.trim();
          return title.toLowerCase().contains(keyword);
        })
        .toList(growable: false);

    return ListView(
      padding: EdgeInsets.fromLTRB(
        compact ? 16 : 36,
        20,
        compact ? 16 : 36,
        36,
      ),
      children: [
        Text(
          '管理单篇文章的私密只读链接。无需配置公开博客，链接实时同步文章最新保存内容。',
          style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted, height: 1.5),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: ShadInput(
                placeholder: const Text('搜索已分享文章标题'),
                leading: const Padding(
                  padding: EdgeInsets.only(right: 6),
                  child: Icon(LucideIcons.search, size: 14),
                ),
                onChanged: (value) => setState(() => _query = value),
              ),
            ),
            const SizedBox(width: 8),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: !_loading,
              onPressed: _load,
              leading: const Icon(LucideIcons.refreshCw, size: 14),
              child: const Text('刷新'),
            ),
          ],
        ),
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(_error!, style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger)),
        ],
        const SizedBox(height: 16),
        if (_loading && !_loaded)
          KbSkeleton(
            enabled: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                for (var i = 0; i < 3; i++) ...<Widget>[
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: kb.hairline, width: 0.5),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          '公开分享文档标题占位文案',
                          style: kb.uiTextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'https://kb.ddonts.com/s/placeholder-token',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (i < 2) const SizedBox(height: 10),
                ],
              ],
            ),
          )
        else if (filtered.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 36, horizontal: 20),
            decoration: BoxDecoration(
              color: kb.well,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: kb.hairline, width: 0.5),
            ),
            child: Column(
              children: [
                Icon(LucideIcons.link2, size: 24, color: kb.fgMuted),
                const SizedBox(height: 10),
                Text(
                  _items.isEmpty
                      ? '还没有分享链接。在文章右上角菜单选择「分享链接」即可生成。'
                      : '没有匹配的分享链接。',
                  textAlign: TextAlign.center,
                  style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
                ),
              ],
            ),
          )
        else
          for (final item in filtered) ...[
            _ShareRowCard(
              item: item,
              busy: _busyId == item.id,
              copied: _copiedId == item.id,
              onOpenDocument: item.documentActive && widget.onOpenDocument != null
                  ? () => widget.onOpenDocument!(item.documentId)
                  : null,
              onCopy: () async {
                await Clipboard.setData(ClipboardData(text: item.url));
                if (!mounted) return;
                setState(() => _copiedId = item.id);
                Future<void>.delayed(const Duration(seconds: 2), () {
                  if (mounted && _copiedId == item.id) {
                    setState(() => _copiedId = null);
                  }
                });
              },
              onOpenLink: () async {
                final uri = Uri.tryParse(item.url);
                if (uri != null) {
                  await launchUrl(uri, mode: LaunchMode.externalApplication);
                }
              },
              onToggle: () => _toggleItem(item),
              onManage: () => _openDialog(item),
              onDelete: () => _deleteItem(item),
            ),
            const SizedBox(height: 10),
          ],
      ],
    );
  }
}

class _ShareRowCard extends StatelessWidget {
  const _ShareRowCard({
    required this.item,
    required this.busy,
    required this.copied,
    required this.onOpenDocument,
    required this.onCopy,
    required this.onOpenLink,
    required this.onToggle,
    required this.onManage,
    required this.onDelete,
  });

  final DocumentShareItem item;
  final bool busy;
  final bool copied;
  final VoidCallback? onOpenDocument;
  final VoidCallback onCopy;
  final VoidCallback onOpenLink;
  final VoidCallback onToggle;
  final VoidCallback onManage;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = item.documentTitle.trim().isEmpty
        ? '未命名页面'
        : item.documentTitle.trim();
    final statusLabel = !item.documentActive
        ? '原文档在回收站'
        : item.expired
        ? '已过期'
        : item.enabled
        ? '分享中'
        : '已关闭';
    final statusTone = !item.documentActive
        ? KbStatusTone.neutral
        : item.expired
        ? KbStatusTone.warning
        : item.enabled
        ? KbStatusTone.success
        : KbStatusTone.neutral;
    final preview = item.token.length > 10
        ? '/s/${item.token.substring(0, 10)}…'
        : '/s/${item.token}';

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: kb.well,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    GestureDetector(
                      onTap: onOpenDocument,
                      child: Text(
                        title,
                        style: kb.uiTextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: item.documentActive ? kb.fg : kb.fgMuted,
                        ),
                      ),
                    ),
                    KbStatusPill(label: statusLabel, tone: statusTone),
                  ],
                ),
              ),
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                enabled: item.isAccessible && !busy,
                onPressed: onCopy,
                child: Icon(
                  copied ? LucideIcons.check : LucideIcons.copy,
                  size: 14,
                ),
              ),
              if (item.isAccessible)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  enabled: !busy,
                  onPressed: onOpenLink,
                  child: const Icon(LucideIcons.externalLink, size: 14),
                ),
              if (item.documentActive)
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  enabled: !busy,
                  onPressed: onToggle,
                  child: Text(
                    item.expired
                        ? '重新设置'
                        : item.enabled
                        ? '关闭'
                        : '开启',
                  ),
                ),
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                enabled: !busy,
                onPressed: onManage,
                child: const Icon(LucideIcons.settings2, size: 14),
              ),
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                enabled: !busy,
                foregroundColor: kb.danger,
                onPressed: onDelete,
                child: const Icon(LucideIcons.trash2, size: 14),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 12,
            runSpacing: 4,
            children: [
              Text(preview, style: kb.monoTextStyle(fontSize: 11.5, color: kb.fgMuted)),
              Text(
                item.expiresAt != null
                    ? '${item.expired ? '已于' : '有效期至'} ${kbFormatChineseDateTime(item.expiresAt)}'
                    : '永久有效',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
