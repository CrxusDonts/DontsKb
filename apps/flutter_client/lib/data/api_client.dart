import 'dart:typed_data' show BytesBuilder;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

const upstreamTimeoutCode = 'upstream_timeout';
const upstreamTimeoutMessage = '服务器响应超时，请稍后刷新确认结果后重试';

class ApiException implements Exception {
  const ApiException({required this.message, this.code, this.statusCode});

  final String message;
  final String? code;
  final int? statusCode;

  @override
  String toString() => message;
}

/// Talks only to this instance's Java API and returns the envelope's data.
class ApiClient {
  ApiClient({
    required Uri origin,
    String? Function()? bearer,
    void Function(String)? onUnauthorized,
    Dio? dio,
    Duration? receiveTimeout,
  }) : _origin = _validateOrigin(origin),
       // ignore: prefer_initializing_formals
       _bearer = bearer,
       // ignore: prefer_initializing_formals
       _onUnauthorized = onUnauthorized,
       // ignore: prefer_initializing_formals
       _receiveTimeout = receiveTimeout,
       _dio =
           dio ?? Dio(BaseOptions(connectTimeout: const Duration(seconds: 12)));

  final Uri _origin;
  final Dio _dio;
  final String? Function()? _bearer;
  final void Function(String)? _onUnauthorized;
  final Duration? _receiveTimeout;

  String get origin => _origin.origin;

  /// Lets a confirmation flow verify that its preview and write use the same session.
  bool Function() sessionGuard() {
    final token = _bearer?.call();
    return () => token != null && token == _bearer?.call();
  }

  Future<Uri> readWebOrigin() async {
    final data = await get('/api/v1/application');
    final raw = data is Map ? data['webOrigin'] : null;
    final origin = raw is String ? Uri.tryParse(raw) : null;
    try {
      if (origin == null ||
          origin.authority.contains('@') ||
          (origin.scheme == 'http' && !_loopbackHosts.contains(_origin.host))) {
        throw const FormatException('公开网页地址无效。');
      }
      return _validateOrigin(origin);
    } on ArgumentError {
      throw const FormatException('公开网页地址无效。');
    }
  }

  static const _loopbackHosts = {'localhost', '127.0.0.1', '::1'};

  static Uri _validateOrigin(Uri origin) {
    final loopback = _loopbackHosts.contains(origin.host);
    final validScheme =
        origin.scheme == 'https' ||
        (kDebugMode && loopback && origin.scheme == 'http');
    if (!validScheme ||
        origin.host.isEmpty ||
        origin.userInfo.isNotEmpty ||
        (origin.path.isNotEmpty && origin.path != '/') ||
        origin.hasQuery ||
        origin.hasFragment) {
      throw ArgumentError('服务器地址必须是 HTTPS origin。');
    }
    return origin;
  }

  Uri _uri(String path) {
    final relative = Uri.parse(path);
    if (relative.hasScheme ||
        relative.hasAuthority ||
        relative.hasQuery ||
        relative.hasFragment ||
        !relative.path.startsWith('/api/v1/') ||
        relative.pathSegments.any(
          (segment) => segment == '..' || segment.contains(r'\'),
        )) {
      throw ArgumentError('无效的 API 路径。');
    }
    return _origin.resolveUri(relative);
  }

  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => _json('GET', path, query: query, cancelToken: cancelToken);

  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => _json('POST', path, data: data, query: query, cancelToken: cancelToken);

  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => _json('PUT', path, data: data, query: query, cancelToken: cancelToken);

  Future<Object?> patch(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) =>
      _json('PATCH', path, data: data, query: query, cancelToken: cancelToken);

  Future<Object?> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) =>
      _json('DELETE', path, data: data, query: query, cancelToken: cancelToken);

