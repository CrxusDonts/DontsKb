import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:dontskb_client/features/blog/blog_tag_manager.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class TagFixtureApi extends ApiClient {
  TagFixtureApi() : super(origin: Uri.parse('https://example.test'));
  int changes = 0;
  int tagCalls = 0;
  int postCalls = 0;
  Completer<void>? secondTagGate;
  Completer<void>? secondPostGate;
  Map<String, dynamic>? submitted;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/publishing/tags') {
      tagCalls++;
      if (tagCalls >= 2) await secondTagGate?.future;
      return {
        'items': [
          {
            'name': '写作',
            'slug': 'writing',
            'names': ['写作'],
            'count': 1,
          },
        ],
        'total': 1,
        'page': 1,
        'pageSize': 50,
      };
    }
    if (path == '/api/v1/publishing/posts') {
      postCalls++;
      if (postCalls >= 2) await secondPostGate?.future;
      return {
        'items': [
          {
            'id': 'post-id',
            'revision': 5,
            'metadata': {'title': '文章'},
          },
        ],
        'total': 1,
        'page': 1,
        'pageSize': 100,
      };
    }
    throw StateError(path);
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/publishing/tags/changes') {
      changes++;
      submitted = Map<String, dynamic>.from(data as Map);
      throw const ApiException(message: 'connection lost');
    }
    throw StateError(path);
  }
}

void main() {
  testWidgets(
    'tag mutation uses current revision and unknown result requires refresh',
    (tester) async {
      final api = TagFixtureApi();
      bool needsRefresh = false;
      await tester.binding.setSurfaceSize(const Size(1100, 1200));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BlogTagManager(
              api: BlogApi(api),
              blocked: false,
              onBusyChanged: (_) {},
              onNeedsRefreshChanged: (v) => needsRefresh = v,
              onChanged: () async {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('移除'));
      await tester.pumpAndSettle();
      expect(find.text('文章'), findsOneWidget);
      await tester.ensureVisible(find.text('移除此批标签'));
      await tester.tap(find.text('移除此批标签'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认修改'));
      await tester.pumpAndSettle();
      expect(api.submitted, {
        'slug': 'writing',
        'replacement': null,
        'posts': [
          {'id': 'post-id', 'baseRevision': 5},
        ],
      });
      expect(needsRefresh, isTrue);
      expect(api.changes, 1);
      await tester.tap(find.text('重新读取并核对'));
      await tester.pumpAndSettle();
      expect(needsRefresh, isFalse);
      expect(api.changes, 1);
    },
  );

  testWidgets(
    'BlogTagManager keeps loaded tags and associated posts visible during refreshes',
    (tester) async {
      final api = TagFixtureApi()
        ..secondTagGate = Completer<void>()
        ..secondPostGate = Completer<void>();
      await tester.binding.setSurfaceSize(const Size(1100, 1200));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BlogTagManager(
              api: BlogApi(api),
              blocked: false,
              onBusyChanged: (_) {},
              onNeedsRefreshChanged: (_) {},
              onChanged: () async {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('#写作'), findsOneWidget);

      // Search refreshes tag catalog -> existing tag row stays visible (no KbSkeleton wipe).
      await tester.tap(find.text('搜索'));
      await tester.pump();
      expect(find.text('#写作'), findsOneWidget);
      expect(find.text('正在更新…'), findsOneWidget);
      expect(find.byType(KbSkeleton), findsNothing);
      api.secondTagGate!.complete();
      await tester.pumpAndSettle();

      // Open associated posts, then switch action on the tag while reload is pending -> existing post row stays visible.
      await tester.tap(find.text('关联文章'));
      await tester.pumpAndSettle();
      expect(find.text('文章'), findsOneWidget);

      await tester.tap(find.text('重命名'));
      await tester.pump();
      expect(find.text('文章'), findsOneWidget);
      expect(find.text('正在加载关联文章…'), findsOneWidget);
      api.secondPostGate!.complete();
      await tester.pumpAndSettle();
      expect(find.text('文章'), findsOneWidget);
    },
  );
}
