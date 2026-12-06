// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_model_profiles.dart';
import 'agent_ui_kit.dart';

const _googleBase = 'https://generativelanguage.googleapis.com';

bool _isOfficialOpenAiUrl(String rawUrl) {
  final uri = Uri.tryParse(rawUrl.trim());
  if (uri == null || uri.scheme.toLowerCase() != 'https') {
    return false;
  }
  final host = uri.host.toLowerCase().replaceFirst(RegExp(r'\.$'), '');
  return host == 'api.openai.com' && (!uri.hasPort || uri.port == 443);
}

bool _supportsOutboundProxy(String style, String rawUrl) =>
    style == 'gemini' || (style == 'responses' && _isOfficialOpenAiUrl(rawUrl));

class AgentModelProviderEditor extends StatefulWidget {
  const AgentModelProviderEditor({super.key, required this.api, this.provider});

  final ApiClient api;
  final Map<String, dynamic>? provider;

  @override
  State<AgentModelProviderEditor> createState() =>
      _AgentModelProviderEditorState();
}

class _AgentModelProviderEditorState extends State<AgentModelProviderEditor> {
  late final name = TextEditingController(
    text: widget.provider?['name'] as String?,
  );
  late final endpoint = TextEditingController(
    text: widget.provider?['baseUrl'] as String?,
  );
  final secret = TextEditingController();
  late String style = widget.provider?['apiStyle'] as String? ?? 'responses';
  late bool useProxy = widget.provider?['useProxy'] == true;
  Map<String, Object?>? pending;
  String? error;
  bool busy = false;
  bool conflict = false;

  @override
  void dispose() {
    name.dispose();
    endpoint.dispose();
    secret.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy || conflict) return;
    final provider = widget.provider;
    final url = endpoint.text.trim().replaceFirst(RegExp(r'/+$'), '');
    final key = secret.text;
    if (pending == null) {
      final uri = Uri.tryParse(url);
      final local =
          uri?.scheme == 'http' &&
          const {'localhost', '127.0.0.1', '::1'}.contains(uri?.host);
      final needsKey =
          provider == null ||
          provider['apiStyle'] != style ||
          provider['baseUrl'] != url;
      String? problem;
      if (name.text.trim().isEmpty) {
        problem = '请填写服务商名称。';
      } else if (uri == null ||
          uri.host.isEmpty ||
          (uri.scheme != 'https' && !local) ||
          uri.userInfo.isNotEmpty ||
          uri.hasQuery ||
          uri.hasFragment ||
          uri.path.endsWith('/responses')) {
        problem = '请填写 API 基础地址。';
      } else if (style == 'gemini' &&
          RegExp(r'/v1(beta(/models)?)?$')
              .hasMatch(uri.path.replaceFirst(RegExp(r'/+$'), ''))) {
        problem = 'Gemini 基础地址无需填写 API 版本，例如 https://generativelanguage.googleapis.com。';
      } else if ((needsKey && key.isEmpty) ||
          RegExp(r'[\s\x00-\x1f\x7f]').hasMatch(key)) {
        problem = '新建服务商或变更端点、协议时，请填写有效的 API Key。';
      }
      if (problem != null) {
        setState(() => error = problem);
        return;
      }
      final canUseProxy = _supportsOutboundProxy(style, url);
      pending = {
        'operationId': const Uuid().v4(),
        'baseRevision': provider?['revision'] ?? 0,
        'name': name.text.trim(),
        'apiStyle': style,
        'baseUrl': url,
        'useProxy': canUseProxy && useProxy,
        if (key.isNotEmpty) 'apiKey': key,
      };
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (provider == null) {
        await widget.api.post(agentModelProvidersPath, data: pending);
      } else {
        await widget.api.put(
          agentModelProviderPath(provider['id'] as String),
          data: pending,
        );
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        if (agentModelMutationRejected(e)) pending = null;
        conflict = e.code == 'revision_conflict';
        error = conflict
            ? '服务商已在其他窗口更新，请关闭并重新编辑。'
            : pending == null
            ? '服务商未保存，请检查输入。'
            : '保存尚未确认，可重试原操作。';
      });
    } on Exception {
      if (mounted) setState(() => error = '保存尚未确认，可重试原操作。');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final editable = !busy && !conflict && pending == null;
    return ensureKbShadTheme(
      context,
      child: AlertDialog(
        title: Text(widget.provider == null ? '添加服务商' : '编辑服务商'),
        content: SizedBox(
          width: 520,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: name,
                  enabled: editable,
                  maxLength: 80,
                  decoration: const InputDecoration(labelText: '服务商名称'),
                ),
                KbSelect<String>(
                  key: const ValueKey('agent-provider-api-style'),
                  label: 'API 协议',
                  value: style,
                  enabled: editable,
                  options: const <KbSelectOption<String>>[
                    KbSelectOption<String>(
                      value: 'responses',
                      label: 'OpenAI Responses',
                    ),
                    KbSelectOption<String>(
                      value: 'gemini',
                      label: 'Google Gemini',
                    ),
                  ],
                  onChanged: editable
                      ? (v) {
                          if (v == null) return;
                          setState(() {
                            style = v;
                            if (v == 'gemini' && endpoint.text.isEmpty) {
                              endpoint.text = _googleBase;
                            }
                            if (v == 'responses') {
                              if (endpoint.text == _googleBase) {
                                endpoint.clear();
                              }
                            }
                            if (!_supportsOutboundProxy(v, endpoint.text)) {
                              useProxy = false;
                            }
                          });
                        }
                      : null,
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: endpoint,
                  enabled: editable,
                  maxLength: 2048,
                  onChanged: (value) {
                    setState(() {
                      if (!_supportsOutboundProxy(style, value)) {
                        useProxy = false;
                      }
                    });
                  },
                  decoration: InputDecoration(
                    labelText: 'API 基础地址',
                    hintText: style == 'gemini'
                        ? _googleBase
                        : 'https://api.openai.com/v1',
                  ),
                ),
                TextField(
                  controller: secret,
                  enabled: editable,
                  obscureText: true,
                  enableSuggestions: false,
                  autocorrect: false,
                  maxLength: 4096,
                  decoration: InputDecoration(
                    labelText: 'API Key',
                    helperText: widget.provider == null
                        ? null
                        : '留空沿用当前密钥。变更端点或协议时须重新填写。',
                  ),
                ),
                if (_supportsOutboundProxy(style, endpoint.text))
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('通过 Cloudflare 出站代理'),
                    subtitle: const Text('将模型密钥和请求内容发送给账号配置的代理。'),
                    value: useProxy,
                    onChanged: editable
                        ? (v) => setState(() => useProxy = v)
                        : null,
                  ),
                if (error case final message?)
                  Text(
                    message,
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
              ],
            ),
          ),
        ),
        actions: [
          ShadButton.ghost(
            onPressed: busy ? null : () => Navigator.pop(context),
            child: const Text('取消'),
          ),
          ShadButton(
            onPressed: busy || conflict ? null : save,
            child: Text(pending == null ? '保存服务商' : '重试原保存'),
          ),
        ],
      ),
    );
  }
}
