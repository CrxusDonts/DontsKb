// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'settings_ui_helpers.dart';
import 'tool_service.dart';

class ToolServiceSettings extends StatelessWidget {
  const ToolServiceSettings({super.key, required this.api});
  final ApiClient api;

  @override
  Widget build(BuildContext context) {
    return ensureSettingsShadTheme(
      context,
      SettingsGroup(
        title: '工具服务',
        footer: '服务密钥加密保存在服务器；配置完整不代表远端连通。',
        children: <Widget>[
          _ServiceFormRow(
            api: api,
            provider: 'tavily',
            title: 'Tavily 网页搜索',
            icon: LucideIcons.globe,
          ),
          _ServiceFormRow(
            api: api,
            provider: 'e2b',
            title: 'E2B 代码沙箱',
            icon: LucideIcons.terminal,
          ),
          _ServiceFormRow(
            api: api,
            provider: 'outbound_proxy',
            title: '出站代理（技能加载）',
            icon: LucideIcons.network,
          ),
        ],
      ),
    );
  }
}

class _ServiceFormRow extends StatefulWidget {
  const _ServiceFormRow({
    required this.api,
    required this.provider,
    required this.title,
    required this.icon,
  });

  final ApiClient api;
  final String provider;
  final String title;
  final IconData icon;

  @override
  State<_ServiceFormRow> createState() => _ServiceFormRowState();
}

class _ServiceFormRowState extends State<_ServiceFormRow> {
  late final ToolServiceSession session = ToolServiceSession(
    widget.api,
    widget.provider,
  );
  final keyInput = TextEditingController(),
      template = TextEditingController(),
      endpoint = TextEditingController();
  bool loading = true, saving = false, reveal = false, expanded = false;
  String? message;
  bool messageIsSuccess = false;

  @override
  void initState() {
    super.initState();
    read();
  }

  @override
  void dispose() {
    keyInput.dispose();
    template.dispose();
    endpoint.dispose();
    super.dispose();
  }

