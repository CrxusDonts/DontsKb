import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_conversation_draft.dart';
import 'package:dontskb_client/features/agent/agent_proposal_artifact_report.dart';
import 'package:dontskb_client/features/agent/agent_proposal_review.dart';
import 'package:dontskb_client/features/agent/agent_workspace_article_flow.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';
import 'package:dontskb_client/features/agent/agent_workspace_output_actions.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

class _ReviewRegressionApi extends ApiClient {
  _ReviewRegressionApi({
    this.proposalStatus = 'pending',
    this.includeBlockingIssue = false,
  }) : super(origin: Uri.parse('http://localhost'), bearer: () => 'session');

  String proposalStatus;
  bool includeBlockingIssue;
  final Map<String, int> assetReads = <String, int>{};
  String? copiedClipboard;

  static final Uint8List _validPng1x1 = base64Decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  );

  Map<String, dynamic> get proposal => {
    'id': 'prop-1',
    'kind': 'document_edit',
    'taskId': 'task-1',
    'targetId': 'doc-42',
    'goalRevision': 2,
    'baseRevision': 1,
    'summary': '更新架构说明',
    'digest': 'd' * 64,
    'status': proposalStatus,
    if (proposalStatus == 'applied')
      'receipt': {
        'action': 'document_create',
        'targetId': 'doc-new-99',
        'revision': 2,
      },
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/proposals/prop-1') {
      return {
        'proposal': proposal,
        'beforeTitle': '旧标题',
        'afterTitle': '新标题',
        'beforeMarkdown': '旧内容',
        'afterMarkdown': '新内容',
        'afterContent': {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': 'b-1'},
                'content': [
                  {'type': 'text', 'text': '新内容'},
                ],
              },
              {
                'type': 'assetImage',
                'attrs': {'blockId': 'b-2', 'assetId': 'att-img-1'},
              },
            ],
          },
        },
        'warnings': const [],
        'changedBlockIds': const ['b-1'],
        'artifacts': [
          {
            'artifactId': 'art-html',
            'artifactVersion': 1,
            'kind': 'html',
            'status': 'ready',
            'sourceAssetId': 'art-src-html',
            'sourceHash': 'hash-html',
            'pages': [
              {
                'name': 'HTML Preview',
                'assetId': 'art-page-1',
                'width': 120,
                'height': 80,
              },
            ],
            'warnings': const [
              {'code': 'HTML_STRUCTURE_ONLY', 'desc': '仅校验结构，未执行脚本'},
            ],
            'issues': includeBlockingIssue
                ? const [
                    {
                      'code': 'ERR_SYNTAX',
                      'path': 'index.html',
                      'message': '标签未闭合',
                    },
                  ]
                : const [],
            'rendererVersion': 'fixed',
            'repairAttemptsRemaining': 1,
          },
        ],
      };
    }
    if (path == '/api/v1/assets/art-src-html') {
      return {'id': 'art-src-html', 'size': 28, 'mimeType': 'text/html'};
    }
    if (path == '/api/v1/assets/art-page-1' ||
        path == '/api/v1/assets/att-img-1') {
      return {
        'id': path.split('/').last,
        'size': _validPng1x1.length,
        'mimeType': 'image/png',
      };
    }
    if (path == '/api/v1/documents') {
      return {
        'items': [
          {'id': 'doc-1', 'title': 'Q3 复盘', 'revision': 7},
        ],
      };
    }
    throw UnimplementedError('Unexpected GET $path');
  }

  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    assetReads[path] = (assetReads[path] ?? 0) + 1;
    if (path.contains('art-src-html')) {
      return Uint8List.fromList(utf8.encode('<html><body>ok</body></html>'));
    }
    return _validPng1x1;
  }
}

Widget _wrap(Widget child) {
  return ShadTheme(
    data: ShadThemeData(
      colorScheme: const ShadZincColorScheme.light(),
      brightness: Brightness.light,
    ),
    child: MaterialApp(home: Scaffold(body: child)),
  );
}

