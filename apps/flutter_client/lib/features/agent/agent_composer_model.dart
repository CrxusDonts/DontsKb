import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_effort_options.dart';
import 'agent_model_profiles.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// Publishes the enclosing composer width & squeeze state so [AgentModelPicker]
/// can apply consistent `< 380px` / `< 320px` suffix degradation across wide,
/// companion (`340px`), and mobile (`393px`) layouts without overflowing.
class AgentComposerLayoutScope extends InheritedWidget {
  const AgentComposerLayoutScope({
    super.key,
    required this.composerWidth,
    required this.hasSupplementButton,
    required super.child,
  });

  final double composerWidth;
  final bool hasSupplementButton;

  static AgentComposerLayoutScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AgentComposerLayoutScope>();

  @override
  bool updateShouldNotify(AgentComposerLayoutScope oldWidget) =>
      composerWidth != oldWidget.composerWidth ||
      hasSupplementButton != oldWidget.hasSupplementButton;
}

/// The catalog and tentative selection used before the first message creates a conversation.
class AgentComposerModel extends ChangeNotifier {
  AgentComposerModel(this.controller);

  final AgentController controller;
  Map<String, dynamic>? _heroCatalog;
  String? _heroProfileId;
  String? _heroReasoningEffort;
  bool _loading = false;
  bool _disposed = false;

  String? get heroReasoningEffort => _heroReasoningEffort;

  Future<void> loadHeroCatalog() async {
    if (_loading || _heroCatalog != null) return;
    _loading = true;
    try {
      final models = await readAgentModelCatalog(controller.api);
      if (_disposed || models.items.isEmpty) return;
      _heroCatalog = models.forPicker();
      _heroProfileId ??= models.defaultProfileId;
      _reconcileHeroEffort();
      notifyListeners();
    } catch (_) {
      // The model menu can fall back to the server's default.
    } finally {
      _loading = false;
    }
  }

  void rememberCatalog() {
    if (controller.catalog case final catalog?) {
      _heroCatalog = catalog;
      _reconcileHeroEffort();
    }
  }

  Map<String, dynamic>? _activeHeroProfile() {
    final targetId = _heroProfileId ?? _heroCatalog?['defaultProfileId'];
    if (targetId == null) return null;
    return agentList(_heroCatalog?['items'])
        .where(
          (p) =>
              p['id'] == targetId &&
              p['enabled'] == true &&
              p['archived'] != true,
        )
        .firstOrNull;
  }

  void _reconcileHeroEffort() {
    final current = _heroReasoningEffort;
    if (current == null) return;
    final profile = _activeHeroProfile();
    if (profile == null) return;
    final supported = resolveProfileEffectiveEfforts(profile).efforts;
    if (!supported.contains(current)) {
      _heroReasoningEffort = null;
    }
  }

  void selectHeroProfile(String profileId) {
    _heroProfileId = profileId;
    _reconcileHeroEffort();
    notifyListeners();
  }

  void selectHeroReasoningEffort(String? effort) {
    final normalized = normalizeAgentEffort(effort);
    if (normalized != null && !isCanonicalAgentEffort(normalized)) return;
    if (normalized != null) {
      final profile = _activeHeroProfile();
      if (profile != null) {
        final supported = resolveProfileEffectiveEfforts(profile).efforts;
        if (!supported.contains(normalized)) return;
      }
    }
    if (_heroReasoningEffort == normalized) return;
    _heroReasoningEffort = normalized;
    notifyListeners();
  }

  void clearHeroReasoningEffort() {
    if (_heroReasoningEffort == null) return;
    _heroReasoningEffort = null;
    notifyListeners();
  }

  Map<String, Object?>? Function()? get initialSelection =>
      _heroProfileId?.isNotEmpty == true ? _selectionForNewConversation : null;

  String? Function()? get initialReasoningEffort =>
      _heroReasoningEffort != null ? _reasoningEffortForNewConversation : null;

  String? _reasoningEffortForNewConversation() {
    _reconcileHeroEffort();
    return _heroReasoningEffort;
  }

