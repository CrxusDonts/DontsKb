import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_settings.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class SettingsApi extends ApiClient {
  SettingsApi() : super(origin: Uri.parse('http://localhost'));
  bool enabled = false;
  Object? patchBody;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/skills')) {
      return [
        {
          'id': 'skill',
          'name': 'reader',
          'description': '阅读',
          'enabled': enabled,
        },
      ];
    }
    return null;
  }

  @override
  Future<Object?> patch(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    patchBody = data;
    enabled = (data as Map)['enabled'] as bool;
    return null;
  }
}

class PolicySettingsApi extends SettingsApi {
  Map<String, dynamic>? write;
  final values = {
    'activeMillis': 60000,
    'modelRequests': 2,
    'toolCalls': 3,
    'outputTokens': 16384,
  };
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/execution-settings')) {
      return {
        'revision': 4,
        'requested': values,
        'effective': values,
        'deploymentBounds': {
          'activeMillis': 120000,
          'modelRequests': 5,
          'toolCalls': 6,
          'outputTokens': 32768,
        },
        'limitedFields': [],
      };
    }
    if (path.endsWith('/capture-grants')) return <Object>[];
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    write = Map<String, dynamic>.from(data as Map);
    return {
      'revision': 5,
      'requested': write!['requested'],
      'effective': write!['requested'],
      'deploymentBounds': {
        'activeMillis': 120000,
        'modelRequests': 5,
        'toolCalls': 6,
        'outputTokens': 32768,
      },
      'limitedFields': [],
    };
  }
}

class ConnectionSettingsApi extends SettingsApi {
  final operations = <String>[];
  final revoked = <String>[];
  bool loseResponse = false;
  final grants = <Map<String, dynamic>>[
    {
      'id': 'another-device',
      'connectionId': 'library',
      'toolName': 'search_books',
      'currentDevice': false,
      'expiresAt': '9999-01-01T12:00:00Z',
      'revokedAt': null,
    },
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/connections/library/grants') {
      return grants.map(Map<String, dynamic>.of).toList();
    }
    if (path != '/api/v1/agent/connections') {
      return super.get(path, query: query, cancelToken: cancelToken);
    }
    return [
      {
        'id': 'library',
        'name': '目录',
        'profile': 'library',
        'endpoint': 'https://library.example/mcp',
        'credentialConfigured': false,
        'testedAt': '2026-11-20T12:00:00Z',
        'errorCode': null,
        'revokedAt': null,
        'tools': [
          {
            'name': 'search_books',
            'description': '查询目录',
            'risk': 'read',
            'readOnlyHint': true,
            'inputSchema': <String, Object?>{},
          },
          {
            'name': 'update_inventory',
            'description': '提交库存修改申请',
            'risk': 'content',
            'readOnlyHint': false,
            'inputSchema': {'x-dontskb-action': true},
          },
          {
            'name': 'restricted_tool',
            'description': '未分类工具',
            'risk': 'denied',
            'readOnlyHint': false,
            'inputSchema': <String, Object?>{},
          },
        ],
      },
    ];
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/connections/library/grants');
    final body = data as Map<String, dynamic>;
    expect(body['seconds'], 3600);
    final id = body['operationId'] as String;
    expect(id, matches(RegExp(r'^[0-9a-f-]{36}$')));
    operations.add(id);
    final row = {
      'id': id,
      'connectionId': 'library',
      'toolName': body['tool'],
      'currentDevice': true,
      'expiresAt': '9999-01-01T12:00:00Z',
      'revokedAt': null,
    };
    if (!grants.any((grant) => grant['id'] == id)) grants.insert(0, row);
    if (loseResponse) {
      loseResponse = false;
      throw const ApiException(message: '提交结果未知');
    }
    return row;
  }

  @override
  Future<Object?> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    const base = '/api/v1/agent/connection-grants/';
    expect(path, startsWith(base));
    final id = path.substring(base.length);
    revoked.add(id);
    grants.singleWhere((grant) => grant['id'] == id)['revokedAt'] =
        '2026-11-23T12:00:00Z';
    return null;
  }
}

class SkillSettingsApi extends SettingsApi {
  Map<String, dynamic>? saved;
  Map<String, dynamic>? update;
  bool deleted = false;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/skills') {
      return [?saved];
    }
    if (path == '/api/v1/agent/skills/user-skill') return saved;
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/skills');
    final body = data as Map<String, dynamic>;
    expect(body['enabled'], isTrue);
    expect(body['skillMd'], contains('检查正文中的引用'));
    expect(body['files'], [
      {'path': 'references/guide.md', 'content': '参考说明'},
    ]);
    return saved = {
      ...body,
      'id': 'user-skill',
      'name': 'review-notes',
      'description': '检查文章引用',
      'builtin': false,
      'sourceKind': 'manual',
      'revision': 7,
      'fileCount': 1,
    };
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/skills/user-skill');
    update = data as Map<String, dynamic>;
    expect(update!['baseRevision'], 7);
    return saved = {...saved!, ...update!, 'description': '新简介', 'revision': 8};
  }

  @override
  Future<Object?> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/skills/user-skill');
    deleted = true;
    saved = null;
    return null;
  }
}

