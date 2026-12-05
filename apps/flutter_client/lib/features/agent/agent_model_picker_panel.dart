// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'agent_composer_model_state.dart';
import 'agent_effort_options.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

typedef AgentModelPickerResolvedState = ({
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
});

AgentModelPickerResolvedState resolveAgentModelPickerState(
  AgentComposerModel model,
) {
  final vm = model.controller;
  final isPreConversation = vm.id == null;
  final catalog = isPreConversation ? model.heroCatalog : vm.catalog;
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
      ? (model.heroProfileId ?? catalog?['defaultProfileId'])
      : (rawConversationId is String && rawConversationId.isNotEmpty
            ? rawConversationId
            : catalog?['defaultProfileId']);
  final currentChoice = choices.where((p) => p['id'] == selectedId).firstOrNull;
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

String _shortModelProfileId(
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
      : '$name · $modelId · ${_shortModelProfileId(profile, sameModel)}';
}

class AgentModelPickerPanel extends StatelessWidget {
  const AgentModelPickerPanel({
    super.key,
    required this.model,
    required this.isSheet,
  });

  final AgentComposerModel model;
  final bool isSheet;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final vm = model.controller;
    final state = resolveAgentModelPickerState(model);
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
}