  Future<void> read({bool preserve = false}) async {
    setState(() {
      loading = true;
      message = null;
      messageIsSuccess = false;
    });
    try {
      await session.load(preserve: preserve);
      if (!mounted) return;
      if (!preserve) {
        template.text = session.templateId;
        endpoint.text = session.endpointUrl;
        keyInput.clear();
      }
      if (preserve) {
        message = '已读取最新版本，原输入与密钥已保留，请确认后保存。';
        messageIsSuccess = false;
      }
    } catch (_) {
      if (mounted) {
        message = '读取服务设置失败，请重试。';
        messageIsSuccess = false;
      }
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> save() async {
    if (loading || saving) return;
    setState(() {
      saving = true;
      message = null;
      messageIsSuccess = false;
    });
    try {
      await session.save();
      if (!mounted) return;
      keyInput.clear();
      template.text = session.templateId;
      endpoint.text = session.endpointUrl;
      message = '已保存配置，未测试服务连通性。';
      messageIsSuccess = true;
    } catch (e) {
      if (mounted) {
        message = '$e';
        messageIsSuccess = false;
      }
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  void change(void Function() update) => setState(() {
    update();
    session.changed();
    message = null;
    messageIsSuccess = false;
  });

  (String, KbStatusTone) _statusBadge(Map<String, dynamic>? data) {
    if (data == null) return ('读取配置', KbStatusTone.neutral);
    if (session.enabled) return ('已启用', KbStatusTone.success);
    if (data['credentialConfigured'] == true) {
      return ('已配置 · 未启用', KbStatusTone.neutral);
    }
    return ('未配置', KbStatusTone.neutral);
  }

  Widget _buildExpandedForm(BuildContext context, Map<String, dynamic>? data) {
    final kb = context.kb;
    final disabled =
        loading || saving || data?['credentialStorageReady'] != true;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (loading && data == null)
          const KbSkeleton(
            enabled: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text('正在读取服务配置状态…'),
                SizedBox(height: 8),
                SizedBox(height: 32, width: double.infinity),
              ],
            ),
          ),
        if (data == null && !loading)
          Align(
            alignment: Alignment.centerLeft,
            child: ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: read,
              leading: const Icon(LucideIcons.refreshCw, size: 13),
              child: const Text('重试读取'),
            ),
          ),
        if (data != null) ...<Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      '启用',
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '关闭后阻止后续新调用，已在途调用可能继续。',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              ShadSwitch(
                key: ValueKey('tool-service-enable-${widget.provider}'),
                value: session.enabled,
                enabled: !disabled && !session.clearCredential,
                onChanged: disabled || session.clearCredential
                    ? null
                    : (v) => change(() => session.enabled = v),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SettingsFieldLabel(
            'API Key / 访问密钥',
            helper: data['credentialConfigured'] == true
                ? '已配置；留空保留现有密钥。'
                : '尚未配置。',
          ),
          ShadInput(
            key: ValueKey('tool-service-key-${widget.provider}'),
            controller: keyInput,
            enabled: !disabled && !session.clearCredential,
            obscureText: !reveal,
            autocorrect: false,
            enableSuggestions: false,
            placeholder: const Text('输入访问密钥'),
            onChanged: (v) => change(() => session.apiKey = v),
            trailing: Tooltip(
              message: reveal ? '隐藏密钥' : '显示密钥',
              child: ShadButton.ghost(
                height: 26,
                width: 26,
                padding: EdgeInsets.zero,
                enabled: !disabled,
                onPressed: disabled
                    ? null
                    : () => setState(() => reveal = !reveal),
                child: Icon(
                  reveal ? LucideIcons.eyeOff : LucideIcons.eye,
                  size: 14,
                  color: kb.fgMuted,
                ),
              ),
            ),
          ),
          if (data['credentialConfigured'] == true) ...<Widget>[
            const SizedBox(height: 10),
            ShadCheckbox(
              value: session.clearCredential,
              enabled: !disabled,
              onChanged: disabled
                  ? null
                  : (v) => change(() {
                      session.clearCredential = v;
                      if (session.clearCredential) {
                        session.enabled = false;
                        session.apiKey = '';
                        keyInput.clear();
                      }
                    }),
              label: Text(
                '清除已保存密钥',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
              ),
            ),
          ],
          if (widget.provider == 'e2b') ...<Widget>[
            const SizedBox(height: 12),
            const SettingsFieldLabel('E2B 模板 ID'),
            ShadInput(
              controller: template,
              enabled: !disabled,
              placeholder: const Text('例如 base'),
              onChanged: (v) => change(() => session.templateId = v),
            ),
            const SizedBox(height: 12),
            Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        '允许沙箱访问公网',
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '关闭时沙箱不能主动出网。',
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                ShadSwitch(
                  value: session.allowInternet,
                  enabled: !disabled,
                  onChanged: disabled
                      ? null
                      : (v) => change(() => session.allowInternet = v),
                ),
              ],
            ),
          ],
          if (widget.provider == 'outbound_proxy') ...<Widget>[
            const SizedBox(height: 12),
            const SettingsFieldLabel('HTTPS 代理地址'),
            ShadInput(
              controller: endpoint,
              enabled: !disabled,
              placeholder: const Text('https://proxy.example.com'),
              onChanged: (v) => change(() => session.endpointUrl = v),
            ),
          ],
          if (data['credentialStorageReady'] != true) ...<Widget>[
            const SizedBox(height: 12),
            const SettingsNoticeBanner(
              message: '服务器凭据存储不可用，当前无法保存。',
              tone: KbStatusTone.warning,
              margin: EdgeInsets.zero,
            ),
          ],
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: <Widget>[
              if (session.conflict) ...<Widget>[
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  enabled: !disabled,
                  onPressed: disabled ? null : () => read(preserve: true),
                  child: const Text('读取最新版本'),
                ),
                const SizedBox(width: 8),
              ],
              ShadButton(
                size: ShadButtonSize.sm,
                enabled: !disabled && !session.conflict,
                onPressed: disabled || session.conflict ? null : save,
                child: Text(saving ? '保存中…' : '保存'),
              ),
            ],
          ),
        ],
        if (message != null)
          SettingsNoticeBanner(
            message: message!,
            tone: messageIsSuccess
                ? KbStatusTone.success
                : session.conflict
                ? KbStatusTone.warning
                : KbStatusTone.danger,
            margin: const EdgeInsets.only(top: 10),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final data = session.data;
    final (statusLabel, statusTone) = _statusBadge(data);

    return SettingsRow(
      leading: Icon(widget.icon, size: 16, color: kb.fgMuted),
      title: widget.title,
      description: statusLabel,
      onTap: () => setState(() => expanded = !expanded),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          KbStatusPill(label: statusLabel, tone: statusTone),
          const SizedBox(width: 8),
          Icon(
            expanded ? LucideIcons.chevronDown : LucideIcons.chevronRight,
            size: 15,
            color: kb.fgFaint,
          ),
        ],
      ),
      expandedChild: expanded ? _buildExpandedForm(context, data) : null,
    );
  }
}
