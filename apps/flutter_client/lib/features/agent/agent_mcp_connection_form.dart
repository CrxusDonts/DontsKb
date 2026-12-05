import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

const agentMcpConnectionsPath = '/api/v1/agent/connections';

String agentMcpConnectionPath(String id) =>
    '$agentMcpConnectionsPath/${Uri.encodeComponent(id)}';

bool agentMcpConnectionReady(Map<String, dynamic> row) =>
    row['revokedAt'] == null &&
    row['errorCode'] == null &&
    row['testedAt'] != null &&
    const {'authorized', 'not_required'}.contains(row['authorizationStatus']);

String agentMcpServiceLabel(String profile) => switch (profile) {
  'github' => 'GitHub',
  'custom' => '自定义 MCP',
  _ => profile,
};

Future<Map<String, dynamic>?> showAgentMcpConnectionForm(
  BuildContext context,
  ApiClient api, {
  String? service,
  Map<String, dynamic>? existing,
}) => showKbDialog<Map<String, dynamic>>(
  context: context,
  barrierDismissible: false,
  builder: (_) =>
      AgentMcpConnectionForm(api: api, service: service, existing: existing),
);

class AgentMcpConnectionForm extends StatefulWidget {
  const AgentMcpConnectionForm({
    super.key,
    required this.api,
    this.service,
    this.existing,
    this.openAuthorization = launchSafeExternalLink,
  });

  final ApiClient api;
  final String? service;
  final Map<String, dynamic>? existing;
  final Future<bool> Function(String) openAuthorization;

  @override
  State<AgentMcpConnectionForm> createState() => _AgentMcpConnectionFormState();
}

class _AgentMcpConnectionFormState extends State<AgentMcpConnectionForm> {
  final _name = TextEditingController();
  final _endpoint = TextEditingController();
  final _credential = TextEditingController();
  List<Map<String, dynamic>> _options = [];
  Map<String, dynamic>? _created;
  Timer? _timer;
  DateTime? _expires;
  String? _authorization, _fingerprint, _operation, _error;
  String _profile = '', _mode = 'none';
  bool _busy = true, _polling = false;
  late final bool Function() _session;

