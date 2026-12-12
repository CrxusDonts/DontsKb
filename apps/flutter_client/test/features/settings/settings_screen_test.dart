import 'dart:async';
import 'dart:typed_data';
import 'dart:io';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show KeyDownEvent, LogicalKeyboardKey;
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/account_preferences.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
import 'package:dontskb_client/features/settings/data_settings.dart';
import 'package:dontskb_client/features/settings/workspace_export_dialog.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class FakeSettingsApi extends ApiClient {
  FakeSettingsApi() : super(origin: Uri.parse('https://example.com'));
  Object? patchBody;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => path.endsWith('preferences')
      ? {'theme': 'system', 'documentFont': 'sans', 'documentWidth': 'standard'}
      : {'items': [], 'total': 0, 'page': 1, 'pageSize': 20};
  @override
  Future<Object?> patch(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    patchBody = data;
    return {
      'theme': 'dark',
      'documentFont': 'sans',
      'documentWidth': 'standard',
    };
  }
}

class WorkspaceSettingsApi extends FakeSettingsApi {
  final requests = <String>[];
  final writes = <String>[];
  Object? grantBody;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    requests.add(path);
    return switch (path) {
      '/api/v1/agent/model-providers' => {'revision': 1, 'items': []},
      '/api/v1/agent/model-profiles' => {
        'revision': 1,
        'defaultSource': null,
        'defaultProfileId': null,
        'items': [],
      },
      '/api/v1/agent/conversations' => [
        {'id': 'earlier', 'title': '讨论文档'},
        {'id': 'selected', 'title': '整理收集'},
      ],
      _ when path == '/api/v1/settings/preferences' => await super.get(
        path,
        query: query,
        cancelToken: cancelToken,
      ),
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
    writes.add(path);
    grantBody = data;
    return {};
  }
}

class RetryPreferencesApi extends FakeSettingsApi {
  final patches = <Map<String, dynamic>>[];
  final firstPatch = Completer<Object?>();

  @override
  Future<Object?> patch(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final fields = Map<String, dynamic>.from(data as Map);
    patches.add(fields);
    if (patches.length == 1) return firstPatch.future;
    return {'theme': 'dark', 'documentFont': 'sans', 'documentWidth': 'wide'};
  }
}

class RefreshPreferencesApi extends FakeSettingsApi {
  final secondRead = Completer<Object?>();
  int reads = 0;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (++reads == 2) return secondRead.future;
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}

class FakeExportApi extends ApiClient {
  FakeExportApi() : super(origin: Uri.parse('https://example.com'));
  Object? selection;
  int exports = 0;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => [
    {'id': 'page', 'title': '测试页面', 'parentId': null, 'position': 0},
    {'id': 'child', 'title': '测试子页', 'parentId': 'page', 'position': 0},
  ];
  @override
  Future<Uint8List> postBytes(
    String path, {
    Object? data,
    String? expectedContentType,
    CancelToken? cancelToken,
  }) async {
    exports++;
    selection = data;
    expect(path, '/api/v1/exchange/exports');
    expect(expectedContentType, 'application/zip');
    return Uint8List.fromList([80, 75, 3, 4]);
  }
}

class FolderImportApi extends ApiClient {
  FolderImportApi() : super(origin: Uri.parse('https://example.com'));
  final uploads = <List<String>>[];

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final form = data as FormData;
    uploads.add(form.files.map((entry) => entry.value.filename!).toList());
    if (path.endsWith('/preview')) {
      return {
        'digest': 'b' * 64,
        'assetCount': 1,
        'warnings': [],
        'documents': [
          {'id': 'root', 'path': '手册', 'title': '手册', 'tags': []},
          {
            'id': 'child',
            'parentId': 'root',
            'path': '手册/示例.md',
            'title': '示例',
            'tags': ['指南'],
          },
        ],
      };
    }
    expect(path, '/api/v1/exchange/imports/confirm');
    expect(Map.fromEntries(form.fields)['digest'], 'b' * 64);
    return {
      'state': 'completed',
      'documents': [{}, {}],
    };
  }
}

