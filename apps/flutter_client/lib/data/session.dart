import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../features/agent/agent_workspace_cache.dart';
import 'api_client.dart';

abstract interface class SessionStore {
  Future<String?> read(String origin);
  Future<void> write(String origin, String token);
  Future<void> delete(String origin);
}

class KeychainSessionStore implements SessionStore {
  const KeychainSessionStore();

  static const _storage = FlutterSecureStorage(
    mOptions: MacOsOptions(
      accountName: 'com.ddonts.dontskb.flutter.session',
      usesDataProtectionKeychain: false,
    ),
    aOptions: AndroidOptions(storageNamespace: 'dontskb.flutter.sessions.v1'),
  );

  String _key(String origin) => 'opaque-bearer.v1:$origin';

  @override
  Future<String?> read(String origin) => _storage.read(key: _key(origin));

  @override
  Future<void> write(String origin, String token) =>
      _storage.write(key: _key(origin), value: token);

  @override
  Future<void> delete(String origin) => _storage.delete(key: _key(origin));
}

class Account {
  const Account({required this.id, required this.username});

  factory Account.fromJson(Object? data) {
    if (data case {'id': final String id, 'username': final String username}) {
      if (id.isNotEmpty && username.isNotEmpty) {
        return Account(id: id, username: username);
      }
    }
    throw const ApiException(message: '登录响应格式不正确。');
  }

  final String id;
  final String username;
}

class SessionController extends ChangeNotifier {
  SessionController({
    required Uri origin,
    required SessionStore store,
    Dio? dio,
  }) : // Named injection keeps the security boundary explicit at call sites.
       // ignore: prefer_initializing_formals
       _store = store {
    api = ApiClient(
      origin: origin,
      dio: dio,
      bearer: () => _token,
      onUnauthorized: _invalidate,
    );
  }

  final SessionStore _store;
  late final ApiClient api;
  String? _token;
  Account? account;
  String? error;
  bool restoring = true;
  bool busy = false;
  bool _closing = false;
  bool _clearRequired = false;
  bool reauthenticationRequired = false;
  Future<void>? _pendingClear;

  Future<void> restore() async {
    restoring = true;
    error = null;
    notifyListeners();
    final previousAccountId = account?.id;
    try {
      _token = await _store.read(api.origin);
      if (_token != null) {
        final next = Account.fromJson(await api.get('/api/v1/auth/me'));
        if (previousAccountId != null && previousAccountId != next.id) {
          AgentAssetMemoryCache.clearForApi(api);
        }
        account = next;
      } else {
        account = null;
        AgentAssetMemoryCache.clearForApi(api);
      }
    } on ApiException catch (failure) {
      _token = null;
      account = null;
      AgentAssetMemoryCache.clearForApi(api);
      if (failure.statusCode != 401) error = failure.message;
    } on Exception {
      _token = null;
      account = null;
      AgentAssetMemoryCache.clearForApi(api);
      error = '无法读取钥匙串，请检查系统授权后重试。';
    } finally {
      restoring = false;
      notifyListeners();
    }
  }

  Future<void> signIn(String username, String password) async {
    if (busy) return;
    busy = true;
    error = null;
    notifyListeners();
    try {
      await _pendingClear;
      if (_clearRequired) {
        await _store.delete(api.origin);
        _clearRequired = false;
      }
      final data = await api.post(
        '/api/v1/auth/login',
        data: {'username': username.trim(), 'password': password},
      );
      if (data
          case {
            'token': final String token,
            'tokenType': 'Bearer',
            'user': final Object user,
          }
          when token.isNotEmpty) {
        final next = Account.fromJson(user);
        if (reauthenticationRequired && next.id != account?.id) {
          throw const ApiException(message: '请使用当前工作区的账号重新登录。');
        }
        await _store.write(api.origin, token);
        // Clear any cached private asset bytes whenever signing in or
        // switching accounts so bytes never leak across sessions.
        AgentAssetMemoryCache.clearForApi(api);
        _token = token;
        account = next;
        reauthenticationRequired = false;
      } else {
        throw const ApiException(message: '登录响应格式不正确。');
      }
    } on ApiException catch (failure) {
      error = failure.message;
    } on Exception {
      error = '无法保存登录凭据，请检查钥匙串授权。';
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    if (busy) return;
    busy = true;
    _closing = true;
    error = null;
    AgentAssetMemoryCache.clearForApi(api);
    notifyListeners();
    try {
      try {
        if (_token != null) await api.post('/api/v1/auth/logout');
      } on ApiException catch (failure) {
        if (failure.statusCode != 401) {
          error = '服务端撤销失败，已尝试清除本机登录。';
        }
      }
      _token = null;
      account = null;
      reauthenticationRequired = false;
      AgentAssetMemoryCache.clearForApi(api);
      await _pendingClear;
      await _clear();
    } finally {
      _closing = false;
      busy = false;
      notifyListeners();
    }
  }

  void _invalidate(String token) {
    if (_closing || token != _token) return;
    _token = null;
    reauthenticationRequired = account != null;
    error = '登录已失效，请重新登录。';
    AgentAssetMemoryCache.clearForApi(api);
    final pending = _clear();
    _pendingClear = pending;
    unawaited(
      pending.whenComplete(() {
        if (identical(_pendingClear, pending)) _pendingClear = null;
        notifyListeners();
      }),
    );
    notifyListeners();
  }

  Future<void> _clear() async {
    try {
      await _store.delete(api.origin);
      _clearRequired = false;
    } on Exception {
      _clearRequired = true;
      error = '无法清除钥匙串，请重新登录前授权。';
    }
  }
}
