import 'dart:async';

import 'package:flutter/widgets.dart';

import '../../data/api_client.dart';
import 'capture_detail_requests.dart';
import 'capture_repository.dart';

/// Owns the selected card, title and entry edits, and detail polling.
class CaptureDetailEditor extends ChangeNotifier {
  CaptureDetailEditor({
    required this._repository,
    required this._currentScope,
    required ApiClient Function() currentApi,
    required this._isInboxBusy,
    required this._confirmDiscard,
    required this._reportError,
    required this._refreshInbox,
    required this._onOpened,
    required this._onUpdated,
    required this._onSettled,
  }) {
    _requests = CaptureDetailRequests(
      repository: _repository,
      currentScope: _currentScope,
      currentApi: currentApi,
      currentDetail: () => _card,
      isBusy: () => busy,
    );
    titleFocus.addListener(_onTitleFocus);
  }

  final CaptureRepository _repository;
  final Object? Function() _currentScope;
  final bool Function() _isInboxBusy;
  final Future<bool> Function() _confirmDiscard;
  final ValueChanged<String?> _reportError;
  final Future<void> Function() _refreshInbox;
  final ValueChanged<CaptureCard> _onOpened, _onUpdated;
  final VoidCallback _onSettled;
  late final CaptureDetailRequests _requests;

  final entry = TextEditingController();
  final tag = TextEditingController();
  final title = TextEditingController();
  final titleFocus = FocusNode();
  final tagFocus = FocusNode();

  CaptureCard? _card;
  ({String id, String message})? _readFailure;
  String _confirmedTitle = '';
  String? _titleProblem;
  bool _titleConflict = false, _titleSaved = false;
  Future<bool>? _titleWrite;
  bool _saving = false, _entrySaving = false, _disposed = false;
  bool _linkReader = true;
  String? _activeImageId;

  CaptureCard? get card => _card;
  String? get openingId => _requests.openingId;
  String? get selectedId =>
      _card?['id'] as String? ?? openingId ?? _readFailure?.id;
  String? get readError => _readFailure?.message;
  bool get busy => _saving || _isInboxBusy();
  bool get linkReader => _linkReader;
  String? get activeImageId => _activeImageId;
  bool get entrySaving => _entrySaving;
  bool get titleSaving => _titleWrite != null;
  String? get titleProblem => _titleProblem;
  bool get titleSaved => _titleSaved;
  bool get titleConflict => _titleConflict;
  bool get titleDirty => title.text.trim() != _confirmedTitle;
  bool get hasInput =>
      titleDirty || entry.text.trim().isNotEmpty || tag.text.trim().isNotEmpty;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  void _change(VoidCallback update) {
    if (_disposed) return;
    update();
    _notify();
  }

  void selectImage(String? id) => _change(() => _activeImageId = id);

  void toggleLinkReader(bool value) => _change(() => _linkReader = value);

  void titleChanged() {
    if (!_titleConflict && (_titleSaved || _titleProblem != null)) {
      _change(() {
        _titleSaved = false;
        _titleProblem = null;
      });
    }
  }

  void clearInputDraft() {
    entry.clear();
    tag.clear();
  }

  void clear() => _change(() {
    _requests.invalidate();
    _readFailure = null;
    _card = null;
    _activeImageId = null;
    _resetTitle('');
  });

  void startPolling() => _requests.poll((before, fresh) {
    apply(fresh);
    _onUpdated(fresh);
  });

  Future<bool> allowDeparture({bool clearInput = true}) async {
    if (!await saveTitleBeforeDeparture() || _disposed || busy) return false;
    if (!hasInput) return true;
    if (!await _confirmDiscard() || _disposed) return false;
    if (clearInput) {
      clearInputDraft();
    }
    return true;
  }

  static bool isComposing(TextEditingController controller) {
    final range = controller.value.composing;
    return range.isValid && !range.isCollapsed;
  }

  static String _serverTitle(Map<String, dynamic> card) =>
      (card['title'] as String? ?? '').trim();

  void _resetTitle(String confirmed, {bool saved = false}) {
    _confirmedTitle = confirmed;
    if (title.text != confirmed || isComposing(title)) {
      title.value = TextEditingValue(
        text: confirmed,
        selection: TextSelection.collapsed(offset: confirmed.length),
      );
    }
    _titleProblem = null;
    _titleConflict = false;
    _titleSaved = saved;
  }

  void apply(CaptureCard card) {
    if (_disposed) return;
    if (!titleDirty &&
        !isComposing(title) &&
        !titleFocus.hasFocus &&
        _confirmedTitle != _serverTitle(card)) {
      _resetTitle(_serverTitle(card));
    }
    _card = card;
    _notify();
  }

  void _onTitleFocus() {
    if (titleFocus.hasFocus || isComposing(title)) return;
    final card = _card;
    if (card != null && !titleDirty && _confirmedTitle != _serverTitle(card)) {
      _change(() => _resetTitle(_serverTitle(card)));
    } else if (_titleProblem == null) {
      unawaited(saveTitle());
    }
  }

