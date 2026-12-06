import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
import 'package:dontskb_client/features/agent/agent_skill_api.dart';
import 'package:dontskb_client/features/agent/agent_skill_import.dart';
import 'package:dontskb_client/features/agent/agent_workflow.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:uuid/uuid.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/gestures.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';
import 'package:dontskb_client/features/captures/capture_widgets.dart';
import 'package:dontskb_client/features/documents/document_session.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/documents/html_page_creation.dart';
import 'package:dontskb_client/features/settings/exchange_files.dart';
import 'package:dontskb_client/features/settings/workspace_exchange.dart';
import 'package:dontskb_client/platform/editor_asset_transfers.dart';
import 'package:dontskb_client/platform/html_editor_dialog.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show LogicalKeyboardKey;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  testWidgets('isolated Java workspace and three macOS destinations', (
    tester,
  ) async {
    final store = MemorySessionStore();
    late final SessionController session;
    late final String savedHtmlAsset;
    late final String savedHtmlPage;
    late final String connectionId;
    late final String replacementAssetId;
    late final String fallbackModelId;
    late final String permissionConversationId;
    late final String disposableCaptureId;
    late final String adjacentCaptureId;
    late final String galleryCaptureId;
    const replacementBlockId = 'native-image-replacement';
    await tester.runAsync(() async {
      final config = jsonDecode(
        await File(configPath).readAsString(),
      ) as Map<String, dynamic>;
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      session = SessionController(origin: origin, store: store);
      await session.signIn(
        config['username'] as String,
        config['password'] as String,
      );
      expect(session.account, isNotNull, reason: session.error);
      final assetService = AssetService(session.api);
      final bytes = Uint8List.fromList(
        base64Decode(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQmLjtPwAEwwJvTUevYAAAAABJRU5ErkJggg==',
        ),
      );
      final asset = await assetService.upload(
        filename: 'test.png',
        mimeType: 'image/png',
        bytes: bytes,
        kind: 'image',
      );
      final id = asset['id'] as String;
      expect(await assetService.read(id), orderedEquals(bytes));
      final site = await BlogApi(session.api).saveSite(0, {
        'siteKey': 'isolated-native-preview',
        'name': 'macOS 预览验收站点',
        'tagline': '隔离验收',
        'role': '作者',
        'introduction': '仅在隔离环境预览',
        'avatarAssetId': id,
        'links': [
          {'label': 'GitHub', 'url': 'https://github.com/example'},
        ],
        'about': {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': const Uuid().v4()},
                'content': [
                  {'type': 'text', 'text': '站点介绍正文'},
                ],
              },
            ],
          },
        },
      });
      expect(site['currentVersionId'], isNull);
      final anonymous = ApiClient(origin: origin);
      await expectLater(
        anonymous.getBytes('/api/v1/assets/$id/content'),
        throwsA(isA<ApiException>()),
      );
      final repository = CaptureRepository(
        request: (method, path, {data, query}) {
          if (method == 'GET') return session.api.get(path, query: query);
          if (method == 'POST') {
            return session.api.post(path, data: data, query: query);
          }
          throw ArgumentError(method);
        },
      );
      final created = await repository.create(
        rawText: '隔离测试收集',
        assetIds: [id],
      );
      final captureId = created['id'] as String;
      final detail = await repository.get(captureId);
      expect((detail['assets'] as List).single['assetId'], id);
      final promoted = await repository.promote(captureId);
      final documentId = promoted['documentId'] as String;
      final original = Map<String, dynamic>.from(
        await session.api.get('/api/v1/documents/$documentId') as Map,
      );
      final document = DocumentSession(session.api, documentId, original);
      final originalEditor = agentMap(agentMap(original['content'])['editor']);
      final originalBlocks = agentList(originalEditor['content']);
      const layout = {
        'blockId': replacementBlockId,
        'alt': '原图说明',
        'widthPercent': 65,
        'alignment': 'center',
        'blockHeight': 320,
      };
      Map<String, dynamic> imageDocument(Map<String, Object?> asset) => {
        ...originalEditor,
        'content': [
          ...originalBlocks,
          {
            'type': 'assetImage',
            'attrs': {...layout, ...asset},
          },
        ],
      };
      document.change(
        title: '隔离测试已保存',
        editor: imageDocument({
          'assetId': id,
          'filename': 'test.png',
          'mimeType': 'image/png',
          'size': bytes.length,
        }),
      );
      await document.save();
      expect(document.status, SaveStatus.saved);
      final galleryImage = base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGMQyTvxH4QBEX8Ek6FJCjMAAAAASUVORK5CYII=',
      );
      final galleryAsset = await assetService.upload(
        filename: 'gallery-second.png',
        mimeType: 'image/png',
        bytes: galleryImage,
        kind: 'image',
      );
      galleryCaptureId =
          (await repository.create(
                rawText: '',
                assetIds: [id, galleryAsset['id'] as String],
              ))['id']
              as String;
      await session.api.patch(
        '/api/v1/captures/$galleryCaptureId',
        data: {'title': '原生多图收集'},
      );
      adjacentCaptureId =
          (await repository.create(rawText: '原生详情导航收集', tags: ['原生已有标签']))['id']
              as String;
      disposableCaptureId =
          (await repository.create(rawText: '原生待清理收集'))['id'] as String;

      final commands = <Map<String, Object?>>[];
      final transfers = EditorAssetTransfers(
        assets: () => assetService,
        currentScope: () => session.account,
        canStart: () => true,
        pickFile: (kind) async {
          expect(kind, EditorFileKind.image);
          return XFile.fromData(bytes, path: 'replacement.png');
        },
        send: (command) async => commands.add(command),
        notice: fail,
        onChanged: () {},
      );
      try {
        await transfers.event({
          'type': 'assetTransferStart',
          'requestId': 3,
          'kind': 'image',
          'source': 'picker',
        });
        final uploaded = commands.singleWhere(
          (command) => command['type'] == 'insertTransferredAsset',
        );
        replacementAssetId = uploaded['assetId'] as String;
        expect(replacementAssetId, isNot(id));
        expect(
          await assetService.read(replacementAssetId),
          orderedEquals(bytes),
        );
        await transfers.event({
          'type': 'assetTransferInserted',
          'requestId': 3,
        });
        expect(transfers.pending, isFalse);
        document.change(
          editor: imageDocument({
            'assetId': replacementAssetId,
            'filename': uploaded['filename'],
            'mimeType': uploaded['mimeType'],
            'size': uploaded['size'],
          }),
        );
        await document.save();
        expect(document.status, SaveStatus.saved);
      } finally {
        transfers.clear();
      }
      final saved = Map<String, dynamic>.from(
        await session.api.get('/api/v1/documents/$documentId') as Map,
      );
      expect(saved['title'], '隔离测试已保存');
      expect(saved['revision'], greaterThan(original['revision'] as int));
      document.dispose();
      final archive = await session.api.postBytes(
        '/api/v1/exchange/exports',
        expectedContentType: 'application/zip',
        data: {
          'documentIds': [documentId],
          'includeDescendants': false,
        },
      );
      expect(archive.take(4), [80, 75, 3, 4]);
      final exchange = WorkspaceExchange(session.api);
      final exchangePreview = await exchange.preview([
        ExchangeFile(
          'flutter-roundtrip.md',
          Uint8List.fromList(utf8.encode('# 导入验证\n\n原始正文还在。')),
        ),
      ]);
      expect(exchangePreview['digest'], isA<String>());
      expect((await exchange.confirm())['state'], 'completed');

      final fixture = await Directory.systemTemp.createTemp(
        'dontskb-folder-import-',
      );
      try {
        final directory = Directory('${fixture.path}/目录导入验收');
        await Directory('${directory.path}/子目录').create(recursive: true);
        await Directory('${directory.path}/assets').create();
        await File('${directory.path}/概览.md').writeAsString(
          '# 目录导入概览\n\n[阅读子页](子目录/说明.md)\n\n![图示](assets/pixel.png)',
        );
        await File('${directory.path}/子目录/说明.md')
            .writeAsString('# 子页\n\n验收导入层级。');
        await File('${directory.path}/assets/pixel.png').writeAsBytes(bytes);
        final files = await readExchangeDirectory(directory.path);
        final reviewed = await exchange.preview(files, directory: true);
        final previewItems = {
          for (final item in agentList(reviewed['documents']))
            item['path']: item,
        };
        const rootPath = '目录导入验收';
        const parentPath = '$rootPath/子目录';
        const childPath = '$parentPath/说明.md';
        expect(reviewed['assetCount'], 1);
        expect(
          previewItems[childPath]!['parentId'],
          previewItems[parentPath]!['id'],
        );
        expect(
          previewItems[parentPath]!['parentId'],
          previewItems[rootPath]!['id'],
        );
        final receipt = await exchange.confirm();
        expect(receipt['state'], 'completed');
        final createdByPath = {
          for (final item in agentList(receipt['documents']))
            item['path']: item['id'],
        };
        final tree = agentList(await session.api.get('/api/v1/document-tree'));
        final child = tree.singleWhere(
          (item) => item['id'] == createdByPath[childPath],
        );
        expect(child['parentId'], createdByPath[parentPath]);
        final overviewId = createdByPath['$rootPath/概览.md'];
        final overview = agentMap(
          await session.api.get('/api/v1/documents/$overviewId'),
        );
        final blocks = agentList(
          agentMap(agentMap(overview['content'])['editor'])['content'],
        );
        final media = blocks.singleWhere(
          (block) => block['type'] == 'assetImage',
        );
        final asset = agentMap(media['attrs']);
        expect(
          await assetService.read(asset['assetId'] as String),
          orderedEquals(bytes),
        );
      } finally {
        await fixture.delete(recursive: true);
      }

      const uuid = Uuid();
      final connection = agentMap(
        await session.api.post(
          '/api/v1/agent/connections',
          data: {
            'operationId': uuid.v4(),
            'name': '隔离目录服务',
            'profile': 'contract',
            'authMode': 'bearer',
            'credential': 'synthetic-mcp-only',
          },
        ),
      );
      await uploadAgentSkillFile(
        session.api,
        XFile.fromData(
          Uint8List.fromList(
            utf8.encode(
              '---\nname: isolated-md\ndescription: Markdown 导入\n---\n检查引用。',
            ),
          ),
          path: 'SKILL.md',
        ),
      );
      // A synthetic ZIP with a root SKILL.md and one text reference.
      await uploadAgentSkillFile(
        session.api,
        XFile.fromData(
          base64Decode(
            'UEsDBBQAAAAAAAAAd118g+fUTwAAAE8AAAAIAAAAU0tJTEwubWQtLS0KbmFtZTogaXNvbGF0ZWQtemlwCmRlc2NyaXB0aW9uOiBBcmNoaXZlIHNtb2tlIHRlc3QKLS0tCgpSZWFkIHRoZSByZWZlcmVuY2UuUEsDBBQAAAAAAAAAd11HwhidGQAAABkAAAATAAAAcmVmZXJlbmNlcy9ndWlkZS5tZFN5bnRoZXRpYyByZWZlcmVuY2UgdGV4dC5QSwECFAMUAAAAAAAAAHddfIPn1E8AAABPAAAACAAAAAAAAAAAAAAAgAEAAAAAU0tJTEwubWRQSwECFAMUAAAAAAAAAHddR8IYnRkAAAAZAAAAEwAAAAAAAAAAAAAAgAF1AAAAcmVmZXJlbmNlcy9ndWlkZS5tZFBLBQYAAAAAAgACAHcAAAC/AAAAAAA=',
          ),
          path: 'isolated.zip',
        ),
      );
      final imported = agentList(await session.api.get('/api/v1/agent/skills'));
      final markdownSkill = imported.singleWhere(
        (skill) => skill['name'] == 'isolated-md',
      );
      final zipSkill = imported.singleWhere(
        (skill) => skill['name'] == 'isolated-zip',
      );
      expect(markdownSkill['sourceKind'], 'upload_md');
      expect(zipSkill['sourceKind'], 'upload_zip');
      final zipDetail = agentMap(
        await session.api.get('/api/v1/agent/skills/${zipSkill['id']}'),
      );
      final manifestFile = agentList(zipDetail['files']).single;
      expect(manifestFile['path'], 'references/guide.md');
      expect(
        manifestFile['size'],
        utf8.encode('Synthetic reference text.').length,
      );
      expect(manifestFile['sha256'], isA<String>());
      expect(manifestFile.containsKey('content'), isFalse);
      final lazyFile = await session.api.getSkillFile(
        zipSkill['id'] as String,
        'references/guide.md',
      );
      expect(lazyFile.path, 'references/guide.md');
      expect(lazyFile.content, 'Synthetic reference text.');
      connectionId = connection['id'] as String;
      expect(connection['credentialConfigured'], isTrue);
      expect(connection.containsKey('credential'), isFalse);
      final provider = agentMap(
        await session.api.post(
          '/api/v1/agent/model-providers',
          data: {
            'operationId': uuid.v4(),
            'baseRevision': 0,
            'name': '隔离模型服务',
            'apiStyle': 'responses',
            'useProxy': false,
            'baseUrl': config['modelOrigin'],
            'apiKey': 'synthetic-contract-only',
          },
        ),
      );
      final profile = Map<String, dynamic>.from(
        await session.api.post(
          '/api/v1/agent/model-profiles',
          data: {
            'operationId': uuid.v4(),
            'baseRevision': 0,
            'name': '隔离合成模型',
            'providerId': provider['id'],
            'modelName': 'contract-only',
            'enabled': true,
            'supportsVision': true,
          },
        ) as Map,
      );
      final catalog = Map<String, dynamic>.from(
        await session.api.get('/api/v1/agent/model-profiles') as Map,
      );
      await session.api.put(
        '/api/v1/agent/model-profiles/default',
        data: {
          'operationId': uuid.v4(),
          'catalogRevision': catalog['revision'],
          'selection': {
            'source': 'personal',
            'profileId': profile['id'],
            'expectedModelVersion': profile['configurationVersionId'],
            'expectedRevision': profile['revision'],
            'catalogRevision': catalog['revision'],
          },
        },
      );
      final fallback = agentMap(
        await session.api.post(
          '/api/v1/agent/model-profiles',
          data: {
            'operationId': uuid.v4(),
            'baseRevision': 0,
            'name': '隔离替代模型',
            'providerId': provider['id'],
            'modelName': 'contract-only',
            'enabled': true,
          },
        ),
      );
      fallbackModelId = fallback['id'] as String;
      final controller = AgentController(session.api);
      await controller.create();
      expect(controller.id, isNotNull, reason: controller.error);
      final conversation = controller.id!;
      permissionConversationId = conversation;
      final observedEvents = <AgentEvent>[];
      String? acceptedTaskId;
      Object? streamError;
      final subscription =
          parseAgentEvents(
            session.api.stream(
              '/api/v1/agent/conversations/$conversation/events',
              query: {'after': 0},
            ),
            conversation,
          ).listen(
            observedEvents.add,
            onError: (Object error) {
              streamError = error;
            },
          );
      expect(
        await controller.submit(
          '解释任务快照',
          documentId: documentId,
          captureId: captureId,
          inputAssetIds: [id],
          onAcceptedTask: (id) => acceptedTaskId = id,
        ),
        isTrue,
        reason: controller.error,
      );
      final deadline = DateTime.now().add(const Duration(seconds: 45));
      while (DateTime.now().isBefore(deadline) &&
          !(controller.snapshot?.tasks.any(
                (t) => [
                  'completed',
                  'blocked',
                  'failed',
                  'cancelled',
                ].contains(t['status']),
              ) ??
              false)) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      final tasks = controller.snapshot?.tasks ?? [];
      expect(
        tasks.any(
          (t) =>
              t['status'] == 'completed' && '${t['answer']}'.contains('合约回答'),
        ),
        isTrue,
        reason:
            'Agent 未完成：${controller.error}，状态：${tasks.map((t) => [t['status'], t['blocker']]).toList()}',
      );
      expect(streamError, isNull, reason: 'SSE 解析失败');
      expect(
        observedEvents.any((event) => event.kind == 'message_delta'),
        isTrue,
        reason: '未接收到消息 SSE',
      );
      expect(
        observedEvents.any((event) => event.kind == 'result'),
        isTrue,
        reason: '未接收到结果 SSE',
      );
      final task = tasks.singleWhere((item) => item['status'] == 'completed');
      expect(acceptedTaskId, task['id']);
      final workspace = agentMap(
        await session.api.get('/api/v1/agent/tasks/${task['id']}/workspace'),
      );
      final input = agentList(workspace['inputAssets']).single;
      expect(input['assetId'], id);
      expect(input['size'], bytes.length);
      final answerPreview = agentMap(
        await session.api.post(
          '/api/v1/documents/markdown/preview',
          data: {'markdown': task['answer']},
        ),
      );
      final answerCreate = {
        'operationId': uuid.v4(),
        'title': '来自 Agent 回答的页面',
        'content': answerPreview['content'],
      };
      final answerPage = agentMap(
        await session.api.post('/api/v1/documents', data: answerCreate),
      );
      final repeated = agentMap(
        await session.api.post('/api/v1/documents', data: answerCreate),
      );
      expect(repeated['id'], answerPage['id']);
      final answerDocument = agentMap(
        await session.api.get('/api/v1/documents/${answerPage['id']}'),
      );
      expect(jsonEncode(answerDocument['content']), contains('合约回答'));
      await subscription.cancel();
      controller.dispose();

      final workflowCapture = await repository.create(rawText: '隔离卡片原文');
      final organized = AgentController(session.api);
      await organized.create();
      try {
        expect(
          await organized.submit(
            '请将卡片整理成新的文章。',
            workflow: OrganizeCapture(
              workflowCapture['id'] as String,
              workflowCapture['revision'] as int,
              providedText: '补充后的隔离卡片原文',
            ),
          ),
          isTrue,
          reason: organized.error,
        );
        final end = DateTime.now().add(const Duration(seconds: 45));
        Map<String, dynamic> state = {};
        while (DateTime.now().isBefore(end)) {
          final active = organized.snapshot?.tasks;
          if (active != null && active.isNotEmpty) state = active.single;
          if ([
            'waiting_confirmation',
            'blocked',
            'cancelled',
          ].contains(state['status'])) {
            break;
          }
          await Future<void>.delayed(const Duration(milliseconds: 100));
        }
        expect(
          state['status'],
          'waiting_confirmation',
          reason: '${state['blocker']}',
        );
        expect(agentMap(state['workflow'])['captureId'], workflowCapture['id']);
        final proposal = agentList(state['proposals'])
            .singleWhere((p) => p['status'] == 'pending');
        expect(proposal['kind'], 'document_create');
        final preview = await organized.proposal(proposal['id'] as String);
        expect(preview['afterMarkdown'], contains('补充后的隔离卡片原文'));
        expect(
          await organized.decide(proposal, 'confirm'),
          isTrue,
          reason: organized.error,
        );
        final reviewed = agentMap(
          (await organized.proposal(proposal['id'] as String))['proposal'],
        );
        final receipt = agentMap(reviewed['receipt']);
        expect(receipt['action'], 'document_create');
        final newDocument = agentMap(
          await session.api.get('/api/v1/documents/${receipt['targetId']}'),
        );
        expect(newDocument['title'], '收集专用流程生成的隔离文章');
        expect(jsonEncode(newDocument['content']), contains('补充后的隔离卡片原文'));
      } finally {
        organized.dispose();
      }

      final diagramId = uuid.v4();
      final diagramArticle = agentMap(
        await session.api.post(
          '/api/v1/documents',
          data: {
            'operationId': uuid.v4(),
            'title': '待重画图表的隔离文章',
            'content': {
              'schemaVersion': 4,
              'editor': {
                'type': 'doc',
                'content': [
                  {
                    'type': 'codeBlock',
                    'attrs': {'blockId': diagramId, 'language': 'mermaid'},
                    'content': [
                      {'type': 'text', 'text': 'flowchart LR\n A --> B'},
                    ],
                  },
                ],
              },
            },
          },
        ),
      );
      final redraw = AgentController(session.api);
      await redraw.create();
      try {
        final id = diagramArticle['id'] as String;
        final revision = diagramArticle['revision'] as int;
        expect(
          await redraw.submit(
            '从上向下布局',
            workflow: ReplaceArticleDiagram(id, revision + 1, diagramId),
          ),
          isFalse,
        );
        expect(redraw.hasUnresolvedSubmission, isFalse);
        String? redrawId;
        expect(
          await redraw.submit(
            '从上向下布局',
            workflow: ReplaceArticleDiagram(id, revision, diagramId),
            onAcceptedTask: (taskId) => redrawId = taskId,
          ),
          isTrue,
          reason: redraw.error,
        );
        expect(redrawId, isNotNull);
        final redrawSnapshot = agentMap(
          await session.api.get(
            '/api/v1/agent/conversations/${redraw.id}/snapshot',
          ),
        );
        final redrawTask = agentList(redrawSnapshot['tasks'])
            .singleWhere((item) => item['id'] == redrawId);
        expect(
          agentMap(redrawTask['workflow']),
          containsPair('blockId', diagramId),
        );
        expect(
          agentMap(redrawTask['workflow']),
          containsPair('baseRevision', revision),
        );
        final stillOriginal = agentMap(
          await session.api.get('/api/v1/documents/$id'),
        );
        expect(stillOriginal['revision'], revision);
      } finally {
        redraw.dispose();
      }

      final diagramSource = Uint8List.fromList(
        utf8.encode(
          '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>',
        ),
      );
      final sourceAsset = await assetService.upload(
        filename: 'diagram.drawio',
        mimeType: 'text/plain',
        bytes: diagramSource,
        kind: 'attachment',
      );
      final drawioBlock = uuid.v4();
      final drawioAttrs = {
        'blockId': drawioBlock,
        'title': '手动画板',
        'widthPercent': 72,
        'alignment': 'center',
      };
      Map<String, dynamic> drawioContent([String? source, String? preview]) => {
        'schemaVersion': 4,
        'editor': {
          'type': 'doc',
          'content': [
            {
              'type': 'diagram',
              'attrs': {
                ...drawioAttrs,
                'sourceAssetId': source,
                'previewAssetId': preview,
              },
            },
          ],
        },
      };
      final drawioPage = agentMap(
        await session.api.post(
          '/api/v1/documents',
          data: {
            'operationId': uuid.v4(),
            'title': '手绘图保存验收',
            'content': drawioContent(),
          },
        ),
      );
      final drawioPath = '/api/v1/documents/${drawioPage['id']}';
      final updatedDrawio = agentMap(
        await session.api.put(
          drawioPath,
          data: {
            'baseRevision': drawioPage['revision'],
            'title': '手绘图保存验收',
            'content': drawioContent(sourceAsset['id'] as String, id),
          },
        ),
      );
      expect(updatedDrawio['revision'], (drawioPage['revision'] as int) + 1);
      final reloadedDrawio = agentMap(await session.api.get(drawioPath));
      final drawioNode = agentList(
        agentMap(agentMap(reloadedDrawio['content'])['editor'])['content'],
      ).single;
      expect(drawioNode['attrs'], containsPair('blockId', drawioBlock));
      expect(
        drawioNode['attrs'],
        containsPair('sourceAssetId', sourceAsset['id']),
      );
      expect(drawioNode['attrs'], containsPair('previewAssetId', id));
      expect(drawioNode['attrs'], containsPair('widthPercent', 72));
      expect(
        await assetService.read(sourceAsset['id'] as String),
        orderedEquals(diagramSource),
      );

      const htmlSource = '<!doctype html><title>隔离 HTML</title><p>重新打开保留原文</p>';
      final htmlAuthor = HtmlAuthorSession(assets: assetService)
        ..setText(htmlSource);
      final htmlAttributes = await htmlAuthor.save(
        title: '隔离 HTML',
        caption: '私有 HTML',
        height: 450,
        externalResources: false,
      );
      final htmlCreation = HtmlPageCreation(
        api: session.api,
        operationId: uuid.v4(),
        parentId: documentId,
        sameScope: () => session.account != null,
      );
      final htmlId = await htmlCreation.submit(htmlAttributes);
      savedHtmlPage = htmlId;
      expect(await htmlCreation.submit(htmlAttributes), htmlId);
      final htmlPath = '/api/v1/documents/$htmlId';
      final originalHtml = agentMap(await session.api.get(htmlPath));
      final stored = agentMap(
        agentList(
          agentMap(agentMap(originalHtml['content'])['editor'])['content'],
        ).single['attrs'],
      );
      expect(originalHtml['title'], '隔离 HTML');
      final htmlTree = agentList(
        await session.api.get('/api/v1/document-tree'),
      );
      expect(
        htmlTree.singleWhere((row) => row['id'] == htmlId)['parentId'],
        documentId,
      );
      expect(stored['assetId'], htmlAttributes['assetId']);
      expect(stored['blockId'], htmlCreation.operationId);
      final updatedAttributes =
          await HtmlAuthorSession(
            assets: assetService,
            initialAttributes: stored,
          ).save(
            title: '更新说明',
            caption: '仍旧使用原文件',
            height: 520,
            externalResources: true,
          );
      await session.api.put(
        htmlPath,
        data: {
          'baseRevision': originalHtml['revision'],
          'title': originalHtml['title'],
          'content': {
            'schemaVersion': 4,
            'editor': {
              'type': 'doc',
              'content': [
                {'type': 'htmlEmbed', 'attrs': updatedAttributes},
              ],
            },
          },
        },
      );
      final reloadedHtml = agentMap(await session.api.get(htmlPath));
      final edited = agentMap(
        agentList(
          agentMap(agentMap(reloadedHtml['content'])['editor'])['content'],
        ).single['attrs'],
      );
      expect(edited['title'], '更新说明');
      expect(edited['height'], 520);
      expect(edited['externalResources'], isTrue);
      expect(edited['blockId'], stored['blockId']);
      expect(edited['assetId'], stored['assetId']);
      savedHtmlAsset = edited['assetId'] as String;
      expect(
        utf8.decode(await assetService.read(edited['assetId'] as String)),
        htmlSource,
      );

      // SyntheticModel's EDIT_DOCUMENT route uses the real Agent tool loop;
      // the target is created only in this explicitly isolated test account.
      final blockId = uuid.v4();
      final approvalDocument = agentMap(
        await session.api.post(
          '/api/v1/documents',
          data: {
            'operationId': uuid.v4(),
            'title': 'Flutter Agent 审批验收',
            'content': {
              'schemaVersion': 4,
              'editor': {
                'type': 'doc',
                'content': [
                  {
                    'type': 'paragraph',
                    'attrs': {'blockId': blockId},
                    'content': [
                      {'type': 'text', 'text': '审批原文与其他文字。'},
                    ],
                  },
                ],
              },
            },
          },
        ),
      );
      final approvalDocumentId = approvalDocument['id'] as String;
      final baseRevision = approvalDocument['revision'] as int;
      final approvalController = AgentController(session.api);
      await approvalController.create();
      expect(
        approvalController.id,
        isNotNull,
        reason: approvalController.error,
      );
      expect(
        await approvalController.submit(
          '将审批原文改为审批新文，其他文字保留。EDIT_DOCUMENT:$approvalDocumentId',
          documentId: approvalDocumentId,
        ),
        isTrue,
        reason: approvalController.error,
      );
      final approvalDeadline = DateTime.now().add(const Duration(seconds: 90));
      Map<String, dynamic>? waitingTask;
      while (DateTime.now().isBefore(approvalDeadline)) {
        final candidates = approvalController.snapshot?.tasks ?? [];
        if (candidates.any(
          (task) => task['status'] == 'waiting_confirmation',
        )) {
          waitingTask = candidates.firstWhere(
            (task) => task['status'] == 'waiting_confirmation',
          );
          break;
        }
        if (candidates.any(
          (task) =>
              ['blocked', 'cancelled', 'completed'].contains(task['status']),
        )) {
          break;
        }
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      expect(
        waitingTask,
        isNotNull,
        reason:
            '未获得待确认任务：${approvalController.error}，${approvalController.snapshot?.tasks}',
      );
      final proposals = agentList(waitingTask!['proposals']);
      final edits = proposals
          .where(
            (p) => p['kind'] == 'document_edit' && p['status'] == 'pending',
          )
          .toList();
      expect(edits, hasLength(1));
      final proposal = edits.single;
      final review = await approvalController.proposal(
        proposal['id'] as String,
      );
      expect('${review['beforeMarkdown']}', contains('审批原文'));
      expect('${review['afterMarkdown']}', contains('审批新文'));
      final beforeConfirmation = agentMap(
        await session.api.get('/api/v1/documents/$approvalDocumentId'),
      );
      expect(beforeConfirmation['revision'], baseRevision);
      expect(beforeConfirmation['title'], 'Flutter Agent 审批验收');
      expect(
        await approvalController.decide(proposal, 'confirm'),
        isTrue,
        reason: approvalController.error,
      );
      final verified = agentMap(
        (await approvalController.proposal(
          proposal['id'] as String,
        ))['proposal'],
      );
      final receipt = agentMap(verified['receipt']);
      expect(verified['status'], 'applied');
      expect(receipt['action'], 'document_edit');
      expect(receipt['targetId'], approvalDocumentId);
      expect(receipt['revision'], baseRevision + 1);
      expect(receipt['operationId'], isA<String>());
      expect(receipt['resultHash'], isA<String>());
      final updated = agentMap(
        await session.api.get('/api/v1/documents/$approvalDocumentId'),
      );
      expect(updated['revision'], baseRevision + 1);
      expect(updated['title'], 'Agent确认的新标题');
      final editor = agentMap(agentMap(updated['content'])['editor']);
      final blocks = agentList(editor['content']);
      expect(agentMap(blocks.single['attrs'])['blockId'], blockId);
      final text = agentList(blocks.single['content'])
          .map((node) => node['text'] as String)
          .join();
      expect(text, '审批新文与其他文字。');
      approvalController.dispose();
    });

    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('nav-documents')), findsOneWidget);
    expect(find.text('待整理收集'), findsOneWidget);
    final settings = find.byType(SettingsScreen);
    Future<void> accountItem(String label) async {
      await tester.tap(find.byTooltip('账户'));
      await tester.pumpAndSettle();
      await tester.tap(find.text(label).last);
      await tester.pumpAndSettle();
    }

    await accountItem('回收站');
    await _waitForWidget(tester, find.text('回收站为空'));
    expect(settings, findsOneWidget);
    await accountItem('键盘快捷键');
    await _waitForWidget(tester, find.text('保存当前文章'));
    await accountItem('设置');
    await _waitForWidget(tester, find.text('文章字体'));
    final appearanceRow = find.widgetWithText(SettingsRow, '外观');
    await _waitForWidget(tester, appearanceRow);
    Future<void> selectTheme(String label, String theme, ThemeMode mode) async {
      final option = find.descendant(
        of: appearanceRow,
        matching: find.text(label),
      );
      await _waitForWidget(tester, option);
      await tester.ensureVisible(option);
      await tester.tap(option);
      // 成功保存不显示徽标，用新的 HTTP 读取确认真实持久化。
      await tester.runAsync(() async {
        final deadline = DateTime.now().add(const Duration(seconds: 10));
        Object? persisted;
        do {
          final saved = agentMap(
            await session.api.get('/api/v1/settings/preferences'),
          );
          persisted = saved['theme'];
          if (persisted == theme) break;
          await Future<void>.delayed(const Duration(milliseconds: 80));
        } while (DateTime.now().isBefore(deadline));
        expect(persisted, theme);
      });
      final selected = find.descendant(
        of: appearanceRow,
        matching: find.byWidgetPredicate(
          (widget) =>
              widget is KbSegmentedControl<String> && widget.value == theme,
          description: 'appearance control selected $theme',
        ),
      );
      await _waitForWidget(tester, selected);
      await tester.pumpAndSettle();
      expect(
        tester.widget<MaterialApp>(find.byType(MaterialApp).first).themeMode,
        mode,
      );
    }

    await selectTheme('深色', 'dark', ThemeMode.dark);
    expect(Theme.of(tester.element(appearanceRow)).brightness, Brightness.dark);
    await selectTheme('跟随系统', 'system', ThemeMode.system);
    await tester.tap(find.byKey(const ValueKey('nav-captures')));
    await tester.pumpAndSettle();
    expect(find.text('收集'), findsOneWidget);
    final disposableCapture = find.text('原生待清理收集');
    await _waitForWidget(tester, disposableCapture);
    await tester.tap(disposableCapture.first);
    final nextCapture = find.byTooltip('下一张卡片 (J)');
    await _waitForWidget(tester, nextCapture);
    await tester.tap(nextCapture);
    Finder captureDetail(String id) =>
        find.byKey(ValueKey('capture-detail-$id'));
    await _waitForWidget(tester, captureDetail(adjacentCaptureId));
    final previousCapture = find.byTooltip('上一张卡片 (K)');
    await _waitForWidget(tester, previousCapture);
    await tester.tap(previousCapture);
    await _waitForWidget(tester, captureDetail(disposableCaptureId));
    final editTitleButton = find.byTooltip('编辑标题');
    await _waitForWidget(tester, editTitleButton);
    await tester.tap(editTitleButton);
    await tester.pumpAndSettle();
    final cardTitle = find.widgetWithText(TextField, '卡片标题');
    await _waitForWidget(tester, cardTitle);
    await tester.enterText(cardTitle, '原生行内标题');
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await _waitForWidget(tester, find.byTooltip('标题已保存'));
    final detailScroll = find
        .descendant(
          of: find.byKey(
            ValueKey('capture-detail-scroll-$disposableCaptureId'),
          ),
          matching: find.byType(Scrollable),
        )
        .first;
    final captureTag = find.widgetWithText(TextField, '添加标签');
    await tester.scrollUntilVisible(captureTag, 140, scrollable: detailScroll);
    await tester.enterText(captureTag, '原生已有');
    final tagSuggestion = find.byKey(
      const ValueKey('capture-tag-suggestion-原生已有标签'),
    );
    await _waitForWidget(tester, tagSuggestion);
    await tester.ensureVisible(tagSuggestion);
    await tester.tap(tagSuggestion);
    await _waitForWidget(tester, find.widgetWithText(CaptureTagChip, '原生已有标签'));
    await tester.runAsync(() async {
      final card = agentMap(
        await session.api.get('/api/v1/captures/$disposableCaptureId'),
      );
      expect(card['title'], '原生行内标题');
      expect(
        agentList(card['tags']).map((item) => item['name']),
        contains('原生已有标签'),
      );
    });
    await tester.scrollUntilVisible(
      find.byTooltip('关闭详情'),
      -140,
      scrollable: detailScroll,
    );
    await tester.tap(find.byTooltip('关闭详情'));
    await tester.pumpAndSettle();
    final cardMenuKey = ValueKey('capture-card-actions-$disposableCaptureId');
    final cardMenu = find.byKey(cardMenuKey);
    final cardEnabled = find.byWidgetPredicate(
      (widget) =>
          widget is PopupMenuButton &&
          widget.key == cardMenuKey &&
          widget.enabled,
    );
    Future<void> captureCardAction(String label) async {
      await _waitForWidget(tester, cardEnabled);
      await Scrollable.ensureVisible(tester.element(cardMenu), alignment: .5);
      await tester.pumpAndSettle();
      await _waitForWidget(tester, cardMenu.hitTestable());
      await tester.tap(cardMenu);
      await tester.pumpAndSettle();
      await tester.tap(
        find
            .ancestor(
              of: find.text(label),
              matching: find.byWidgetPredicate(
                (widget) => widget is PopupMenuItem,
              ),
            )
            .last,
      );
      await tester.pumpAndSettle();
    }

    await captureCardAction('置顶');
    await tester.pump(const Duration(milliseconds: 300));
    final failure = tester
        .widgetList<Text>(find.textContaining('操作失败'))
        .map((widget) => widget.data)
        .join('\n');
    await tester.runAsync(() async {
      final current = agentMap(
        await session.api.get('/api/v1/captures/$disposableCaptureId'),
      );
      expect(current['archived'], isFalse, reason: failure);
      expect(current['trashedAt'], isNull, reason: failure);
      expect(current['pinned'], isTrue, reason: failure);
    });
    expect(captureDetail(disposableCaptureId), findsNothing);
    await tester.scrollUntilVisible(
      cardMenu,
      -160,
      scrollable: find.descendant(
        of: find.byKey(const ValueKey('capture-list')),
        matching: find.byType(Scrollable),
      ),
    );
    await _waitForWidget(tester, cardEnabled);
    await _waitForWidget(tester, find.byIcon(LucideIcons.pin));
    await captureCardAction('移到回收站');
    await _waitForWidget(tester, find.text('已移入回收站'));
    Future<void> selectCaptureView(String view, String dropdownLabel) async {
      final option = find.byKey(ValueKey('capture-filter-view-$view'));
      if (option.evaluate().isNotEmpty) {
        await Scrollable.ensureVisible(tester.element(option), alignment: .5);
        await tester.pumpAndSettle();
        await _waitForWidget(tester, option.hitTestable());
        await tester.tap(option.hitTestable());
      } else {
        await tester.tap(find.byType(DropdownButton<String>).first);
        await tester.pumpAndSettle();
        await tester.tap(find.text(dropdownLabel).last);
      }
      await tester.pumpAndSettle();
    }

    await selectCaptureView('trashed', '回收站');
    await captureCardAction('永久删除');
    await tester.pumpAndSettle();
    await tester.tap(find.text('取消').last);
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      final current = agentMap(
        await session.api.get('/api/v1/captures/$disposableCaptureId'),
      );
      expect(current['trashedAt'], isNotNull);
    });
    await captureCardAction('永久删除');
    await tester.tap(find.text('确认永久删除'));
    final deleteDialog = find.text('永久删除这张卡片？');
    final deadline = DateTime.now().add(const Duration(seconds: 10));
    while ((deleteDialog.evaluate().isNotEmpty ||
            cardMenu.evaluate().isNotEmpty) &&
        DateTime.now().isBefore(deadline)) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(deleteDialog, findsNothing);
    expect(cardMenu, findsNothing);
    expect(captureDetail(disposableCaptureId), findsNothing);
    await tester.pumpAndSettle();
    expect(find.text('已移入回收站'), findsNothing);
    await tester.runAsync(() async {
      await expectLater(
        session.api.get('/api/v1/captures/$disposableCaptureId'),
        throwsA(
          isA<ApiException>().having(
            (error) => error.statusCode,
            'status',
            404,
          ),
        ),
      );
      final adjacent = agentMap(
        await session.api.get('/api/v1/captures/$adjacentCaptureId'),
      );
      expect(adjacent['rawText'], '原生详情导航收集');
    });
    await selectCaptureView('all', '全部');
    await _waitForWidget(tester, find.text('原生详情导航收集'));
    Future<void> tapAfterScrolling(
      Finder control,
      Finder scrollable,
      double delta,
    ) async {
      await tester.scrollUntilVisible(control, delta, scrollable: scrollable);
      await Scrollable.ensureVisible(tester.element(control), alignment: .5);
      await tester.pumpAndSettle();
      await _waitForWidget(tester, control.hitTestable());
      await tester.tap(control);
    }

    final galleryCard = find.text('原生多图收集');
    await tapAfterScrolling(
      galleryCard,
      find.descendant(
        of: find.byKey(const ValueKey('capture-list')),
        matching: find.byType(Scrollable),
      ),
      140,
    );
    await _waitForWidget(tester, captureDetail(galleryCaptureId));
    final galleryScroll = find
        .descendant(
          of: find.byKey(ValueKey('capture-detail-scroll-$galleryCaptureId')),
          matching: find.byType(Scrollable),
        )
        .first;
    final nextImage = find.byTooltip('下一张图片');
    await tapAfterScrolling(nextImage, galleryScroll, 140);
    await _waitForWidget(tester, find.text('2 / 2 · 2×1'));
    final openOriginal = find.byTooltip('放大查看图片');
    await tapAfterScrolling(openOriginal, galleryScroll, -100);
    await _waitForWidget(tester, find.byType(InteractiveViewer));
    await tester.sendKeyEvent(LogicalKeyboardKey.equal);
    await _waitForWidget(tester, find.text('125%'));
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(find.byType(InteractiveViewer), findsNothing);
    await tester.tap(find.byKey(const ValueKey('nav-blog')));
    await _waitForWidget(tester, find.text('macOS 预览验收站点'));
    final previewBlog = find.widgetWithText(ShadButton, '预览并发布');
    await _waitForWidget(tester, previewBlog);
    await tester.tap(previewBlog);
    await _waitForWidget(tester, find.text('站点发布预览'));
    await _waitForWidget(
      tester,
      find.byWidgetPredicate(
        (widget) =>
            widget is ShadButton &&
            widget.enabled &&
            widget.onPressed != null &&
            widget.child is Text &&
            (widget.child as Text).data == '确认发布',
      ),
    );
    await tester.tap(find.widgetWithText(ShadButton, '取消').last);
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      expect((await BlogApi(session.api).site())!['currentVersionId'], isNull);
    });
    await tester.tap(find.byKey(const ValueKey('nav-agent')));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Agent 设置'), findsOneWidget);
    await tester.tap(find.text('新对话').first);
    final composer = find.byWidgetPredicate(
      (widget) =>
          widget is TextField &&
          (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
    );
    await _waitForWidget(tester, composer);
    await tester.enterText(composer, '切换设置后保留的输入');
    await tester.tap(find.byTooltip('Agent 设置'));
    await tester.pumpAndSettle();
    await _waitForWidget(tester, settings);
    Future<void> selectCategory(SettingsCategory category) async {
      final select = find.descendant(
        of: settings,
        matching: find.byKey(const ValueKey('settings-category-select')),
      );
      if (select.evaluate().isNotEmpty) {
        await tester.tap(select);
        await tester.pumpAndSettle();
        await tester.tap(
          find
              .widgetWithText(ShadOption<SettingsCategory>, category.label)
              .last,
        );
      } else {
        await tester.tap(
          find.descendant(
            of: settings,
            matching: find.byKey(ValueKey('settings-nav-${category.name}')),
          ),
        );
      }
      await tester.pumpAndSettle();
    }

    await _waitForWidget(tester, find.text('新建技能'));
    await tester.tap(find.text('新建技能'));
    await tester.pumpAndSettle();
    Finder skillField(String label) => find.byWidgetPredicate(
      (widget) => widget is TextField && widget.decoration?.labelText == label,
    );
    await tester.enterText(skillField('技能名称'), 'native-verify');
    await tester.enterText(skillField('技能简介'), '从 macOS 创建');
    await tester.tap(find.text('保存技能'));
    final saveSkillButton = find.text('保存技能');
    final newSkillRow = find.widgetWithText(SettingsRow, 'native-verify');
    final newSkill = find.descendant(
      of: newSkillRow,
      matching: find.text('native-verify'),
    );
    Future<void> waitForSkillCondition(bool Function() ready) async {
      final deadline = DateTime.now().add(const Duration(seconds: 10));
      while (!ready() && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(ready(), isTrue);
    }

    await waitForSkillCondition(
      () =>
          saveSkillButton.evaluate().isEmpty && newSkill.evaluate().isNotEmpty,
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(newSkill);
    await tester.tap(newSkill);
    await _waitForWidget(tester, find.text('编辑技能'));
    await _waitForWidget(tester, skillField('技能简介'));
    await tester.pumpAndSettle();
    await tester.enterText(skillField('技能简介'), '从 macOS 更新');
    await tester.tap(find.text('保存技能'));
    await waitForSkillCondition(
      () =>
          saveSkillButton.evaluate().isEmpty &&
          find
              .descendant(
                of: newSkillRow,
                matching: find.textContaining('从 macOS 更新'),
              )
              .evaluate()
              .isNotEmpty,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('删除 native-verify'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('删除技能'));
    await waitForSkillCondition(() => newSkillRow.evaluate().isEmpty);
    await tester.pumpAndSettle();
    expect(newSkillRow, findsNothing);
    await selectCategory(SettingsCategory.connections);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(ShadButton, 'MCP 服务'));
    await tester.pumpAndSettle();
    await _waitForWidget(tester, find.text('隔离目录服务 · 待连接'));
    await tester.ensureVisible(find.text('继续连接'));
    await tester.tap(find.text('继续连接'));
    final confirmConnection = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.text('继续连接'),
    );
    await _waitForWidget(tester, confirmConnection);
    await tester.tap(confirmConnection);
    await _waitForWidget(tester, find.text('隔离目录服务 · 已连接'));
    await tester.runAsync(() async {
      final grants = agentList(
        await session.api.get('/api/v1/agent/connections/$connectionId/grants'),
      );
      expect(grants, isEmpty);
    });
    final selector = find.byKey(
      const ValueKey('capture-conversation-selector'),
    );
    final conversationMenu = find.descendant(
      of: selector,
      matching: find.byType(DropdownButton<String>),
    );
    final options = tester
        .widget<DropdownButton<String>>(conversationMenu)
        .items!;
    final targetOption = options.singleWhere(
      (item) => item.value == permissionConversationId,
    );
    final targetLabel = (targetOption.child as Text).data!;
    await tester.ensureVisible(conversationMenu);
    await tester.tap(conversationMenu);
    await tester.pumpAndSettle();
    final conversationItem = find.text(targetLabel).last;
    await tester.ensureVisible(conversationItem);
    await tester.tap(conversationItem);
    await tester.pumpAndSettle();
    final grant = find.text('授权此设备一小时');
    await tester.ensureVisible(grant);
    await tester.tap(grant);
    await _waitForWidget(tester, find.textContaining('已授权新建文字条目'));
    await tester.runAsync(() async {
      final capabilities = agentList(
        await session.api.get(
          '/api/v1/agent/conversations/$permissionConversationId/capture-grants',
        ),
      );
      expect(capabilities.single['conversationId'], permissionConversationId);
      expect(capabilities.single['currentDevice'], true);
    });
    final revoke = find.widgetWithText(ShadButton, '撤销授权');
    await tester.ensureVisible(revoke);
    await tester.tap(revoke);
    await _waitForWidget(tester, find.textContaining('已撤销 · 到期'));

    await selectCategory(SettingsCategory.models);
    final fallbackTile = find.widgetWithText(SettingsRow, '隔离替代模型');
    await _waitForWidget(tester, fallbackTile);
    final editFallback = find.byTooltip('编辑 隔离替代模型');
    await _waitForWidget(tester, editFallback);
    await tester.ensureVisible(editFallback);
    await tester.tap(editFallback);
    await tester.pumpAndSettle();
    await tester.tap(find.text('高级设置'));
    await tester.pumpAndSettle();
    for (final (label, value) in [('最大输出 token', '7777'), ('请求超时（秒）', '240')]) {
      final field = skillField(label);
      await tester.ensureVisible(field);
      await tester.enterText(field, value);
    }
    final summaryRow = find.widgetWithText(SettingsRow, '显示推理摘要');
    final summarySwitch = find.descendant(
      of: summaryRow,
      matching: find.byType(ShadSwitch),
    );
    await tester.ensureVisible(summarySwitch);
    await tester.tap(summarySwitch);
    await tester.tap(find.text('保存模型'));
    await _waitForWidget(
      tester,
      find.descendant(of: fallbackTile, matching: find.textContaining('推理摘要')),
    );
    await tester.pumpAndSettle();
    Finder quick(String label) => find.descendant(
      of: fallbackTile,
      matching: find.widgetWithText(ShadButton, label),
    );
    await tester.ensureVisible(quick('暂停新任务'));
    await tester.tap(quick('暂停新任务'));
    await _waitForWidget(tester, quick('恢复新任务'));
    await tester.tap(quick('恢复新任务'));
    await _waitForWidget(tester, quick('暂停新任务'));
    final archive = find.byTooltip('归档 隔离合成模型');
    await tester.ensureVisible(archive);
    await tester.tap(archive);
    await tester.pumpAndSettle();
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(DropdownButtonFormField<String>),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('隔离替代模型').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认归档'));
    final archiveDeadline = DateTime.now().add(const Duration(seconds: 10));
    while (find.widgetWithText(SettingsRow, '隔离合成模型').evaluate().isNotEmpty &&
        DateTime.now().isBefore(archiveDeadline)) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.pumpAndSettle();
    expect(find.widgetWithText(SettingsRow, '隔离合成模型'), findsNothing);
    await tester.runAsync(() async {
      final catalog = agentMap(
        await session.api.get('/api/v1/agent/model-profiles'),
      );
      expect(catalog['defaultProfileId'], fallbackModelId);
      final current = agentList(catalog['items']).single;
      expect(current['id'], fallbackModelId);
      expect(current['enabled'], true);
      expect(current['reasoningSummary'], true);
      expect(current.containsKey('apiKey'), isFalse);
      expect(
        agentMap(current['options']),
        containsPair('maxOutputTokens', 7777),
      );
      expect(
        agentMap(current['options']),
        containsPair('requestTimeoutSeconds', 240),
      );
    });
    await tester.tap(
      find.descendant(of: settings, matching: find.byTooltip('返回工作区')),
    );
    await tester.pumpAndSettle();
    expect(settings, findsNothing);
    expect(tester.widget<TextField>(composer).controller?.text, '切换设置后保留的输入');

    await tester.tap(find.byKey(const ValueKey('nav-documents')));
    await tester.pumpAndSettle();
    expect(find.text('继续写作'), findsOneWidget);
    final palette = find.byType(Dialog);
    Finder paletteResult(String label) => find.descendant(
      of: find.descendant(of: palette, matching: find.byType(ListView)),
      matching: find.text(label),
    );
    await tester.tap(find.byKey(const ValueKey('sidebar-search-button')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('command-palette-input')),
      '隔离测试已保存',
    );
    await tester.pump(const Duration(milliseconds: 350));
    await _waitForWidget(tester, paletteResult('隔离测试已保存'));
    await tester.tap(paletteResult('隔离测试已保存').first);
    await tester.pumpAndSettle();
    await _waitForWidget(tester, find.byTooltip('修改已保存到服务器'));
    final page = tester.state<DocumentsScreenState>(
      find.byType(DocumentsScreen),
    );
    final openDeadline = DateTime.now().add(const Duration(seconds: 10));
    while (!page.editorController.isOpen &&
        DateTime.now().isBefore(openDeadline)) {
      await tester.pump(const Duration(milliseconds: 150));
    }
    expect(page.editorController.isOpen, isTrue);
    final reopened = await page.editorController.requestDocumentSnapshot();
    final image = agentList(reopened?.content['content']).singleWhere(
      (block) => agentMap(block['attrs'])['blockId'] == replacementBlockId,
    );
    expect(image['type'], 'assetImage');
    expect(
      agentMap(image['attrs']),
      containsPair('assetId', replacementAssetId),
    );
    expect(agentMap(image['attrs']), containsPair('alt', '原图说明'));
    expect(agentMap(image['attrs']), containsPair('widthPercent', 65));
    expect(agentMap(image['attrs']), containsPair('alignment', 'center'));
    expect(agentMap(image['attrs']), containsPair('blockHeight', 320));
    Future<Set<String>> conversationIds() async =>
        (await tester.runAsync(() async {
          final conversations = agentList(
            await session.api.get('/api/v1/agent/conversations'),
          );
          return conversations.map((item) => item['id'] as String).toSet();
        }))!;
    final previousConversations = await conversationIds();
    await tester.tap(find.byTooltip('询问助手'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('新对话'));
    await _waitForWidget(tester, composer);
    await tester.enterText(composer, '侧栏未发送的内容');
    final referenceConversation = (await conversationIds())
        .difference(previousConversations)
        .single;
    final grip = find.byTooltip('拖拽到 Agent 输入框引用页面：隔离 HTML');
    await _waitForWidget(tester, grip);
    await tester.ensureVisible(grip);
    final drag = await tester.startGesture(
      tester.getCenter(grip),
      kind: PointerDeviceKind.mouse,
    );
    await drag.moveBy(const Offset(18, 0));
    await tester.pump();
    await drag.moveTo(tester.getCenter(composer));
    await tester.pump();
    expect(find.text('松开以引用页面'), findsOneWidget);
    expect(find.text('移到根目录'), findsNothing);
    await drag.up();
    await tester.pumpAndSettle();
    final attachedPage = find.byTooltip('移除页面：隔离 HTML');
    expect(attachedPage, findsOneWidget);
    await tester.tap(find.byTooltip('Agent 设置'));
    await _waitForWidget(tester, settings);
    await tester.tap(
      find.descendant(of: settings, matching: find.byTooltip('返回工作区')),
    );
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(composer).controller?.text, '侧栏未发送的内容');
    expect(attachedPage, findsOneWidget);
    expect(page.editorController.isOpen, true);
    await tester.tap(find.byTooltip('发送'));
    await tester.pump();
    await tester.runAsync(() async {
      final path =
          '/api/v1/agent/conversations/$referenceConversation/snapshot';
      final deadline = DateTime.now().add(const Duration(seconds: 12));
      var frozen = <String>{};
      while (DateTime.now().isBefore(deadline)) {
        final snapshot = agentMap(await session.api.get(path));
        final tasks = agentList(snapshot['tasks']);
        if (tasks.isNotEmpty) {
          frozen = agentList(tasks.single['materials'])
              .map((material) => material['documentId'])
              .whereType<String>()
              .toSet();
          if (frozen.contains(savedHtmlPage)) break;
        }
        await Future<void>.delayed(const Duration(milliseconds: 120));
      }
      expect(frozen, {page.session!.id, savedHtmlPage});
    });
    await tester.tap(find.byTooltip('关闭 Agent'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('sidebar-search-button')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('command-palette-input')),
      '工具工作区',
    );
    await tester.pumpAndSettle();
    await _waitForWidget(tester, paletteResult('工具工作区'));
    await tester.tap(paletteResult('工具工作区').first);
    await tester.pumpAndSettle();
    final toolDeadline = DateTime.now().add(const Duration(seconds: 5));
    while (find.byTooltip('返回工作区').evaluate().isEmpty &&
        DateTime.now().isBefore(toolDeadline)) {
      await tester.pump(const Duration(milliseconds: 150));
    }
    expect(
      find.byTooltip('返回工作区'),
      findsOneWidget,
      reason: '未保存提示是否出现：${find.text('文档尚未保存').evaluate().isNotEmpty}',
    );
    await tester.tap(find.byTooltip('返回工作区'));
    await tester.pumpAndSettle();
    expect(find.text('继续写作'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('sidebar-search-button')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('command-palette-input')),
      '隔离 HTML',
    );
    await tester.pump(const Duration(milliseconds: 350));
    await _waitForWidget(tester, paletteResult('隔离 HTML'));
    await tester.tap(paletteResult('隔离 HTML').first);
    await tester.pumpAndSettle();
    final htmlPage = tester.state<DocumentsScreenState>(
      find.byType(DocumentsScreen),
    );
    final htmlDeadline = DateTime.now().add(const Duration(seconds: 10));
    while ((htmlPage.session?.id != savedHtmlPage ||
            !htmlPage.editorController.isOpen) &&
        DateTime.now().isBefore(htmlDeadline)) {
      await tester.pump(const Duration(milliseconds: 140));
    }
    expect(htmlPage.session?.id, savedHtmlPage);
    expect(htmlPage.editorController.isOpen, isTrue);
    final htmlSnapshot = await tester.runAsync(
      htmlPage.editorController.requestDocumentSnapshot,
    );
    final htmlBlock = agentList(htmlSnapshot?.content['content'])
        .singleWhere((block) => block['type'] == 'htmlEmbed');
    expect(agentMap(htmlBlock['attrs'])['assetId'], savedHtmlAsset);

    const parentTitle = '隔离测试已保存';
    const childTitle = '原生页面树隔离子页';
    DocumentsScreenState documentScreen() =>
        tester.state<DocumentsScreenState>(find.byType(DocumentsScreen));
    Future<List<Map<String, dynamic>>> readTree() async =>
        (await tester.runAsync(
          () async => agentList(await session.api.get('/api/v1/document-tree')),
        ))!;
    final parentId = (await readTree()).singleWhere(
      (row) => row['title'] == parentTitle,
    )['id'];
    Future<void> rowAction(String title, String action) async {
      final menu = find.byTooltip('页面操作：$title');
      await _waitForWidget(tester, menu);
      await tester.tap(menu);
      await tester.pumpAndSettle();
      await tester.tap(find.text(action));
      await tester.pumpAndSettle();
    }

    Future<void> waitForPage(String step, bool Function() matches) async {
      final deadline = DateTime.now().add(const Duration(seconds: 12));
      while (!matches() && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      if (!matches()) {
        final current = documentScreen().session;
        final notices = tester.widgetList<SnackBar>(find.byType(SnackBar));
        final status =
            '${current?.current.title} / ${current?.status} / '
            'editor ${documentScreen().editorController.isOpen} / '
            '${notices.map((notice) => (notice.content as Text).data).toList()}';
        fail('$step did not complete. Current: $status.');
      }
    }

    await rowAction(parentTitle, '新建子页面');
    final leavePrompt = find.text('文档尚未保存');
    await waitForPage(
      'child creation or departure confirmation',
      () =>
          leavePrompt.evaluate().isNotEmpty ||
          (documentScreen().session?.current.title == '' &&
              documentScreen().editorController.isOpen),
    );
    if (leavePrompt.evaluate().isNotEmpty) {
      await tester.tap(find.text('放弃修改'));
      await tester.pumpAndSettle();
    }
    await waitForPage(
      'open new child',
      () =>
          documentScreen().session?.current.title == '' &&
          documentScreen().editorController.isOpen,
    );
    final childId = documentScreen().session!.id;
    expect(
      (await readTree()).singleWhere((row) => row['id'] == childId)['parentId'],
      parentId,
    );
    expect(
      find.byKey(const ValueKey('document-breadcrumb-title')),
      findsOneWidget,
    );
    expect(
      await tester.runAsync(documentScreen().editorController.focusTitle),
      isTrue,
    );
    expect(
      await tester.runAsync(
        () => documentScreen().editorController.setTitle(childTitle),
      ),
      isTrue,
    );
    documentScreen().session!.change(title: childTitle);
    await tester.pump();
    await waitForPage(
      'save child title',
      () => documentScreen().session?.confirmed.title == childTitle,
    );
    await rowAction(parentTitle, '打开页面');
    await waitForPage(
      'open parent from row',
      () =>
          documentScreen().session?.id == parentId &&
          documentScreen().editorController.isOpen,
    );
    await rowAction(childTitle, '移动页面');
    final destinations = find.byKey(const ValueKey('move-document-dialog'));
    await _waitForWidget(tester, destinations);
    await tester.tap(
      find.descendant(of: destinations, matching: find.text('工作区顶层')),
    );
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      final deadline = DateTime.now().add(const Duration(seconds: 10));
      Map<String, dynamic> child;
      do {
        final rows = agentList(await session.api.get('/api/v1/document-tree'));
        child = rows.singleWhere((row) => row['id'] == childId);
        if (child['parentId'] == null) break;
        await Future<void>.delayed(const Duration(milliseconds: 100));
      } while (DateTime.now().isBefore(deadline));
      expect(child['parentId'], isNull);
      expect(child['title'], childTitle);
    });
    expect(documentScreen().session?.id, parentId);
    await tester.pumpWidget(const SizedBox.shrink());

    await tester.runAsync(() async {
      await session.signOut();
      expect(store.tokens, isEmpty);
      session.dispose();
    });
  }, skip: configPath.isEmpty);
}

Future<void> _waitForWidget(WidgetTester tester, Finder finder) async {
  final deadline = DateTime.now().add(const Duration(seconds: 10));
  while (finder.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(finder, findsOneWidget);
}
