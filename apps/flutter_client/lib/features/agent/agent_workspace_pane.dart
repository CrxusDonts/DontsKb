import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_data.dart';

/// Presentation state for the workbench, tied to the active conversation.
class AgentWorkspacePane extends ChangeNotifier {
  AgentWorkspacePane(this._providedPreferences);

  static const minWidth = 360.0;
  static const _maxWidth = 780.0;
  static const _widthKey = 'agent.workspacePaneWidth';

  final SharedPreferencesAsync? _providedPreferences;
  late final _preferences = _providedPreferences ?? SharedPreferencesAsync();
  Future<void> _widthWrite = Future.value();
  bool _disposed = false;
  bool _widthChanged = false;
  double? _width;
  double? _dragWidth;
  ({double x, double width})? _dragOrigin;
  bool get dragging => _dragOrigin != null;

  ({String? conversation, Object? owner}) _scope = (
    conversation: null,
    owner: null,
  );
  ({String? conversation, Object? owner}) get scope => _scope;
  ({
    String conversation,
    Object? owner,
    AgentWorkspaceSelection? selection,
    bool open,
    bool fullScreen,
    String? seen,
  })?
  _parked;
  int _scopeVersion = 0;
  List<Map<String, dynamic>> _tasks = const [];
  AgentWorkspaceSelection? _selection;
  String? _signature, _seenSignature;
  bool _open = false;
  bool _docked = false;
  bool _fullScreen = false;
  bool get fullScreen => _open && _fullScreen;
  void toggleFullScreen() {
    if (!_open) return;
    _fullScreen = !_fullScreen;
    notifyListeners();
  }

  // The conversation controller already notifies the screen after this update.
  void updateConversation(
    String? conversation,
    Object? owner,
    List<Map<String, dynamic>> tasks,
  ) {
    final next = (conversation: conversation, owner: owner);
    if (_scope != next) {
      if (_scope.owner != owner) {
        _parked = null;
      } else if (_scope.conversation case final previous?) {
        _parked = (
          conversation: previous,
          owner: owner,
          selection: currentSelection,
          open: _open,
          fullScreen: _fullScreen,
          seen: _seenSignature,
        );
      }
      final parked = _parked;
      final restore =
          parked != null &&
          parked.conversation == conversation &&
          parked.owner == owner;
      _scope = next;
      _scopeVersion++;
      _open = restore && parked.open;
      _fullScreen = restore && parked.fullScreen;
      _selection = restore ? parked.selection : null;
      _seenSignature = restore ? parked.seen : null;
      if (conversation != null) _parked = null;
      _clearResize();
    }
    _tasks = tasks;
    _signature = _attachmentSignature(tasks);
  }

  ({
    bool docked,
    double width,
    double maxWidth,
    AgentWorkspaceSelection? selection,
  })
  layout(double viewport, double sidebar, {required bool standalone}) {
    final available = viewport - sidebar - 386;
    final docked = viewport >= 1024 && available >= minWidth && standalone;
    final collapsing =
        _docked && !docked && _open && _selection?.proposalId == null;
    _syncLayout(docked, collapsing: collapsing);
    final maxWidth = available.clamp(minWidth, _maxWidth).toDouble();
    final width = docked
        ? (_dragWidth ?? _width ?? (viewport * 0.40).clamp(400.0, 480.0))
              .clamp(minWidth, maxWidth)
              .toDouble()
        : (viewport - sidebar).clamp(0.0, 640.0).toDouble();
    return (
      docked: docked,
      width: width,
      maxWidth: maxWidth,
      selection: _open && !collapsing ? currentSelection : null,
    );
  }

