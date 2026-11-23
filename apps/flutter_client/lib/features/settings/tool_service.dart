import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';

class UnconfirmedServiceSave implements Exception {
  const UnconfirmedServiceSave();
  @override
  String toString() => '保存结果尚未确认；重试使用同一操作。';
}

class ServiceRevisionConflict implements Exception {
  const ServiceRevisionConflict();
  @override
  String toString() => '设置已变化，请读取最新版本并确认后保存。';
}

class ToolServiceSession {
  ToolServiceSession(this.api, this.provider, {String Function()? operationId})
    : _operationId = operationId ?? const Uuid().v4;
  final ApiClient api;
  final String provider;
  final String Function() _operationId;
  Map<String, dynamic>? data;
  Map<String, dynamic>? _pending;
  bool enabled = false, clearCredential = false, allowInternet = false;
  bool conflict = false;
  String apiKey = '', templateId = '', endpointUrl = '';
  String get path => '/api/v1/agent/service-settings/$provider';
  void changed() {
    _pending = null;
  }

  Future<void> load({bool preserve = false}) async {
    final result = Map<String, dynamic>.from(await api.get(path) as Map);
    data = result;
    if (!preserve) _fromResult(result);
    conflict = false;
  }

  void _fromResult(Map<String, dynamic> result) {
    enabled = result['enabled'] == true;
    apiKey = '';
    templateId = result['templateId'] as String? ?? '';
    endpointUrl = result['endpointUrl'] as String? ?? '';
    allowInternet = result['allowInternet'] == true;
    clearCredential = false;
  }

  String? validate() {
    if (data?['credentialStorageReady'] != true) return '服务器凭据存储不可用。';
    if (apiKey.length > 4096 || RegExp(r'[\s\x00-\x1f\x7f]').hasMatch(apiKey)) {
      return '密钥格式无效。';
    }
    if (clearCredential && apiKey.isNotEmpty) return '清除密钥时不能同时填写新密钥。';
    final hasKey =
        apiKey.isNotEmpty ||
        (data?['credentialConfigured'] == true && !clearCredential);
    if (enabled && !hasKey) return '启用时需要密钥。';
    if (provider == 'e2b' &&
        enabled &&
        !RegExp(r'^[a-zA-Z0-9_-]{1,100}$').hasMatch(templateId.trim())) {
      return '启用 E2B 需要有效模板 ID。';
    }
    if (provider == 'outbound_proxy') {
      final raw = endpointUrl.trim();
      if (raw.isEmpty && enabled) return '启用出站代理需要 HTTPS 地址。';
      if (raw.isNotEmpty) {
        final uri = Uri.tryParse(raw);
        if (raw.length > 512 ||
            RegExp(r'[\s\x00-\x1f\x7f]').hasMatch(raw) ||
            uri == null ||
            uri.scheme != 'https' ||
            uri.host.isEmpty ||
            !uri.host.contains('.') ||
            uri.userInfo.isNotEmpty ||
            uri.hasQuery ||
            uri.hasFragment ||
            uri.host.endsWith('.local') ||
            uri.host.endsWith('.localhost') ||
            RegExp(r'^\d+(\.\d+){3}$').hasMatch(uri.host)) {
          return '请输入公开 HTTPS 代理地址，不包含凭据、查询或片段。';
        }
      }
    }
    return null;
  }

  Future<void> save() async {
    if (conflict) throw const ServiceRevisionConflict();
    final invalid = validate();
    if (invalid != null) throw StateError(invalid);
    final body = _pending ??= {
      'operationId': _operationId(),
      'baseRevision': data!['revision'],
      'enabled': enabled,
      'apiKey': apiKey.isEmpty ? null : apiKey,
      'templateId': provider == 'e2b' && templateId.trim().isNotEmpty
          ? templateId.trim()
          : null,
      'clearCredential': clearCredential,
      if (provider == 'e2b') 'allowInternet': allowInternet,
      if (provider == 'outbound_proxy')
        'endpointUrl': endpointUrl.trim().isEmpty
            ? null
            : endpointUrl.trim().replaceFirst(RegExp(r'/+$'), ''),
    };
    try {
      final result = Map<String, dynamic>.from(
        await api.put(path, data: body) as Map,
      );
      data = result;
      _pending = null;
      _fromResult(result);
    } on ApiException catch (e) {
      if (e.code != 'operation_conflict' &&
          (e.code == 'revision_conflict' || e.statusCode == 409)) {
        _pending = null;
        conflict = true;
        throw const ServiceRevisionConflict();
      }
      if (e.statusCode != null &&
          e.statusCode! >= 400 &&
          e.statusCode! < 500 &&
          e.code != 'operation_conflict' &&
          ![408, 429].contains(e.statusCode)) {
        _pending = null;
        rethrow;
      }
      throw const UnconfirmedServiceSave();
    } catch (_) {
      throw const UnconfirmedServiceSave();
    }
  }
}
