import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/workspace_theme.dart';
import '../../platform/android_updater_bridge.dart';
import '../../ui/core/ui_core.dart';

/// Displays Android APK version status and manual in-app updater controls.
class AndroidUpdateCard extends StatefulWidget {
  const AndroidUpdateCard({super.key, this.bridge});

  final AndroidUpdaterBridge? bridge;

  @override
  State<AndroidUpdateCard> createState() => _AndroidUpdateCardState();
}

class _AndroidUpdateCardState extends State<AndroidUpdateCard> {
  late final AndroidUpdaterBridge _bridge =
      widget.bridge ?? const MethodChannelAndroidUpdaterBridge();
  AndroidUpdateStatus? _status;
  String? _message;
  bool _pending = false;
  Timer? _pollTimer;

  @override
  void initState() {
    super.initState();
    unawaited(_refreshStatus());
  }

  void _syncPolling(AndroidUpdateStatus? status) {
    _pollTimer?.cancel();
    _pollTimer = null;
    if (status?.phase == 'checking' || status?.phase == 'downloading') {
      _pollTimer = Timer(const Duration(milliseconds: 700), () {
        if (mounted) unawaited(_refreshStatus());
      });
    }
  }

  Future<void> _refreshStatus() async {
    try {
      final next = await _bridge.status();
      if (!mounted) return;
      setState(() => _status = next);
      _syncPolling(next);
    } catch (_) {
      if (mounted) {
        setState(() => _message = '无法读取更新状态，请重新打开设置后重试。');
      }
    }
  }

  Future<void> _run(Future<AndroidUpdateStatus> Function() action) async {
    if (_pending) return;
    setState(() {
      _pending = true;
      _message = null;
    });
    try {
      final next = await action();
      if (!mounted) return;
      setState(() => _status = next);
      _syncPolling(next);
    } on PlatformException catch (error) {
      if (mounted) {
        setState(() => _message = error.message ?? '更新操作未完成，请重试。');
      }
    } catch (_) {
      if (mounted) {
        setState(() => _message = '更新操作未完成，请重试。');
      }
    } finally {
      if (mounted) setState(() => _pending = false);
    }
  }

  Future<void> _install() async {
    if (_pending) return;
    setState(() {
      _pending = true;
      _message = null;
    });
    try {
      final outcome = await _bridge.install();
      if (!mounted) return;
      setState(() {
        _message = outcome == 'permission'
            ? '请在系统设置中允许安装应用，返回后再次点击“安装更新”。'
            : '已打开系统安装器，请在那里确认安装。取消后可再次安装。';
      });
    } on PlatformException catch (error) {
      if (mounted) {
        setState(() => _message = error.message ?? '更新操作未完成，请重试。');
      }
    } catch (_) {
      if (mounted) {
        setState(() => _message = '更新操作未完成，请重试。');
      }
    } finally {
      if (mounted) setState(() => _pending = false);
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final status = _status;
    final available = status?.available;
    final busy =
        _pending ||
        status?.phase == 'checking' ||
        status?.phase == 'downloading';
    final statusDescription =
        status?.error ??
        switch (status?.phase) {
          'current' => '已是最新版本',
          'checking' => '正在检查更新…',
          'ready' => '更新已下载并通过校验，可以安装。',
          _ =>
            available != null
                ? '发现新版本 ${available.version}'
                : '手动检查 Android 新版本。',
        };
    final total = status?.total ?? 0;
    final progressValue = total > 0
        ? ((status?.received ?? 0) / total).clamp(0.0, 1.0)
        : null;

    return SettingsGroup(
      title: '应用更新',
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              if (status == null && _message == null)
                const KbLoadingStatus('正在读取应用版本…')
              else
                Text(
                  status != null
                      ? '当前版本 ${status.installedVersion}'
                      : '应用版本暂不可用',
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
                  ),
                ),
              const SizedBox(height: 6),
              Semantics(
                liveRegion: true,
                child: status?.phase == 'checking' && status?.error == null
                    ? KbLoadingStatus(statusDescription)
                    : Text(
                        statusDescription,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          height: 1.5,
                          color: status?.error != null ? kb.danger : kb.fgMuted,
                        ),
                      ),
              ),
              if (available != null) ...<Widget>[
                const SizedBox(height: 8),
                Text(
                  '安装包 ${(available.size / 1048576).toStringAsFixed(1)} MB',
                  style: kb
                      .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                      .copyWith(
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                ),
                const SizedBox(height: 8),
                if (available.notes.trim().isNotEmpty)
                  Container(
                    key: const ValueKey('android-update-release-notes'),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: kb.well.withValues(alpha: 0.45),
                      borderRadius: kb.borderRadiusTile,
                      border: Border.all(color: kb.hairline, width: 0.5),
                    ),
                    child: SelectionArea(
                      child: GptMarkdownTheme(
                        gptThemeData: kbGptMarkdownTheme(kb),
                        child: GptMarkdown(
                          available.notes.trim(),
                          isStreaming: false,
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            height: 1.55,
                            color: kb.fg,
                          ),
                          onLinkTap: (url, _) {
                            final uri = Uri.tryParse(url);
                            if (uri != null &&
                                (uri.scheme == 'https' ||
                                    uri.scheme == 'http')) {
                              unawaited(
                                launchUrl(
                                  uri,
                                  mode: LaunchMode.externalApplication,
                                ),
                              );
                            }
                          },
                        ),
                      ),
                    ),
                  )
                else
                  Text(
                    '此版本未提供更新说明。',
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      height: 1.5,
                      color: kb.fgMuted,
                    ),
                  ),
              ],
              if (status?.phase == 'downloading') ...<Widget>[
                const SizedBox(height: 10),
                if (progressValue != null) ...[
                  ClipRRect(
                    borderRadius: kb.borderRadiusFull,
                    child: LinearProgressIndicator(
                      value: progressValue,
                      minHeight: 4,
                      color: kb.amber,
                      backgroundColor: kb.well,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '正在下载… ${(progressValue * 100).floor()}%',
                    style: kb
                        .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                        .copyWith(
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                  ),
                ] else
                  const KbLoadingStatus('正在下载…'),
              ],
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: <Widget>[
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    enabled: !busy,
                    onPressed: busy
                        ? null
                        : () => _run(
                            status != null ? _bridge.check : _bridge.status,
                          ),
                    child: Text(status != null ? '检查更新' : '重新读取版本'),
                  ),
                  if (available != null &&
                      status?.phase != 'ready' &&
                      status?.phase != 'downloading')
                    ShadButton(
                      size: ShadButtonSize.sm,
                      enabled: !busy,
                      onPressed: busy ? null : () => _run(_bridge.download),
                      child: const Text('下载更新'),
                    ),
                  if (status?.phase == 'downloading')
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: !_pending,
                      onPressed: _pending ? null : () => _run(_bridge.cancel),
                      child: const Text('取消下载'),
                    ),
                  if (status?.phase == 'ready')
                    ShadButton(
                      size: ShadButtonSize.sm,
                      enabled: !busy,
                      onPressed: busy ? null : _install,
                      child: const Text('安装更新'),
                    ),
                ],
              ),
              if (_message case final message?) ...<Widget>[
                const SizedBox(height: 10),
                Semantics(
                  liveRegion: true,
                  child: Text(
                    message,
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      height: 1.45,
                      color: kb.fgMuted,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}
