import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_protocol.dart';
import 'agent_skill_document.dart';

/// Lightweight manifest entry for a companion file inside a skill bundle.
@immutable
class AgentSkillFileSummary {
  const AgentSkillFileSummary({
    required this.path,
    required this.size,
    required this.sha256,
  });

  final String path;
  final int size;
  final String sha256;

  factory AgentSkillFileSummary.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('技能附带文件清单无效。');
    }
    final map = agentMap(raw);
    final path = map['path'];
    final size = map['size'];
    final sha256 = map['sha256'];
    if (path is! String ||
        path.isEmpty ||
        size is! int ||
        size < 0 ||
        sha256 is! String ||
        sha256.isEmpty) {
      throw const FormatException('技能附带文件清单字段无效。');
    }
    return AgentSkillFileSummary(path: path, size: size, sha256: sha256);
  }

  @override
  bool operator ==(Object other) =>
      other is AgentSkillFileSummary &&
      other.path == path &&
      other.size == size &&
      other.sha256 == sha256;

  @override
  int get hashCode => Object.hash(path, size, sha256);
}

/// Full companion file payload returned on lazy read (`GET .../files?path=...`).
@immutable
class AgentSkillFile {
  const AgentSkillFile({
    required this.path,
    required this.content,
    required this.size,
    required this.sha256,
  });

  final String path;
  final String content;
  final int size;
  final String sha256;

  factory AgentSkillFile.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('技能附带文件响应无效。');
    }
    final map = agentMap(raw);
    final path = map['path'];
    final content = map['content'];
    final size = map['size'];
    final sha256 = map['sha256'];
    if (path is! String ||
        path.isEmpty ||
        content is! String ||
        size is! int ||
        size < 0 ||
        sha256 is! String ||
        sha256.isEmpty) {
      throw const FormatException('技能附带文件字段无效。');
    }
    return AgentSkillFile(
      path: path,
      content: content,
      size: size,
      sha256: sha256,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is AgentSkillFile &&
      other.path == path &&
      other.content == content &&
      other.size == size &&
      other.sha256 == sha256;

  @override
  int get hashCode => Object.hash(path, content, size, sha256);
}

/// Companion file payload submitted on skill creation or incremental update.
@immutable
class AgentSkillFileInput {
  const AgentSkillFileInput({required this.path, required this.content});

  final String path;
  final String content;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'path': path,
    'content': content,
  };

  @override
  bool operator ==(Object other) =>
      other is AgentSkillFileInput &&
      other.path == path &&
      other.content == content;

  @override
  int get hashCode => Object.hash(path, content);
}

/// Lightweight skill detail returned by skill read and write endpoints.
@immutable
class AgentSkillDetail {
  const AgentSkillDetail({
    required this.id,
    required this.name,
    required this.description,
    required this.builtin,
    required this.enabled,
    required this.sourceKind,
    required this.fileCount,
    required this.skillMd,
    required this.files,
    required this.revision,
    this.sourceRef,
    this.createdAt,
    this.updatedAt,
  });

  final String id;
  final String name;
  final String description;
  final bool builtin;
  final bool enabled;
  final String sourceKind;
  final String? sourceRef;
  final int fileCount;
  final String skillMd;
  final List<AgentSkillFileSummary> files;
  final int revision;
  final String? createdAt;
  final String? updatedAt;

  Uri? get sourceLink {
    final reference = sourceRef;
    if (reference == null) return null;
    final link = Uri.tryParse(reference);
    return link?.scheme == 'https' &&
            link!.host.isNotEmpty &&
            link.userInfo.isEmpty
        ? link
        : null;
  }

  factory AgentSkillDetail.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('技能响应无效。');
    }
    final map = agentMap(raw);
    final skillMd = map['skillMd'];
    final revision = map['revision'];
    final rawFiles = map['files'];
    if (skillMd is! String || revision is! int || rawFiles is! List) {
      throw const FormatException('技能响应无效。');
    }
    final files = List<AgentSkillFileSummary>.unmodifiable(
      rawFiles.map(AgentSkillFileSummary.fromJson),
    );
    return AgentSkillDetail(
      id: map['id'] is String ? map['id'] as String : '',
      name: map['name'] is String ? map['name'] as String : '',
      description: map['description'] is String
          ? map['description'] as String
          : '',
      builtin: map['builtin'] == true || map['builtIn'] == true,
      enabled: map['enabled'] == true,
      sourceKind: map['sourceKind'] is String
          ? map['sourceKind'] as String
          : 'manual',
      sourceRef: map['sourceRef'] is String ? map['sourceRef'] as String : null,
      fileCount: map['fileCount'] is int
          ? map['fileCount'] as int
          : files.length,
      skillMd: skillMd,
      files: files,
      revision: revision,
      createdAt: map['createdAt'] is String ? map['createdAt'] as String : null,
      updatedAt: map['updatedAt'] is String ? map['updatedAt'] as String : null,
    );
  }
}

/// Computes the live total UTF-8 byte budget of a skill bundle from the
/// lightweight manifest sizes plus locally edited/added files minus deletions.
int computeSkillBundleBytes({
  required String skillMd,
  required Map<String, AgentSkillFileSummary> manifest,
  required Map<String, String> dirtyFiles,
  required Set<String> deletedPaths,
}) {
  var total = skillUtf8ByteLength(skillMd);
  for (final entry in manifest.entries) {
    if (deletedPaths.contains(entry.key) || dirtyFiles.containsKey(entry.key)) {
      continue;
    }
    total += entry.value.size;
  }
  for (final entry in dirtyFiles.entries) {
    if (deletedPaths.contains(entry.key)) continue;
    total += skillUtf8ByteLength(entry.value);
  }
  return total;
}