void main() {
  testWidgets(
    'embedded review hides duplicate chrome, shares cached bytes, folds healthy artifact tray, and formats applied receipts',
    (tester) async {
      final api = _ReviewRegressionApi();
      final controller = AgentController(api);
      addTearDown(controller.dispose);

      await tester.pumpWidget(
        _wrap(
          AgentProposalReview(
            controller: controller,
            proposal: api.proposal,
            isScopeCurrent: () => true,
            beforeDocumentWrite: (_) async => true,
            onClose: () {},
            embedded: true,
          ),
        ),
      );
      // Pump microtasks/futures without blocking on KbSkeleton repeat shimmer
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }

      // Embedded header suppresses duplicate title/返回产物; diff stats sit inline
      expect(find.text('返回产物'), findsNothing);
      expect(find.text('作品校验'), findsNothing);
      expect(find.text('全文预览'), findsOneWidget);
      expect(find.text('差异对比'), findsOneWidget);
      expect(find.text('+1'), findsOneWidget);
      expect(find.text('-1'), findsOneWidget);

      // Healthy artifact tray starts collapsed with human summary (no single-page dropdown or raw status)
      expect(find.text('附带作品 (1)'), findsOneWidget);
      expect(find.text('校验状态 · 已绑定'), findsNothing);
      expect(find.byType(DropdownButton<int>), findsNothing);
      expect(find.text('查看完整源码'), findsNothing);

      // Expanding the tray shares cached page bytes with parallel review verification (single read)
      await tester.tap(find.text('附带作品 (1)'));
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }
      expect(find.text('查看完整源码'), findsOneWidget);
      final pageReads = api.assetReads.entries
          .where((e) => e.key.contains('art-page-1'))
          .fold<int>(0, (sum, e) => sum + e.value);
      expect(pageReads, 1);

      // Toggling diff keeps IndexedStack live cleanly
      await tester.tap(find.text('差异对比'));
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.text('旧标题 → 新标题'), findsOneWidget);

      // Mock clipboard and expand + copy + collapse artifact source
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            api.copiedClipboard = (call.arguments as Map?)?['text'] as String?;
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );

      await tester.tap(find.text('查看完整源码'));
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }
      expect(
        find.textContaining('<html><body>ok</body></html>'),
        findsOneWidget,
      );
      expect(find.text('收起源码'), findsOneWidget);
      await tester.tap(find.text('复制'));
      await tester.pump();
      expect(api.copiedClipboard, '<html><body>ok</body></html>');
      await tester.tap(find.text('收起源码'));
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.textContaining('<html><body>ok</body></html>'), findsNothing);

      // Blocking issues on pending proposal auto-expand the tray immediately
      final blockingApi = _ReviewRegressionApi(
        proposalStatus: 'pending',
        includeBlockingIssue: true,
      );
      final blockingController = AgentController(blockingApi);
      addTearDown(blockingController.dispose);

      await tester.pumpWidget(
        _wrap(
          AgentProposalReview(
            key: const ValueKey('blocking'),
            controller: blockingController,
            proposal: blockingApi.proposal,
            isScopeCurrent: () => true,
            beforeDocumentWrite: (_) async => true,
            onClose: () {},
            embedded: true,
          ),
        ),
      );
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }
      expect(find.text('index.html：标签未闭合'), findsOneWidget);

      // Applied state shows human-readable receipt without raw enum/UUID
      final appliedApi = _ReviewRegressionApi(proposalStatus: 'applied');
      final appliedController = AgentController(appliedApi);
      addTearDown(appliedController.dispose);
      String? openedDoc;

      await tester.pumpWidget(
        _wrap(
          AgentProposalReview(
            key: const ValueKey('applied'),
            controller: appliedController,
            proposal: appliedApi.proposal,
            isScopeCurrent: () => true,
            onOpenDocument: (id) => openedDoc = id,
            onClose: () {},
            embedded: true,
          ),
        ),
      );
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }

      expect(find.text('已应用'), findsOneWidget);
      expect(find.text('已新建文章 · 第 2 版'), findsOneWidget);
      expect(find.textContaining('document_create'), findsNothing);
      expect(find.textContaining('doc-new-99'), findsNothing);

      await tester.tap(find.text('打开文章'));
      expect(openedDoc, 'doc-new-99');
    },
  );

  testWidgets(
    'AgentWorkspaceArticleMenu reflects bypass vs default approval and auto-submits empty composer once',
    (tester) async {
      await tester.pumpWidget(
        _wrap(
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              AgentWorkspaceArticleMenu(
                compact: false,
                approvalMode: 'bypass',
                onSelect: (_) {},
              ),
              AgentWorkspaceArticleMenu(
                compact: false,
                approvalMode: 'default',
                onSelect: (_) {},
              ),
            ],
          ),
        ),
      );

      final triggers = find.text('写入文章');
      expect(triggers, findsNWidgets(2));
      await tester.tap(triggers.first);
      await tester.pumpAndSettle();
      expect(find.text('Bypass 模式 · 自动写入'), findsOneWidget);
      expect(find.text('选择目标 · Bypass 自动写入'), findsOneWidget);
      expect(find.textContaining('进入审批'), findsNothing);
      await tester.tap(find.text('生成新文章').first);
      await tester.pumpAndSettle();

      await tester.tap(triggers.last);
      await tester.pumpAndSettle();
      expect(find.text('生成后审阅确认'), findsOneWidget);
      expect(find.text('选择目标 · 生成后确认'), findsOneWidget);

      // Article flow auto-submits when composer input is empty and preserves non-empty draft text.
      final api = _ReviewRegressionApi();
      final draft = AgentConversationDraft(
        accountScoped: true,
        owner: 'owner-1',
      );
      addTearDown(draft.dispose);
      var autoSubmitted = 0;
      String? lastNotice;

      final flow = AgentWorkspaceArticleFlow(
        api: api,
        draft: draft,
        composerBlocked: () => false,
        isScopeCurrent: (_, _) => true,
        chooseDocument: () async => {'id': 'doc-1', 'title': 'Q3 复盘'},
        onNotice: (msg) => lastNotice = msg,
        onStaged: () {},
      );
      addTearDown(flow.dispose);

      const AgentWorkspaceArticleSource source = (
        taskId: 'task-1',
        outputId: 'out-1',
        version: 1,
        sha256:
            'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        relativePath: 'outputs/summary.md',
        fileName: 'summary.md',
      );
      const AgentWorkspaceArticleRequest request = (
        action: AgentWorkspaceArticleAction.create,
        source: source,
      );

      await flow.stage(
        request,
        conversation: 'conv-1',
        owner: 'owner-1',
        autoSubmitIfEmpty: true,
        bypassApproval: true,
        onAutoSubmit: () async {
          autoSubmitted += 1;
        },
      );
      expect(autoSubmitted, 1);
      expect(lastNotice, '已开始自动生成新文章…');

      draft.input.text = '请重点保留架构图';
      await flow.stage(
        request,
        conversation: 'conv-1',
        owner: 'owner-1',
        autoSubmitIfEmpty: true,
        bypassApproval: true,
        onAutoSubmit: () async {
          autoSubmitted += 1;
        },
      );
      expect(autoSubmitted, 1);
      expect(draft.input.text, '请重点保留架构图');
      expect(lastNotice, contains('确认补充要求后点击发送'));
    },
  );

  test('isArtifactReportInformationalWarning only treats backend informational codes as non-blocking', () {
    expect(
      isArtifactReportInformationalWarning(const {
        'code': 'HTML_EXTERNAL_RESOURCES_BLOCKED',
        'desc': '任意文案',
      }),
      isTrue,
    );
    expect(
      isArtifactReportInformationalWarning(const {
        'code': 'HTML_STRUCTURE_ONLY',
        'desc': '仅核实源码结构与声明，服务端未执行作品脚本或验证运行效果。',
      }),
      isTrue,
    );
    expect(
      isArtifactReportInformationalWarning(const {
        'code': 'HTML_EXTERNAL_RESOURCES_DECLARED',
        'desc': '仅校验结构，未执行脚本',
      }),
      isFalse,
    );
    expect(
      isArtifactReportInformationalWarning(const {
        'code': 'UNKNOWN_WARNING',
        'desc': '该作品声明禁用外部资源，隔离预览会阻止网络依赖。',
      }),
      isFalse,
    );

    expect(
      artifactReportHasBlockingAlert(const {
        'status': 'ready',
        'sourceAssetId': 'art-src-html',
        'issues': [],
        'warnings': [
          {
            'code': 'HTML_EXTERNAL_RESOURCES_BLOCKED',
            'desc': '该作品声明禁用外部资源，隔离预览会阻止网络依赖。',
          },
          {
            'code': 'HTML_STRUCTURE_ONLY',
            'desc': '仅核实源码结构与声明，服务端未执行作品脚本或验证运行效果。',
          },
        ],
      }),
      isFalse,
    );
    expect(
      artifactReportHasBlockingAlert(const {
        'status': 'ready',
        'sourceAssetId': 'art-src-html',
        'issues': [],
        'warnings': [
          {'code': 'HTML_EXTERNAL_RESOURCES_DECLARED', 'desc': '需要确认'},
        ],
      }),
      isTrue,
    );
  });
}
