import 'dart:typed_data';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';

const maxExchangeFiles = 100;
const maxExchangeInputBytes = 6 * 1024 * 1024;

void validateExchangeFileNames(
  Iterable<String> names, {
  bool directory = false,
}) {
  final files = names.toList();
  if (files.isEmpty || files.length > maxExchangeFiles) {
    throw const FormatException('请选择 1 到 100 个文件。');
  }
  final valid = RegExp(r'^[^/]+(?:/[^/]+)*$');
  final unsafe = RegExp(r'[\\\x00-\x1f\x7f-\x9f]|^[A-Za-z]:');
  if (files.toSet().length != files.length ||
      files.any(
        (name) =>
            name.length > 1024 ||
            !valid.hasMatch(name) ||
            unsafe.hasMatch(name) ||
            name.split('/').any((part) => part == '.' || part == '..'),
      )) {
    throw const FormatException('文件名重复或相对路径无效。');
  }
  final archive = files.where((name) => name.toLowerCase().endsWith('.zip'));
  final page = RegExp(r'\.(md|html?)$', caseSensitive: false);
  if (directory) {
    if (archive.isNotEmpty) throw const FormatException('目录中的 ZIP 须单独导入。');
    if (!files.any(page.hasMatch)) {
      throw const FormatException('目录中没有 Markdown 或 HTML 页面。');
    }
  } else if (!(files.length == 1 && archive.length == 1) &&
      !files.every(page.hasMatch)) {
    throw const FormatException('请选择多份 Markdown、HTML 文件或一份 ZIP。');
  }
}

class ExchangeFile {
  ExchangeFile(this.name, Uint8List bytes) : bytes = Uint8List.fromList(bytes);
  final String name;
  final Uint8List bytes;
}

class ImportOutcomeUnknown implements Exception {
  const ImportOutcomeUnknown();
  @override
  String toString() => '导入结果尚未确认，请核对状态；不要重新提交。';
}

class WorkspaceExchange {
  WorkspaceExchange(this.api, {String Function()? operationId})
    : _operationId = operationId ?? const Uuid().v4;
  final ApiClient api;
  final String Function() _operationId;
  List<ExchangeFile>? _files;
  String? _digest;
  String? pendingOperation;
  Map<String, dynamic>? previewResult;

  FormData _form({bool confirm = false}) {
    final form = FormData();
    for (final file in _files!) {
      form.files.add(
        MapEntry(
          'files',
          MultipartFile.fromBytes(file.bytes, filename: file.name),
        ),
      );
    }
    if (confirm) {
      form.fields.addAll([
        MapEntry('digest', _digest!),
        MapEntry('operationId', pendingOperation!),
      ]);
    }
    return form;
  }

  int _previewGeneration = 0;

  void discardPreview() {
    if (pendingOperation != null) return;
    _previewGeneration++;
    _files = null;
    _digest = null;
    previewResult = null;
  }

  Future<Map<String, dynamic>> preview(
    List<ExchangeFile> files, {
    bool directory = false,
  }) async {
    if (pendingOperation != null) throw const ImportOutcomeUnknown();
    discardPreview();
    final generation = _previewGeneration;
    validateExchangeFileNames(
      files.map((file) => file.name),
      directory: directory,
    );
    if (files.fold<int>(0, (sum, file) => sum + file.bytes.length) >
        maxExchangeInputBytes) {
      throw const FormatException('文件总计不能超过 6 MiB。');
    }
    _files = files.map((file) => ExchangeFile(file.name, file.bytes)).toList();
    final result = Map<String, dynamic>.from(
      await api.post('/api/v1/exchange/imports/preview', data: _form()) as Map,
    );
    if (generation != _previewGeneration) throw StateError('文件已变化，请重新预览。');
    final digest = result['digest'];
    if (digest is! String || !RegExp(r'^[0-9a-f]{64}$').hasMatch(digest)) {
      throw const FormatException('预览摘要无效');
    }
    _digest = digest;
    previewResult = result;
    return result;
  }

  Future<Map<String, dynamic>> confirm() async {
    if (pendingOperation != null) return recover();
    if (_files == null || _digest == null) throw StateError('请先预览导入。');
    pendingOperation = _operationId();
    Map<String, dynamic> result;
    try {
      result = Map<String, dynamic>.from(
        await api.post(
          '/api/v1/exchange/imports/confirm',
          data: _form(confirm: true),
        ) as Map,
      );
    } on ApiException catch (e) {
      if (e.statusCode != null &&
          e.statusCode! >= 400 &&
          e.statusCode! < 500 &&
          ![408, 409, 429].contains(e.statusCode)) {
        pendingOperation = null;
        rethrow;
      }
      return recover();
    } catch (_) {
      return recover();
    }
    return _finish(result);
  }

  Future<Map<String, dynamic>> recoverOperation(String operationId) async {
    final id = operationId.trim();
    if (!RegExp(
      r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
    ).hasMatch(id)) {
      throw const FormatException('操作号格式无效。');
    }
    if (pendingOperation != null && pendingOperation != id) {
      throw const ImportOutcomeUnknown();
    }
    pendingOperation = id;
    return recover();
  }

  Future<Map<String, dynamic>> recover() async {
    final id = pendingOperation;
    if (id == null) throw StateError('没有待核对的导入。');
    Map<String, dynamic> result;
    try {
      result = Map<String, dynamic>.from(
        await api.get('/api/v1/exchange/imports/${Uri.encodeComponent(id)}')
            as Map,
      );
    } catch (_) {
      throw const ImportOutcomeUnknown();
    }
    return _finish(result);
  }

  Map<String, dynamic> _finish(Map<String, dynamic> result) {
    if (result['state'] == 'completed') {
      pendingOperation = null;
      _files = null;
      _digest = null;
      previewResult = null;
      return result;
    }
    if (result['state'] == 'failed') {
      pendingOperation = null;
      _files = null;
      _digest = null;
      previewResult = null;
      throw StateError('导入未完成；已上传的私有附件保留，请重新选择文件并预览。');
    }
    throw const ImportOutcomeUnknown();
  }
}

/// Creates a new export without replacing an existing user file.
Future<void> writeNewArchive(File file, Uint8List bytes) async {
  await file.create(exclusive: true);
  await file.writeAsBytes(bytes, flush: true);
}
