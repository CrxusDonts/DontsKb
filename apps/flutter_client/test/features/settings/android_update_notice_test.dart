import 'dart:async';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/settings/android_update_notice.dart';
import 'package:dontskb_client/platform/android_updater_bridge.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../support/device_clock.dart';

void main() {
  mockDeviceClock();
  testWidgets('checks on launch and offers each update once across restarts', (
    tester,
  ) async {
    final fixture = _Fixture(tester);
    await fixture.launch();

    expect(find.text('发现新版本 0.2.16'), findsOneWidget);
    await tester.tap(find.text('查看更新'));
    expect(fixture.openedVersion, '0.2.16');

    await fixture.restart();
    expect(fixture.bridge.checks, 1);
    expect(find.text('发现新版本 0.2.16'), findsNothing);

    fixture.now = fixture.now.add(const Duration(hours: 24));
    await fixture.resume();
    expect(fixture.bridge.checks, 2);
    expect(find.text('发现新版本 0.2.16'), findsNothing);

    fixture.bridge.nextVersion = '0.2.17';
    fixture.now = fixture.now.add(const Duration(hours: 24));
    await fixture.resume();
    expect(find.text('发现新版本 0.2.17'), findsOneWidget);
  });

  testWidgets(
    'waits for the foreground and discards a stale available result',
    (tester) async {
      final fixture = _Fixture(tester);
      final completion = Completer<void>();
      fixture.bridge.completion = completion.future;
      await fixture.launch();
      expect(fixture.bridge.checks, 1);

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      completion.complete();
      await tester.pumpAndSettle();
      expect(find.text('发现新版本 0.2.16'), findsNothing);

      fixture.bridge.clearUpdate();
      await fixture.resume();
      expect(fixture.bridge.checks, 1);
      expect(find.text('发现新版本 0.2.16'), findsNothing);
    },
  );

  testWidgets('presents a still-current deferred notice on resume', (
    tester,
  ) async {
    final fixture = _Fixture(tester);
    final completion = Completer<void>();
    fixture.bridge.completion = completion.future;
    await fixture.launch();

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    completion.complete();
    await tester.pumpAndSettle();
    expect(find.byType(SnackBar), findsNothing);

    await fixture.resume();
    expect(fixture.bridge.checks, 1);
    expect(find.text('发现新版本 0.2.16'), findsOneWidget);
  });

  testWidgets('quietly retries failed checks on a later foreground entry', (
    tester,
  ) async {
    final fixture = _Fixture(tester)..bridge.failCheck = true;
    await fixture.launch();
    expect(find.byType(SnackBar), findsNothing);

    fixture.bridge.failCheck = false;
    fixture.now = fixture.now.add(const Duration(minutes: 5));
    await fixture.restart();
    expect(fixture.bridge.checks, 1);

    fixture.now = fixture.now.add(const Duration(minutes: 10));
    await fixture.resume();
    expect(fixture.bridge.checks, 2);
    expect(find.text('发现新版本 0.2.16'), findsOneWidget);
  });

  testWidgets(
    'keeps the notice pending while General settings is unavailable',
    (tester) async {
      final fixture = _Fixture(tester)..session.account = null;
      await fixture.launch();
      expect(fixture.bridge.checks, 1);
      expect(find.byType(SnackBar), findsNothing);

      fixture.session.account = _FixtureSession.owner;
      fixture.session.changed();
      await tester.pumpAndSettle();
      expect(find.text('发现新版本 0.2.16'), findsOneWidget);
      expect(fixture.bridge.checks, 1);
    },
  );

  testWidgets('skips automatic requests when the bridge disables them', (
    tester,
  ) async {
    final fixture = _Fixture(tester)..bridge.automaticChecksSupported = false;
    await fixture.launch();
    await fixture.resume();
    expect(fixture.bridge.checks, 0);
    expect(find.byType(SnackBar), findsNothing);
  });

  testWidgets('the workspace notice opens the visible APK download control', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(430, 640);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    final dio = Dio()
      ..interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) => handler.resolve(
            Response(
              requestOptions: request,
              statusCode: 200,
              data: {
                'code': 'success',
                'data': switch (request.path) {
                  '/api/v1/settings/preferences' => {
                    'theme': 'system',
                    'documentFont': 'sans',
                    'documentWidth': 'standard',
                  },
                  _ => {'items': <Object>[]},
                },
              },
            ),
          ),
        ),
      );
    final session =
        SessionController(
            origin: Uri.parse('https://test.invalid'),
            store: _UnusedSessionStore(),
            dio: dio,
          )
          ..account = _FixtureSession.owner
          ..restoring = false;
    addTearDown(session.dispose);
    final bridge = _Bridge();
    await tester.pumpWidget(
      DontsKbApp(session: session, androidUpdaterBridge: bridge),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('查看更新'));
    await tester.pumpAndSettle();

    expect(find.text('应用更新').hitTestable(), findsOneWidget);
    expect(find.text('下载更新').hitTestable(), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

class _Fixture {
  _Fixture(this.tester) {
    addTearDown(session.dispose);
  }

  final WidgetTester tester;
  final bridge = _Bridge();
  final preferences = _Preferences();
  final session = _FixtureSession();
  DateTime now = DateTime.utc(2026, 11, 30, 10);
  String? openedVersion;

  Future<void> launch() async {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpWidget(
      MaterialApp(
        home: AndroidUpdateNotice(
          bridge: bridge,
          preferences: preferences,
          session: session,
          now: () => now,
          onOpenSettings: (version) => openedVersion = version,
          child: const Scaffold(body: Text('workspace')),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> restart() async {
    await tester.pumpWidget(const SizedBox.shrink());
    bridge.clearUpdate();
    await launch();
  }

  Future<void> resume() async {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
  }
}

class _FixtureSession extends Fake
    with ChangeNotifier
    implements SessionController {
  static const owner = Account(id: 'fixture-owner', username: 'writer');

  @override
  Account? account = owner;

  @override
  bool get reauthenticationRequired => false;

  void changed() => notifyListeners();
}

class _UnusedSessionStore extends Fake implements SessionStore {}

class _Preferences extends Fake implements SharedPreferencesAsync {
  final _values = <String, Object>{};

  @override
  Future<int?> getInt(String key) async => _values[key] as int?;

  @override
  Future<void> setInt(String key, int value) async => _values[key] = value;

  @override
  Future<List<String>?> getStringList(String key) async =>
      _values[key] as List<String>?;

  @override
  Future<void> setStringList(String key, List<String> value) async =>
      _values[key] = value;
}

class _Bridge extends Fake implements AndroidUpdaterBridge {
  @override
  bool automaticChecksSupported = true;
  bool failCheck = false;
  String nextVersion = '0.2.16';
  Future<void>? completion;
  String? _availableVersion;
  int checks = 0;

  void clearUpdate() => _availableVersion = null;

  @override
  Future<AndroidUpdateStatus> status() async {
    final available = _availableVersion;
    return AndroidUpdateStatus(
      installedVersion: '0.2.15',
      installedCode: 2015,
      phase: available == null ? 'idle' : 'available',
      received: 0,
      total: available == null ? 0 : 1024,
      available: available == null
          ? null
          : AndroidAvailableUpdate(version: available, notes: '', size: 1024),
    );
  }

  @override
  Future<AndroidUpdateStatus?> automaticCheck() async {
    checks++;
    if (failCheck) throw StateError('network unavailable');
    await completion;
    _availableVersion = nextVersion;
    return status();
  }
}
