import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';

import '../../data/api_client.dart';
import 'agent_protocol.dart';
import 'agent_workspace_cache.dart';

enum WorkspaceOutputCategory { delivered, draft, file, scratch }

typedef AgentOutputVersion = ({int version, String? sha256});

AgentOutputVersion? workspaceOutputVersion(Map<String, dynamic> item) =>
    switch (item['version']) {
      final int version when version > 0 => (
        version: version,
        sha256: item['sha256'] as String?,
      ),
      _ => null,
    };

typedef AgentWorkspaceArticleSource = ({
  String taskId,
  String outputId,
  int version,
  String sha256,
  String relativePath,
  String fileName,
});

final _outputSha256 = RegExp(r'^[0-9a-f]{64}$');

AgentWorkspaceArticleSource? workspaceArticleSource(
  Map<String, dynamic> task,
  Map<String, dynamic> output,
) {
  final taskId = task['id'];
  if (taskId is! String || taskId.isEmpty) return null;
  if (output
      case {
        'id': final String outputId,
        'version': final int version,
        'sha256': final String sha256,
        'relativePath': final String relativePath,
        'fileName': final String fileName,
      }
      when outputId.isNotEmpty &&
          version > 0 &&
          _outputSha256.hasMatch(sha256) &&
          relativePath.isNotEmpty) {
    return (
      taskId: taskId,
      outputId: outputId,
      version: version,
      sha256: sha256,
      relativePath: relativePath,
      fileName: fileName,
    );
  }
  return null;
}

bool workspaceOutputMatchesDelivery(
  Map<String, dynamic> output,
  Object? taskId,
  Map<String, dynamic> delivery,
) {
  final ref = agentMap(delivery['ref']);
  return delivery['kind'] == 'output' &&
      ref['refType'] == 'output' &&
      taskId is String &&
      taskId.isNotEmpty &&
      ref['sourceTaskId'] == taskId &&
      output['id'] is String &&
      ref['outputId'] == output['id'] &&
      output['version'] is int &&
      ref['version'] == output['version'] &&
      (ref['sha256'] == null || ref['sha256'] == output['sha256']);
}

WorkspaceOutputCategory classifyWorkspaceOutput(
  Map<String, dynamic> item, {
  required Object? taskId,
  List<Map<String, dynamic>> deliveries = const [],
}) {
  final matches = deliveries.where(
    (d) => workspaceOutputMatchesDelivery(item, taskId, d),
  );
  if (matches.any((d) => d['status'] == 'delivered')) {
    return WorkspaceOutputCategory.delivered;
  }
  if (matches.any((d) => d['status'] == 'draft')) {
    return WorkspaceOutputCategory.draft;
  }
  return item['role'] == 'output' || item['sourceKind'] == 'explicit'
      ? WorkspaceOutputCategory.file
      : WorkspaceOutputCategory.scratch;
}

class AgentWorkspaceData {
  AgentWorkspaceData({
    required this.task,
    required this.sandbox,
    required this.outputs,
    required this.inputs,
    required this.files,
    required this.commands,
    required this.materials,
    required this.proposals,
    this.deliveries = const [],
    this.delegatedTasks = const [],
  });
  final Map<String, dynamic> task, sandbox;
  final List<Map<String, dynamic>> outputs,
      inputs,
      files,
      commands,
      materials,
      proposals,
      deliveries,
      delegatedTasks;

  List<Map<String, dynamic>> get deliveredOutputs => outputs
      .where(
        (item) =>
            classifyWorkspaceOutput(
              item,
              taskId: task['id'],
              deliveries: deliveries,
            ) ==
            WorkspaceOutputCategory.delivered,
      )
      .toList();

  List<Map<String, dynamic>> get draftOutputs => outputs
      .where(
        (item) =>
            classifyWorkspaceOutput(
              item,
              taskId: task['id'],
              deliveries: deliveries,
            ) ==
            WorkspaceOutputCategory.draft,
      )
      .toList();

  List<Map<String, dynamic>> get scratchFiles => files
      .where(
        (item) =>
            item['role'] != 'input' &&
            classifyWorkspaceOutput(
                  item,
                  taskId: task['id'],
                  deliveries: deliveries,
                ) ==
                WorkspaceOutputCategory.scratch,
      )
      .toList();

