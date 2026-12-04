// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_policy.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

class CaptureGrantSettings extends StatefulWidget {
  const CaptureGrantSettings({
    super.key,
    required this.api,
    this.initialConversationId,
    this.chooseConversation = true,
    this.onOpenAgent,
  });

  final ApiClient api;
  final String? initialConversationId;
  final bool chooseConversation;
  final VoidCallback? onOpenAgent;

  @override
  State<CaptureGrantSettings> createState() => _CaptureGrantSettingsState();
}

class _CaptureGrantSettingsState extends State<CaptureGrantSettings> {
  final _policies = <String, AgentPolicyController>{};
  final _loadingGrants = <String>{};
  final _grantErrors = <String>{};
  List<Map<String, dynamic>> _conversations = [];
  String? _selected;
  bool _loadingConversations = false, _conversationError = false;

  @override
  void initState() {
    super.initState();
    if (widget.chooseConversation) {
      _loadConversations();
    } else if (widget.initialConversationId case final id?) {
      _select(id);
    }
  }

  @override
  void didUpdateWidget(CaptureGrantSettings oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialConversationId != widget.initialConversationId) {
      final id = widget.initialConversationId;
      _select(
        !widget.chooseConversation ||
                _conversations.any((row) => row['id'] == id)
            ? id
            : null,
      );
    }
  }

  @override
  void dispose() {
    for (final policy in _policies.values) {
      policy.dispose();
    }
    super.dispose();
  }

  Future<void> _loadConversations() async {
    if (_loadingConversations) return;
    setState(() {
      _loadingConversations = true;
      _conversationError = false;
    });
    try {
      final rows = agentList(
        await widget.api.get('/api/v1/agent/conversations'),
      );
      if (!mounted) return;
      _conversations = rows.where((item) => item['id'] is String).toList();
      final wanted = _selected ?? widget.initialConversationId;
      final exists = _conversations.any((item) => item['id'] == wanted);
      _select(exists ? wanted : null);
    } on Exception {
      if (mounted) setState(() => _conversationError = true);
    } finally {
      if (mounted) setState(() => _loadingConversations = false);
    }
  }

  void _select(String? id) {
    setState(() => _selected = id);
    if (id == null) return;
    final policy = _policies.putIfAbsent(
      id,
      () => AgentPolicyController(widget.api, conversationId: id),
    );
    if (!policy.busy) _loadGrants(id, policy);
  }

  Future<void> _loadGrants(String id, AgentPolicyController policy) async {
    if (!_loadingGrants.add(id)) return;
    setState(() => _grantErrors.remove(id));
    try {
      await policy.loadGrants();
    } on Exception {
      if (mounted) setState(() => _grantErrors.add(id));
    } finally {
      if (mounted) setState(() => _loadingGrants.remove(id));
    }
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final id = _selected;
    final policy = _policies[id];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          '收集授权',
          style: kb.uiTextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w600,
            color: kb.fg,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          '授权此设备和所选会话在一小时内受理的新任务创建未发布的纯文字收集。',
          style: kb.uiTextStyle(fontSize: 12.5, height: 1.5, color: kb.fgMuted),
        ),
        const SizedBox(height: 14),
        if (widget.chooseConversation) ...<Widget>[
          SettingsGroup(
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    DropdownButtonFormField<String>(
                      key: const ValueKey('capture-conversation-selector'),
                      initialValue: id,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: '授权会话'),
                      hint: Text(_loadingConversations ? '正在读取会话…' : '选择会话'),
                      items: <DropdownMenuItem<String>>[
                        for (final item in _conversations)
                          DropdownMenuItem<String>(
                            value: item['id'] as String,
                            child: Text(
                              '${item['title']}',
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                      onChanged:
                          _loadingConversations ||
                              _conversationError ||
                              _conversations.isEmpty
                          ? null
                          : _select,
                    ),
                    if (_conversationError) ...<Widget>[
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          Text(
                            '会话暂时无法读取。',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.danger,
                            ),
                          ),
                          ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: _loadConversations,
                            child: const Text('重试'),
                          ),
                        ],
                      ),
                    ] else if (!_loadingConversations &&
                        _conversations.isEmpty) ...<Widget>[
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          Text(
                            '还没有会话。',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.fgMuted,
                            ),
                          ),
                          if (widget.onOpenAgent != null)
                            ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: widget.onOpenAgent,
                              child: const Text('前往 Agent 新建会话'),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ],
        if (id == null || policy == null)
          const KbEmptyState(icon: LucideIcons.inbox, title: '选择会话后管理收集授权。')
        else
          ListenableBuilder(
            listenable: policy,
            builder: (context, _) {
              final reading = _loadingGrants.contains(id);
              final failed = _grantErrors.contains(id);
              final now = DateTime.now();
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (reading) const AgentLoadingPlaceholder(lines: 2),
                  if (failed)
                    const KbBanner(
                      message: '授权未能读取，请重试。',
                      tone: KbStatusTone.danger,
                      margin: EdgeInsets.only(bottom: 10),
                      rounded: true,
                      padding: EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 9,
                      ),
                    ),
                  if (policy.error case final error?)
                    KbBanner(
                      message: error,
                      tone: KbStatusTone.danger,
                      margin: const EdgeInsets.only(bottom: 10),
                      rounded: true,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 9,
                      ),
                    ),
                  if (!reading && !failed && policy.grants.isEmpty)
                    const SettingsGroup(
                      children: <Widget>[
                        SettingsRow(
                          title: '当前没有收集授权。',
                          description: '点击下方按钮可为当前设备授予一小时创建权限。',
                        ),
                      ],
                    )
                  else if (policy.grants.isNotEmpty)
                    SettingsGroup(
                      title: '授权记录',
                      children: <Widget>[
                        for (final grant in policy.grants)
                          _grantRow(grant, now, policy, reading),
                      ],
                    ),
                  Wrap(
                    spacing: 8,
                    children: <Widget>[
                      ShadButton(
                        size: ShadButtonSize.sm,
                        onPressed: reading || failed || policy.busy
                            ? null
                            : policy.grant,
                        child: Text(policy.grantPending ? '重试原授权' : '授权此设备一小时'),
                      ),
                      ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: reading || policy.busy
                            ? null
                            : () => _loadGrants(id, policy),
                        child: const Text('重新读取'),
                      ),
                    ],
                  ),
                ],
              );
            },
          ),
      ],
    );
  }

  Widget _grantRow(
    Map<String, dynamic> grant,
    DateTime now,
    AgentPolicyController policy,
    bool reading,
  ) {
    final expires = DateTime.tryParse('${grant['expiresAt']}');
    final revoked = grant['revokedAt'] != null;
    final active = !revoked && (expires?.isAfter(now) ?? false);
    final status = revoked
        ? '已撤销'
        : active
        ? '已授权新建文字条目'
        : '已过期';
    final device = grant['currentDevice'] == true ? '此设备' : '其他设备';
    final local = expires?.toLocal();
    final formats = MaterialLocalizations.of(context);
    final deadline = local == null
        ? ''
        : ' · 到期 ${formats.formatShortDate(local)} ${formats.formatTimeOfDay(TimeOfDay.fromDateTime(local), alwaysUse24HourFormat: true)}';
    return SettingsRow(
      leading: Icon(
        active ? LucideIcons.shieldCheck : LucideIcons.shieldOff,
        size: 15,
        color: active ? context.kb.success : context.kb.fgFaint,
      ),
      title: device,
      description: '$status$deadline',
      trailing: active
          ? ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: reading || policy.busy
                  ? null
                  : () => policy.revoke(grant['id'] as String),
              child: const Text('撤销授权'),
            )
          : KbStatusPill(
              label: revoked ? '已撤销' : '已过期',
              tone: KbStatusTone.neutral,
            ),
    );
  }
}