class MemorySettingsApi extends SettingsApi {
  final memoryRows = <Map<String, dynamic>>[
    {'id': 'one', 'content': '原有偏好甲', 'revision': 1},
    {'id': 'two', 'content': '原有偏好乙', 'revision': 1},
  ];
  final clearRequests = <Map<String, dynamic>>[];
  final saves = <Map<String, dynamic>>[];
  bool dropClearReply = false;
  bool changeBeforeSave = false;
  String? _appliedClear;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    return switch (path) {
      '/api/v1/agent/memories' =>
        memoryRows.map(Map<String, dynamic>.of).toList(),
      '/api/v1/agent/memory-settings' => {'enabled': false, 'revision': 1},
      _ => null,
    };
  }

  @override
  Future<Object?> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/memories');
    final body = Map<String, dynamic>.from(data as Map);
    clearRequests.add(body);
    if (body['operationId'] != _appliedClear) {
      _appliedClear = body['operationId'] as String;
      memoryRows.clear();
      if (dropClearReply) {
        memoryRows.add({'id': 'new', 'content': '另一台设备的新偏好', 'revision': 1});
        throw const ApiException(message: '回执丢失');
      }
    }
    return 2;
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/memories');
    final body = Map<String, dynamic>.from(data as Map);
    saves.add(body);
    memoryRows.add({'id': 'new', 'content': body['content'], 'revision': 1});
    return memoryRows.last;
  }

  @override
  Future<Object?> patch(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/memories/one');
    final body = Map<String, dynamic>.from(data as Map);
    saves.add(body);
    final saved = memoryRows.first;
    if (changeBeforeSave) {
      changeBeforeSave = false;
      saved['content'] = '另一台设备改过的偏好';
      saved['revision'] = 2;
      throw const ApiException(
        message: '修订冲突',
        code: 'revision_conflict',
        statusCode: 409,
      );
    }
    expect(body['baseRevision'], saved['revision']);
    saved['content'] = body['content'];
    saved['revision'] = 3;
    return saved;
  }
}