  factory AgentWorkspaceData.fromJson(
    Map<String, dynamic> task,
    Map<String, dynamic> detail,
  ) {
    if (detail['taskId'] != task['id'] ||
        detail['goalRevision'] != task['goalRevision']) {
      throw StateError('任务工作区已变更，请重新读取。');
    }
    final deliveries = agentList(task['deliveries']);
    final outputMap = <String, Map<String, dynamic>>{};
    for (final item in [
      ...agentList(detail['outputs']),
      ...agentList(task['workspaceOutputs']),
    ]) {
      final path = item['relativePath'];
      if (path is! String) continue;
      final previous = outputMap[path];
      if (previous != null &&
          previous['id'] == item['id'] &&
          previous['version'] is int &&
          item['version'] is int &&
          (previous['version'] as int) > (item['version'] as int)) {
        continue;
      }
      outputMap[path] = item;
    }
    final inputMap = <String, Map<String, dynamic>>{};
    for (final item in [
      ...agentList(detail['inputAssets']),
      ...agentList(task['inputAssets']),
    ]) {
      if (item['assetId'] is String) inputMap[item['assetId'] as String] = item;
    }
    final files = <String, Map<String, dynamic>>{};
    for (final input in inputMap.values) {
      final path = input['sandboxPath'] ?? 'inputs/files/${input['fileName']}';
      files['$path'] = {...input, 'relativePath': path, 'role': 'input'};
    }
    for (final item in agentList(detail['files'])) {
      final path = item['relativePath'] ?? item['workspacePath'];
      if (path is String) files[path] = item;
    }
    for (final output in outputMap.values) {
      final path = output['relativePath'];
      if (path is String) files[path] = output;
    }
    final commands = <String, Map<String, dynamic>>{};
    for (final item in [
      ...agentList(detail['commands']),
      ...agentList(task['sandboxCommands']),
    ]) {
      final id = item['callId'];
      if (id is! String) continue;
      final old = commands[id];
      if (old != null &&
          old['state'] != 'dispatched' &&
          item['state'] == 'dispatched') {
        continue;
      }
      commands[id] = {...?old, ...item};
    }
    final paths = files.keys.toList()..sort();
    final deliverables = outputMap.values.where(isWorkspaceDeliverable).toList()
      ..sort((a, b) {
        final ca = classifyWorkspaceOutput(
          a,
          taskId: task['id'],
          deliveries: deliveries,
        );
        final cb = classifyWorkspaceOutput(
          b,
          taskId: task['id'],
          deliveries: deliveries,
        );
        return ca.index.compareTo(cb.index);
      });
    return AgentWorkspaceData(
      task: task,
      sandbox: agentMap(detail['sandbox'] ?? task['sandbox']),
      outputs: deliverables,
      inputs: inputMap.values.toList(),
      files: [for (final path in paths) files[path]!],
      commands: commands.values.toList(),
      materials: agentList(task['materials']),
      proposals: agentList(task['proposals']),
      deliveries: deliveries,
      delegatedTasks: agentList(task['delegatedTasks']),
    );
  }
}

bool isWorkspaceDeliverable(Map<String, dynamic> item) =>
    item['sourceKind'] == 'explicit' || item['role'] != 'source';

String? normalizeAgentWorkspacePath(String raw) {
  final path = raw
      .trim()
      .replaceFirst(
        RegExp(r'^(?:/home/user/workspace|/workspace)/+', caseSensitive: false),
        '',
      )
      .replaceFirst(RegExp(r'^(?:\./|/+)+'), '');
  if (path.isEmpty ||
      path.contains('://') ||
      path.contains('\\') ||
      path.split('/').contains('..') ||
      path.codeUnits.any((unit) => unit < 32)) {
    return null;
  }
  return path;
}

String workspaceFilePath(Map<String, dynamic> item) =>
    '${item['relativePath'] ?? item['workspacePath'] ?? ''}';

Map<String, dynamic>? findWorkspaceFile(
  Iterable<Map<String, dynamic>> files,
  String path,
) {
  final exact = files
      .where((item) => workspaceFilePath(item) == path)
      .firstOrNull;
  if (exact != null) return exact;
  Map<String, dynamic>? match;
  for (final file in files) {
    final candidate = workspaceFilePath(file);
    if (file['fileName'] != path && !candidate.endsWith('/$path')) continue;
    if (match != null && candidate != workspaceFilePath(match)) return null;
    match ??= file;
  }
  return match;
}

class AgentWorkspaceRepository {
  AgentWorkspaceRepository(this.api);
  final ApiClient api;
  final AgentAssetMemoryCache cache = AgentAssetMemoryCache();
  Uri? _cachedWebOrigin;
  Future<Uri>? _webOriginRequest;

  Uri? peekWebOrigin() => _cachedWebOrigin;

  Future<Uri> readWebOrigin() {
    if (_cachedWebOrigin case final cached?) return Future<Uri>.value(cached);
    final inFlight = _webOriginRequest;
    if (inFlight != null) return inFlight;
    late final Future<Uri> request;
    request = api.readWebOrigin().then(
      (uri) {
        _cachedWebOrigin = uri;
        if (identical(_webOriginRequest, request)) _webOriginRequest = null;
        return uri;
      },
      onError: (Object error, StackTrace stackTrace) {
        if (identical(_webOriginRequest, request)) _webOriginRequest = null;
        Error.throwWithStackTrace(error, stackTrace);
      },
    );
    _webOriginRequest = request;
    return request;
  }