  @override
  void initState() {
    super.initState();
    _session = widget.api.sessionGuard();
    _created = widget.existing;
    unawaited(_load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _name.dispose();
    _endpoint.dispose();
    _credential.dispose();
    super.dispose();
  }

  Map<String, dynamic>? get _option =>
      _options.where((row) => row['profile'] == _profile).firstOrNull;

  String _defaultMode(Map<String, dynamic> option) =>
      option['oauthAvailable'] == true
      ? 'oauth'
      : option['profile'] == 'github'
      ? 'bearer'
      : 'none';

  Future<void> _load() async {
    try {
      final options = agentList(
        await widget.api.get('/api/v1/agent/connection-options'),
      );
      if (!mounted) return;
      final fixedService = widget.service == 'github' ? 'github' : null;
      final choices = options
          .where(
            (row) => fixedService == null || row['profile'] == fixedService,
          )
          .toList();
      setState(() {
        _options = choices;
        _profile =
            (_created?['profile'] ?? choices.firstOrNull?['profile'] ?? '')
                as String;
        _mode =
            (_created?['authMode'] ??
                    (_option == null ? 'none' : _defaultMode(_option!)))
                as String;
        _error = choices.isEmpty ? '没有可用的连接入口。' : null;
      });
    } catch (_) {
      if (mounted) setState(() => _error = '无法读取服务连接选项。');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _connect() async {
    if (_busy || !_session()) return;
    final name = _name.text.trim().isEmpty && _profile != 'custom'
        ? agentMcpServiceLabel(_profile)
        : _name.text.trim();
    final endpoint = _endpoint.text.trim();
    final credential = _credential.text;
    if (_created == null && _profile == 'custom') {
      final url = Uri.tryParse(endpoint);
      if (name.isEmpty ||
          url == null ||
          url.scheme != 'https' ||
          url.host.isEmpty ||
          url.userInfo.isNotEmpty ||
          url.hasQuery ||
          url.hasFragment) {
        setState(() => _error = '请输入名称及不含凭据、查询参数和片段的 HTTPS 地址。');
        return;
      }
    }
    if (_created == null && _mode == 'bearer' && credential.trim().isEmpty) {
      setState(() => _error = '请输入访问令牌。');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      var connection = _created;
      if (connection == null) {
        final fingerprint = jsonEncode([_profile, _mode, name, endpoint]);
        if (_fingerprint != fingerprint) {
          _fingerprint = fingerprint;
          _operation = const Uuid().v4();
        }
        connection = agentMap(
          await widget.api.post(
            agentMcpConnectionsPath,
            data: {
              'operationId': _operation,
              'profile': _profile,
              'name': name,
              'authMode': _mode,
              if (_profile == 'custom') 'endpoint': endpoint,
              if (_mode == 'bearer') 'credential': credential,
            },
          ),
        );
        if (!mounted || !_session()) return;
        _created = connection;
        _credential.clear();
      }
      final path = agentMcpConnectionPath(connection['id'] as String);
      if (_mode == 'oauth' &&
          connection['authorizationStatus'] != 'authorized') {
        final result = agentMap(await widget.api.post('$path/oauth/start'));
        if (!mounted || !_session()) return;
        final url = Uri.tryParse('${result['authorizationUrl']}');
        final expires = DateTime.tryParse('${result['expiresAt']}');
        if (url == null ||
            url.scheme != 'https' ||
            url.host.isEmpty ||
            url.userInfo.isNotEmpty ||
            expires == null) {
          throw const ApiException(message: '服务返回了无效的授权地址。');
        }
        _authorization = url.toString();
        _expires = expires;
        _timer?.cancel();
        _timer = Timer.periodic(
          const Duration(seconds: 3),
          (_) => unawaited(_poll()),
        );
        await widget.openAuthorization(_authorization!);
      } else {
        await _probe(connection);
      }
    } on Exception catch (failure) {
      if (_created == null &&
          failure is ApiException &&
          const {400, 404, 409, 413}.contains(failure.statusCode)) {
        _fingerprint = null;
      }
      if (mounted) setState(() => _error = _message(failure, '连接失败，请重试。'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _probe(Map<String, dynamic> connection) async {
    if (!_session()) return;
    final path = agentMcpConnectionPath(connection['id'] as String);
    final row = agentMcpConnectionReady(connection)
        ? connection
        : agentMap(await widget.api.post('$path/probe'));
    if (!mounted || !_session()) return;
    setState(() => _created = row);
    if (!agentMcpConnectionReady(row)) {
      throw const ApiException(message: '无法读取工具目录，请检查凭据或重新检测。');
    }
    Navigator.pop(context, row);
  }

  Future<void> _poll() async {
    if (!mounted || _polling || _created == null) return;
    if (!_session() || !_expires!.isAfter(DateTime.now())) {
      _timer?.cancel();
      setState(() {
        _authorization = null;
        _error = '授权已过期，请重新发起。';
      });
      return;
    }
    _polling = true;
    try {
      final rows = agentList(await widget.api.get(agentMcpConnectionsPath));
      final row = rows.where((row) => row['id'] == _created?['id']).firstOrNull;
      if (!mounted || !_session() || row == null) return;
      if (row['authorizationStatus'] == 'authorized') {
        _timer?.cancel();
        setState(() {
          _created = row;
          _authorization = null;
          _busy = true;
        });
        await _probe(row);
      } else if (row['revokedAt'] != null ||
          row['errorCode'] != null ||
          row['authorizationStatus'] == 'expired') {
        _timer?.cancel();
        setState(() {
          _created = row;
          _authorization = null;
          _error = '授权尚未完成，请重新发起。';
        });
      }
    } on Exception catch (failure) {
      if (mounted && _authorization == null) {
        setState(() => _error = _message(failure, '无法读取工具目录。'));
      }
    } finally {
      _polling = false;
      if (mounted && _busy) setState(() => _busy = false);
    }
  }

  String _message(Exception failure, String fallback) =>
      failure is ApiException ? failure.message : fallback;

  @override
  Widget build(BuildContext context) {
    final disabled = _busy || _created != null;
    return ensureKbShadTheme(
      context,
      child: AlertDialog(
        title: Text(_created == null ? '添加服务连接' : '完成服务连接'),
        content: SizedBox(
          width: 380,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_created == null && _options.isNotEmpty) ...[
                  KbSelect<String>(
                    key: const ValueKey('agent-mcp-service-select'),
                    label: '服务',
                    value: _profile,
                    enabled: !disabled,
                    options: <KbSelectOption<String>>[
                      for (final option in _options)
                        KbSelectOption<String>(
                          value: option['profile'] as String,
                          label: agentMcpServiceLabel(
                            option['profile'] as String,
                          ),
                        ),
                    ],
                    onChanged: disabled
                        ? null
                        : (profile) => setState(() {
                            _profile = profile!;
                            _mode = _defaultMode(_option!);
                            _credential.clear();
                          }),
                  ),
                  const SizedBox(height: 12),
                  if (_profile == 'custom') ...[
                    TextField(
                      controller: _name,
                      enabled: !disabled,
                      decoration: const InputDecoration(labelText: '连接名称'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _endpoint,
                      enabled: !disabled,
                      keyboardType: TextInputType.url,
                      decoration: const InputDecoration(labelText: 'MCP 服务地址'),
                    ),
                    const SizedBox(height: 12),
                  ],
                  KbSelect<String>(
                    key: ValueKey(_profile),
                    label: '认证方式',
                    value: _mode,
                    enabled: !disabled,
                    options: <KbSelectOption<String>>[
                      if (_option?['oauthAvailable'] == true)
                        const KbSelectOption<String>(
                          value: 'oauth',
                          label: '浏览器授权',
                        ),
                      const KbSelectOption<String>(
                        value: 'bearer',
                        label: '访问令牌',
                      ),
                      if (_profile != 'github')
                        const KbSelectOption<String>(
                          value: 'none',
                          label: '无需凭据',
                        ),
                    ],
                    onChanged: disabled
                        ? null
                        : (mode) => setState(() {
                            _mode = mode!;
                            _credential.clear();
                          }),
                  ),
                  const SizedBox(height: 12),
                  if (_mode == 'bearer')
                    TextField(
                      controller: _credential,
                      enabled: !disabled,
                      obscureText: true,
                      enableSuggestions: false,
                      autocorrect: false,
                      decoration: const InputDecoration(labelText: '令牌'),
                    ),
                ],
                if (_authorization != null) ...[
                  const Text('请在浏览器授权，完成后返回此处。'),
                  ShadButton.ghost(
                    onPressed: () => widget.openAuthorization(_authorization!),
                    child: const Text('打开服务授权页'),
                  ),
                ],
                if (_error case final String error)
                  Text(error, style: TextStyle(color: context.kb.danger)),
              ],
            ),
          ),
        ),
        actions: [
          ShadButton.ghost(
            onPressed: _busy ? null : () => Navigator.pop(context),
            child: const Text('关闭'),
          ),
          ShadButton(
            onPressed: _busy || _authorization != null || _profile.isEmpty
                ? null
                : _connect,
            child: KbBusyLabel(
              busy: _busy,
              label: _created != null ? '继续连接' : '连接',
              busyLabel: '正在处理',
            ),
          ),
        ],
      ),
    );
  }
}