  void _syncLayout(bool docked, {required bool collapsing}) {
    _docked = docked;
    final signature = _signature;
    final version = _scopeVersion;
    if (!collapsing &&
        (!docked || signature == null || signature == _seenSignature)) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_disposed || version != _scopeVersion) return;
      if (collapsing && !_docked) {
        if (_open) close();
      } else if (_docked &&
          signature != null &&
          signature == _signature &&
          signature != _seenSignature) {
        _seenSignature = signature;
        if (!_open) reopen();
      }
    });
  }

  Future<void> restoreWidth() async {
    try {
      final value = await _preferences.getDouble(_widthKey);
      if (!_disposed &&
          !_widthChanged &&
          value != null &&
          value >= minWidth &&
          value <= _maxWidth) {
        _width = value;
        notifyListeners();
      }
    } catch (_) {
      // The default width still works when local preferences are unavailable.
    }
  }

  Future<void> saveWidth(double? value) {
    _widthChanged = true;
    _width = value;
    _clearResize();
    notifyListeners();
    _widthWrite = _widthWrite.then((_) async {
      try {
        if (value == null) {
          await _preferences.remove(_widthKey);
        } else {
          await _preferences.setDouble(_widthKey, value);
        }
      } catch (_) {
        // The requested width is already in effect for the current window.
      }
    });
    return _widthWrite;
  }

  void startResize(double x, double width) {
    _dragOrigin = (x: x, width: width);
    notifyListeners();
  }

  void resizeTo(double x, double maxWidth) {
    if (_dragOrigin case final origin?) {
      _dragWidth = (origin.width + origin.x - x).clamp(minWidth, maxWidth);
      notifyListeners();
    }
  }

  void finishResize() {
    if (_dragWidth case final width?) {
      unawaited(saveWidth(width));
    } else {
      cancelResize();
    }
  }

  void cancelResize() {
    if (_dragOrigin == null) return;
    _clearResize();
    notifyListeners();
  }

  void _clearResize() {
    _dragWidth = null;
    _dragOrigin = null;
  }

  bool get isOpen => _open;

  void show(AgentWorkspaceSelection selection) {
    _open = true;
    select(selection);
  }

  void select(AgentWorkspaceSelection selection) {
    _selection = selection;
    notifyListeners();
  }

  void reopen() {
    if (currentSelection == null) return;
    _open = true;
    notifyListeners();
  }

  void close() {
    _open = false;
    _fullScreen = false;
    if (_selection case final selection? when selection.proposalId != null) {
      _selection = (
        taskId: selection.taskId,
        tab: selection.tab,
        outputId: selection.outputId,
        filePath: selection.filePath,
        proposalId: null,
      );
    }
    _seenSignature = _signature;
    _clearResize();
    notifyListeners();
  }

  AgentWorkspaceSelection? selectTask(
    String taskId, {
    String? outputId,
    String? filePath,
    String? proposalId,
  }) {
    final task = _tasks.where((item) => item['id'] == taskId).firstOrNull;
    if (task == null) return null;
    var activeTab = AgentWorkspaceTab.outputs;
    var preferredOutput = outputId;
    final previous = _selection;
    final sameTask = previous?.taskId == taskId;
    if (filePath != null) {
      final output = findWorkspaceFile(
        agentList(task['workspaceOutputs']).where(isWorkspaceDeliverable),
        filePath,
      );
      if (output?['id'] case final String matched) {
        preferredOutput = matched;
      } else {
        activeTab = AgentWorkspaceTab.files;
      }
    }
    return (
      taskId: taskId,
      tab: activeTab,
      outputId: preferredOutput ?? (sameTask ? previous?.outputId : null),
      filePath: filePath ?? (sameTask ? previous?.filePath : null),
      proposalId: proposalId,
    );
  }

  AgentWorkspaceSelection? get currentSelection {
    final tasks = _tasks;
    if (tasks.isEmpty) return null;
    if (_selection case final selected?) {
      if (tasks.any((task) => task['id'] == selected.taskId)) return selected;
    }
    final task = tasks.lastWhere(
      _hasWorkspaceContent,
      orElse: () => tasks.last,
    );
    final id = task['id'];
    if (id is! String) return null;
    final deliverables = agentList(task['workspaceOutputs'])
        .where(isWorkspaceDeliverable);
    final docProposals = agentList(task['proposals'])
        .where(
          (item) =>
              item['kind'] == 'document_create' ||
              item['kind'] == 'document_edit',
        )
        .toList();
    final hasInputsOrSandbox =
        agentList(task['inputAssets']).isNotEmpty ||
        (agentMap(task['sandbox']).isNotEmpty &&
            agentMap(task['sandbox'])['status'] != 'not_started');
    final hasCommands = agentList(task['sandboxCommands']).isNotEmpty;

    final AgentWorkspaceTab defaultTab;
    String? defaultProposalId;
    if (deliverables.isNotEmpty || docProposals.isNotEmpty) {
      defaultTab = AgentWorkspaceTab.outputs;
      if (deliverables.isEmpty && docProposals.isNotEmpty) {
        final preferred =
            docProposals
                .where((item) => item['status'] == 'pending')
                .firstOrNull ??
            docProposals.first;
        defaultProposalId = preferred['id'] as String?;
      }
    } else if (hasInputsOrSandbox) {
      defaultTab = AgentWorkspaceTab.files;
    } else if (hasCommands) {
      defaultTab = AgentWorkspaceTab.terminal;
    } else {
      defaultTab = AgentWorkspaceTab.outputs;
    }

    return (
      taskId: id,
      tab: defaultTab,
      outputId: null,
      filePath: null,
      proposalId: defaultProposalId,
    );
  }

  bool _hasWorkspaceContent(Map<String, dynamic> task) {
    final sandbox = agentMap(task['sandbox']);
    return agentList(task['workspaceOutputs']).any(isWorkspaceDeliverable) ||
        agentList(task['inputAssets']).isNotEmpty ||
        agentList(task['sandboxCommands']).isNotEmpty ||
        agentList(task['proposals']).any(
          (item) =>
              item['kind'] == 'document_create' ||
              item['kind'] == 'document_edit',
        ) ||
        (sandbox.isNotEmpty && sandbox['status'] != 'not_started');
  }

  String? _attachmentSignature(List<Map<String, dynamic>> tasks) {
    final attachments = <List<Object?>>[];
    for (final task in tasks) {
      final outputs = agentList(task['workspaceOutputs'])
          .where(isWorkspaceDeliverable);
      final inputs = agentList(task['inputAssets']);
      if (outputs.isEmpty && inputs.isEmpty) continue;
      attachments.add([
        task['id'],
        [
          for (final item in outputs)
            [item['id'], item['sha256'], item['assetId']],
        ],
        [for (final item in inputs) item['assetId']],
      ]);
    }
    return attachments.isEmpty ? null : jsonEncode(attachments);
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

class AgentWorkspaceDivider extends StatefulWidget {
  const AgentWorkspaceDivider({
    super.key,
    required this.pane,
    required this.width,
    required this.maxWidth,
  });

  final AgentWorkspacePane pane;
  final double width, maxWidth;

  @override
  State<AgentWorkspaceDivider> createState() => _AgentWorkspaceDividerState();
}

class _AgentWorkspaceDividerState extends State<AgentWorkspaceDivider> {
  final _focus = FocusNode(debugLabel: '预览面板宽度');
  bool _hovered = false;

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final width = widget.width;
    final maxWidth = widget.maxWidth;
    final pane = widget.pane;
    final kb = context.kb;
    double clamp(double value) =>
        value.clamp(AgentWorkspacePane.minWidth, maxWidth);
    void resize(double value) => unawaited(pane.saveWidth(clamp(value)));

    return Semantics(
      label: '调整预览面板宽度',
      value: '${width.round()} 像素',
      increasedValue: width < maxWidth
          ? '${clamp(width + 16).round()} 像素'
          : null,
      decreasedValue: width > AgentWorkspacePane.minWidth
          ? '${clamp(width - 16).round()} 像素'
          : null,
      onIncrease: width < maxWidth ? () => resize(width + 16) : null,
      onDecrease: width > AgentWorkspacePane.minWidth
          ? () => resize(width - 16)
          : null,
      child: Focus(
        focusNode: _focus,
        onKeyEvent: (_, event) {
          if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
            return KeyEventResult.ignored;
          }
          if (pane.dragging) {
            if (event.logicalKey != LogicalKeyboardKey.escape) {
              return KeyEventResult.ignored;
            }
            pane.cancelResize();
            return KeyEventResult.handled;
          }
          final next = switch (event.logicalKey) {
            LogicalKeyboardKey.arrowLeft => width + 16,
            LogicalKeyboardKey.arrowRight => width - 16,
            LogicalKeyboardKey.home => maxWidth,
            LogicalKeyboardKey.end => AgentWorkspacePane.minWidth,
            _ => null,
          };
          if (next == null) return KeyEventResult.ignored;
          resize(next);
          return KeyEventResult.handled;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.resizeColumn,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onDoubleTap: () => unawaited(pane.saveWidth(null)),
            onHorizontalDragStart: (event) {
              pane.startResize(event.globalPosition.dx, width);
              _focus.requestFocus();
            },
            onHorizontalDragUpdate: (event) =>
                pane.resizeTo(event.globalPosition.dx, maxWidth),
            onHorizontalDragEnd: (_) => pane.finishResize(),
            onHorizontalDragCancel: pane.cancelResize,
            child: Stack(
              alignment: Alignment.center,
              children: <Widget>[
                Container(
                  width: pane.dragging
                      ? 2
                      : _hovered
                      ? 1.5
                      : 1,
                  color: pane.dragging
                      ? kb.primary
                      : _hovered
                      ? kb.primary.withValues(alpha: 0.55)
                      : kb.line,
                ),
                if (_hovered || pane.dragging)
                  Container(
                    width: 4,
                    height: 28,
                    decoration: BoxDecoration(
                      color: pane.dragging ? kb.primary : kb.lineStrong,
                      borderRadius: BorderRadius.circular(999),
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
