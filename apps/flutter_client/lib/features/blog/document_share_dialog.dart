// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/workspace_shad_theme.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'document_share_api.dart';

enum _ShareExpiryPreset { never, days7, days30 }

Future<void> showDocumentShareDialog(
  BuildContext context, {
  required ApiClient api,
  required String documentId,
  required String documentTitle,
  Future<bool> Function()? beforeShare,
  String? disabledReason,
  ValueChanged<DocumentShareView?>? onChanged,
}) {
  return showKbDialog<void>(
    context: context,
    builder: (dialogContext) => ensureKbShadTheme(
      dialogContext,
      child: _DocumentShareDialog(
        service: DocumentShareApi(api),
        documentId: documentId,
        documentTitle: documentTitle,
        beforeShare: beforeShare,
        disabledReason: disabledReason,
        onChanged: onChanged,
      ),
    ),
  );
}

class _DocumentShareDialog extends StatefulWidget {
  const _DocumentShareDialog({
    required this.service,
    required this.documentId,
    required this.documentTitle,
    this.beforeShare,
    this.disabledReason,
    this.onChanged,
  });

  final DocumentShareApi service;
  final String documentId;
  final String documentTitle;
  final Future<bool> Function()? beforeShare;
  final String? disabledReason;
  final ValueChanged<DocumentShareView?>? onChanged;

  @override
  State<_DocumentShareDialog> createState() => _DocumentShareDialogState();
}

