import 'package:flutter/widgets.dart';

import 'agent_controller.dart';
import 'agent_effort_options.dart';
import 'agent_model_profiles.dart';
import 'agent_protocol.dart';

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

  Map<String, dynamic>? get heroCatalog => _heroCatalog;
  String? get heroProfileId => _heroProfileId;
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
