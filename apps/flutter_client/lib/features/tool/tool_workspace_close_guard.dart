part of 'tool_workspace.dart';

extension _ToolWorkspaceCloseGuard on ToolWorkspaceState {
  void _clearStalePending() {
    if (_pendingCapture != null &&
        _pendingCaptureOwner != _accountId &&
        !(_session?.reauthenticationRequired == true &&
            _session?.account?.id == _pendingCaptureOwner)) {
      _pendingCapture = null;
      _pendingCaptureOwner = null;
      _discardPendingOnLeave = false;
    }
  }

  Future<bool> _prefillCapture(String text) async {
    _clearStalePending();
    final owner = _accountId;
    if (owner == null ||
        !mounted ||
        text.trim().isEmpty ||
        text.length > 20000 ||
        _pendingCapture != null ||
        _closeChecking ||
        _closeLocked) {
      return false;
    }
    final capture = captures.currentState;
    if (capture != null &&
        (capture.hasQuickDraft ||
            capture.quickSaving ||
            capture.quickReading)) {
      return false;
    }
    _setWorkspaceState(() {
      _pendingCapture = text;
      _pendingCaptureOwner = owner;
    });
    return true;
  }

  Future<void> _applyPendingCapture() async {
    _clearStalePending();
    final owner = _accountId;
    if (owner == null ||
        _pendingCapture == null ||
        _closeChecking ||
        _closeLocked) {
      return;
    }
    final existing = captures.currentState;
    if (existing != null &&
        (existing.hasQuickDraft ||
            existing.quickSaving ||
            existing.quickReading)) {
      _setWorkspaceState(() => error = '请先处理当前收集草稿，再加入待收集内容。');
      return;
    }
    if (location.mode != ToolMode.inbox) {
      if (!await _prepareClose(lock: true, skipPending: true)) return;
      if (!mounted) return;
      if (_accountId != owner || _pendingCaptureOwner != owner) {
        await resumeInteraction();
        return;
      }
      _applyingPending = true;
      try {
        _setLocation(const ToolLocation(mode: ToolMode.inbox));
      } finally {
        _applyingPending = false;
      }
      await WidgetsBinding.instance.endOfFrame;
    }
    if (!mounted || _accountId != owner || _pendingCaptureOwner != owner) {
      return;
    }
    final target = captures.currentState;
    if (target == null ||
        target.hasQuickDraft ||
        target.quickSaving ||
        target.quickReading) {
      if (mounted) _setWorkspaceState(() => error = '请先处理当前收集草稿，再加入待收集内容。');
      return;
    }
    final value = _pendingCapture;
    if (value == null) return;
    target.quickText.text = value;
    target.quickFocus.requestFocus();
    _setWorkspaceState(() {
      _pendingCapture = null;
      _pendingCaptureOwner = null;
      error = null;
    });
  }

  Future<bool> _prepareClose({
    bool lock = false,
    bool allowCreating = false,
    bool skipPending = false,
  }) {
    _clearStalePending();
    if (_closeLocked) return Future.value(!_closeSkipsPending || skipPending);
    if (_closeFuture case final pending?) {
      if (_closeSkipsPending != skipPending) return Future.value(false);
      _closeWantsLock = _closeWantsLock || lock;
      return pending;
    }
    final generation = _closeGeneration;
    final scope = _accountId;
    _closeWantsLock = lock;
    _closeSkipsPending = skipPending;
    if (mounted) _setWorkspaceState(() => _closeChecking = true);
    final completer = Completer<bool>();
    _closeFuture = completer.future;
    () async {
      var allowed = false;
      try {
        allowed = await _canLeave(
          keepLocked: true,
          allowCreating: allowCreating,
        );
        if (scope != _accountId) allowed = false;
        if (allowed &&
            generation == _closeGeneration &&
            _pendingCapture != null &&
            !skipPending &&
            mounted) {
          allowed = await showToolDiscardPendingCaptureDialog(context);
          if (allowed && generation == _closeGeneration) {
            _discardPendingOnLeave = true;
          }
        }
        if (generation != _closeGeneration || scope != _accountId || !mounted) {
          allowed = false;
        }
        if (allowed && _closeWantsLock) {
          _setWorkspaceState(() => _closeLocked = true);
        } else {
          await documents.currentState?.resumeEditing();
        }
      } catch (_) {
        allowed = false;
        await documents.currentState?.resumeEditing();
      } finally {
        if (mounted) _setWorkspaceState(() => _closeChecking = false);
        _closeFuture = null;
        completer.complete(allowed);
      }
    }();
    return completer.future;
  }

  Future<bool> _canLeave({
    bool keepLocked = false,
    bool allowCreating = false,
  }) async {
    if (creating && !allowCreating) return false;
    if (location.mode == ToolMode.editor) {
      return await documents.currentState?.canLeave(keepLocked: keepLocked) ??
          true;
    }
    return await captures.currentState?.canLeave() ?? true;
  }

  Future<void> _resumeInteraction() async {
    _closeGeneration++;
    _discardPendingOnLeave = false;
    if (mounted) _setWorkspaceState(() => _closeLocked = false);
    await documents.currentState?.resumeEditing();
  }
}
