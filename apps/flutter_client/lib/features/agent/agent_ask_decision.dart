import 'package:flutter/foundation.dart';

import 'agent_controller.dart';
import 'agent_protocol.dart';

/// Reads the current ASK and follows the decision through to an official receipt.
class AgentAskDecision extends ChangeNotifier {
  AgentAskDecision(
    this._controller,
    this._proposal, {
    required this.detail,
    required this.onActionStarted,
  });

  final VoidCallback onActionStarted;
  AgentController _controller;
  Map<String, dynamic> _proposal;
  Map<String, dynamic>? detail;
  bool loading = false;
  bool busy = false;
  String? loadError;
  String? actionError;
  bool _disposed = false;
  int _readGeneration = 0;

  String get _id => _proposal['id'] as String;
  Map<String, dynamic> get proposal =>
      detail == null ? _proposal : agentMap(detail!['proposal']);
  bool get pending => _controller.hasPendingDecision(_id);

  void update(AgentController controller, Map<String, dynamic> latest) {
    final previous = _proposal;
    _controller = controller;
    _proposal = latest;
    if (busy) return;
    if ((latest['status'] != previous['status'] &&
            latest['status'] != proposal['status']) ||
        latest['digest'] != previous['digest']) {
      load();
    }
  }

  Future<void> load() async {
    final generation = ++_readGeneration;
    loading = true;
    loadError = null;
    notifyListeners();
    bool current() => !_disposed && generation == _readGeneration;
    try {
      final next = await _controller.proposal(_id);
      if (current()) detail = next;
    } catch (e) {
      if (current()) loadError = '无法读取确认问题：$e';
    } finally {
      if (current()) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> check() => _run(() => _controller.checkDecision(proposal));

  Future<void> retry() => _run(() => _controller.retryDecision(proposal));

  Future<void> decide(
    String action, {
    bool skipped = false,
    List<Map<String, dynamic>>? answers,
  }) async {
    if (pending || proposal['status'] != 'pending') return;
    await _run(() async {
      await _controller.decide(
        proposal,
        action,
        skipped: skipped,
        answers: answers,
      );
      if (pending) return null;
      try {
        return await _controller.proposal(_id);
      } catch (e) {
        if (!_disposed) loadError = '无法读取确认回执：$e';
        return null;
      }
    });
  }

  Future<void> _run(Future<Map<String, dynamic>?> Function() operation) async {
    if (loading || busy) return;
    busy = true;
    actionError = null;
    onActionStarted();
    notifyListeners();
    try {
      final updated = await operation();
      if (_disposed) return;
      if (updated != null) detail = updated;
      if (pending) actionError = '尚无正式回执，请核实原操作。';
    } catch (e) {
      if (!_disposed) actionError = '无法核实结果：$e';
    } finally {
      if (!_disposed) {
        busy = false;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