void main() {
  test(
    'a late preference response cannot apply after rebinding the account',
    () async {
      final api = RetryPreferencesApi();
      final preferences = AccountPreferences(api);
      addTearDown(preferences.dispose);
      preferences.bindOwner('first-account');
      await Future<void>.delayed(Duration.zero);
      final saving = preferences.update('theme', 'dark');
      expect(preferences.values?['theme'], 'dark');
      preferences.bindOwner('second-account');
      await Future<void>.delayed(Duration.zero);
      api.firstPatch.complete({
        'theme': 'dark',
        'documentFont': 'serif',
        'documentWidth': 'wide',
      });
      await saving;
      expect(preferences.values, {
        'theme': 'system',
        'documentFont': 'sans',
        'documentWidth': 'standard',
      });
      expect(preferences.status, AccountPreferencesStatus.saved);
    },
  );

  test('a stale preference refresh cannot overwrite a newer edit', () async {
    final api = RefreshPreferencesApi();
    final preferences = AccountPreferences(api);
    addTearDown(preferences.dispose);
    await preferences.load();
    final refresh = preferences.load(refresh: true);
    await preferences.update('theme', 'dark');
    api.secondRead.complete({
      'theme': 'system',
      'documentFont': 'serif',
      'documentWidth': 'wide',
    });
    await refresh;
    expect(preferences.values, {
      'theme': 'dark',
      'documentFont': 'sans',
      'documentWidth': 'standard',
    });
    expect(preferences.status, AccountPreferencesStatus.saved);
  });

  testWidgets('updates only the changed account preference', (tester) async {
    final api = FakeSettingsApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: SettingsScreen(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('深色'));
    await tester.pumpAndSettle();
    expect(api.patchBody, {'theme': 'dark'});

    final heading = tester.widget<Text>(find.text('通用').last);
    expect(heading.style?.fontFamily, KbTokens.light.fontUi);
  });
  testWidgets('workspace settings opens Agent and model pages inline', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1200, 900);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final api = WorkspaceSettingsApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: SettingsScreen(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('settings-nav-models')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 45));
    final modelPanel = find.byKey(
      const PageStorageKey(SettingsCategory.models),
    );
    final enteringY = tester.getTopLeft(modelPanel).dy;
    final fade = find.ancestor(
      of: modelPanel,
      matching: find.byType(FadeTransition),
    ).first;
    expect(
      tester.widget<FadeTransition>(fade).opacity.value,
      inExclusiveRange(0.9, 1),
    );
    await tester.pumpAndSettle();
    expect(enteringY, tester.getTopLeft(modelPanel).dy);
    expect(tester.widget<FadeTransition>(fade).opacity.value, 1);
    expect(find.text('添加服务商'), findsOneWidget);
    expect(find.byType(Dialog), findsNothing);
    await tester.tap(find.byKey(const ValueKey('settings-nav-agent')));
    await tester.pumpAndSettle();
    expect(find.text('新建技能'), findsOneWidget);
    expect(api.requests, contains('/api/v1/agent/model-profiles'));
    expect(api.requests, contains('/api/v1/agent/skills'));
  });

  testWidgets('capture permissions target the selected conversation', (
    tester,
  ) async {
    final api = WorkspaceSettingsApi();
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1200, 950);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: SettingsScreen(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('settings-nav-connections')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(ShadButton, '收集授权'));
    await tester.pumpAndSettle();
    final selector = find.byKey(
      const ValueKey('capture-conversation-selector'),
    );
    await tester.ensureVisible(selector);
    await tester.tap(selector);
    await tester.pumpAndSettle();
    await tester.tap(find.text('整理收集').last);
    await tester.pumpAndSettle();
    final grant = find.text('授权此设备一小时');
    await tester.ensureVisible(grant);
    await tester.tap(grant);
    await tester.pumpAndSettle();
    expect(api.writes, ['/api/v1/agent/conversations/selected/capture-grants']);
    expect(api.grantBody, containsPair('seconds', 3600));
    expect(
      api.requests,
      isNot(contains('/api/v1/agent/conversations/earlier/capture-grants')),
    );
  });

  testWidgets('filters settings categories by keywords and clears the filter', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1200, 900);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final api = FakeSettingsApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: SettingsScreen(api: api)),
      ),
    );
    await tester.pumpAndSettle();
    final search = find.byKey(const ValueKey('settings-filter-input'));
    await tester.enterText(search, 'ＭＡＲＫＤＯＷＮ　导出');
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('settings-nav-data')), findsOneWidget);
    expect(find.byKey(const ValueKey('settings-nav-general')), findsNothing);
    expect(find.text('AI 与能力'), findsNothing);
    expect(find.text('文章字体'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('settings-nav-data')));
    await tester.pumpAndSettle();
    expect(find.text('导出 Markdown 与附件'), findsOneWidget);
    await tester.tap(find.byTooltip('清空设置筛选'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('settings-nav-general')), findsOneWidget);
    expect(find.text('AI 与能力'), findsOneWidget);
    expect(find.text('导出 Markdown 与附件'), findsOneWidget);
    await tester.enterText(search, '无此设置');
    await tester.pumpAndSettle();
    expect(find.text('未找到匹配的设置分类'), findsOneWidget);
    await tester.tap(find.text('显示全部分类'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('settings-nav-general')), findsOneWidget);
    expect(find.byKey(const ValueKey('settings-nav-data')), findsOneWidget);
  });

  testWidgets(
    'settings search keeps composition keys from reaching parent shortcuts',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1200, 900);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final api = FakeSettingsApi();
      final received = <LogicalKeyboardKey>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Focus(
              onKeyEvent: (_, event) {
                if (event is KeyDownEvent) received.add(event.logicalKey);
                return KeyEventResult.ignored;
              },
              child: SettingsScreen(api: api),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final search = find.byKey(const ValueKey('settings-filter-input'));
      await tester.tap(search);
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '主题',
          selection: TextSelection.collapsed(offset: 2),
          composing: TextRange(start: 0, end: 2),
        ),
      );
      await tester.pump();
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pump();
      expect(received, isEmpty);
      expect(tester.widget<ShadInput>(search).controller!.text, '主题');
      expect(
        find.byKey(const ValueKey('settings-nav-general')),
        findsOneWidget,
      );
      tester.testTextInput.updateEditingValue(
        const TextEditingValue(
          text: '主题',
          selection: TextSelection.collapsed(offset: 2),
        ),
      );
      await tester.pump();
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      expect(received, [LogicalKeyboardKey.escape]);
    },
  );

  testWidgets(
    'narrow settings use a category picker and keep controls visible',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(460, 730);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final api = WorkspaceSettingsApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: SettingsScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('settings-category-select')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('模型服务').last);
      await tester.pumpAndSettle();
      expect(find.text('添加服务商'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'devices format ISO timestamps in local Chinese and shortcuts render KbKbd',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1200, 900);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final api = _DevicesFixtureApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SettingsScreen(
              api: api,
              initialCategory: SettingsCategory.devices,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('DontsApp macOS'), findsOneWidget);
      expect(find.textContaining('2026-11-24T01:30:00Z'), findsNothing);
      expect(find.textContaining('年'), findsWidgets);
      await tester.tap(find.text('下一页'));
      await tester.pump();
      expect(find.text('正在加载第 2 页设备…'), findsOneWidget);
      expect(find.text('DontsApp macOS'), findsOneWidget);
      expect(find.byType(KbSkeleton), findsNothing);
      api.secondPage.complete({
        'items': [
          {'id': 'dev-2', 'clientName': '第二页设备'},
        ],
        'total': 21,
      });
      await tester.pumpAndSettle();
      expect(find.text('第二页设备'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('settings-nav-shortcuts')));
      await tester.pumpAndSettle();
      expect(find.byType(KbKbd), findsWidgets);
      expect(find.text('保存当前文章'), findsOneWidget);
    },
  );

  testWidgets(
    'resizing settings across narrow and wide breakpoints preserves visited tab state',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1200, 900);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final api = _TrashBreakpointApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SettingsScreen(
              api: api,
              initialCategory: SettingsCategory.trash,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(api.trashCalls, 1);
      expect(find.text('已删页面甲'), findsOneWidget);

      // Switch Trash tab to 收集, then resize across 840px breakpoint and back.
      await tester.tap(find.text('收集').last);
      await tester.pumpAndSettle();
      expect(api.captureCalls, 1);
      expect(find.text('已删收集甲'), findsOneWidget);

      tester.view.physicalSize = const Size(640, 900);
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('settings-category-select')),
        findsOneWidget,
      );
      expect(find.text('已删收集甲'), findsOneWidget);
      expect(api.trashCalls, 1);
      expect(api.captureCalls, 1);

      tester.view.physicalSize = const Size(1200, 900);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('settings-nav-trash')), findsOneWidget);
      expect(find.text('已删收集甲'), findsOneWidget);
      expect(api.trashCalls, 1);
      expect(api.captureCalls, 1);
    },
  );

  testWidgets(
    'folder review preserves paths and never sends hidden files or symlinks',
    (tester) async {
      final api = FolderImportApi();
      final tmp = (await tester.runAsync(
        () => Directory.systemTemp.createTemp('dontskb-import-'),
      ))!;
      addTearDown(() => tmp.delete(recursive: true));
      final folder = Directory('${tmp.path}/手册');
      await tester.runAsync(() async {
        await folder.create();
        await File('${folder.path}/示例.md').writeAsString('# 示例');
        await File('${folder.path}/附录.pdf').writeAsString('mock');
        await File('${folder.path}/.env')
            .writeAsString('fixture not for import');
        final outside = await File('${tmp.path}/outside.md')
            .writeAsString('outside');
        await Link('${folder.path}/outside.md').create(outside.path);
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: DataSettings(
              api: api,
              selectImportDirectory: () async => folder.path,
            ),
          ),
        ),
      );
      await tester.tap(find.text('导入…'));
      await tester.pumpAndSettle();
      await tester.runAsync(() async {
        await tester.tap(find.text('选择文件夹'));
        await _waitForImportFile(tester, find.text('手册/示例.md'));
      });
      await tester.pumpAndSettle();
      expect(api.uploads, isEmpty);
      expect(find.text('手册/.env'), findsNothing);
      expect(find.text('手册/outside.md'), findsNothing);
      await tester.tap(find.text('预览导入'));
      await tester.pumpAndSettle();
      expect(api.uploads.single, containsAllInOrder(['手册/示例.md', '手册/附录.pdf']));
      expect(find.text('上级 手册'), findsOneWidget);
      expect(find.text('指南'), findsOneWidget);
      await tester.tap(find.text('确认导入'));
      await tester.pumpAndSettle();
      expect(api.uploads, hasLength(2));
      expect(api.uploads.last, api.uploads.first);
      expect(find.text('已导入 2 个页面。'), findsOneWidget);
    },
  );

  testWidgets(
    'preference feedback retains edits and retries the unconfirmed patch',
    (tester) async {
      final api = RetryPreferencesApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: SettingsScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> choose(String desired) async {
        await tester.tap(find.text(desired));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));
      }

      await choose('深色');
      expect(find.text('保存中…'), findsOneWidget);
      await choose('宽');
      expect(api.patches, [
        {'theme': 'dark'},
      ]);
      api.firstPatch.completeError(
        const ApiException(message: 'fixture network'),
      );
      await tester.pumpAndSettle();
      expect(find.text('保存失败'), findsOneWidget);
      expect(find.text('深色'), findsOneWidget);
      expect(find.text('宽'), findsOneWidget);

      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      expect(api.patches.last, {'theme': 'dark', 'documentWidth': 'wide'});
      expect(find.text('已保存'), findsNothing);
      expect(find.bySemanticsLabel('账号偏好已保存'), findsOneWidget);
    },
  );

  testWidgets('exports the selected page and honors cancel', (tester) async {
    final api = FakeExportApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: DataSettings(api: api, selectSavePath: () async => null),
        ),
      ),
    );
    await tester.tap(find.text('导出…'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('测试页面'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('导出'));
    await tester.pumpAndSettle();
    expect(api.selection, {
      'documentIds': ['page'],
      'includeDescendants': false,
    });
  });

  testWidgets(
    'page export preselects the page, checks save and reuses ZIP bytes',
    (tester) async {
      final api = FakeExportApi();
      Set<String>? preparedIds;
      var preparations = 0, savePrompts = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: WorkspaceExportDialog(
              api: api,
              initialDocumentId: 'page',
              beforeExport: (ids) async {
                preparedIds = ids;
                return ++preparations == 1 ? '当前页面尚未保存。' : null;
              },
              selectSavePath: () async {
                savePrompts++;
                return null;
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('已选择 1 个页面，将导出 1 个页面'), findsOneWidget);
      await tester.enterText(
        find.byKey(const ValueKey('export-search-input')),
        '测试页面 / 测试子页',
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('export-page-page')), findsNothing);
      expect(find.byKey(const ValueKey('export-page-child')), findsOneWidget);
      await tester.tap(find.text('包含子页面'));
      await tester.pumpAndSettle();
      expect(find.text('已选择 1 个页面，将导出 2 个页面'), findsOneWidget);

      await tester.tap(find.text('导出'));
      await tester.pumpAndSettle();
      expect(preparedIds, {'page', 'child'});
      expect(api.exports, 0);
      expect(find.text('当前页面尚未保存。'), findsOneWidget);
      await tester.tap(find.text('导出'));
      await tester.pumpAndSettle();
      expect(api.selection, {
        'documentIds': ['page'],
        'includeDescendants': true,
      });
      await tester.tap(find.text('保存 ZIP'));
      await tester.pumpAndSettle();
      expect(api.exports, 1);
      expect(savePrompts, 2);
    },
  );
}