Future<void> openMemory(
  WidgetTester tester,
  SettingsApi api, {
  List<AgentSettingsTab> tabs = const [AgentSettingsTab.memory],
}) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: AgentSettings(
            api: api,
            conversationId: 'source-conversation',
            inline: true,
            tabs: tabs,
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> tapMemory(WidgetTester tester, String label) async {
  final target = find.text(label);
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'memory clear requires confirmation and retries the same operation',
    (tester) async {
      final api = MemorySettingsApi()..dropClearReply = true;
      await openMemory(tester, api);

      await tester.tap(find.byTooltip('更多记忆操作'));
      await tester.pumpAndSettle();
      await tapMemory(tester, '清空全部');
      expect(find.text('清空全部 2 条记忆？'), findsOneWidget);
      await tapMemory(tester, '取消');
      expect(api.clearRequests, isEmpty);
      expect(find.text('原有偏好甲'), findsOneWidget);

      await tester.tap(find.byTooltip('更多记忆操作'));
      await tester.pumpAndSettle();
      await tapMemory(tester, '清空全部');
      await tapMemory(tester, '确认清空全部记忆');
      expect(api.clearRequests, hasLength(1));
      expect(find.text('操作结果尚未确认。'), findsOneWidget);
      expect(
        tester
            .widget<ShadSwitch>(
              find.byKey(const ValueKey('agent-memory-enabled-switch')),
            )
            .enabled,
        isFalse,
      );
      await tapMemory(tester, '按原操作核实重试');
      expect(api.clearRequests, [
        api.clearRequests.first,
        api.clearRequests.first,
      ]);
      expect(api.clearRequests.first.keys, ['operationId']);
      expect(find.text('原有偏好甲'), findsNothing);
      expect(find.text('另一台设备的新偏好'), findsOneWidget);
      expect(find.text('按原操作核实重试'), findsNothing);
    },
  );

  testWidgets(
    'memory creation carries the active conversation and correction keeps input on conflict',
    (tester) async {
      final api = MemorySettingsApi()..changeBeforeSave = true;
      await openMemory(tester, api);

      await tapMemory(tester, '添加记忆');
      await tester.enterText(find.byType(TextField), '新偏好');
      await tapMemory(tester, '确认保存记忆');
      expect(api.saves.single['sourceConversationId'], 'source-conversation');
      expect(api.saves.single['baseRevision'], 0);
      expect(find.text('新偏好'), findsOneWidget);

      await tapMemory(tester, '原有偏好甲');
      await tester.enterText(find.byType(TextField), '我要保留的更正');
      await tapMemory(tester, '确认保存记忆');
      expect(find.text('我要保留的更正'), findsOneWidget);
      await tapMemory(tester, '载入最新内容');
      expect(find.text('另一台设备改过的偏好'), findsOneWidget);
      expect(find.text('我要保留的更正'), findsOneWidget);
      await tapMemory(tester, '确认保存记忆');
      expect(api.saves.last, containsPair('baseRevision', 2));
      expect(api.saves.last.containsKey('sourceConversationId'), isFalse);
      expect(api.saves.last['operationId'], isNot(api.saves[1]['operationId']));
      expect(find.text('我要保留的更正'), findsOneWidget);
    },
  );

  testWidgets('a memory draft stays with its tab when another tab loads', (
    tester,
  ) async {
    final api = MemorySettingsApi();
    await openMemory(
      tester,
      api,
      tabs: const [AgentSettingsTab.memory, AgentSettingsTab.skills],
    );
    await tapMemory(tester, '添加记忆');
    await tester.enterText(find.byType(TextField), '保留在记忆页');
    await tapMemory(tester, '技能');
    expect(find.text('保留在记忆页'), findsNothing);
    await tapMemory(tester, '记忆');
    expect(find.text('保留在记忆页'), findsOneWidget);
    expect(api.saves, isEmpty);
  });

  testWidgets('skill editor creates, revises and deletes a personal bundle', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1100, 850);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final api = SkillSettingsApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentSettings(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    Finder field(String label) => find.byWidgetPredicate(
      (widget) => widget is TextField && widget.decoration?.labelText == label,
    );
    Future<void> press(String label) async {
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
    }

    await press('新建技能');
    await tester.enterText(field('技能名称'), 'review-notes');
    await tester.enterText(field('技能简介'), '检查文章引用');
    await tester.enterText(field('使用说明'), '检查正文中的引用');
    await press('附带文件');
    await tester.enterText(field('文件路径'), 'references/guide.md');
    await press('添加文件');
    await tester.enterText(field('文件内容'), '参考说明');
    await press('保存技能');
    expect(find.text('review-notes'), findsOneWidget);

    await press('review-notes');
    expect(find.text('检查正文中的引用'), findsOneWidget);
    await tester.enterText(field('技能简介'), '新简介');
    await press('保存技能');
    expect(api.update!['skillMd'], contains('新简介'));
    expect(api.update!['files'], [
      {'path': 'references/guide.md', 'content': '参考说明'},
    ]);
    expect(find.textContaining('新简介'), findsOneWidget);

    await tester.tap(find.byTooltip('删除 review-notes'));
    await tester.pumpAndSettle();
    expect(api.deleted, isFalse);
    await press('删除技能');
    expect(api.deleted, isTrue);
    expect(find.text('review-notes'), findsNothing);
  });

  testWidgets('execution budget editor sends optimistic revision', (
    tester,
  ) async {
    final api = PolicySettingsApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AgentSettings(api: api, conversationId: 'c'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('执行限制'));
    await tester.pumpAndSettle();
    expect(find.text('最长运行时间（分钟）'), findsOneWidget);
    await tester.tap(find.text('保存限制'));
    await tester.pumpAndSettle();
    expect(api.write!['baseRevision'], 4);
    expect((api.write!['requested'] as Map)['activeMillis'], 60000);
  });
  testWidgets('skill enable sends server contract and refreshes state', (
    tester,
  ) async {
    final api = SettingsApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentSettings(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('reader'), findsOneWidget);
    await tester.tap(find.byType(ShadSwitch));
    await tester.pumpAndSettle();
    expect(api.patchBody, {'enabled': true});
    expect(tester.widget<ShadSwitch>(find.byType(ShadSwitch)).value, true);
  });
  testWidgets(
    'connection tool grants are scoped to a device and can be revoked',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetDevicePixelRatio);
      tester.view.physicalSize = const Size(1120, 900);
      addTearDown(tester.view.resetPhysicalSize);
      final api = ConnectionSettingsApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: AgentSettings(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('连接'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('目录'));
      await tester.pumpAndSettle();

      Finder toggle(String tool) => find.byWidgetPredicate(
        (widget) =>
            widget is CheckboxListTile &&
            widget.title is Text &&
            ((widget.title as Text).data?.contains(tool) ?? false),
      );
      CheckboxListTile control(String tool) =>
          tester.widget<CheckboxListTile>(toggle(tool));

      expect(control('search_books').value, false);
      expect(control('update_inventory').onChanged, isNotNull);
      expect(control('restricted_tool').onChanged, isNull);
      expect(find.textContaining('其他设备'), findsOneWidget);

      api.loseResponse = true;
      await tester.tap(toggle('search_books'));
      await tester.pumpAndSettle();
      expect(control('search_books').value, false);
      await tester.tap(toggle('search_books'));
      await tester.pumpAndSettle();
      expect(api.operations.length, 2);
      expect(api.operations.toSet(), hasLength(1));
      expect(control('search_books').value, true);

      await tester.tap(toggle('search_books'));
      await tester.pumpAndSettle();
      expect(api.revoked, [api.operations.first]);
      expect(control('search_books').value, false);

      await tester.tap(toggle('search_books'));
      await tester.pumpAndSettle();
      expect(api.operations.last, isNot(api.operations.first));
      expect(control('search_books').value, true);
    },
  );
}
