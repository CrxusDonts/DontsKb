import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

class AndroidShareFile {
  const AndroidShareFile({
    required this.id,
    required this.name,
    required this.mimeType,
    required this.size,
  });

  factory AndroidShareFile.fromJson(Map<String, dynamic> json) {
    return AndroidShareFile(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? '分享文件',
      mimeType: json['mimeType'] as String? ?? 'application/octet-stream',
      size: (json['size'] as num?)?.toInt() ?? 0,
    );
  }

  final String id;
  final String name;
  final String mimeType;
  final int size;
}

class AndroidShareCheckpoint {
  const AndroidShareCheckpoint({
    this.assets = const <String, String>{},
    this.body,
  });

  factory AndroidShareCheckpoint.fromJson(Object? raw) {
    if (raw is! Map) return const AndroidShareCheckpoint();
    final map = Map<String, dynamic>.from(raw);
    final rawAssets = map['assets'];
    final assets = <String, String>{};
    if (rawAssets is Map) {
      for (final entry in rawAssets.entries) {
        if (entry.key is String && entry.value is String) {
          assets[entry.key as String] = entry.value as String;
        }
      }
    }
    final rawBody = map['body'];
    return AndroidShareCheckpoint(
      assets: assets,
      body: rawBody is Map ? Map<String, dynamic>.from(rawBody) : null,
    );
  }

  final Map<String, String> assets;
  final Map<String, dynamic>? body;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'assets': assets,
    if (body != null) 'body': body,
  };
}

class AndroidShareItem {
  const AndroidShareItem({
    required this.id,
    required this.text,
    required this.title,
    required this.receivedAt,
    required this.owner,
    required this.origin,
    required this.files,
    required this.submission,
  });

  factory AndroidShareItem.fromJson(Map<String, dynamic> json) {
    final rawFiles = (json['files'] as List?) ?? const [];
    return AndroidShareItem(
      id: json['id'] as String? ?? '',
      text: json['text'] as String? ?? '',
      title: json['title'] as String? ?? '',
      receivedAt: (json['receivedAt'] as num?)?.toInt() ?? 0,
      owner: json['owner'] as String?,
      origin: json['origin'] as String?,
      files: <AndroidShareFile>[
        for (final entry in rawFiles.whereType<Map>())
          AndroidShareFile.fromJson(Map<String, dynamic>.from(entry)),
      ],
      submission: json['submission'] == null
          ? null
          : AndroidShareCheckpoint.fromJson(json['submission']),
    );
  }

  final String id;
  final String text;
  final String title;
  final int receivedAt;
  final String? owner;
  final String? origin;
  final List<AndroidShareFile> files;
  final AndroidShareCheckpoint? submission;
}

abstract interface class AndroidShareBridge {
  bool get supported;
  void setSharesChangedHandler(VoidCallback? onChanged);
  Future<List<AndroidShareItem>> listShares({
    required String origin,
    required String owner,
  });
  Future<Uint8List> readShareFile({
    required String id,
    required String fileId,
    required String owner,
    required String origin,
  });
  Future<void> updateShare({
    required String id,
    required String owner,
    required String origin,
    required AndroidShareCheckpoint submission,
  });
  Future<void> completeShare({
    required String id,
    required String owner,
    required String origin,
  });
}

class MethodChannelAndroidShareBridge implements AndroidShareBridge {
  MethodChannelAndroidShareBridge({
    MethodChannel channel = const MethodChannel('dontskb/android_share'),
  }) : // Named parameter defaults to the default platform channel.
       // ignore: prefer_initializing_formals
       _channel = channel;

  final MethodChannel _channel;

  @override
  bool get supported => !kIsWeb && Platform.isAndroid;

  @override
  void setSharesChangedHandler(VoidCallback? onChanged) {
    if (!supported) return;
    if (onChanged == null) {
      _channel.setMethodCallHandler(null);
      return;
    }
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'sharesChanged') {
        onChanged();
      }
    });
  }

  @override
  Future<List<AndroidShareItem>> listShares({
    required String origin,
    required String owner,
  }) async {
    final raw = await _channel.invokeMethod<String>('listShares', {
      'origin': origin,
      'owner': owner,
    });
    if (raw == null || raw.isEmpty) return const [];
    final list = jsonDecode(raw);
    if (list is! List) return const [];
    return <AndroidShareItem>[
      for (final item in list.whereType<Map>())
        AndroidShareItem.fromJson(Map<String, dynamic>.from(item)),
    ];
  }

  @override
  Future<Uint8List> readShareFile({
    required String id,
    required String fileId,
    required String owner,
    required String origin,
  }) async {
    final bytes = await _channel.invokeMethod<Uint8List>('readShareFile', {
      'id': id,
      'fileId': fileId,
      'owner': owner,
      'origin': origin,
    });
    if (bytes == null) {
      throw const FormatException('无法读取本机分享附件。');
    }
    return bytes;
  }

  @override
  Future<void> updateShare({
    required String id,
    required String owner,
    required String origin,
    required AndroidShareCheckpoint submission,
  }) {
    return _channel.invokeMethod<void>('updateShare', {
      'id': id,
      'owner': owner,
      'origin': origin,
      'submissionJson': jsonEncode(submission.toJson()),
    });
  }

  @override
  Future<void> completeShare({
    required String id,
    required String owner,
    required String origin,
  }) {
    return _channel.invokeMethod<void>('completeShare', {
      'id': id,
      'owner': owner,
      'origin': origin,
    });
  }
}
