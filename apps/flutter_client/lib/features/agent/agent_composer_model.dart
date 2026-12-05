// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_model_profiles.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// The catalog and tentative selection used before the first message creates a conversation.
class AgentComposerModel extends ChangeNotifier {
  AgentComposerModel(this.controller);

  final AgentController controller;
  Map<String, dynamic>? _heroCatalog;
  String? _heroProfileId;
  bool _loading = false;
  bool _disposed = false;

  Future<void> loadHeroCatalog() async {
    if (_loading || _heroCatalog != null) return;
    _loading = true;
    try {
      final models = await readAgentModelCatalog(controller.api);
      if (_disposed || models.items.isEmpty) return;
      _heroCatalog = models.forPicker();
      _heroProfileId ??= models.defaultProfileId;
      notifyListeners();
    } catch (_) {
      // The model menu can fall back to the server's default.
    } finally {
      _loading = false;
    }
  }

  void rememberCatalog() {
    if (controller.catalog case final catalog?) _heroCatalog = catalog;
  }

  void selectHeroProfile(String profileId) {
    _heroProfileId = profileId;
    notifyListeners();
  }

  Map<String, Object?>? Function()? get initialSelection =>
      _heroProfileId?.isNotEmpty == true ? _selectionForNewConversation : null;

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

  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final vm = model.controller;
    final kb = context.kb;
    final isPreConversation = vm.id == null;

    if (!isPreConversation && !vm.modelLoaded) {
      return ShadButton.ghost(
        size: ShadButtonSize.sm,
        onPressed: vm.loadModels,
        child: Text(
          '加载模型',
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
        ),
      );
    }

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
        final model = '${a['modelName'] ?? ''}'.compareTo(
          '${b['modelName'] ?? ''}',
        );
        return model != 0
            ? model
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
    String shortId(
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

    String groupLabel(List<Map<String, dynamic>> group) {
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

    String optionLabel(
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
      final sameModel = sameName.where(
        (other) => other['modelName'] == modelId,
      );
      return sameModel.length == 1
          ? '$name · $modelId'
          : '$name · $modelId · ${shortId(profile, sameModel)}';
    }

    final selectedId = isPreConversation
        ? (model._heroProfileId ?? catalog?['defaultProfileId'])
        : agentMap(vm.conversationModel?['selection'])['profileId'];
    final currentChoice = choices
        .where((p) => p['id'] == selectedId)
        .firstOrNull;
    final label = currentChoice != null
        ? '${currentChoice['name']}'
        : (choices.isEmpty ? '默认模型' : '选择模型');
    final disabled =
        !isPreConversation &&
        (vm.modelBusy ||
            vm.hasPendingModel ||
            vm.busy ||
            vm.hasUnresolvedSubmission);

    final canOpenMenu = !disabled && choices.isNotEmpty;
    final compact = isCompactViewport(context);

    Widget buildModelOptions({required VoidCallback close}) => Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final group in orderedGroups) ...<Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
            child: Text(
              groupLabel(group),
              style: kb.uiTextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: kb.fgMuted,
              ),
            ),
          ),
          for (final p in group)
            AgentMenuOption(
              label: optionLabel(p, group),
              selected: p['id'] == selectedId,
              onTap: () {
                close();
                final value = p['id'] as String;
                if (isPreConversation) {
                  model.selectHeroProfile(value);
                } else {
                  vm.chooseModel(value);
                }
              },
            ),
        ],
      ],
    );

    final trigger = Tooltip(
      message: '切换模型',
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
                  if (compact) {
                    showAgentAdaptiveSheet<void>(
                      context: context,
                      title: '选择模型',
                      scrollable: true,
                      builder: (sheetContext) => buildModelOptions(
                        close: () {
                          if (sheetContext.mounted) {
                            Navigator.of(sheetContext).pop();
                          }
                        },
                      ),
                    );
                  } else {
                    _modelPopover.toggle();
                  }
                }
              : null,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 190),
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              height: 28,
              padding: const EdgeInsets.symmetric(horizontal: 6),
              decoration: BoxDecoration(
                color: _hovered && canOpenMenu ? kb.hover : Colors.transparent,
                borderRadius: kb.borderRadiusControl,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (vm.modelBusy) ...<Widget>[
                    KbSpinner(color: kb.accent, label: '正在读取模型'),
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
                        color: disabled ? kb.fgFaint : kb.fgMuted,
                      ),
                    ),
                  ),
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
    );

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Flexible(
          child: compact
              ? trigger
              : ShadPopover(
                  controller: _modelPopover,
                  anchor: const ShadAnchorAuto(
                    offset: Offset(0, -6),
                    followerAnchor: Alignment.topCenter,
                    targetAnchor: Alignment.topCenter,
                    fallback: ShadAnchorAuto(
                      offset: Offset(0, 6),
                      followerAnchor: Alignment.bottomCenter,
                      targetAnchor: Alignment.bottomCenter,
                    ),
                  ),
                  padding: const EdgeInsets.all(4),
                  decoration: ShadDecoration(
                    color: kb.surface,
                    shadows: kb.shadowOverlay,
                    border: ShadBorder.all(
                      radius: kb.borderRadiusCard,
                      color: Colors.transparent,
                      width: 0,
                    ),
                  ),
                  popover: (_) => ConstrainedBox(
                    constraints: const BoxConstraints(
                      minWidth: 168,
                      maxWidth: 300,
                      maxHeight: 360,
                    ),
                    child: SingleChildScrollView(
                      child: IntrinsicWidth(
                        child: buildModelOptions(close: _modelPopover.hide),
                      ),
                    ),
                  ),
                  child: trigger,
                ),
        ),
        if (vm.hasPendingModel) ...<Widget>[
          const SizedBox(width: 6),
          Text('切换失败', style: kb.uiTextStyle(fontSize: 11.5, color: kb.danger)),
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
  }
}
