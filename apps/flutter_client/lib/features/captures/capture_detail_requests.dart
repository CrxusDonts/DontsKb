import 'dart:async';

import '../../data/api_client.dart';
import 'capture_models.dart';
import 'capture_repository.dart';

typedef CaptureCard = Map<String, dynamic>;

class CaptureDetailRequests {
  CaptureDetailRequests({
    required this.repository,
    required this.currentScope,
    required this.currentApi,
    required this.currentDetail,
    required this.isBusy,
  });

  final CaptureRepository repository;
  final Object? Function() currentScope;
  final ApiClient Function() currentApi;
  final CaptureCard? Function() currentDetail;
  final bool Function() isBusy;

  Timer? _detailPoll;
  int _generation = 0;
  String? _openingId;
  bool _disposed = false;

  String? get openingId => _openingId;

  Future<void> open(
    String id, {
    required void Function() onOpening,
    required void Function(CaptureCard) onOpened,
    required void Function(Object) onError,
    required void Function() onSettled,
  }) async {
    final scope = currentScope();
    if (_disposed || scope == null) return;
    _detailPoll?.cancel();
    final generation = ++_generation;
    _openingId = id;
    onOpening();

    bool current() =>
        !_disposed && generation == _generation && currentScope() == scope;
    try {
      final value = await repository.get(id);
      if (current()) onOpened(value);
    } catch (error) {
      if (current()) onError(error);
    } finally {
      if (!_disposed && generation == _generation) {
        _openingId = null;
        onSettled();
      }
    }
  }

  void poll(void Function(CaptureCard before, CaptureCard fresh) onUpdated) {
    _detailPoll?.cancel();
    final id = currentDetail()?['id'] as String?;
    final scope = currentScope();
    if (id == null || !captureIsPending(currentDetail()) || scope == null) {
      return;
    }
    final token = _generation;
    final api = currentApi();
    var inFlight = false;
    _detailPoll = Timer.periodic(capturePollInterval, (timer) async {
      bool current() =>
          !_disposed &&
          timer.isActive &&
          _generation == token &&
          currentApi() == api &&
          currentScope() == scope;
      final before = currentDetail();
      if (!current() || !captureIsPending(before) || timer.tick > 24) {
        timer.cancel();
        return;
      }
      if (isBusy() || inFlight || before == null) return;
      inFlight = true;
      try {
        final fresh = await repository.get(id);
        if (!current() ||
            isBusy() ||
            !identical(currentDetail(), before) ||
            fresh['id'] != id ||
            (fresh['revision'] as int) < (before['revision'] as int)) {
          return;
        }
        onUpdated(before, fresh);
        if (!captureIsPending(fresh)) timer.cancel();
      } catch (_) {
        // Background reads retry within the same polling window.
      } finally {
        inFlight = false;
      }
    });
  }

  void invalidate() {
    _detailPoll?.cancel();
    _generation++;
    _openingId = null;
  }

  void dispose() {
    _disposed = true;
    invalidate();
  }
}
