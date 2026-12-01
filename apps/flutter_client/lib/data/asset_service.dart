import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'api_client.dart';

class AssetService {
  static const maxUploadBytes = 6 * 1024 * 1024;
  static const maxDownloadBytes = 32 * 1024 * 1024;

  AssetService(this.api, {Dio? storage})
    : _storage =
          storage ??
          Dio(BaseOptions(connectTimeout: const Duration(seconds: 15)));

  final ApiClient api;
  final Dio _storage;

  Future<Map<String, dynamic>> upload({
    required String filename,
    required String mimeType,
    required Uint8List bytes,
    required String kind,
    String? operationId,
  }) async {
    if (bytes.isEmpty || bytes.length > maxUploadBytes) {
      throw const ApiException(message: '请选择不超过 6 MiB 的非空附件。');
    }
    final checksum = sha256.convert(bytes).toString();
    final ticket = await api.post(
      '/api/v1/assets/uploads',
      data: {
        'operationId': operationId ?? const Uuid().v4(),
        'fileName': filename,
        'contentType': mimeType.isEmpty ? 'application/octet-stream' : mimeType,
        'size': bytes.length,
        'sha256': checksum,
      },
    );
    if (ticket is! Map<String, dynamic>) {
      throw const ApiException(message: '服务器上传票据无效。');
    }
    final asset = _verify(ticket['asset'], filename, bytes.length, checksum);
    if (ticket['status'] == 'completed') return asset;
    final raw = ticket['url'];
    final uri = raw is String ? Uri.tryParse(raw) : null;
    final headers = ticket['headers'];
    if (ticket['method'] != 'PUT' ||
        uri == null ||
        !_safeUploadUri(uri) ||
        headers is! Map<String, dynamic> ||
        headers.entries.any(
          (entry) =>
              entry.value is! String ||
              const {
                'authorization',
                'cookie',
                'host',
                'content-length',
              }.contains(entry.key.toLowerCase()),
        )) {
      throw const ApiException(message: '服务器上传票据无效。');
    }
    final int? status;
    try {
      final response = await _storage.putUri<void>(
        uri,
        data: bytes,
        options: Options(
          headers: headers,
          followRedirects: false,
          receiveTimeout: const Duration(seconds: 25),
          validateStatus: (_) => true,
        ),
      );
      status = response.statusCode;
    } on DioException {
      throw const ApiException(message: '附件直传失败，请重试。');
    }
    if (status == null || ((status < 200 || status >= 300) && status != 412)) {
      throw ApiException(message: '附件直传失败，请重试。', statusCode: status);
    }
    final complete = await api.post(
      '/api/v1/assets/uploads/${Uri.encodeComponent(asset['id'] as String)}/complete',
    );
    return _verify(complete, filename, bytes.length, checksum);
  }

  Future<Uint8List> read(String assetId) =>
      readWithLimit(assetId, maxDownloadBytes);

  Future<Uint8List> readWithLimit(
    String assetId,
    int maxBytes, {
    CancelToken? cancelToken,
  }) => api.getBytesBounded(
    '/api/v1/assets/${Uri.encodeComponent(assetId)}/content',
    maxBytes.clamp(0, maxDownloadBytes),
    cancelToken: cancelToken,
  );

  static bool _safeUploadUri(Uri uri) =>
      uri.userInfo.isEmpty &&
      uri.host.isNotEmpty &&
      !uri.hasFragment &&
      (uri.scheme == 'https' ||
          (kDebugMode &&
              uri.scheme == 'http' &&
              const {'localhost', '127.0.0.1', '::1'}.contains(uri.host)));

  static Map<String, dynamic> _verify(
    Object? value,
    String filename,
    int length,
    String checksum,
  ) {
    if (value is! Map<String, dynamic> ||
        value['id'] is! String ||
        (value['id'] as String).isEmpty ||
        value['fileName'] != filename ||
        value['size'] != length ||
        value['sha256'] != checksum) {
      throw const ApiException(message: '附件信息与所选文件不一致。');
    }
    return value;
  }
}