/// Returns active companion file paths (manifest minus deletions plus new files).
List<String> activeSkillFilePaths({
  required Map<String, AgentSkillFileSummary> manifest,
  required Map<String, String> dirtyFiles,
  required Set<String> deletedPaths,
}) => <String>[
  for (final path in manifest.keys)
    if (!deletedPaths.contains(path)) path,
  for (final path in dirtyFiles.keys)
    if (!manifest.containsKey(path) && !deletedPaths.contains(path)) path,
];

/// Returns the live byte size of an active companion file.
int? activeSkillFileSize(
  String path, {
  required Map<String, AgentSkillFileSummary> manifest,
  required Map<String, String> dirtyFiles,
  required Set<String> deletedPaths,
}) {
  if (deletedPaths.contains(path)) return null;
  if (dirtyFiles.containsKey(path)) {
    return skillUtf8ByteLength(dirtyFiles[path]!);
  }
  return manifest[path]?.size;
}

bool isUpstreamTimeoutError(ApiException error) =>
    error.code == upstreamTimeoutCode ||
    error.statusCode == 504 ||
    error.statusCode == 524;

String skillSaveErrorMessage(
  Object error, {
  String fallback = '保存结果未确认，请重新读取后重试。',
}) {
  if (error is! ApiException) return fallback;
  if (isUpstreamTimeoutError(error)) return upstreamTimeoutMessage;
  return switch (error.code) {
    'revision_conflict' => '技能已被其他窗口更新。重新载入会放弃本次编辑。',
    'operation_conflict' => '已存在同名技能，请更换名称。',
    'payload_too_large' => '技能内容超过体积上限。',
    'not_found' => '技能已不存在，请刷新后重试。',
    _ => error.message.trim().isNotEmpty ? error.message : fallback,
  };
}

String skillLoadErrorMessage(Object error, {String fallback = '无法读取技能，请重试。'}) {
  if (error is! ApiException) return fallback;
  if (isUpstreamTimeoutError(error)) return upstreamTimeoutMessage;
  return error.message.trim().isNotEmpty ? error.message : fallback;
}

String skillFileLoadErrorMessage(
  Object error, {
  String fallback = '无法读取附带文件内容，请重试。',
}) {
  if (error is! ApiException) return fallback;
  if (isUpstreamTimeoutError(error)) return upstreamTimeoutMessage;
  if (error.code == 'not_found') return '找不到该附带文件，可能已被移除。';
  return error.message.trim().isNotEmpty ? error.message : fallback;
}

/// Typed client helpers for 1B skill endpoints.
extension AgentSkillApiClient on ApiClient {
  Future<AgentSkillDetail> getSkillDetail(
    String skillId, {
    CancelToken? cancelToken,
  }) async => AgentSkillDetail.fromJson(
    await get(agentSkillPath(skillId), cancelToken: cancelToken),
  );

  Future<AgentSkillFile> getSkillFile(
    String skillId,
    String path, {
    CancelToken? cancelToken,
  }) async => AgentSkillFile.fromJson(
    await get(
      agentSkillFilesPath(skillId),
      query: <String, dynamic>{'path': path},
      cancelToken: cancelToken,
    ),
  );

  Future<AgentSkillDetail> createSkill({
    required String skillMd,
    List<AgentSkillFileInput> files = const <AgentSkillFileInput>[],
    bool enabled = true,
    CancelToken? cancelToken,
  }) async => AgentSkillDetail.fromJson(
    await post(
      agentSkillsPath,
      data: <String, dynamic>{
        'skillMd': skillMd,
        'enabled': enabled,
        'files': <Map<String, dynamic>>[
          for (final file in files) file.toJson(),
        ],
      },
      cancelToken: cancelToken,
    ),
  );

  Future<AgentSkillDetail> updateSkill(
    String skillId, {
    required int baseRevision,
    required String skillMd,
    bool? enabled,
    List<AgentSkillFileInput>? fileUpserts,
    List<String>? fileDeletes,
    CancelToken? cancelToken,
  }) async {
    final upserts = fileUpserts ?? const <AgentSkillFileInput>[];
    final deletes = fileDeletes ?? const <String>[];
    if (upserts.isNotEmpty && deletes.isNotEmpty) {
      final deletedSet = deletes.toSet();
      if (upserts.any((file) => deletedSet.contains(file.path))) {
        throw ArgumentError('fileUpserts 与 fileDeletes 不能包含相同路径。');
      }
    }
    final body = <String, dynamic>{
      'baseRevision': baseRevision,
      'skillMd': skillMd,
      'enabled': ?enabled,
      if (upserts.isNotEmpty)
        'fileUpserts': <Map<String, dynamic>>[
          for (final file in upserts) file.toJson(),
        ],
      if (deletes.isNotEmpty) 'fileDeletes': List<String>.of(deletes),
    };
    return AgentSkillDetail.fromJson(
      await put(agentSkillPath(skillId), data: body, cancelToken: cancelToken),
    );
  }
}
