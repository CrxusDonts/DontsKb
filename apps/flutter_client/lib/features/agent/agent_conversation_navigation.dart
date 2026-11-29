import 'dart:async';

import 'package:flutter/widgets.dart';

import 'agent_composer_model.dart';
import 'agent_composer_submission.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_conversation_list.dart';
import 'agent_input_files.dart';
import 'agent_quick_menu.dart' show groupAgentConversations;

/// Coordinates selecting a conversation with parking and restoring its draft.
class AgentConversationNavigation extends ChangeNotifier {
  AgentConversationNavigation({
    required this._controller,
    required this._draft,
    required this._submission,
    required this._files,
    required this._model,
    required this.account,
    required this._dismissQuickMenu,
    required this._onNotice,
  });

  final AgentController _controller;
  final AgentConversationDraft _draft;
  final AgentComposerSubmission _submission;
  final AgentInputFiles _files;
  final AgentComposerModel _model;
  final Object? Function() account;
  final VoidCallback _dismissQuickMenu;
  final ValueChanged<String> _onNotice;

  final search = TextEditingController();
  final expandedGroups = <String>{'今天'};
  final collapsedSearchGroups = <String>{};
  String? _loadingId;
  int _selection = 0;
  bool _disposed = false;

  bool get switching => _loadingId != null;
  bool get editingCurrentDraft =>
      !switching && _draft.matches(_controller.id, account());

  bool matchesScope(String? conversation, Object? owner) =>
      !_disposed &&
      conversation != null &&
      _controller.hasCurrentConversation &&
      _controller.id == conversation &&
      (!_draft.accountScoped || (owner != null && account() == owner));

  void searchChanged(String _) {
    collapsedSearchGroups.clear();
    notifyListeners();
  }

  void toggleGroup(String label) {
    final groups = search.text.isNotEmpty
        ? collapsedSearchGroups
        : expandedGroups;
    if (!groups.add(label)) groups.remove(label);
    notifyListeners();
  }

  bool _canSwitch() {
    if (_disposed) return false;
    if (_submission.preparing ||
        _controller.recoveringSubmissions ||
        _files.selecting ||
        _submission.uploads.entries.isNotEmpty ||
        _controller.hasPendingTaskSubmission ||
        _controller.busy) {
      _onNotice('请先发送或移除附件，并完成待确认的发送。');
      return false;
    }
    return true;
  }

  Future<bool> select(String id) async {
    final owner = account();
    if (id == _controller.id && _draft.matches(id, owner)) return !_disposed;
    if (!_canSwitch()) return false;

    final request = ++_selection;
    _draft.remember(_controller.id, owner);
    _loadingId = id;
    _submission.clearOptimisticMessage();
    for (final group in groupAgentConversations(
      _controller.conversations,
      DateTime.now(),
    )) {
      if (group.items.any((conversation) => conversation['id'] == id)) {
        expandedGroups.add(group.label);
      }
    }
    notifyListeners();
    try {
      await _controller.select(id);
      if (_disposed ||
          request != _selection ||
          _controller.id != id ||
          account() != owner) {
        return false;
      }
      _draft.restore(
        id,
        owner,
        pendingSteer: _controller.pendingSteer?.instruction,
      );
      return true;
    } finally {
      if (!_disposed && request == _selection) {
        _loadingId = null;
        notifyListeners();
      }
    }
  }

  void startNew() {
    final owner = account();
    if (_controller.id == null && !switching && _draft.matches(null, owner)) {
      return;
    }
    if (!_canSwitch()) return;

    _selection++;
    _dismissQuickMenu();
    _draft.remember(_controller.id, owner);
    _loadingId = null;
    _submission.clearOptimisticMessage();
    _draft.restore(null, owner);
    _controller.clearSelection();
    unawaited(_model.loadHeroCatalog());
  }

  Future<void> openHistory(
    BuildContext context, {
    required Future<void> Function(String, Map<String, dynamic>)
    locateAttention,
  }) async {
    final owner = account();
    FocusManager.instance.primaryFocus?.unfocus();
    final selection = await showAgentConversationHistory(context, _controller);
    if (_disposed ||
        !context.mounted ||
        selection == null ||
        account() != owner) {
      return;
    }
    final id = selection.id;
    final attention = selection.attention;
    if (id == null) {
      startNew();
    } else if (attention != null) {
      await locateAttention(id, attention);
    } else {
      await select(id);
    }
  }

  @override
  void dispose() {
    _disposed = true;
    search.dispose();
    super.dispose();
  }
}
