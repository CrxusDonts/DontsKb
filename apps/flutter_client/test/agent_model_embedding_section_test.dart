import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_embedding_api.dart';
import 'package:dontskb_client/features/agent/agent_model_embedding_section.dart';
import 'package:dontskb_client/features/agent/agent_model_profiles.dart';
import 'package:dontskb_client/features/agent/agent_settings.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

const _openRouterId = '11111111-1111-4111-8111-111111111111';
const _geminiId = '22222222-2222-4222-8222-222222222222';
const _archivedId = '33333333-3333-4333-8333-333333333333';

List<Map<String, dynamic>> _sampleProviders() => <Map<String, dynamic>>[
  {
    'id': _openRouterId,
    'name': 'OpenRouter',
    'apiStyle': 'responses',
    'baseUrl': 'https://openrouter.ai/api/v1',
    'revision': 1,
    'archived': false,
    'useProxy': false,
    'hasApiKey': true,
  },
  {
    'id': _geminiId,
    'name': 'Google Gemini',
    'apiStyle': 'gemini',
    'baseUrl': 'https://generativelanguage.googleapis.com',
    'revision': 2,
    'archived': false,
    'useProxy': true,
    'hasApiKey': true,
  },
  {
    'id': _archivedId,
    'name': '已归档服务商',
    'apiStyle': 'responses',
    'baseUrl': 'https://archived.example/v1',
    'revision': 1,
    'archived': true,
    'useProxy': false,
    'hasApiKey': true,
  },
];

class _FakeEmbeddingApi extends ApiClient {
  _FakeEmbeddingApi({Map<String, dynamic>? initialEmbedding})
    : embeddingView =
          initialEmbedding ??
          <String, dynamic>{
            'enabled': false,
            'providerId': null,
            'providerName': null,
            'providerApiStyle': null,
            'providerAvailable': false,
            'modelName': null,
            'dimensions': null,
            'revision': 3,
            'status': {
              'state': 'disabled',
              'indexedMemories': 0,
              'totalMemories': 12,
              'indexedEpisodes': 0,
              'totalEpisodes': 8,
              'activeDimensions': null,
              'lastErrorCode': null,
            },
          },
      super(origin: Uri.parse('http://localhost'));

  Map<String, dynamic> embeddingView;
  final List<Map<String, dynamic>> testRequests = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> saveRequests = <Map<String, dynamic>>[];
  Map<String, dynamic> nextTestResponse = <String, dynamic>{
    'ok': true,
    'dimensions': 1536,
    'latencyMs': 85,
    'errorCode': null,
  };
  bool conflictNextSave = false;
  bool loseNextSave = false;

