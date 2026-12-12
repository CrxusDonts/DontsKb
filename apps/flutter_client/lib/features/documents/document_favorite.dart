import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';

typedef _Target = ({ApiClient api, String id, Object account});

/// Owns the current document's favorite state independently of toolbar layout.
class DocumentFavorite extends ChangeNotifier {
  DocumentFavorite({
    required this.currentAccount,
    required this.onWriteUnconfirmed,
    this.onWriteConfirmed,
  });

  final Object? Function() currentAccount;
  final VoidCallback onWriteUnconfirmed;
  final void Function(ApiClient, Object)? onWriteConfirmed;
  final _writes = <_Target, Future<bool>>{};
  _Target? _target;
  int _generation = 0;

  bool? value;
  bool busy = false;

  Future<void> select(ApiClient api, String? id) async {
    final account = currentAccount();
    final target = id == null || account == null
        ? null
        : (api: api, id: id, account: account);
    if (_target == target) return;
    _target = target;
    ++_generation;
    value = null;
    busy = false;
    await activate();
  }

  Future<void> activate() async {
    final target = _target;
    if (target == null || busy || currentAccount() != target.account) return;
    final generation = _generation;
    bool current() =>
        generation == _generation && currentAccount() == target.account;
    final previous = value;
    busy = true;
    notifyListeners();
    try {
      final confirmed = previous == null
          ? await (_writes[target] ?? _read(target))
          : await _write(target, !previous);
      if (current()) value = confirmed;
    } catch (_) {
      if (current()) {
        value = null;
        if (previous != null) onWriteUnconfirmed();
      }
    } finally {
      if (_generation == generation) {
        if (!current()) value = null;
        busy = false;
        notifyListeners();
      }
    }
  }

  Future<bool> _read(_Target target) async {
    final nav = await target.api.get('/api/v1/navigation');
    if (nav case {'favorites': final List favorites}) {
      return favorites.any((row) => row is Map && row['id'] == target.id);
    }
    throw const FormatException('收藏列表响应无效。');
  }

  Future<bool> _write(_Target target, bool next) {
    return _writes.putIfAbsent(target, () async {
      try {
        final receipt = await target.api.put(
          '/api/v1/documents/${target.id}/favorite',
          data: {'favorite': next},
        );
        if (receipt
            case {'documentId': final String id, 'favorite': final bool value}
            when id == target.id) {
          onWriteConfirmed?.call(target.api, target.account);
          return value;
        }
        throw const FormatException('收藏回执无效。');
      } finally {
        _writes.remove(target);
      }
    });
  }

  @override
  void dispose() {
    _generation++;
    _target = null;
    super.dispose();
  }
}
