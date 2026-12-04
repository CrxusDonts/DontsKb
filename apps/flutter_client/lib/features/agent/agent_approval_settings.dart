// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_settings_section.dart';

/// Account-level default approval strategy settings replicating Cuelark's
/// segmented toggle control.
class AgentApprovalSettings extends AgentSettingsSection {
  AgentApprovalSettings(super.api);

  final _uuid = const Uuid();
  Map<String, dynamic>? _settings;
  bool _saving = false;
  String? _statusMessage;
  bool _statusIsError = false;
  String? _pendingMode;
  String? _pendingOperationId;

  @override
  Future<void> read() async {
    final loaded = agentMap(await api.get('/api/v1/agent/approval-settings'));
    if (!active) return;
    _settings = loaded;
  }

  String get _currentMode =>
      _settings?['defaultMode'] == 'bypass' ? 'bypass' : 'default';

  Future<void> _selectMode(String nextMode) async {
    final settings = _settings;
    if (!active ||
        loading ||
        _saving ||
        settings == null ||
        nextMode == _currentMode) {
      return;
    }
    final operationId = _pendingMode == nextMode && _pendingOperationId != null
        ? _pendingOperationId!
        : _uuid.v4();
    _pendingMode = nextMode;
    _pendingOperationId = operationId;
    final baseRevision = settings['revision'] is int
        ? settings['revision'] as int
        : 0;
    update(() {
      _saving = true;
      _statusMessage = null;
      _statusIsError = false;
    });
    try {
      final saved = agentMap(
        await api.put(
          '/api/v1/agent/approval-settings',
          data: {
            'operationId': operationId,
            'baseRevision': baseRevision,
            'defaultMode': nextMode,
          },
        ),
      );
      if (!active) return;
      _settings = saved;
      _pendingMode = null;
      _pendingOperationId = null;
      _statusIsError = false;
      _statusMessage = saved['defaultMode'] == 'bypass'
          ? '已保存：新对话将默认使用「Bypass 免审批」。'
          : '已保存：新对话将默认使用「默认审批」。';
    } catch (failure) {
      if (!active) return;
      _pendingMode = null;
      _pendingOperationId = null;
      if (failure is ApiException && failure.statusCode == 409) {
        try {
          await read();
        } catch (_) {
          // Keep current state if refresh fails.
        }
        if (!active) return;
        _statusIsError = true;
        _statusMessage = '审批设置已被其他终端更新，已刷新最新配置，请重新选择。';
      } else {
        _statusIsError = true;
        _statusMessage = '保存默认审批设置失败：$failure';
      }
    } finally {
      update(() => _saving = false);
    }
  }

  @override
  List<Widget> content(BuildContext context, AgentSettingsLayout layout) {
    final kb = context.kb;
    final settings = _settings;
    final currentMode = _currentMode;

    return <Widget>[
      agentSettingsHeading(
        context,
        layout,
        '默认审批策略',
        '仅影响之后新建的对话。已有对话与分支各自保留当前模式，可在输入框左下角随时切换。',
      ),
      if (settings == null)
        const KbEmptyState(icon: LucideIcons.shieldCheck, title: '尚未读取审批设置。')
      else
        SettingsGroup(
          children: <Widget>[
            SettingsRow(
              title: '新对话默认模式',
              descriptionMaxLines: 4,
              description: currentMode == 'bypass'
                  ? '新对话中的新建文章、编辑文章、收集条目与已授权外部服务操作会自动执行；向用户提问澄清与申请未授权外部连接仍会暂停确认。'
                  : '默认审批模式下，涉及知识库文章修改、收集与外部服务调用的操作都会先生成预览并暂停等待你批准。',
              expandedChild: Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: _SegmentedApprovalToggle(
                    mode: currentMode,
                    disabled: _saving || loading,
                    onChanged: _selectMode,
                  ),
                ),
              ),
            ),
          ],
        ),
      if (_statusMessage case final message?)
        KbBanner(
          message: message,
          tone: _statusIsError ? KbStatusTone.danger : KbStatusTone.neutral,
          margin: const EdgeInsets.only(bottom: 10),
          rounded: true,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        ),
      if (_saving)
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Row(
            children: <Widget>[
              KbSpinner(color: kb.primary, label: '正在保存审批策略'),
              const SizedBox(width: 8),
              Text(
                '正在保存设置…',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ],
          ),
        ),
    ];
  }
}

class _SegmentedApprovalToggle extends StatelessWidget {
  const _SegmentedApprovalToggle({
    required this.mode,
    required this.disabled,
    required this.onChanged,
  });

  final String mode;
  final bool disabled;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isBypass = mode == 'bypass';
    return Container(
      height: 34,
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: kb.subtle,
        borderRadius: kb.borderRadiusControl,
        border: Border.all(color: kb.line),
      ),
      child: IntrinsicWidth(
        child: Stack(
          children: <Widget>[
            Positioned.fill(
              child: AnimatedAlign(
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                alignment: isBypass
                    ? Alignment.centerRight
                    : Alignment.centerLeft,
                child: FractionallySizedBox(
                  widthFactor: 0.5,
                  heightFactor: 1,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: kb.surface,
                      borderRadius: BorderRadius.circular(6),
                      boxShadow: kb.shadowCard,
                    ),
                  ),
                ),
              ),
            ),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Expanded(
                  child: _SegmentButton(
                    key: const ValueKey('approval-settings-default'),
                    icon: LucideIcons.shieldCheck,
                    iconColor: !isBypass ? kb.fg : kb.fgMuted,
                    label: '默认审批',
                    selected: !isBypass,
                    disabled: disabled,
                    onTap: () => onChanged('default'),
                  ),
                ),
                Expanded(
                  child: _SegmentButton(
                    key: const ValueKey('approval-settings-bypass'),
                    icon: LucideIcons.zap,
                    iconColor: kb.warning,
                    label: 'Bypass 免审批',
                    selected: isBypass,
                    disabled: disabled,
                    onTap: () => onChanged('bypass'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _SegmentButton extends StatelessWidget {
  const _SegmentButton({
    super.key,
    required this.icon,
    required this.iconColor,
    required this.label,
    required this.selected,
    required this.disabled,
    required this.onTap,
  });

  final IconData icon;
  final Color iconColor;
  final String label;
  final bool selected;
  final bool disabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: disabled ? SystemMouseCursors.basic : SystemMouseCursors.click,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: disabled ? null : onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Center(
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(icon, size: 13.5, color: iconColor),
                const SizedBox(width: 6),
                Text(
                  label,
                  maxLines: 1,
                  softWrap: false,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                    color: selected ? kb.fg : kb.fgMuted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
