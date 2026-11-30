import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

class AndroidAvailableUpdate {
  const AndroidAvailableUpdate({
    required this.version,
    required this.notes,
    required this.size,
  });

  factory AndroidAvailableUpdate.fromJson(Map<String, dynamic> json) {
    return AndroidAvailableUpdate(
      version: json['version'] as String? ?? '',
      notes: json['notes'] as String? ?? '',
      size: (json['size'] as num?)?.toInt() ?? 0,
    );
  }

  final String version;
  final String notes;
  final int size;
}

class AndroidUpdateStatus {
  const AndroidUpdateStatus({
    required this.installedVersion,
    required this.installedCode,
    required this.phase,
    required this.received,
    required this.total,
    this.error,
    this.available,
  });

  factory AndroidUpdateStatus.fromJson(Map<String, dynamic> json) {
    final availableJson = json['available'];
    return AndroidUpdateStatus(
      installedVersion: json['installedVersion'] as String? ?? '',
      installedCode: (json['installedCode'] as num?)?.toInt() ?? 0,
      phase: json['phase'] as String? ?? 'idle',
      received: (json['received'] as num?)?.toInt() ?? 0,
      total: (json['total'] as num?)?.toInt() ?? 0,
      error: json['error'] as String?,
      available: availableJson is Map
          ? AndroidAvailableUpdate.fromJson(
              Map<String, dynamic>.from(availableJson),
            )
          : null,
    );
  }

  final String installedVersion;
  final int installedCode;
  final String phase;
  final int received;
  final int total;
  final String? error;
  final AndroidAvailableUpdate? available;
}

abstract interface class AndroidUpdaterBridge {
  bool get supported;
  bool get automaticChecksSupported;
  Future<AndroidUpdateStatus> status();
  Future<AndroidUpdateStatus> check();
  Future<AndroidUpdateStatus?> automaticCheck();
  Future<AndroidUpdateStatus> download();
  Future<AndroidUpdateStatus> cancel();
  Future<String> install();
}

class MethodChannelAndroidUpdaterBridge implements AndroidUpdaterBridge {
  const MethodChannelAndroidUpdaterBridge({
    MethodChannel channel = const MethodChannel('dontskb/android_updater'),
  }) : // Named parameter defaults to the default platform channel.
       // ignore: prefer_initializing_formals
       _channel = channel;

  final MethodChannel _channel;

  @override
  bool get supported => !kIsWeb && Platform.isAndroid;

  @override
  bool get automaticChecksSupported => kReleaseMode && supported;

  AndroidUpdateStatus _decodeStatus(String? raw) {
    if (raw == null || raw.isEmpty) {
      throw const FormatException('无法读取更新状态。');
    }
    final decoded = jsonDecode(raw);
    if (decoded is! Map) throw const FormatException('更新状态格式无效。');
    return AndroidUpdateStatus.fromJson(Map<String, dynamic>.from(decoded));
  }

  @override
  Future<AndroidUpdateStatus> status() => _invokeStatus('status');

  Future<AndroidUpdateStatus> _invokeStatus(String method) async =>
      _decodeStatus(await _channel.invokeMethod<String>(method));

  @override
  Future<AndroidUpdateStatus> check() => _invokeStatus('check');

  @override
  Future<AndroidUpdateStatus?> automaticCheck() async {
    final raw = await _channel.invokeMethod<String>('automaticCheck');
    return raw == null ? null : _decodeStatus(raw);
  }

  @override
  Future<AndroidUpdateStatus> download() => _invokeStatus('download');

  @override
  Future<AndroidUpdateStatus> cancel() => _invokeStatus('cancel');

  @override
  Future<String> install() async {
    final result = await _channel.invokeMethod<String>('install');
    return result ?? 'installer';
  }
}
