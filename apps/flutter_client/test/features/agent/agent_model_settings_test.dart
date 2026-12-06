import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_settings.dart';
import 'package:dontskb_client/features/agent/agent_model_profiles.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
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
    'providerId': 'service',
    'enabled': enabled,
    'configurationVersionId': '$id-version',
    'revision': 3,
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
  bool staleProvidersOnce = false;
  final savedProviders = <Map<String, dynamic>>[];
  String expectedProviderApiKey = 'fixture-only';
  String expectedProviderBaseUrl = 'https://generativelanguage.googleapis.com';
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
      : path.endsWith('/model-providers')
      ? {
          'revision': staleProvidersOnce
              ? (() {
                  staleProvidersOnce = false;
                  return catalogRevision - 1;
                })()
              : catalogRevision,
          'items': [
            ...savedProviders,
            {
              'id': 'service',
              'name': '示例服务商',
              'baseUrl': 'https://sample.example/v1',
              'apiStyle': 'responses',
              'revision': 1,
              'archived': false,
              'useProxy': false,
              'hasApiKey': true,
            },
          ],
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
          'contextWindowTokens': body['contextWindowTokens'],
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
    if (path == agentModelProvidersPath) {
      final input = Map<String, dynamic>.from(data as Map);
      expect(input.remove('apiKey'), expectedProviderApiKey);
      expect(input['baseUrl'], expectedProviderBaseUrl);
      final provider = {
        ...input,
        'id': input['apiStyle'] == 'gemini' ? 'gemini' : 'openai',
        'revision': 1,
        'archived': false,
        'hasApiKey': true,
      };
      savedProviders.add(provider);
      catalogRevision++;
      return provider;
    }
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
  test('editing a model preserves automatic and historical output caps', () {
    final profile = ModelSettingsApi.profile('a', '模型', true);
    expect(agentModelProfileBody(null)['maxOutputTokens'], isNull);
    expect(agentModelProfileBody(null)['contextWindowTokens'], isNull);
    expect(agentModelProfileBody(profile)['maxOutputTokens'], 3000);
    expect(agentModelProfileBody(profile)['contextWindowTokens'], isNull);
    profile['options'] = {
      ...profile['options'],
      'outputCapSource': 'model_default',
      'contextWindowTokens': 200000,
    };
    expect(agentModelProfileBody(profile)['maxOutputTokens'], isNull);
    expect(agentModelProfileBody(profile)['contextWindowTokens'], 200000);
  });

  test(
    'rereads both catalogs when provider and model revisions differ',
    () async {
      final api = ModelSettingsApi()..staleProvidersOnce = true;
      final catalog = await readAgentModelCatalog(api);
      expect(catalog.revision, 8);
      expect(catalog.forPicker()['items'].first['providerName'], '示例服务商');
    },
  );
  testWidgets(
    'saves a Gemini provider and opens a model without requesting its key again',
    (tester) async {
      final api = ModelSettingsApi();
      await modelSettings(tester, api);
      await press(tester, find.text('添加服务商'));
      await tester.enterText(field('服务商名称'), 'Google 服务');
      await press(
        tester,
        find.byKey(const ValueKey('agent-provider-api-style')),
      );
      await press(tester, find.text('Google Gemini').last);
      await tester.enterText(field('API Key'), 'fixture-only');
      await press(tester, find.text('通过 Cloudflare 出站代理'));
      await press(tester, find.text('保存服务商'));
      expect(api.savedProviders.single['useProxy'], true);
      expect(api.savedProviders.single['apiStyle'], 'gemini');
      await press(tester, find.text('添加模型').first);
      expect(find.text('服务商 · Google 服务'), findsOneWidget);
      expect(field('API Key'), findsNothing);
      await press(tester, find.text('高级设置'));
      final summarySwitch = find.byKey(
        const ValueKey('agent-model-reasoning-summary-switch'),
      );
      expect(summarySwitch, findsOneWidget);
      expect(tester.widget<ShadSwitch>(summarySwitch).enabled, isFalse);

      // Typing a Gemini thinking model unlocks reasoningSummary (defaulting to true), auto-preview, and preset Chips.
      await tester.enterText(field('模型标识'), 'gemini-3.1-pro');
      await tester.pumpAndSettle();
      expect(tester.widget<ShadSwitch>(summarySwitch).enabled, isTrue);
      expect(tester.widget<ShadSwitch>(summarySwitch).value, isTrue);
      expect(find.text('自动识别：低 / 中 / 高'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-effort-preset-lmh')),
        findsOneWidget,
      );

      // Switching to an explicit non-reasoning Gemini model disables thinking controls again.
      await tester.enterText(field('模型标识'), 'gemini-2.0-flash');
      await tester.pumpAndSettle();
      expect(tester.widget<ShadSwitch>(summarySwitch).enabled, isFalse);
      expect(tester.widget<ShadSwitch>(summarySwitch).value, isFalse);
      expect(
        find.byKey(const ValueKey('agent-model-effort-preview')),
        findsOneWidget,
      );
      expect(
        tester
            .widget<Text>(
              find.byKey(const ValueKey('agent-model-effort-preview')),
            )
            .data,
        '当前模型不支持思考强度配置',
      );
    },
  );

  testWidgets(
    'shows outbound proxy switch for official api.openai.com Responses provider and hides it for compatible hosts',
    (tester) async {
      final api = ModelSettingsApi()
        ..expectedProviderApiKey = 'sk-synthetic'
        ..expectedProviderBaseUrl = 'https://api.openai.com/v1';
      await modelSettings(tester, api);
      await press(tester, find.text('添加服务商'));
      await tester.enterText(field('服务商名称'), 'OpenAI Official');

      // OpenAI-compatible third-party host does not show the outbound proxy toggle.
      await tester.enterText(
        field('API 基础地址'),
        'https://openrouter.ai/api/v1',
      );
      await tester.pumpAndSettle();
      expect(find.text('通过 Cloudflare 出站代理'), findsNothing);

      // Official api.openai.com unlocks the toggle.
      await tester.enterText(
        field('API 基础地址'),
        'https://api.openai.com/v1',
      );
      await tester.pumpAndSettle();
      expect(find.text('通过 Cloudflare 出站代理'), findsOneWidget);
      await press(tester, find.text('通过 Cloudflare 出站代理'));

      // Switching away resets useProxy so stale state cannot leak.
      await tester.enterText(
        field('API 基础地址'),
        'https://api.deepseek.com/v1',
      );
      await tester.pumpAndSettle();
      expect(find.text('通过 Cloudflare 出站代理'), findsNothing);

      await tester.enterText(
        field('API 基础地址'),
        'https://api.openai.com/v1',
      );
      await tester.pumpAndSettle();
      expect(
        tester.widget<SwitchListTile>(find.byType(SwitchListTile)).value,
        isFalse,
      );
      await press(tester, find.text('通过 Cloudflare 出站代理'));

      await tester.enterText(field('API Key'), 'sk-synthetic');
      await press(tester, find.text('保存服务商'));
      expect(api.savedProviders.single['apiStyle'], 'responses');
      expect(api.savedProviders.single['baseUrl'], 'https://api.openai.com/v1');
      expect(api.savedProviders.single['useProxy'], true);
    },
  );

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
      final dropdown = find.byKey(
        const ValueKey('agent-model-archive-replacement'),
      );
      expect(
        tester
            .widget<KbSelect<String>>(dropdown)
            .options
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
      final defaultEffortSelect = find.byKey(
        const ValueKey('agent-model-default-effort'),
      );
      await press(tester, defaultEffortSelect);
      await press(tester, find.text('高').last);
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
      expect(api.mutations.last.containsKey('apiKey'), isFalse);
      expect(api.mutations.last.containsKey('baseUrl'), isFalse);
      expect(api.mutations.last['providerId'], 'service');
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

  testWidgets(
    'validates, tracks dirty state, saves, and displays contextWindowTokens',
    (tester) async {
      final api = ModelSettingsApi();
      await modelSettings(tester, api);
      await press(tester, find.text('替代配置'));
      await press(tester, find.text('高级设置'));

      final windowField = field('上下文窗口（tokens）');
      expect(windowField, findsOneWidget);
      final decoration = tester.widget<TextField>(windowField).decoration!;
      expect(decoration.hintText, '留空自动（按模型推断）');
      expect(
        decoration.helperText,
        '如 128000 / 200000；达到约 75%~80% 或超限时自动压缩上下文',
      );

      // Below minimum range (< 8192)
      await tester.ensureVisible(windowField);
      await tester.enterText(windowField, '4096');
      await press(tester, find.text('保存模型'));
      expect(find.text('上下文窗口须为 8192–4000000 的整数。'), findsOneWidget);
      expect(api.mutations, isEmpty);

      // Above maximum range (> 4000000)
      await tester.enterText(windowField, '5000000');
      await press(tester, find.text('保存模型'));
      expect(find.text('上下文窗口须为 8192–4000000 的整数。'), findsOneWidget);

      // Must exceed effective default maxOutputTokens (16384) when output cap is blank
      await tester.ensureVisible(field('最大输出 token'));
      await tester.enterText(field('最大输出 token'), '');
      await tester.ensureVisible(windowField);
      await tester.enterText(windowField, '16384');
      await press(tester, find.text('保存模型'));
      expect(find.textContaining('须大于最大输出 token（当前有效值 16384）'), findsOneWidget);

      // Must exceed explicit maxOutputTokens
      await tester.ensureVisible(field('最大输出 token'));
      await tester.enterText(field('最大输出 token'), '32000');
      await tester.ensureVisible(windowField);
      await tester.enterText(windowField, '32000');
      await press(tester, find.text('保存模型'));
      expect(find.textContaining('须大于最大输出 token（当前有效值 32000）'), findsOneWidget);

      // Dirty check prompts when closing with edited contextWindowTokens
      await press(tester, find.text('取消'));
      expect(find.text('放弃本次编辑？'), findsOneWidget);
      await press(tester, find.text('继续编辑'));

      // Valid contextWindowTokens saves and renders in model row
      await tester.ensureVisible(windowField);
      await tester.enterText(windowField, '200000');
      await press(tester, find.text('保存模型'));
      expect(api.mutations, hasLength(1));
      expect(api.mutations.single, containsPair('contextWindowTokens', 200000));
      expect(find.textContaining('上下文 200k'), findsOneWidget);

      // Clearing contextWindowTokens submits null
      await press(tester, find.text('替代配置'));
      await press(tester, find.text('高级设置'));
      expect(tester.widget<TextField>(windowField).controller!.text, '200000');
      await tester.ensureVisible(windowField);
      await tester.enterText(windowField, '');
      await press(tester, find.text('保存模型'));
      expect(api.mutations, hasLength(2));
      expect(api.mutations.last, containsPair('contextWindowTokens', isNull));
    },
  );
}
