import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../data/session.dart';
import '../../platform/android_share_bridge.dart';
import '../../ui/core/ui_core.dart';
import 'capture_repository.dart';

/// Watches durable Android system shares (`ShareQueue`) and presents a calm
/// confirmation sheet before uploading attachments or creating captures.
class AndroidShareInbox extends StatefulWidget {
  const AndroidShareInbox({
    super.key,
    required this.session,
    required this.assets,
    this.bridge,
    this.onSaved,
    this.navigatorKey,
    this.child,
  });

  final SessionController session;
  final AssetService assets;
  final AndroidShareBridge? bridge;
  final VoidCallback? onSaved;
  final GlobalKey<NavigatorState>? navigatorKey;
  final Widget? child;

  @override
  State<AndroidShareInbox> createState() => _AndroidShareInboxState();
}

class _AndroidShareInboxState extends State<AndroidShareInbox>
    with WidgetsBindingObserver {
  late final AndroidShareBridge _bridge =
      widget.bridge ?? MethodChannelAndroidShareBridge();
  final Set<String> _dismissed = <String>{};
  bool _loading = false;
  bool _reread = false;
  bool _dialogVisible = false;
  String? _lastAccountId;

  @override
  void initState() {
    super.initState();
    _lastAccountId = widget.session.account?.id;
    if (_bridge.supported) {
      WidgetsBinding.instance.addObserver(this);
      _bridge.setSharesChangedHandler(_scheduleRefresh);
      widget.session.addListener(_onSessionChanged);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(_checkPending());
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _scheduleRefresh();
    }
  }

  void _onSessionChanged() {
    final nextId = widget.session.account?.id;
    if (nextId != _lastAccountId) {
      _lastAccountId = nextId;
      _dismissed.clear();
    }
    if (nextId != null && !widget.session.reauthenticationRequired) {
      _scheduleRefresh();
    }
  }

  void _scheduleRefresh() {
    if (!mounted || !_bridge.supported) return;
    if (_loading) {
      _reread = true;
      return;
    }
    unawaited(_checkPending());
  }

  Future<void> _checkPending() async {
    if (_loading || _dialogVisible || !mounted) return;
    final account = widget.session.account;
    if (account == null || widget.session.reauthenticationRequired) return;
    final owner = 'backend-v1:${account.id}';
    final origin = widget.session.api.origin;
    _loading = true;
    try {
      final items = await _bridge.listShares(origin: origin, owner: owner);
      if (!mounted ||
          widget.session.account?.id != account.id ||
          widget.session.reauthenticationRequired ||
          _dialogVisible) {
        return;
      }
      AndroidShareItem? next;
      for (final item in items) {
        if (!_dismissed.contains(item.id) &&
            (item.owner == null || item.owner == owner)) {
          next = item;
          break;
        }
      }
      if (next == null) return;
      final dialogContext = widget.navigatorKey?.currentContext ?? context;
      if (!dialogContext.mounted) return;
      _dialogVisible = true;
      final saved = await showDialog<bool>(
        context: dialogContext,
        barrierDismissible: false,
        barrierColor: dialogContext.kb.scrim,
        builder: (_) => _AndroidShareDialog(
          share: next!,
          owner: owner,
          origin: origin,
          isCurrent: () =>
              mounted &&
              widget.session.account?.id == account.id &&
              !widget.session.reauthenticationRequired,
          api: widget.session.api,
          assets: widget.assets,
          bridge: _bridge,
        ),
      );
      _dialogVisible = false;
      if (saved == true) {
        widget.onSaved?.call();
        if (mounted) {
          final snackContext = widget.navigatorKey?.currentContext ?? context;
          if (snackContext.mounted) {
            showKbToast(snackContext, '已保存到收集箱。', tone: KbStatusTone.success);
          }
        }
        _scheduleRefresh();
      } else {
        _dismissed.add(next.id);
      }
    } catch (_) {
      // Retain share safely in ShareQueue if bridge query fails.
    } finally {
      _loading = false;
      if (_reread && mounted) {
        _reread = false;
        unawaited(_checkPending());
      }
    }
  }

  @override
  void dispose() {
    if (_bridge.supported) {
      WidgetsBinding.instance.removeObserver(this);
      _bridge.setSharesChangedHandler(null);
      widget.session.removeListener(_onSessionChanged);
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child ?? const SizedBox.shrink();
}

class _AndroidShareDialog extends StatefulWidget {
  const _AndroidShareDialog({
    required this.share,
    required this.owner,
    required this.origin,
    required this.isCurrent,
    required this.api,
    required this.assets,
    required this.bridge,
  });

  final AndroidShareItem share;
  final String owner;
  final String origin;
  final bool Function() isCurrent;
  final ApiClient api;
  final AssetService assets;
  final AndroidShareBridge bridge;

  @override
  State<_AndroidShareDialog> createState() => _AndroidShareDialogState();
}

class _AndroidShareDialogState extends State<_AndroidShareDialog> {
  bool _busy = false;
  String? _error;

  late var _checkpoint =
      widget.share.submission ?? const AndroidShareCheckpoint();

  Future<void> _save() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      void ensureCurrent() {
        if (!widget.isCurrent()) {
          throw const ApiException(message: '账号已改变，分享内容已保留，请重新打开。');
        }
      }

      ensureCurrent();
      if (widget.share.owner != null && widget.share.owner != widget.owner) {
        throw const ApiException(message: '分享内容属于其他账号。');
      }
      if (widget.share.text.runes.length > 20000 ||
          widget.share.title.runes.length > 300) {
        throw const ApiException(message: '分享内容超过收集箱长度限制，原文已保留。');
      }

      Future<void> persist(AndroidShareCheckpoint next) async {
        ensureCurrent();
        await widget.bridge.updateShare(
          id: widget.share.id,
          owner: widget.owner,
          origin: widget.origin,
          submission: next,
        );
        ensureCurrent();
        _checkpoint = next;
      }

      await persist(_checkpoint);
      if (_checkpoint.body == null) {
        final nextAssets = Map<String, String>.from(_checkpoint.assets);
        for (final item in widget.share.files) {
          ensureCurrent();
          if (nextAssets.containsKey(item.id)) continue;
          final bytes = await widget.bridge.readShareFile(
            id: widget.share.id,
            fileId: item.id,
            owner: widget.owner,
            origin: widget.origin,
          );
          ensureCurrent();
          final uploaded = await widget.assets.upload(
            filename: item.name,
            mimeType: item.mimeType,
            bytes: bytes,
            kind: item.mimeType.startsWith('image/') ? 'image' : 'attachment',
            operationId: item.id,
          );
          ensureCurrent();
          nextAssets[item.id] = uploaded['id'] as String;
          await persist(AndroidShareCheckpoint(assets: Map.of(nextAssets)));
        }

        final trimmedTitle = widget.share.title.trim();
        final assetIds = <String>[
          for (final item in widget.share.files) nextAssets[item.id]!,
        ];
        final body = <String, dynamic>{
          'clientOperationId': widget.share.id,
          'rawText': widget.share.text,
          if (trimmedTitle.isNotEmpty) 'title': trimmedTitle,
          if (assetIds.isNotEmpty) 'assetIds': assetIds,
        };
        await persist(AndroidShareCheckpoint(assets: nextAssets, body: body));
      }

      ensureCurrent();
      try {
        captureCreationReceipt(
          await widget.api.post('/api/v1/captures', data: _checkpoint.body),
        );
      } on ApiException catch (failure) {
        if (failure.statusCode == 400 ||
            failure.statusCode == 404 ||
            failure.statusCode == 422) {
          await persist(const AndroidShareCheckpoint());
        }
        rethrow;
      }
      ensureCurrent();
      await widget.bridge.completeShare(
        id: widget.share.id,
        owner: widget.owner,
        origin: widget.origin,
      );
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (failure) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = failure.message;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = '提交失败，分享内容已保留在本机。';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final viewport = MediaQuery.sizeOf(context);
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: !_busy,
        child: Dialog(
          backgroundColor: Colors.transparent,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: (viewport.width - 32).clamp(280.0, 460.0),
              maxHeight: (viewport.height * 0.8).clamp(320.0, 560.0),
            ),
            child: KbGlassPanel.reading(
              radius: kb.radiusHeroPanel,
              shadows: kb.shadowOverlay,
              padding: const EdgeInsets.all(22),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(
                    '收集分享内容',
                    style: kb.uiTextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: kb.ink,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '保存到当前知识库：${widget.origin}',
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                  ),
                  const SizedBox(height: 14),
                  Flexible(
                    child: SingleChildScrollView(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          if (widget.share.title.isNotEmpty) ...<Widget>[
                            Text(
                              widget.share.title,
                              style: kb.uiTextStyle(
                                fontSize: 14.5,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                            const SizedBox(height: 8),
                          ],
                          if (widget.share.text.isNotEmpty)
                            Container(
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(
                                color: kb.well.withValues(alpha: 0.65),
                                borderRadius: kb.borderRadiusTile,
                                border: Border.all(
                                  color: kb.hairline,
                                  width: 0.5,
                                ),
                              ),
                              child: SelectableText(
                                widget.share.text,
                                style: kb.uiTextStyle(
                                  fontSize: 13.5,
                                  height: 1.55,
                                  color: kb.ink,
                                ),
                              ),
                            ),
                          if (widget.share.files.isNotEmpty) ...<Widget>[
                            const SizedBox(height: 8),
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: kb.well.withValues(alpha: 0.55),
                                borderRadius: kb.borderRadiusTile,
                                border: Border.all(
                                  color: kb.hairline,
                                  width: 0.5,
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  for (final file in widget.share.files)
                                    Padding(
                                      padding: const EdgeInsets.symmetric(
                                        vertical: 2,
                                      ),
                                      child: Text(
                                        file.name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: kb.uiTextStyle(
                                          fontSize: 12.5,
                                          color: kb.ink2,
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    '内容已保留在本机，确认后提交。',
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                  ),
                  if (_error case final error?) ...<Widget>[
                    const SizedBox(height: 10),
                    KbBanner(tone: KbStatusTone.danger, message: error),
                  ],
                  const SizedBox(height: 16),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: <Widget>[
                      ShadButton.ghost(
                        size: ShadButtonSize.sm,
                        enabled: !_busy,
                        onPressed: _busy
                            ? null
                            : () => Navigator.pop(context, false),
                        child: const Text('稍后'),
                      ),
                      const SizedBox(width: 8),
                      ShadButton(
                        size: ShadButtonSize.sm,
                        enabled: !_busy,
                        onPressed: _busy ? null : _save,
                        child: KbBusyLabel(
                          busy: _busy,
                          label: '保存到收集箱',
                          busyLabel: '正在保存',
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