  Map<String, Object?>? _selectionForNewConversation() {
    final profile = agentList(_heroCatalog?['items'])
        .where(
          (p) =>
              p['id'] == _heroProfileId &&
              p['enabled'] == true &&
              p['archived'] != true,
        )
        .firstOrNull;
    final revision = _heroCatalog?['revision'];
    if (profile == null || revision == null) return null;
    return {
      'source': 'personal',
      'profileId': profile['id'],
      'expectedModelVersion': profile['configurationVersionId'],
      'expectedRevision': profile['revision'],
      'catalogRevision': revision,
    };
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

class AgentModelPicker extends StatefulWidget {
  const AgentModelPicker({super.key, required this.model});

  final AgentComposerModel model;

  @override
  State<AgentModelPicker> createState() => _AgentModelPickerState();
}

class _AgentModelPickerState extends State<AgentModelPicker> {
  final _modelPopover = ShadPopoverController();
  bool _hovered = false;

  @override
  void dispose() {
    _modelPopover.dispose();
    super.dispose();
  }

  ({
    bool isPreConversation,
    List<Map<String, dynamic>> choices,
    List<List<Map<String, dynamic>>> orderedGroups,
    Object? selectedId,
    Map<String, dynamic>? currentChoice,
    List<String> supportedEfforts,
    ({
      String? effectiveEffort,
      String? sessionEffort,
      String? modelDefaultEffort,
      bool isSessionOverride,
    })
    effortState,
  })
  _resolvePickerState() {
    final model = widget.model;
    final vm = model.controller;
    final isPreConversation = vm.id == null;
    final catalog = isPreConversation ? model._heroCatalog : vm.catalog;
    final choices = agentList(catalog?['items'])
        .where((p) => p['enabled'] == true && p['archived'] != true)
        .toList();
    final groups = <Object?, List<Map<String, dynamic>>>{};
    for (final choice in choices) {
      groups.putIfAbsent(choice['providerId'], () => []).add(choice);
    }
    for (final group in groups.values) {
      group.sort((a, b) {
        final name = '${a['name'] ?? ''}'.compareTo('${b['name'] ?? ''}');
        if (name != 0) return name;
        final modelName = '${a['modelName'] ?? ''}'.compareTo(
          '${b['modelName'] ?? ''}',
        );
        return modelName != 0
            ? modelName
            : '${a['id'] ?? ''}'.compareTo('${b['id'] ?? ''}');
      });
    }
    final orderedGroups = groups.values.toList()
      ..sort((a, b) {
        final name = '${a.first['providerName'] ?? ''}'.compareTo(
          '${b.first['providerName'] ?? ''}',
        );
        if (name != 0) return name;
        final endpoint = '${a.first['providerBaseUrl'] ?? ''}'.compareTo(
          '${b.first['providerBaseUrl'] ?? ''}',
        );
        return endpoint != 0
            ? endpoint
            : '${a.first['providerId'] ?? ''}'.compareTo(
                '${b.first['providerId'] ?? ''}',
              );
      });

    final rawConversationId = agentMap(
      vm.conversationModel?['selection'],
    )['profileId'];
    final selectedId = isPreConversation
        ? (model._heroProfileId ?? catalog?['defaultProfileId'])
        : (rawConversationId is String && rawConversationId.isNotEmpty
              ? rawConversationId
              : catalog?['defaultProfileId']);
    final currentChoice = choices
        .where((p) => p['id'] == selectedId)
        .firstOrNull;
    final supportedEfforts = resolveProfileEffectiveEfforts(currentChoice)
        .efforts;
    final modelDefaultEffort = normalizeAgentEffort(
      agentMap(currentChoice?['options'])['reasoningEffort'] as String?,
    );
    final sessionEffort = isPreConversation
        ? model.heroReasoningEffort
        : vm.reasoningEffort;
    final effortState = resolveEffectiveReasoningEffort(
      supportedEfforts: supportedEfforts,
      sessionEffort: sessionEffort,
      modelDefaultEffort: modelDefaultEffort,
    );
    return (
      isPreConversation: isPreConversation,
      choices: choices,
      orderedGroups: orderedGroups,
      selectedId: selectedId,
      currentChoice: currentChoice,
      supportedEfforts: supportedEfforts,
      effortState: effortState,
    );
  }

  String _shortId(
    Map<String, dynamic> profile,
    Iterable<Map<String, dynamic>> matches,
  ) {
    final id = '${profile['id']}';
    var length = id.length < 6 ? id.length : 6;
    while (length < id.length &&
        matches.any(
          (other) =>
              other['id'] != profile['id'] &&
              '${other['id']}'.startsWith(id.substring(0, length)),
        )) {
      length++;
    }
    return id.substring(0, length);
  }

  String _groupLabel(
    List<Map<String, dynamic>> group,
    List<List<Map<String, dynamic>>> orderedGroups,
  ) {
    final name = (group.first['providerName'] as String?) ?? '未知服务商';
    final repeated =
        orderedGroups
            .where(
              (other) =>
                  other.first['providerName'] == group.first['providerName'],
            )
            .length >
        1;
    final endpoint = group.first['providerBaseUrl'];
    return repeated && endpoint is String && endpoint.isNotEmpty
        ? '$name · $endpoint'
        : name;
  }

  String _optionLabel(
    Map<String, dynamic> profile,
    List<Map<String, dynamic>> group,
  ) {
    final name = '${profile['name'] ?? ''}';
    final sameName = group.where((other) => other['name'] == profile['name']);
    if (sameName.length == 1) return name;
    final modelId = profile['modelName'];
    if (modelId is! String || modelId.isEmpty) {
      return '$name · ${profile['id']}';
    }
    final sameModel = sameName.where((other) => other['modelName'] == modelId);
    return sameModel.length == 1
        ? '$name · $modelId'
        : '$name · $modelId · ${_shortId(profile, sameModel)}';
  }

  Widget _buildUnifiedPanel(BuildContext context, {required bool isSheet}) {
    final kb = context.kb;
    final model = widget.model;
    final vm = model.controller;
    final state = _resolvePickerState();
    final hasReasoningFooter = state.supportedEfforts.length >= 2;
    final switchingModel = !state.isPreConversation && vm.modelBusy;
    final switchingEffort = !state.isPreConversation && vm.reasoningEffortBusy;
    final effortBusy = switchingModel || switchingEffort;

    final modelList = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final group in state.orderedGroups) ...<Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
            child: Text(
              _groupLabel(group, state.orderedGroups),
              textAlign: TextAlign.start,
              style: kb.uiTextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: kb.fgMuted,
              ),
            ),
          ),
          for (final p in group)
            AgentMenuOption(
              label: _optionLabel(p, group),
              selected: p['id'] == state.selectedId,
              onTap: switchingModel
                  ? () {}
                  : () {
                      final value = p['id'] as String;
                      if (state.isPreConversation) {
                        model.selectHeroProfile(value);
                      } else {
                        vm.chooseModel(value);
                      }
                    },
            ),
        ],
      ],
    );

    final List<KbSegmentedOption<String?>> segmentOptions =
        <KbSegmentedOption<String?>>[
          const KbSegmentedOption<String?>(
            key: ValueKey('agent-effort-option-auto'),
            value: null,
            label: agentEffortAutoLabel,
          ),
          for (final effort in state.supportedEfforts)
            KbSegmentedOption<String?>(
              key: ValueKey('agent-effort-option-$effort'),
              value: effort,
              label: agentEffortShortLabel(effort),
            ),
        ];

    final needsHorizontalScroll = segmentOptions.length > 6;
    final segmentedControl = KbSegmentedControl<String?>(
      key: const ValueKey('agent-effort-segmented'),
      value: state.effortState.sessionEffort,
      compact: true,
      expand: !needsHorizontalScroll,
      enabled: !effortBusy,
      semanticLabel: '思考强度',
      itemPadding: EdgeInsets.symmetric(
        horizontal: segmentOptions.length >= 5 ? 4 : 8,
        vertical: 4,
      ),
      fontSize: 12,
      options: segmentOptions,
      onChanged: effortBusy
          ? null
          : (nextEffort) {
              if (state.isPreConversation) {
                model.selectHeroReasoningEffort(nextEffort);
              } else {
                vm.setReasoningEffort(nextEffort);
              }
            },
    );

    final footer = hasReasoningFooter
        ? Container(
            key: const ValueKey('agent-effort-footer'),
            padding: EdgeInsets.fromLTRB(
              isSheet ? 16 : 10,
              10,
              isSheet ? 16 : 10,
              isSheet ? 12 : 10,
            ),
            decoration: BoxDecoration(
              border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Text(
                      '思考强度',
                      textAlign: TextAlign.start,
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w500,
                        color: kb.ink2,
                      ),
                    ),
                    if (switchingEffort) ...<Widget>[
                      const SizedBox(width: 6),
                      KbSpinner(color: kb.amber, label: '正在切换思考强度'),
                    ],
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        agentEffortMeaning(
                          state.effortState.sessionEffort,
                          modelDefaultEffort:
                              state.effortState.modelDefaultEffort,
                        ),
                        key: const ValueKey('agent-effort-meaning'),
                        textAlign: TextAlign.end,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 11, color: kb.ink2),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (needsHorizontalScroll)
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: segmentedControl,
                  )
                else
                  segmentedControl,
                if (!state.isPreConversation)
                  if (vm.reasoningEffortError case final err?) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      err,
                      key: const ValueKey('agent-effort-error'),
                      textAlign: TextAlign.start,
                      style: kb.uiTextStyle(
                        fontSize: 11,
                        height: 1.35,
                        color: kb.danger,
                      ),
                    ),
                  ],
              ],
            ),
          )
        : null;

    return DefaultTextStyle.merge(
      textAlign: TextAlign.start,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Flexible(
            fit: FlexFit.loose,
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                isSheet ? 12 : 6,
                isSheet ? 6 : 4,
                isSheet ? 12 : 6,
                hasReasoningFooter ? 8 : (isSheet ? 12 : 6),
              ),
              child: modelList,
            ),
          ),
          ?footer,
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final vm = model.controller;

    return ListenableBuilder(
      listenable: Listenable.merge(<Listenable>[model, vm]),
      builder: (context, _) {
        final kb = context.kb;
        final state = _resolvePickerState();

        if (!state.isPreConversation && !vm.modelLoaded) {
          return ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: vm.loadModels,
            child: Text(
              '加载模型',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          );
        }

        final label = state.currentChoice != null
            ? '${state.currentChoice!['name']}'
            : (state.choices.isEmpty ? '默认模型' : '选择模型');
        final disabled =
            !state.isPreConversation &&
            (vm.modelBusy ||
                vm.hasPendingModel ||
                vm.busy ||
                vm.hasUnresolvedSubmission);
        final canOpenMenu = !disabled && state.choices.isNotEmpty;
        final compact = isCompactViewport(context);
        final hasReasoningEfforts = state.supportedEfforts.length >= 2;
        final effectiveEffort = state.effortState.effectiveEffort;
        final showEffortSuffixBase =
            hasReasoningEfforts && effectiveEffort != null;
        final shortEffort = effectiveEffort != null
            ? agentEffortShortLabel(effectiveEffort)
            : null;
        final fullSemanticLabel = hasReasoningEfforts
            ? '$label · 思考强度：${shortEffort ?? agentEffortAutoLabel}'
            : label;
        final tooltipLabel = hasReasoningEfforts
            ? '$label · 思考强度 ${shortEffort ?? agentEffortAutoLabel}'
            : '切换模型';
        final scope = AgentComposerLayoutScope.maybeOf(context);

        Widget buildTrigger() {
          return LayoutBuilder(
            builder: (context, constraints) {
              final layoutWidth =
                  scope?.composerWidth ??
                  (constraints.hasBoundedWidth
                      ? constraints.maxWidth
                      : MediaQuery.sizeOf(context).width);
              final squeezedBySupplement =
                  (scope?.hasSupplementButton ?? false) && layoutWidth < 460;
              final narrow = layoutWidth < 380;
              final hideSuffixByWidth =
                  layoutWidth < 320 ||
                  squeezedBySupplement ||
                  (constraints.hasBoundedWidth && constraints.maxWidth < 84);
              final showSuffix = showEffortSuffixBase && !hideSuffixByWidth;
              final targetCap = narrow ? 164.0 : 220.0;
              final maxTriggerWidth = constraints.hasBoundedWidth
                  ? math.min(targetCap, constraints.maxWidth)
                  : targetCap;
              final suffixColor = disabled
                  ? kb.fgFaint
                  : state.effortState.isSessionOverride
                  ? kb.amber
                  : kb.ink2;

              return ListenableBuilder(
                listenable: _modelPopover,
                builder: (context, _) {
                  return Semantics(
                    button: true,
                    label: fullSemanticLabel,
                    excludeSemantics: true,
                    child: Tooltip(
                      message: _modelPopover.isOpen ? '' : tooltipLabel,
                      child: MouseRegion(
                        cursor: canOpenMenu
                            ? SystemMouseCursors.click
                            : SystemMouseCursors.basic,
                        onEnter: (_) => setState(() => _hovered = true),
                        onExit: (_) => setState(() => _hovered = false),
                        child: GestureDetector(
                          key: const ValueKey('agent-model-picker'),
                          behavior: HitTestBehavior.opaque,
                          onTap: canOpenMenu
                              ? () {
                                  Tooltip.dismissAllToolTips();
                                  if (compact) {
                                    showAgentAdaptiveSheet<void>(
                                      context: context,
                                      title: '模型与思考强度',
                                      scrollable: false,
                                      contentPadding: EdgeInsets.zero,
                                      builder: (sheetContext) =>
                                          ListenableBuilder(
                                            listenable: Listenable.merge(
                                              <Listenable>[model, vm],
                                            ),
                                            builder: (ctx, _) =>
                                                _buildUnifiedPanel(
                                                  ctx,
                                                  isSheet: true,
                                                ),
                                          ),
                                    );
                                  } else {
                                    _modelPopover.toggle();
                                  }
                                }
                              : null,
                          child: ConstrainedBox(
                            constraints: BoxConstraints(
                              maxWidth: maxTriggerWidth,
                            ),
                            child: AnimatedContainer(
                              duration: KbMotion.fastOf(context),
                              height: 28,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                              ),
                              decoration: BoxDecoration(
                                color: _hovered && canOpenMenu
                                    ? kb.hover
                                    : Colors.transparent,
                                borderRadius: kb.borderRadiusControl,
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: <Widget>[
                                  if (vm.modelBusy ||
                                      (!state.isPreConversation &&
                                          vm.reasoningEffortBusy)) ...<Widget>[
                                    KbSpinner(
                                      color: kb.accent,
                                      label: vm.modelBusy
                                          ? '正在读取模型'
                                          : '正在切换思考强度',
                                    ),
                                    const SizedBox(width: 5),
                                  ],
                                  Flexible(
                                    child: Text(
                                      label,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w500,
                                        color: disabled
                                            ? kb.fgFaint
                                            : kb.fgMuted,
                                      ),
                                    ),
                                  ),
                                  if (showSuffix &&
                                      shortEffort != null) ...<Widget>[
                                    const SizedBox(width: 3),
                                    Text(
                                      '· $shortEffort',
                                      key: const ValueKey(
                                        'agent-model-effort-suffix',
                                      ),
                                      maxLines: 1,
                                      softWrap: false,
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w500,
                                        color: suffixColor,
                                      ),
                                    ),
                                  ],
                                  const SizedBox(width: 3),
                                  Icon(
                                    LucideIcons.chevronDown,
                                    size: 12,
                                    color: disabled ? kb.fgFaint : kb.fgMuted,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          );
        }

        final trigger = buildTrigger();

        return Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Flexible(
              child: compact
                  ? trigger
                  : ShadPopover(
                      controller: _modelPopover,
                      closeOnTapOutside: true,
                      // In shadcn_ui's ShadAnchorAuto, followerAnchor.y == -1
                      // shifts up by -overlayHeight so the popover floats
                      // strictly above the composer trigger without covering
                      // toolbar controls.
                      anchor: const ShadAnchorAuto(
                        offset: Offset(0, -8),
                        followerAnchor: Alignment.topCenter,
                        targetAnchor: Alignment.topCenter,
                        fallback: ShadAnchorAuto(
                          offset: Offset(0, 8),
                          followerAnchor: Alignment.bottomCenter,
                          targetAnchor: Alignment.bottomCenter,
                        ),
                      ),
                      padding: EdgeInsets.zero,
                      decoration: const ShadDecoration(
                        color: Colors.transparent,
                        border: ShadBorder.none,
                        shadows: <BoxShadow>[],
                      ),
                      popover: (popoverContext) => ListenableBuilder(
                        listenable: Listenable.merge(<Listenable>[model, vm]),
                        builder: (ctx, _) => KbGlassPanel.reading(
                          key: const ValueKey('agent-model-popover-surface'),
                          radius: ctx.kb.radiusPanel,
                          solid: true,
                          shadows: ctx.kb.shadowOverlay,
                          constraints: const BoxConstraints(
                            minWidth: 236,
                            maxWidth: 308,
                            maxHeight: 420,
                          ),
                          child: _buildUnifiedPanel(ctx, isSheet: false),
                        ),
                      ),
                      child: trigger,
                    ),
            ),
            if (vm.hasPendingModel) ...<Widget>[
              const SizedBox(width: 6),
              Text(
                '切换失败',
                style: kb.uiTextStyle(fontSize: 11.5, color: kb.danger),
              ),
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: vm.modelBusy
                    ? null
                    : () => vm.chooseModel('', retry: true),
                child: const Text('重试切换'),
              ),
            ],
          ],
        );
      },
    );
  }
}