  final List<Map<String, dynamic>> memories = <Map<String, dynamic>>[
    {
      'id': 'mem-1',
      'topic': '周报格式',
      'scope': '周报',
      'content': '写周报时先列风险与阻塞项',
      'status': 'active',
      'revision': 1,
    },
    {
      'id': 'mem-2',
      'topic': '代码评审',
      'scope': '技术博客',
      'content': 'SQL 示例默认使用 PostgreSQL 语法',
      'status': 'active',
      'revision': 2,
    },
    {
      'id': 'mem-3',
      'topic': '写作风格',
      'scope': null,
      'content': '保持结论先行、段落简洁',
      'status': 'pending',
      'revision': 1,
    },
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    return switch (path) {
      agentEmbeddingSettingsPath => Map<String, dynamic>.of(embeddingView),
      agentModelProvidersPath => {
        'revision': 4,
        'items': _sampleProviders()
            .where((provider) => provider['archived'] != true)
            .toList(),
      },
      agentModelProfilesPath => {
        'revision': 4,
        'defaultSource': 'personal',
        'defaultProfileId': 'chat-default',
        'items': [
          {
            'id': 'chat-default',
            'name': '主对话模型',
            'modelName': 'gemini-2.5-pro',
            'providerId': _geminiId,
            'enabled': true,
            'configurationVersionId': 'v1',
            'revision': 1,
            'archived': false,
            'reasoningSummary': true,
            'options': {'requestTimeoutSeconds': 120},
            'supportedEfforts': ['low', 'high'],
            'supportsVision': true,
          },
        ],
      },
      '/api/v1/agent/memories' =>
        memories.map(Map<String, dynamic>.of).toList(),
      '/api/v1/agent/memory-settings' => {'enabled': true, 'revision': 2},
      '/api/v1/agent/skills' => <Object>[],
      '/api/v1/settings/preferences' => {
        'theme': 'system',
        'documentFont': 'sans',
        'documentWidth': 'standard',
      },
      _ => <Object>[],
    };
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, agentEmbeddingSettingsTestPath);
    testRequests.add(Map<String, dynamic>.from(data as Map));
    return Map<String, dynamic>.of(nextTestResponse);
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, agentEmbeddingSettingsPath);
    final body = Map<String, dynamic>.from(data as Map);
    saveRequests.add(body);
    if (conflictNextSave) {
      conflictNextSave = false;
      embeddingView = {
        ...embeddingView,
        'enabled': true,
        'providerId': _openRouterId,
        'providerName': 'OpenRouter',
        'providerApiStyle': 'responses',
        'providerAvailable': true,
        'modelName': 'openai/text-embedding-3-small',
        'dimensions': 1024,
        'revision': 7,
        'status': {
          'state': 'ready',
          'indexedMemories': 12,
          'totalMemories': 12,
          'indexedEpisodes': 8,
          'totalEpisodes': 8,
          'activeDimensions': 1024,
          'lastErrorCode': null,
        },
      };
      throw const ApiException(
        message: '修订冲突',
        code: 'revision_conflict',
        statusCode: 409,
      );
    }
    if (loseNextSave) {
      loseNextSave = false;
      throw const ApiException(message: '网络中断');
    }
    final provider = _sampleProviders()
        .where((p) => p['id'] == body['providerId'])
        .firstOrNull;
    final enabled = body['enabled'] == true;
    embeddingView = {
      'enabled': enabled,
      'providerId': body['providerId'],
      'providerName': provider?['name'],
      'providerApiStyle': provider?['apiStyle'],
      'providerAvailable': provider != null && provider['archived'] != true,
      'modelName': body['modelName'],
      'dimensions': body['dimensions'],
      'revision': (body['baseRevision'] as int) + 1,
      'status': {
        'state': enabled ? 'indexing' : 'disabled',
        'indexedMemories': enabled ? 4 : 0,
        'totalMemories': 12,
        'indexedEpisodes': enabled ? 2 : 0,
        'totalEpisodes': 8,
        'activeDimensions': body['dimensions'] ?? (enabled ? 1536 : null),
        'lastErrorCode': null,
      },
    };
    return Map<String, dynamic>.of(embeddingView);
  }
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  group('AgentModelEmbeddingSection', () {
    testWidgets(
      'loads non-archived providers and displays embedding controls without credential inputs',
      (tester) async {
        final api = _FakeEmbeddingApi();
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: AgentModelEmbeddingSection(
                  api: api,
                  providers: _sampleProviders(),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('向量模型（语义检索）'), findsOneWidget);
        expect(find.text('未启用'), findsOneWidget);
        expect(find.text('记忆 0/12 · 历史任务 0/8'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('agent-embedding-enabled-switch')),
          findsOneWidget,
        );
        final providerSelect = tester.widget<KbSelect<String>>(
          find.byKey(const ValueKey('agent-embedding-provider-select')),
        );
        expect(providerSelect.options.map((option) => option.value), [
          _openRouterId,
          _geminiId,
        ]);
        expect(
          find.byKey(const ValueKey('agent-embedding-model-input')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('agent-embedding-dimensions-input')),
          findsOneWidget,
        );
        // Must reuse providers with zero duplicate credential/URL/proxy fields.
        expect(find.textContaining('API Key'), findsNothing);
        expect(find.textContaining('API 基础地址'), findsNothing);
        expect(find.textContaining('出站代理'), findsNothing);
        // Dynamic placeholder starts with OpenAI-compatible hint and updates for Gemini.
        expect(find.text('openai/text-embedding-3-small'), findsOneWidget);
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-provider-select')),
        );
        await _tap(tester, find.text('Google Gemini · Google Gemini').last);
        expect(find.text('gemini-embedding-001'), findsOneWidget);
      },
    );

    testWidgets(
      'enables, selects provider/model/dimensions, tests connection and saves exact payload',
      (tester) async {
        final api = _FakeEmbeddingApi();
        final activeProviderChanges = <String?>[];
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: AgentModelEmbeddingSection(
                  api: api,
                  providers: _sampleProviders(),
                  onActiveProviderChanged: activeProviderChanges.add,
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-enabled-switch')),
        );
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-provider-select')),
        );
        await _tap(tester, find.text('Google Gemini · Google Gemini').last);
        await tester.enterText(
          find.byKey(const ValueKey('agent-embedding-model-input')),
          'gemini-embedding-001',
        );
        await tester.enterText(
          find.byKey(const ValueKey('agent-embedding-dimensions-input')),
          '1536',
        );
        await tester.pumpAndSettle();

        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-test-button')),
        );
        expect(api.testRequests, [
          {
            'providerId': _geminiId,
            'modelName': 'gemini-embedding-001',
            'dimensions': 1536,
          },
        ]);
        expect(find.text('连接成功 · 1536 维 · 85ms'), findsOneWidget);

        // Failed probe maps errorCode to safe Chinese copy.
        api.nextTestResponse = {
          'ok': false,
          'dimensions': null,
          'latencyMs': 42,
          'errorCode': 'auth_failed',
        };
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-test-button')),
        );
        expect(find.textContaining('服务商鉴权失败'), findsOneWidget);

        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-save-button')),
        );
        expect(api.saveRequests, hasLength(1));
        final saved = api.saveRequests.single;
        expect(saved['enabled'], isTrue);
        expect(saved['providerId'], _geminiId);
        expect(saved['modelName'], 'gemini-embedding-001');
        expect(saved['dimensions'], 1536);
        expect(saved['baseRevision'], 3);
        expect(saved['operationId'], isA<String>());
        expect((saved['operationId'] as String).isNotEmpty, isTrue);
        expect(activeProviderChanges.last, _geminiId);
        expect(find.text('索引中'), findsOneWidget);
        expect(find.text('记忆 4/12 · 历史任务 2/8 · 1536 维'), findsOneWidget);
      },
    );

    testWidgets(
      'validates dimensions, retries unconfirmed save with same operationId, and handles 409 conflict',
      (tester) async {
        final api = _FakeEmbeddingApi();
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: AgentModelEmbeddingSection(
                  api: api,
                  providers: _sampleProviders(),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-enabled-switch')),
        );
        await tester.enterText(
          find.byKey(const ValueKey('agent-embedding-model-input')),
          'openai/text-embedding-3-small',
        );
        await tester.enterText(
          find.byKey(const ValueKey('agent-embedding-dimensions-input')),
          '32',
        );
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-save-button')),
        );
        expect(find.text('输出维度须留空或填写 64–4000 的整数。'), findsOneWidget);
        expect(api.saveRequests, isEmpty);

        // Blank dimensions sends null and retries same operationId on network error.
        await tester.enterText(
          find.byKey(const ValueKey('agent-embedding-dimensions-input')),
          '',
        );
        api.loseNextSave = true;
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-save-button')),
        );
        expect(find.textContaining('保存尚未确认'), findsOneWidget);
        await _tap(tester, find.text('重试原保存').first);
        expect(api.saveRequests, hasLength(2));
        expect(api.saveRequests.last, api.saveRequests.first);
        expect(api.saveRequests.last['dimensions'], isNull);

        // 409 revision conflict preserves draft until user clicks 重新加载.
        await tester.enterText(
          find.byKey(const ValueKey('agent-embedding-model-input')),
          'custom/draft-embed',
        );
        api.conflictNextSave = true;
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-embedding-save-button')),
        );
        expect(find.textContaining('当前输入已保留'), findsOneWidget);
        expect(
          tester
              .widget<ShadInput>(
                find.byKey(const ValueKey('agent-embedding-model-input')),
              )
              .controller!
              .text,
          'custom/draft-embed',
        );
        await _tap(tester, find.text('重新加载'));
        expect(
          tester
              .widget<ShadInput>(
                find.byKey(const ValueKey('agent-embedding-model-input')),
              )
              .controller!
              .text,
          'openai/text-embedding-3-small',
        );
      },
    );
  });

  group('Model Settings & Memory Settings integration', () {
    testWidgets(
      'AgentModelSettings embeds embedding section under 默认模型 and marks active provider in use',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1200, 1000);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _FakeEmbeddingApi(
          initialEmbedding: {
            'enabled': true,
            'providerId': _openRouterId,
            'providerName': 'OpenRouter',
            'providerApiStyle': 'responses',
            'providerAvailable': true,
            'modelName': 'openai/text-embedding-3-small',
            'dimensions': 1536,
            'revision': 2,
            'status': {
              'state': 'ready',
              'indexedMemories': 10,
              'totalMemories': 10,
              'indexedEpisodes': 6,
              'totalEpisodes': 6,
              'activeDimensions': 1536,
              'lastErrorCode': null,
            },
          },
        );
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: AgentSettings(
                  api: api,
                  inline: true,
                  tabs: const [AgentSettingsTab.models],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('默认模型'), findsOneWidget);
        expect(find.text('对话模型 · gemini-2.5-pro'), findsOneWidget);
        expect(find.text('向量模型（语义检索）'), findsOneWidget);
        expect(find.text('向量检索使用中'), findsOneWidget);
        expect(find.byTooltip('归档服务商 OpenRouter'), findsNothing);
      },
    );

    testWidgets(
      'AgentMemorySettings shows semantic status strip, navigates to Model Settings, and filters memories live',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1200, 960);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        final api = _FakeEmbeddingApi(
          initialEmbedding: {
            'enabled': true,
            'providerId': _geminiId,
            'providerName': 'Google Gemini',
            'providerApiStyle': 'gemini',
            'providerAvailable': true,
            'modelName': 'gemini-embedding-001',
            'dimensions': 1536,
            'revision': 4,
            'status': {
              'state': 'ready',
              'indexedMemories': 3,
              'totalMemories': 3,
              'indexedEpisodes': 5,
              'totalEpisodes': 5,
              'activeDimensions': 1536,
              'lastErrorCode': null,
            },
          },
        );
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SettingsScreen(
                api: api,
                initialCategory: SettingsCategory.agent,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await _tap(tester, find.text('记忆'));
        expect(find.text('语义检索'), findsOneWidget);
        expect(find.text('已就绪'), findsOneWidget);
        expect(
          find.text('Google Gemini · gemini-embedding-001 · 记忆 3/3 · 历史任务 5/5'),
          findsOneWidget,
        );
        expect(find.text('3 / 500 条'), findsOneWidget);
        expect(find.text('写周报时先列风险与阻塞项'), findsOneWidget);
        expect(find.text('SQL 示例默认使用 PostgreSQL 语法'), findsOneWidget);
        expect(find.text('保持结论先行、段落简洁'), findsOneWidget);

        // Filter by scope/content in real time.
        final searchInput = find.byKey(
          const ValueKey('agent-memory-search-input'),
        );
        await tester.enterText(searchInput, 'PostgreSQL');
        await tester.pumpAndSettle();
        expect(find.text('1 / 500 条'), findsOneWidget);
        expect(find.text('SQL 示例默认使用 PostgreSQL 语法'), findsOneWidget);
        expect(find.text('写周报时先列风险与阻塞项'), findsNothing);

        // Unmatched query renders empty match hint and clear button.
        await tester.enterText(searchInput, '不存在的关键词');
        await tester.pumpAndSettle();
        expect(find.text('0 / 500 条'), findsOneWidget);
        expect(find.text('没有匹配的记忆'), findsOneWidget);
        await _tap(tester, find.text('清空搜索'));
        expect(find.text('3 / 500 条'), findsOneWidget);
        expect(find.text('保持结论先行、段落简洁'), findsOneWidget);

        // Navigating to Model Settings switches SettingsScreen to SettingsCategory.models.
        await _tap(
          tester,
          find.byKey(const ValueKey('agent-memory-open-models')),
        );
        expect(find.text('添加服务商'), findsOneWidget);
        expect(find.text('向量模型（语义检索）'), findsOneWidget);
      },
    );
  });
}