class _DocumentShareDialogState extends State<_DocumentShareDialog> {
  DocumentShareView? _share;
  bool _loading = true;
  bool _busy = false;
  bool _copied = false;
  String? _error;
  String? _pendingConfirm; // 'rotate' | 'delete'

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final value = await widget.service.get(widget.documentId);
      if (!mounted) return;
      setState(() => _share = value);
    } catch (e) {
      if (mounted) setState(() => _error = '无法读取分享状态：$e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  _ShareExpiryPreset _currentPreset() {
    final expiresAt = _share?.expiresAt;
    if (expiresAt == null) return _ShareExpiryPreset.never;
    final parsed = DateTime.tryParse(expiresAt);
    if (parsed == null) return _ShareExpiryPreset.never;
    final remaining = parsed.difference(DateTime.now().toUtc());
    return remaining.inDays <= 14
        ? _ShareExpiryPreset.days7
        : _ShareExpiryPreset.days30;
  }

  Future<void> _runMutation(Future<void> Function() action) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
      _pendingConfirm = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggle(bool nextEnabled) async {
    if (nextEnabled && widget.disabledReason != null) {
      setState(() => _error = widget.disabledReason);
      return;
    }
    await _runMutation(() async {
      if (nextEnabled && widget.beforeShare != null) {
        final ready = await widget.beforeShare!();
        if (!ready) return;
      }
      final current = _share;
      final policy = current == null
          ? 'never'
          : (nextEnabled && current.expired ? 'never' : 'keep');
      final saved = await widget.service.upsert(
        widget.documentId,
        enabled: nextEnabled,
        expirationPolicy: policy,
        baseRevision: current?.revision ?? 0,
      );
      if (!mounted) return;
      setState(() => _share = saved);
      widget.onChanged?.call(saved);
    });
  }

  Future<void> _changeExpiry(_ShareExpiryPreset preset) async {
    final current = _share;
    if (current == null) return;
    final shouldEnable = current.enabled || current.expired;
    if (shouldEnable && widget.disabledReason != null) {
      setState(() => _error = widget.disabledReason);
      return;
    }
    await _runMutation(() async {
      if (shouldEnable && widget.beforeShare != null) {
        final ready = await widget.beforeShare!();
        if (!ready) return;
      }
      final isNever = preset == _ShareExpiryPreset.never;
      final days = preset == _ShareExpiryPreset.days7 ? 7 : 30;
      final saved = await widget.service.upsert(
        widget.documentId,
        enabled: shouldEnable,
        expirationPolicy: isNever ? 'never' : 'until',
        expiresAt: isNever
            ? null
            : DateTime.now().toUtc().add(Duration(days: days)).toIso8601String(),
        baseRevision: current.revision,
      );
      if (!mounted) return;
      setState(() => _share = saved);
      widget.onChanged?.call(saved);
    });
  }

  Future<void> _rotate() async {
    final current = _share;
    if (current == null) return;
    await _runMutation(() async {
      final rotated = await widget.service.rotate(
        widget.documentId,
        current.revision,
      );
      if (!mounted) return;
      setState(() => _share = rotated);
      widget.onChanged?.call(rotated);
    });
  }

  Future<void> _delete() async {
    if (_share == null) return;
    await _runMutation(() async {
      await widget.service.delete(widget.documentId);
      if (!mounted) return;
      setState(() => _share = null);
      widget.onChanged?.call(null);
    });
  }

  Future<void> _copyLink() async {
    final url = _share?.url;
    if (url == null) return;
    await Clipboard.setData(ClipboardData(text: url));
    if (!mounted) return;
    setState(() => _copied = true);
    Future<void>.delayed(const Duration(seconds: 2), () {
      if (mounted) setState(() => _copied = false);
    });
  }

  Future<void> _openLink() async {
    final url = _share?.url;
    if (url == null) return;
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final share = _share;
    final live = share?.isLive ?? false;
    final title = widget.documentTitle.trim().isEmpty
        ? '未命名页面'
        : widget.documentTitle.trim();
    final statusLabel = share == null
        ? '未分享'
        : share.expired
        ? '已过期'
        : share.enabled
        ? '分享中'
        : '已关闭';
    final statusTone = share == null
        ? KbStatusTone.neutral
        : share.expired
        ? KbStatusTone.warning
        : share.enabled
        ? KbStatusTone.success
        : KbStatusTone.neutral;

    return ShadDialog(
      constraints: const BoxConstraints(maxWidth: 468),
      title: Row(
        children: [
          const Text('分享文章'),
          const SizedBox(width: 8),
          KbStatusPill(label: statusLabel, tone: statusTone),
        ],
      ),
      description: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
      actions: [
        if (share != null) ...[
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            enabled: !_busy,
            onPressed: () => setState(() => _pendingConfirm = 'rotate'),
            leading: const Icon(LucideIcons.refreshCw, size: 14),
            child: const Text('重置链接'),
          ),
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            enabled: !_busy,
            foregroundColor: kb.danger,
            onPressed: () => setState(() => _pendingConfirm = 'delete'),
            leading: const Icon(LucideIcons.trash2, size: 14),
            child: const Text('删除'),
          ),
        ],
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('完成'),
        ),
      ],
      child: _loading
          ? KbSkeleton(
              enabled: true,
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: kb.hairline, width: 0.5),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      '通过链接只读访问',
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: kb.fg,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '正在读取当前文章的公开分享链接与访问权限设置…',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                  ],
                ),
              ),
            )
          : Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: kb.well,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: kb.hairline, width: 0.5),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '通过链接只读访问',
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                                color: kb.fg,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '拿到链接的人无需登录即可阅读最新保存内容；页面独立呈现，不含站点或搜索入口。',
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.fgMuted,
                                height: 1.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      ShadSwitch(
                        value: live,
                        enabled: !_busy && (live || widget.disabledReason == null),
                        onChanged: _toggle,
                      ),
                    ],
                  ),
                ),
                if (share != null) ...[
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 8,
                          ),
                          decoration: BoxDecoration(
                            color: kb.well,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: kb.hairline, width: 0.5),
                          ),
                          child: SelectableText(
                            share.url,
                            maxLines: 1,
                            style: kb.monoTextStyle(
                              fontSize: 12,
                              color: live ? kb.fg : kb.fgMuted,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ShadButton(
                        size: ShadButtonSize.sm,
                        enabled: live && !_busy,
                        onPressed: _copyLink,
                        leading: Icon(
                          _copied ? LucideIcons.check : LucideIcons.copy,
                          size: 14,
                        ),
                        child: Text(_copied ? '已复制' : '复制'),
                      ),
                      const SizedBox(width: 4),
                      ShadButton.ghost(
                        size: ShadButtonSize.sm,
                        enabled: live && !_busy,
                        onPressed: _openLink,
                        child: const Icon(LucideIcons.externalLink, size: 15),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Text(
                        '链接有效期',
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                      const Spacer(),
                      Wrap(
                        spacing: 6,
                        children: [
                          for (final entry in const [
                            (_ShareExpiryPreset.never, '永久有效'),
                            (_ShareExpiryPreset.days7, '7 天'),
                            (_ShareExpiryPreset.days30, '30 天'),
                          ])
                            _currentPreset() == entry.$1
                                ? ShadButton(
                                    size: ShadButtonSize.sm,
                                    enabled: !_busy,
                                    onPressed: () => _changeExpiry(entry.$1),
                                    child: Text(entry.$2),
                                  )
                                : ShadButton.outline(
                                    size: ShadButtonSize.sm,
                                    enabled: !_busy,
                                    onPressed: () => _changeExpiry(entry.$1),
                                    child: Text(entry.$2),
                                  ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    share.expiresAt != null
                        ? '${share.expired ? '已于' : '将于'} ${kbFormatChineseDateTime(share.expiresAt)} 失效'
                        : '当前无自动过期时间，可随时关闭或重置链接。',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                ],
                if (_pendingConfirm != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: kb.danger.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: kb.danger.withValues(alpha: 0.3),
                        width: 0.5,
                      ),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            _pendingConfirm == 'rotate'
                                ? '重置后旧链接将立即失效。'
                                : '删除后该文章分享记录将清除。',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.danger,
                            ),
                          ),
                        ),
                        ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          enabled: !_busy,
                          onPressed: () =>
                              setState(() => _pendingConfirm = null),
                          child: const Text('取消'),
                        ),
                        ShadButton.destructive(
                          size: ShadButtonSize.sm,
                          enabled: !_busy,
                          onPressed: _pendingConfirm == 'rotate'
                              ? _rotate
                              : _delete,
                          child: Text(
                            _pendingConfirm == 'rotate' ? '确认重置' : '确认删除',
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    _error!,
                    style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
                  ),
                ],
              ],
            ),
    );
  }
}