  Future<Object?> request(
    String method,
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
    Duration? receiveTimeout,
  }) => _json(
    method,
    path,
    data: data,
    query: query,
    cancelToken: cancelToken,
    receiveTimeout: receiveTimeout,
  );

  Future<Object?> _json(
    String method,
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
    Duration? receiveTimeout,
  }) async {
    final token = path == '/api/v1/auth/login' ? null : _bearer?.call();
    final response = await _request<Object?>(
      method,
      path,
      token,
      data: data,
      query: query,
      cancelToken: cancelToken,
      receiveTimeout: receiveTimeout,
    );
    final envelope = response.data;
    if (!_successful(response.statusCode) ||
        envelope is! Map ||
        envelope['code'] != 'success' ||
        !envelope.containsKey('data')) {
      throw _responseError(response.statusCode, envelope, token);
    }
    return envelope['data'];
  }

  Future<Uint8List> getBytes(String path) => _bytes('GET', path);

  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    if (maxBytes < 0) throw ArgumentError.value(maxBytes, 'maxBytes');
    final bearer = _bearer?.call();
    final request = cancelToken ?? CancelToken();
    final response = await _request<ResponseBody>(
      'GET',
      path,
      bearer,
      streamed: true,
      cancelToken: request,
      accept: '*/*',
    );
    final body = response.data;
    final collected = BytesBuilder(copy: false);
    const tooLarge = ApiException(message: '文件大小超过读取上限。');
    try {
      if (!_successful(response.statusCode) || body == null) {
        throw _responseError(response.statusCode, null, bearer);
      }
      final length = int.tryParse(
        response.headers.value(Headers.contentLengthHeader) ?? '',
      );
      if (length != null && length > maxBytes) throw tooLarge;
      await for (final chunk in body.stream) {
        if (chunk.length > maxBytes - collected.length) throw tooLarge;
        collected.add(chunk);
      }
      return collected.takeBytes();
    } catch (_) {
      request.cancel();
      rethrow;
    }
  }

  Future<Uint8List> postBytes(
    String path, {
    Object? data,
    String? expectedContentType,
    CancelToken? cancelToken,
  }) => _bytes(
    'POST',
    path,
    body: data,
    expectedContentType: expectedContentType,
    cancelToken: cancelToken,
  );

  Future<Uint8List> _bytes(
    String method,
    String path, {
    Object? body,
    String? expectedContentType,
    CancelToken? cancelToken,
  }) async {
    final token = _bearer?.call();
    final response = await _request<List<int>>(
      method,
      path,
      token,
      data: body,
      cancelToken: cancelToken,
      binary: true,
      accept: expectedContentType,
    );
    final data = response.data;
    if (!_successful(response.statusCode) || data == null) {
      throw _responseError(response.statusCode, null, token);
    }
    final contentType = response.headers
        .value(Headers.contentTypeHeader)
        ?.split(';')
        .first
        .trim()
        .toLowerCase();
    if (expectedContentType != null &&
        contentType != expectedContentType.toLowerCase()) {
      throw ApiException(
        message: '服务器返回的文件格式与请求不一致。',
        statusCode: response.statusCode,
      );
    }
    return data is Uint8List ? data : Uint8List.fromList(data);
  }

  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async* {
    final token = _bearer?.call();
    final response = await _request<ResponseBody>(
      'GET',
      path,
      token,
      query: query,
      cancelToken: cancelToken,
      streamed: true,
    );
    final body = response.data;
    if (!_successful(response.statusCode) || body == null) {
      if (body != null) await body.stream.drain<void>();
      throw _responseError(response.statusCode, null, token);
    }
    final type = response.headers.value('content-type');
    if (type == null || !type.toLowerCase().startsWith('text/event-stream')) {
      await body.stream.drain<void>();
      throw const ApiException(message: '服务器未返回事件流。');
    }
    yield* body.stream;
  }

  Future<Response<T>> _request<T>(
    String method,
    String path,
    String? token, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
    bool streamed = false,
    bool binary = false,
    String? accept,
    Duration? receiveTimeout,
  }) async {
    final uri = _uri(path);
    try {
      return await _dio.request<T>(
        uri.toString(),
        queryParameters: query,
        data: data,
        cancelToken: cancelToken,
        options: Options(
          method: method,
          followRedirects: false,
          validateStatus: (_) => true,
          // Metadata suggestions (55s), conversation compactions (105s), and
          // proposal decision endpoints (40s) invoke longer server-side work.
          receiveTimeout: _receiveTimeoutFor(
            path,
            streamed: streamed,
            receiveTimeout: receiveTimeout ?? _receiveTimeout,
          ),
          responseType: streamed
              ? ResponseType.stream
              : binary
              ? ResponseType.bytes
              : ResponseType.json,
          headers: {
            'Accept':
                accept ??
                (streamed
                    ? 'text/event-stream'
                    : binary
                    ? '*/*'
                    : 'application/json'),
            if (token != null) 'Authorization': 'Bearer $token',
          },
        ),
      );
    } on DioException catch (error) {
      if (CancelToken.isCancel(error)) rethrow;
      final status = error.response?.statusCode;
      if (_isUpstreamTimeoutStatus(status)) {
        throw _responseError(status, error.response?.data, token);
      }
      throw ApiException(message: '无法连接服务器，请检查网络后重试。', statusCode: status);
    }
  }

  ApiException _responseError(int? status, Object? data, String? token) {
    if (status == 401 && token != null) _onUnauthorized?.call(token);
    final rawCode = _nonEmptyText(data is Map ? data['code'] : null);
    final rawDesc = _nonEmptyText(data is Map ? data['desc'] : null);
    final isTimeout = _isUpstreamTimeoutStatus(status);
    final code = rawCode ?? (isTimeout ? upstreamTimeoutCode : null);
    final message =
        rawDesc ??
        (isTimeout || code == upstreamTimeoutCode
            ? upstreamTimeoutMessage
            : '服务器请求失败${status == null ? '。' : '（$status）。'}');
    return ApiException(statusCode: status, code: code, message: message);
  }

  static bool _isUpstreamTimeoutStatus(int? status) =>
      status == 504 || status == 524;

  static String? _nonEmptyText(Object? raw) {
    if (raw is! String) return null;
    final trimmed = raw.trim();
    return trimmed.isEmpty ? null : trimmed;
  }

  static bool _successful(int? status) =>
      status != null && status >= 200 && status < 300;

  static const _proposalDecisionActions = <String>{
    'confirm',
    'reject',
    'respond',
    'authorize-mcp',
  };

  static Duration _receiveTimeoutFor(
    String path, {
    required bool streamed,
    Duration? receiveTimeout,
  }) {
    if (receiveTimeout != null) return receiveTimeout;
    if (streamed) return const Duration(seconds: 45);
    if (path == '/api/v1/publishing/metadata-suggestions') {
      return const Duration(seconds: 55);
    }
    if (path.startsWith('/api/v1/agent/conversations/') &&
        path.endsWith('/compactions')) {
      return const Duration(seconds: 105);
    }
    final segments = Uri.parse(path).pathSegments;
    if (segments.length == 6 &&
        segments[0] == 'api' &&
        segments[1] == 'v1' &&
        segments[2] == 'agent' &&
        segments[3] == 'proposals' &&
        segments[4].isNotEmpty &&
        _proposalDecisionActions.contains(segments[5])) {
      return const Duration(seconds: 40);
    }
    return const Duration(seconds: 20);
  }
}