Future<void> _waitForImportFile(WidgetTester tester, Finder file) async {
  for (var tick = 0; tick < 20 && file.evaluate().isEmpty; tick++) {
    await Future<void>.delayed(const Duration(milliseconds: 15));
    await tester.pump();
  }
  expect(file, findsOneWidget);
}

class _DevicesFixtureApi extends FakeSettingsApi {
  final secondPage = Completer<Object?>();
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/auth/devices') {
      if (query?['page'] == 2) return secondPage.future;
      return {
        'items': [
          {
            'id': 'dev-1',
            'clientName': 'DontsApp macOS',
            'createdAt': '2026-11-24T01:30:00Z',
            'expiresAt': '2026-12-24T01:30:00Z',
            'revokedAt': null,
          },
        ],
        'total': 21,
        'page': 1,
        'pageSize': 20,
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}

class _TrashBreakpointApi extends FakeSettingsApi {
  int trashCalls = 0;
  int captureCalls = 0;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/trash') {
      trashCalls++;
      return {
        'items': [
          {'id': 'doc-1', 'title': '已删页面甲', 'revision': 1, 'trashedAt': '2026'},
        ],
        'page': 1,
        'pageSize': 50,
        'total': 1,
      };
    }
    if (path == '/api/v1/captures') {
      captureCalls++;
      return {
        'items': [
          {'id': 'cap-1', 'title': '已删收集甲', 'trashedAt': '2026'},
        ],
        'nextCursor': null,
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}