  void commitTitle() {
    if (isComposing(title)) return;
    titleFocus.unfocus();
    unawaited(saveTitle());
  }

  void cancelTitleEdit() {
    titleFocus.unfocus();
    _change(() => _resetTitle(_confirmedTitle));
  }

  Future<bool> saveTitleBeforeDeparture() async {
    if (_titleWrite case final write?) return write;
    if (isComposing(title)) return false;
    if (!titleDirty || _titleProblem != null) return true;
    return saveTitle();
  }

  Future<bool> saveTitle() {
    if (_titleWrite case final write?) return write;
    final card = _card;
    if (_disposed || card == null || !titleDirty) return Future.value(true);
    if (busy ||
        _titleConflict ||
        isComposing(title) ||
        card['trashedAt'] != null) {
      return Future.value(false);
    }
    if (_serverTitle(card) != _confirmedTitle) {
      _markTitleConflict();
      return Future.value(false);
    }
    final scope = _currentScope();
    if (scope == null) {
      return Future.value(false);
    }
    final value = title.text.trim();
    final write = _writeTitle(card, value, scope).whenComplete(() {
      _titleWrite = null;
      _notify();
    });
    _titleWrite = write;
    return write;
  }

  void _markTitleConflict() => _change(() {
    _titleConflict = true;
    _titleProblem = '卡片标题已更新，请读取最新版本后重试。';
  });

  Future<bool> _writeTitle(
    Map<String, dynamic> card,
    String value,
    Object? scope,
  ) async {
    final id = card['id'] as String;
    bool current() =>
        !_disposed && _card?['id'] == id && _currentScope() == scope;
    _change(() {
      _saving = true;
      _titleSaved = false;
      _titleProblem = null;
    });
    try {
      final result = await _repository.mutate('PATCH', id, '', {
        if (value.isEmpty) 'clearTitle': true else 'title': value,
        'baseRevision': card['revision'],
      });
      if (!current()) return false;
      _change(() {
        _card = result;
        _resetTitle(_serverTitle(result), saved: true);
      });
      await _refreshInbox();
      return current();
    } catch (failure) {
      if (current()) {
        if (failure is ApiException && failure.statusCode == 409) {
          _markTitleConflict();
        } else {
          _change(() => _titleProblem = '标题保存失败，请重试。');
        }
      }
      return false;
    } finally {
      if (!_disposed) _change(() => _saving = false);
    }
  }

  Future<void> readLatestTitle() async {
    final id = _card?['id'] as String?;
    final scope = _currentScope();
    if (id == null || busy || (scope == null)) {
      return;
    }
    _change(() => _saving = true);
    try {
      final latest = await _repository.get(id);
      if (_disposed || _card?['id'] != id || _currentScope() != scope) {
        return;
      }
      _change(() {
        _card = latest;
        _confirmedTitle = _serverTitle(latest);
        _titleConflict = false;
        _titleProblem = titleDirty ? '已读取最新版本，输入已保留，请确认后保存。' : null;
      });
      startPolling();
    } catch (_) {
      if (!_disposed) _change(() => _titleProblem = '读取最新版本失败，请重试。');
    } finally {
      if (!_disposed) _change(() => _saving = false);
    }
  }

  Future<void> open(String id) async {
    if (openingId == id) return;
    if (_card?['id'] == id && (hasInput || busy)) return;
    if (_card != null && _card?['id'] != id && !await allowDeparture()) {
      return;
    }
    if (_disposed) return;
    await _requests.open(
      id,
      onOpening: () {
        if (_card?['id'] != id) _activeImageId = null;
        _change(() {
          _card = null;
          _readFailure = null;
          _resetTitle('');
          _reportError(null);
        });
      },
      onOpened: (value) {
        _change(() {
          _card = value;
          _resetTitle(_serverTitle(value));
          _linkReader = true;
        });
        startPolling();
        _onOpened(value);
      },
      onError: (failure) => _readFailure = (id: id, message: '读取卡片失败：$failure'),
      onSettled: () {
        _notify();
        _onSettled();
      },
    );
  }

  Future<void> addEntry() async {
    final id = _card?['id'] as String?;
    final value = entry.text.trim();
    if (id == null || value.isEmpty || busy) return;
    _change(() {
      _saving = true;
      _entrySaving = true;
      _reportError(null);
    });
    try {
      final result = await _repository.mutate('POST', id, '/entries', {
        'body': value,
      });
      if (_disposed) return;
      if (_card?['id'] == id) {
        apply(result);
        if (entry.text.trim() == value) entry.clear();
      }
      await _refreshInbox();
    } catch (e) {
      if (!_disposed) _reportError('追记结果未确认，请刷新核对后重试：$e');
    } finally {
      if (!_disposed) {
        _change(() {
          _saving = false;
          _entrySaving = false;
        });
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _requests.dispose();
    titleFocus.removeListener(_onTitleFocus);
    titleFocus.dispose();
    tagFocus.dispose();
    title.dispose();
    entry.dispose();
    tag.dispose();
    super.dispose();
  }
}
