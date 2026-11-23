import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:dontskb_client/features/settings/tool_service_settings.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/settings/tool_service.dart';

class FakeServiceApi extends ApiClient {
  FakeServiceApi() : super(origin: Uri.parse('https://example.com'));
  final bodies = <Map<String, dynamic>>[];
  bool fail = true;
  bool conflict = false;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => {
    'provider': 'tavily',
    'revision': 2,
    'enabled': false,
    'credentialConfigured': true,
    'credentialStorageReady': true,
    'available': false,
    'templateId': null,
    'allowInternet': false,
  };
  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    bodies.add(Map<String, dynamic>.from(data as Map));
    if (conflict) {
      conflict = false;
      throw const ApiException(
        message: 'conflict',
        statusCode: 409,
        code: 'revision_conflict',
      );
    }
    if (fail) {
      fail = false;
      throw const ApiException(message: 'network');
    }
    return {
      'provider': 'tavily',
      'revision': 3,
      'enabled': true,
      'credentialConfigured': true,
      'credentialStorageReady': true,
      'available': true,
      'templateId': null,
      'allowInternet': false,
    };
  }
}

void main() {
  test(
    'uncertain save retries identical operation and preserves key',
    () async {
      final api = FakeServiceApi();
      final session = ToolServiceSession(
        api,
        'tavily',
        operationId: () => 'op',
      );
      await session.load();
      session.enabled = true;
      session.apiKey = 'synthetic';
      await expectLater(session.save(), throwsA(isA<UnconfirmedServiceSave>()));
      expect(session.apiKey, 'synthetic');
      await session.save();
      expect(api.bodies[0], api.bodies[1]);
      expect(session.apiKey, isEmpty);
    },
  );
  test(
    'revision conflict retains draft until latest version is read',
    () async {
      final api = FakeServiceApi()
        ..fail = false
        ..conflict = true;
      final session = ToolServiceSession(
        api,
        'tavily',
        operationId: () => 'op',
      );
      await session.load();
      session.enabled = true;
      session.apiKey = 'synthetic';
      await expectLater(
        session.save(),
        throwsA(isA<ServiceRevisionConflict>()),
      );
      expect(session.apiKey, 'synthetic');
      expect(session.conflict, isTrue);
      await session.load(preserve: true);
      expect(session.apiKey, 'synthetic');
      expect(session.conflict, isFalse);
      await session.save();
      expect(api.bodies.length, 2);
    },
  );
  testWidgets('service form preserves input after a failed save and retries', (
    tester,
  ) async {
    final api = FakeServiceApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(child: ToolServiceSettings(api: api)),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tavily 网页搜索'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('tool-service-key-tavily')),
      'synthetic',
    );
    await tester.tap(find.byKey(const ValueKey('tool-service-enable-tavily')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('保存'));
    await tester.pumpAndSettle();
    expect(find.textContaining('保存结果尚未确认'), findsOneWidget);
    await tester.tap(find.text('保存'));
    await tester.pumpAndSettle();
    expect(api.bodies[0], api.bodies[1]);
    expect(find.text('已保存配置，未测试服务连通性。'), findsOneWidget);
  });
}
