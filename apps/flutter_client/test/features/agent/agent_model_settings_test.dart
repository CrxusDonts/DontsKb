import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_settings.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

const modelsPath = '/api/v1/agent/model-profiles';

class ModelSettingsApi extends ApiClient {
  ModelSettingsApi() : super(origin: Uri.parse('http://localhost'));

  static Map<String, dynamic> profile(String id, String name, bool enabled) => {
    'id': id,
    'name': name,
    'modelName': 'sample',
    'baseUrl': 'https://sample.example/v1',
    'enabled': enabled,
    'configurationVersionId': '$id-version',
    'revision': 3,
    'hasApiKey': true,
    'archived': false,
    'reasoningSummary': false,
    'options': {'maxOutputTokens': 3000, 'requestTimeoutSeconds': 90},
    'supportedEfforts': ['low', 'high'],
    'supportsVision': null,
  };
  final rows = [
    profile('default', '原默认', true),
    profile('fallback', '替代配置', true),
    profile('disabled', '已暂停配置', false),
  ];
  var defaultId = 'default';
  var catalogRevision = 8;
  bool loseFirstResponse = false;
  bool externalUpdate = false;
  final mutations = <Map<String, dynamic>>[];
  Map<String, dynamic>? archive;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => path == modelsPath
      ? {
          'items': rows.map(Map<String, dynamic>.of).toList(),
          'defaultSource': 'personal',
          'defaultProfileId': defaultId,
          'revision': catalogRevision,
        }
      : <Object>[];

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final id = path.substring(modelsPath.length + 1);
    final row = rows.singleWhere((row) => row['id'] == id);
    final body = data as Map<String, dynamic>;
    final previouslyCommitted = mutations.any(
      (value) => value['operationId'] == body['operationId'],
    );
    mutations.add(Map.of(body));
    if (previouslyCommitted) return row;
    if (externalUpdate) {
      externalUpdate = false;
      row['revision'] = 9;
      row['name'] = '另一窗口更新';
      throw const ApiException(
        message: '冲突',
        code: 'revision_conflict',
        statusCode: 409,
      );
    }
    expect(body['baseRevision'], row['revision']);
    row
      ..addAll({
        for (final key in [
          'name',
          'enabled',
          'reasoningSummary',
          'supportedEfforts',
          'supportsVision',
        ])
          key: body[key],
        'options': {
          'reasoningEffort': body['reasoningEffort'],
          'maxOutputTokens': body['maxOutputTokens'],
          'requestTimeoutSeconds': body['requestTimeoutSeconds'],
        },
      })
      ..['revision'] = (row['revision'] as int) + 1;
    catalogRevision++;
    if (loseFirstResponse) {
      loseFirstResponse = false;
      throw const ApiException(message: '结果未知');
    }
    return row;
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '$modelsPath/default/archive');
    archive = data as Map<String, dynamic>;
    rows.removeWhere((row) => row['id'] == 'default');
    defaultId = 'fallback';
    catalogRevision++;
    return {};
  }
}

Finder field(String label) => find.byWidgetPredicate(
  (widget) => widget is TextField && widget.decoration?.labelText == label,
);

Future<void> modelSettings(WidgetTester tester, ModelSettingsApi api) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(1200, 1050);
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.view.resetPhysicalSize);
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(body: AgentSettings(api: api)),
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.text('模型'));
  await tester.pumpAndSettle();
}

Future<void> press(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'archives a default model with an enabled replacement and expected revisions',
    (tester) async {
      final api = ModelSettingsApi();
      await modelSettings(tester, api);
      await press(tester, find.byTooltip('归档 原默认'));
      expect(
        tester
            .widget<ShadButton>(find.widgetWithText(ShadButton, '确认归档'))
            .onPressed,
        isNull,
      );
      final dropdown = find.descendant(
        of: find.byType(DropdownButtonFormField<String>),
        matching: find.byType(DropdownButton<String>),
      );
      expect(
        tester
            .widget<DropdownButton<String>>(dropdown)
            .items!
            .map((item) => item.value),
        ['fallback'],
      );
      await press(tester, dropdown);
      await press(tester, find.text('替代配置').last);
      await press(tester, find.text('确认归档'));
      expect(api.archive, containsPair('baseRevision', 3));
      expect(api.archive, containsPair('catalogRevision', 8));
      expect(api.archive!['replacement'], {
        'source': 'personal',
        'profileId': 'fallback',
        'expectedModelVersion': 'fallback-version',
        'expectedRevision': 3,
        'catalogRevision': 8,
      });
      expect(find.text('原默认'), findsNothing);
    },
  );

  testWidgets(
    'saves advanced options and retries an unknown result with the same payload',
    (tester) async {
      final api = ModelSettingsApi()..loseFirstResponse = true;
      await modelSettings(tester, api);
      await press(tester, find.text('替代配置'));
      await press(tester, find.text('高级设置'));
      await tester.ensureVisible(field('推理强度'));
      await tester.enterText(field('推理强度'), 'high');
      await tester.ensureVisible(field('最大输出 token'));
      await tester.enterText(field('最大输出 token'), '7777');
      await tester.ensureVisible(field('请求超时（秒）'));
      await tester.enterText(field('请求超时（秒）'), '240');
      await press(tester, find.text('保存模型'));
      expect(find.textContaining('尚未确认'), findsOneWidget);
      await press(tester, find.text('重试原保存'));
      expect(api.mutations, hasLength(2));
      expect(api.mutations.last, api.mutations.first);
      expect(api.mutations.last, containsPair('reasoningEffort', 'high'));
      expect(api.mutations.last, containsPair('maxOutputTokens', 7777));
      expect(api.mutations.last, containsPair('requestTimeoutSeconds', 240));
      expect(api.mutations.last['apiKey'], isNull);
    },
  );

  testWidgets('a revision conflict keeps input until explicitly reloading', (
    tester,
  ) async {
    final api = ModelSettingsApi()..externalUpdate = true;
    await modelSettings(tester, api);
    await press(tester, find.text('替代配置'));
    await tester.enterText(field('名称'), '正在编辑');
    await press(tester, find.text('保存模型'));
    expect(find.textContaining('输入已保留'), findsOneWidget);
    expect(tester.widget<TextField>(field('名称')).controller!.text, '正在编辑');

    await press(tester, find.text('重新读取并放弃本次修改'));
    expect(tester.widget<TextField>(field('名称')).controller!.text, '另一窗口更新');
    await tester.enterText(field('名称'), '从修订 9 更新');
    await press(tester, find.text('保存模型'));
    expect(api.mutations.last, containsPair('baseRevision', 9));
    expect(
      api.mutations.last['operationId'],
      isNot(api.mutations.first['operationId']),
    );
  });
}
