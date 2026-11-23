import 'dart:async';

import 'package:flutter/foundation.dart';

import 'api_client.dart';

enum AccountPreferencesStatus { reading, saving, saved, failed }

class AccountPreferences extends ChangeNotifier {
  AccountPreferences(this.api, {this.canRequest});

  final ApiClient api;
  final bool Function()? canRequest;
  static const _path = '/api/v1/settings/preferences';

  Map<String, dynamic>? _confirmed;
  Map<String, String> _inFlight = {}, _pending = {};
  int _generation = 0, _editSequence = 0;
  Future<void>? _reading;
  bool _saving = false, _disposed = false, _active = true;
  String? _owner;
  AccountPreferencesStatus status = AccountPreferencesStatus.reading;
  String? error;

  bool get ready => _confirmed != null;
  bool get hasPendingEdits => _inFlight.isNotEmpty || _pending.isNotEmpty;
  Map<String, dynamic>? get values =>
      _confirmed == null ? null : {..._confirmed!, ..._inFlight, ..._pending};

  bool get _authorized => !_disposed && _active && (canRequest?.call() ?? true);
  bool _current(int generation) => !_disposed && _generation == generation;

  void bindOwner(String? owner) {
    if (owner == _owner && _active == (owner != null)) return;
    _owner = owner;
    _active = owner != null;
    _generation++;
    _confirmed = null;
    _inFlight = {};
    _pending = {};
    _reading = null;
    _saving = false;
    _publish(AccountPreferencesStatus.reading);
    if (_active) unawaited(load());
  }

  void _publish(AccountPreferencesStatus next, [String? message]) {
    status = next;
    error = message;
    if (!_disposed) notifyListeners();
  }

  Map<String, dynamic> _validated(Object? response) {
    if (response
        case {
          'theme': String theme,
          'documentFont': String font,
          'documentWidth': String width,
        }
        when const {'system', 'light', 'dark'}.contains(theme) &&
            const {'sans', 'serif'}.contains(font) &&
            const {'standard', 'wide'}.contains(width)) {
      return {'theme': theme, 'documentFont': font, 'documentWidth': width};
    }
    throw const FormatException('偏好响应无效。');
  }

  Future<void> load({bool refresh = false}) async {
    if (!_authorized || _saving || hasPendingEdits || (ready && !refresh)) {
      return;
    }
    if (_reading case final active?) return active;
    final read = _read(_generation, _editSequence);
    _reading = read;
    try {
      await read;
    } finally {
      if (identical(_reading, read)) _reading = null;
    }
  }

  Future<void> _read(int generation, int editSequence) async {
    bool current() => _current(generation) && _editSequence == editSequence;
    _publish(AccountPreferencesStatus.reading);
    try {
      final result = _validated(await api.get(_path));
      if (!current()) return;
      _confirmed = result;
      _publish(AccountPreferencesStatus.saved);
    } on Exception {
      if (current()) {
        _publish(AccountPreferencesStatus.failed, '无法读取账号偏好。');
      }
    }
  }

  Future<void> update(String field, String value) async {
    if (!_authorized || !ready || values?[field] == value) return;
    _editSequence++;
    _pending[field] = value;
    if (_saving) {
      _publish(AccountPreferencesStatus.saving);
    } else {
      await _save();
    }
  }

  Future<void> retry() => hasPendingEdits ? _save() : load(refresh: true);

  Future<void> _save() async {
    if (!_authorized || _saving || _pending.isEmpty) return;
    final generation = _generation;
    _saving = true;
    String? failure;
    try {
      while (_current(generation) && _pending.isNotEmpty) {
        if (!_authorized) {
          failure = '重新登录后可重试保存。';
          return;
        }
        _inFlight = _pending;
        _pending = {};
        _publish(AccountPreferencesStatus.saving);
        if (!_current(generation)) return;
        try {
          final result = _validated(await api.patch(_path, data: _inFlight));
          if (!_current(generation)) return;
          _confirmed = result;
          _inFlight = {};
        } on Exception {
          if (_current(generation)) {
            _pending = {..._inFlight, ..._pending};
            _inFlight = {};
            failure = '修改尚未同步到账号。';
          }
          return;
        }
      }
    } finally {
      if (_current(generation)) {
        _saving = false;
        _publish(
          failure == null
              ? AccountPreferencesStatus.saved
              : AccountPreferencesStatus.failed,
          failure,
        );
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
