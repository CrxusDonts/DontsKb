// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_context_meter_metrics.dart';
import 'agent_protocol.dart';

class AgentPromptCacheSection extends StatelessWidget {
  const AgentPromptCacheSection({super.key, required this.cache});

  final AgentPromptCacheUsage cache;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasHits = cache.cachedTokens > 0;
    final hitRate = cache.hitRatePercent;
    final highHit = hitRate >= 50;
    final rateColor = !hasHits
        ? kb.ink2
        : highHit
        ? kb.success
        : kb.ink;
    final latestRate = cache.latestHitRatePercent;
    final subtitle = hasHits
        ? '本会话已命中 ${formatAgentTokens(cache.cachedTokens)} / ${formatAgentTokens(cache.inputTokens)} 输入${latestRate != null ? '（最近 $latestRate%）' : ''}'
        : '本会话已统计 ${formatAgentTokens(cache.inputTokens)} 输入 · 尚无缓存命中';

    return Column(
      key: const ValueKey('agent-prompt-cache-section'),
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            if (hasHits) ...<Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: highHit ? kb.success : kb.ink2,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
            ],
            Expanded(
              child: Text(
                '缓存命中率',
                textAlign: TextAlign.start,
                style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
              ),
            ),
            Text(
              hasHits ? '$hitRate%' : '0% · 未命中',
              key: const ValueKey('agent-prompt-cache-rate'),
              textAlign: TextAlign.end,
              style: kb
                  .monoTextStyle(
                    fontSize: 12,
                    fontWeight: hasHits ? FontWeight.w600 : FontWeight.w500,
                    color: rateColor,
                  )
                  .copyWith(
                    fontFeatures: const <FontFeature>[
                      FontFeature.tabularFigures(),
                    ],
                  ),
            ),
          ],
        ),
        if (hasHits) ...<Widget>[
          const SizedBox(height: 6),
          ClipRRect(
            key: const ValueKey('agent-prompt-cache-bar'),
            borderRadius: BorderRadius.circular(999),
            child: SizedBox(
              height: 3,
              child: Stack(
                fit: StackFit.expand,
                children: <Widget>[
                  ColoredBox(color: kb.well),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: FractionallySizedBox(
                      widthFactor: (cache.cachedTokens / cache.inputTokens)
                          .clamp(0.0, 1.0),
                      child: ColoredBox(color: highHit ? kb.success : kb.ink2),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 5),
        Tooltip(
          message: subtitle,
          child: Text(
            subtitle,
            key: const ValueKey('agent-prompt-cache-subtitle'),
            textAlign: TextAlign.start,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.tabularTextStyle(
              fontSize: 11,
              height: 1.4,
              color: kb.ink2,
            ),
          ),
        ),
      ],
    );
  }
}

class AgentContextBreakdownRow extends StatelessWidget {
  const AgentContextBreakdownRow({
    super.key,
    required this.label,
    required this.value,
  });

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2.5),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              label,
              textAlign: TextAlign.start,
              style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
            ),
          ),
          const SizedBox(width: 8),
          Text(
            value,
            textAlign: TextAlign.end,
            style: kb
                .monoTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: kb.ink,
                )
                .copyWith(
                  fontFeatures: const <FontFeature>[
                    FontFeature.tabularFigures(),
                  ],
                ),
          ),
        ],
      ),
    );
  }
}

class AgentGhostCompactShortcutRow extends StatefulWidget {
  const AgentGhostCompactShortcutRow({super.key, required this.onTap});

  final VoidCallback onTap;

  @override
  State<AgentGhostCompactShortcutRow> createState() =>
      _AgentGhostCompactShortcutRowState();
}

class _AgentGhostCompactShortcutRowState
    extends State<AgentGhostCompactShortcutRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        key: const ValueKey('agent-context-meter-compact-shortcut'),
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
          decoration: BoxDecoration(
            color: _hovered ? kb.well : Colors.transparent,
            borderRadius: kb.borderRadiusRibbon,
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  '输入 /compact 压缩较早上下文',
                  textAlign: TextAlign.start,
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.ink2),
                ),
              ),
              const SizedBox(width: 4),
              Icon(LucideIcons.chevronRight, size: 13.5, color: kb.ink3),
            ],
          ),
        ),
      ),
    );
  }
}