  Future<AgentWorkspaceData> load(
    Map<String, dynamic> task,
  ) async => AgentWorkspaceData.fromJson(
    task,
    agentMap(
      await api.get(
        '/api/v1/agent/tasks/${Uri.encodeComponent('${task['id']}')}/workspace',
      ),
    ),
  );
  Future<Map<String, dynamic>> material(
    String taskId,
    String materialId,
    int offset, {
    CancelToken? cancelToken,
  }) async => agentMap(
    await api.get(
      '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/materials/${Uri.encodeComponent(materialId)}',
      query: {'offset': offset},
      cancelToken: cancelToken,
    ),
  );
  Future<Uint8List> asset(Map<String, dynamic> item) async {
    final id = item['assetId'];
    if (id is! String || id.isEmpty) throw StateError('该文件尚无可读取的附件。');
    final size = item['size'];
    if (size is! int || size < 0 || size > 32 * 1024 * 1024) {
      throw StateError('文件大小无效或超过下载上限。');
    }
    final bytes = await api.getBytesBounded(
      '/api/v1/assets/${Uri.encodeComponent(id)}/content',
      size,
    );
    return verifyWorkspaceAsset(bytes, item);
  }
}

bool workspaceCanPreview(Map<String, dynamic> item) =>
    item['size'] is int &&
    (item['size'] as int) >= 0 &&
    (item['size'] as int) <= 6 * 1024 * 1024;

Uint8List verifyWorkspaceAsset(Uint8List bytes, Map<String, dynamic> item) {
  if (item['size'] is int && bytes.length != item['size']) {
    throw const FormatException('附件大小与服务端记录不一致。');
  }
  final digest = item['sha256'];
  if (digest != null &&
      (digest is! String ||
          !RegExp(r'^[a-fA-F0-9]{64}$').hasMatch(digest) ||
          sha256.convert(bytes).toString() != digest.toLowerCase())) {
    throw const FormatException('附件校验失败。');
  }
  return bytes;
}

String truncateWorkspaceText(String source, int limit) {
  if (source.length <= limit) return source;
  final unit = source.codeUnitAt(limit);
  final end = unit >= 0xdc00 && unit <= 0xdfff ? limit - 1 : limit;
  return source.substring(0, end);
}

class WorkspaceDelimitedTable {
  const WorkspaceDelimitedTable({
    required this.delimiter,
    required this.headers,
    required this.rows,
    required this.truncated,
  });

  static const rowLimit = 200;
  static const columnLimit = 50;
  static const sourceLimit = 512 * 1024;

  final String delimiter;
  final List<String> headers;
  final List<List<String>> rows;
  final bool truncated;

  factory WorkspaceDelimitedTable.parse(String text, {bool tsv = false}) {
    final withoutBom = text.startsWith('\ufeff') ? text.substring(1) : text;
    final source = truncateWorkspaceText(withoutBom, sourceLimit);
    final lineEnd = source.indexOf(RegExp(r'[\r\n]'));
    final firstLine = lineEnd < 0 ? source : source.substring(0, lineEnd);
    final delimiter =
        tsv || (firstLine.contains('\t') && !firstLine.contains(','))
        ? '\t'
        : ',';

    var truncated = source.length < withoutBom.length;
    var moreRows = false;
    final records = <List<String>>[];
    var row = <String>[];
    final cell = StringBuffer();
    var quoted = false;

    void addCell() {
      if (row.length < columnLimit) {
        row.add(cell.toString());
      } else {
        truncated = true;
      }
      cell.clear();
    }

    void addRow() {
      addCell();
      if (row.length != 1 || row.single.isNotEmpty || records.isEmpty) {
        if (records.length <= rowLimit) {
          records.add(row);
        } else {
          moreRows = true;
        }
      }
      row = <String>[];
    }

    for (var i = 0; i < source.length && !moreRows; i++) {
      final ch = source[i];
      if (quoted) {
        if (ch != '"') {
          cell.write(ch);
        } else if (i + 1 < source.length && source[i + 1] == '"') {
          cell.write('"');
          i++;
        } else {
          quoted = false;
        }
      } else if (ch == '"' && cell.isEmpty) {
        quoted = true;
      } else if (ch == delimiter) {
        addCell();
      } else if (ch == '\r' || ch == '\n') {
        if (ch == '\r' && i + 1 < source.length && source[i + 1] == '\n') i++;
        addRow();
      } else {
        cell.write(ch);
      }
    }
    if (!moreRows && (row.isNotEmpty || cell.isNotEmpty)) addRow();

    final width = records.fold(
      0,
      (max, record) => max < record.length ? record.length : max,
    );
    final header = records.isEmpty ? const <String>[] : records.first;
    return WorkspaceDelimitedTable(
      delimiter: delimiter,
      headers: [
        for (var index = 0; index < width; index++)
          index < header.length && header[index].isNotEmpty
              ? header[index]
              : '列 ${index + 1}',
      ],
      rows: records.skip(1).toList(),
      truncated: truncated || moreRows,
    );
  }
}
