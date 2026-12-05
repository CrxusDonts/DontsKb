import 'dart:async';

// Shares Material's ScaffoldMessenger with the workspace routes.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../data/session.dart';
import '../../platform/android_updater_bridge.dart';
import '../../ui/core/ui_core.dart';

/// Checks the public Android release when the app enters the foreground.
class AndroidUpdateNotice extends StatefulWidget {
  const AndroidUpdateNotice({
    super.key,
    required this.session,
    required this.onOpenSettings,
    required this.child,
    this.bridge,
    this.preferences,
    this.now = DateTime.now,
  });

  final SessionController session;
  final ValueChanged<String> onOpenSettings;
  final Widget child;
  final AndroidUpdaterBridge? bridge;
  final SharedPreferencesAsync? preferences;
  final DateTime Function() now;

  @override
  State<AndroidUpdateNotice> createState() => _AndroidUpdateNoticeState();
}

class _AndroidUpdateNoticeState extends State<AndroidUpdateNotice>
    with WidgetsBindingObserver {
  static const _checkInterval = Duration(hours: 24);
  static const _retryInterval = Duration(minutes: 15);
  static const _nextCheckKey = 'androidUpdater.nextCheckAt';
  static const _notifiedVersionsKey = 'androidUpdater.notifiedVersions';

  late final _bridge =
      widget.bridge ?? const MethodChannelAndroidUpdaterBridge();
  late final _preferences = widget.preferences ?? SharedPreferencesAsync();
  late final _notifiedVersions = _readNotifiedVersions();
  int? _nextCheckAt;
  String? _pendingVersion;
  bool _firstFrameReady = false;
  bool _refreshing = false;

  bool get _foreground =>
      mounted &&
      _firstFrameReady &&
      WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;

  bool get _canShowNotice =>
      _foreground &&
      widget.session.account != null &&
      !widget.session.reauthenticationRequired;

  @override
  void initState() {
    super.initState();
    if (!_bridge.automaticChecksSupported) return;
    WidgetsBinding.instance.addObserver(this);
    widget.session.addListener(_scheduleRefresh);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _firstFrameReady = true;
      _scheduleRefresh();
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _scheduleRefresh();
  }

  void _scheduleRefresh() {
    if (_foreground && !_refreshing) unawaited(_refresh());
  }

  Future<void> _refresh() async {
    _refreshing = true;
    try {
      final nextCheckAt = _nextCheckAt ??= await _readNextCheckAt();
      if (!_foreground) return;
      final now = widget.now().millisecondsSinceEpoch;
      if (now >= nextCheckAt ||
          nextCheckAt - now > _checkInterval.inMilliseconds) {
        final status = await _checkAutomatically();
        if (!mounted) return;
        _pendingVersion = status?.available?.version;
        await _setNextCheck(
          status?.phase == 'current' ? _checkInterval : _retryInterval,
        );
      }

      final version = _pendingVersion;
      if (version == null || !_canShowNotice) return;
      final notifiedVersions = await _notifiedVersions;
      final status = await _bridge.status();
      if (!mounted || !_canShowNotice) return;
      if (status.available?.version != version ||
          (status.phase != 'available' && status.phase != 'ready')) {
        _pendingVersion = null;
        return;
      }
      if (!notifiedVersions.contains(version)) {
        if (ShadToaster.maybeOf(context) == null &&
            ScaffoldMessenger.maybeOf(context) == null) {
          return;
        }
        showKbToast(
          context,
          '发现新版本 $version',
          tone: KbStatusTone.primary,
          duration: const Duration(seconds: 8),
          actionLabel: '查看更新',
          showCloseIcon: true,
          onAction: () {
            if (_canShowNotice) widget.onOpenSettings(version);
          },
        );
        notifiedVersions.add(version);
        await _saveNotifiedVersions(notifiedVersions);
      }
      _pendingVersion = null;
      if (mounted) await _setNextCheck(_checkInterval);
    } catch (_) {
      // The manual update page still exposes native status and retry controls.
    } finally {
      _refreshing = false;
    }
  }

  Future<AndroidUpdateStatus?> _checkAutomatically() async {
    try {
      return await _bridge.automaticCheck();
    } catch (_) {
      return null;
    }
  }

  Future<int> _readNextCheckAt() async {
    try {
      return await _preferences.getInt(_nextCheckKey) ?? 0;
    } catch (_) {
      return 0;
    }
  }

  Future<void> _setNextCheck(Duration delay) async {
    final next = widget.now().add(delay).millisecondsSinceEpoch;
    _nextCheckAt = next;
    try {
      await _preferences.setInt(_nextCheckKey, next);
    } catch (_) {
      // Keep the current process throttled even if preferences are unavailable.
    }
  }

  Future<Set<String>> _readNotifiedVersions() async {
    try {
      return (await _preferences.getStringList(_notifiedVersionsKey) ??
              const <String>[])
          .toSet();
    } catch (_) {
      return <String>{};
    }
  }

  Future<void> _saveNotifiedVersions(Set<String> versions) async {
    try {
      await _preferences.setStringList(_notifiedVersionsKey, versions.toList());
    } catch (_) {
      // Keep the in-memory record to avoid repeating the notice this session.
    }
  }

  @override
  void dispose() {
    if (_bridge.automaticChecksSupported) {
      WidgetsBinding.instance.removeObserver(this);
      widget.session.removeListener(_scheduleRefresh);
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
