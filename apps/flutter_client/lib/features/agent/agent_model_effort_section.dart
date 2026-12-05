import 'package:flutter/foundation.dart' show listEquals;
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'agent_effort_options.dart';

const agentModelEffortAutoSentinel = '__auto__';

class AgentModelThinkingConfigSection extends StatelessWidget {
  const AgentModelThinkingConfigSection({
    super.key,
    required this.isGemini,
    required this.geminiExplicitlyUnsupported,
    required this.modelName,
    required this.allowedEfforts,
    required this.autoPreview,
    required this.sanitizedCustomEfforts,
    required this.resolvedEfforts,
    required this.thinkingSupported,
    required this.defaultEffort,
    required this.locked,
    required this.onApplyPreset,
    required this.onToggleEffort,
    required this.onDefaultEffortChanged,
  });

  final bool isGemini;
  final bool geminiExplicitlyUnsupported;
  final String modelName;
  final List<String> allowedEfforts;
  final AgentResolvedEfforts autoPreview;
  final List<String> sanitizedCustomEfforts;
  final AgentResolvedEfforts resolvedEfforts;
  final bool thinkingSupported;
  final String? defaultEffort;
  final bool locked;
  final ValueChanged<AgentEffortPreset> onApplyPreset;
  final ValueChanged<String> onToggleEffort;
  final ValueChanged<String?> onDefaultEffortChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isCustom = sanitizedCustomEfforts.isNotEmpty;

    final String statusText;
    if (geminiExplicitlyUnsupported) {
      statusText = '当前模型不支持思考强度配置';
    } else if (isGemini && modelName.isEmpty) {
      statusText = '填写 Gemini 2.5 / 3 / 4 模型标识后自动识别思考强度';
    } else if (isCustom) {
      statusText =
          '已自定义：${sanitizedCustomEfforts.map(agentEffortShortLabel).join(' / ')}';
    } else if (autoPreview.efforts.isNotEmpty) {
      statusText =
          '自动识别：${autoPreview.efforts.map(agentEffortShortLabel).join(' / ')}';
    } else {
      statusText = '未自动识别（未知模型），可一键启用预设';
    }

    final availablePresets = <AgentEffortPreset>[
      for (final preset in agentEffortPresets)
        if (preset.isAuto || preset.efforts.every(allowedEfforts.contains))
          preset,
    ];

    final effectiveDefaultValue =
        defaultEffort != null && resolvedEfforts.efforts.contains(defaultEffort)
        ? defaultEffort!
        : agentModelEffortAutoSentinel;

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            '支持的思考强度',
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: kb.ink,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            statusText,
            key: const ValueKey('agent-model-effort-preview'),
            style: kb.uiTextStyle(
              fontSize: 12,
              height: 1.4,
              color: geminiExplicitlyUnsupported ? kb.ink3 : kb.ink2,
            ),
          ),
          if (thinkingSupported && allowedEfforts.isNotEmpty) ...<Widget>[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: <Widget>[
                for (final preset in availablePresets)
                  AgentEffortChoiceChip(
                    key: ValueKey('agent-effort-preset-${preset.id}'),
                    label: preset.label,
                    selected: preset.isAuto
                        ? !isCustom
                        : isCustom &&
                              listEquals(
                                sanitizedCustomEfforts,
                                preset.efforts,
                              ),
                    enabled: !locked,
                    emphasizeAmber: !preset.isAuto,
                    onTap: () => onApplyPreset(preset),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: <Widget>[
                for (final effort in allowedEfforts)
                  AgentEffortChoiceChip(
                    key: ValueKey('agent-effort-chip-$effort'),
                    label: agentEffortShortLabel(effort),
                    selected: resolvedEfforts.efforts.contains(effort),
                    enabled: !locked,
                    emphasizeAmber:
                        isCustom && sanitizedCustomEfforts.contains(effort),
                    onTap: () => onToggleEffort(effort),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            KbSelect<String>(
              key: const ValueKey('agent-model-default-effort'),
              label: '默认思考强度',
              value: effectiveDefaultValue,
              enabled: !locked && resolvedEfforts.efforts.isNotEmpty,
              options: <KbSelectOption<String>>[
                const KbSelectOption<String>(
                  value: agentModelEffortAutoSentinel,
                  label: '自动（由模型决定）',
                ),
                for (final effort in resolvedEfforts.efforts)
                  KbSelectOption<String>(
                    value: effort,
                    label: agentEffortShortLabel(effort),
                  ),
              ],
              onChanged: locked || resolvedEfforts.efforts.isEmpty
                  ? null
                  : (value) => onDefaultEffortChanged(
                      value == null || value == agentModelEffortAutoSentinel
                          ? null
                          : value,
                    ),
            ),
          ],
        ],
      ),
    );
  }
}

class AgentEffortChoiceChip extends StatefulWidget {
  const AgentEffortChoiceChip({
    super.key,
    required this.label,
    required this.selected,
    required this.enabled,
    required this.onTap,
    this.emphasizeAmber = false,
  });

  final String label;
  final bool selected;
  final bool enabled;
  final bool emphasizeAmber;
  final VoidCallback onTap;

  @override
  State<AgentEffortChoiceChip> createState() => _AgentEffortChoiceChipState();
}

class _AgentEffortChoiceChipState extends State<AgentEffortChoiceChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = !widget.enabled
        ? kb.well
        : widget.selected
        ? (widget.emphasizeAmber ? kb.accentSoft : kb.segmentThumb)
        : _hovered
        ? kb.hover
        : kb.well;
    final fg = !widget.enabled
        ? kb.ink3
        : widget.selected
        ? (widget.emphasizeAmber ? kb.accentFg : kb.ink)
        : kb.ink2;
    final shadows = widget.selected && !widget.emphasizeAmber && widget.enabled
        ? kb.shadowSegment
        : const <BoxShadow>[];

    return Semantics(
      button: true,
      selected: widget.selected,
      enabled: widget.enabled,
      child: MouseRegion(
        cursor: widget.enabled
            ? SystemMouseCursors.click
            : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.enabled ? widget.onTap : null,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            height: 28,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusFull,
              boxShadow: shadows,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  widget.label,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w500,
                    color: fg,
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
