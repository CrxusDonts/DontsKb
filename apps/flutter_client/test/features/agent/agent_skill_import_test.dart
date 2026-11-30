import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_skill_import.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';
import 'package:dontskb_client/features/agent/agent_workspace_skill.dart';
import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class SkillImportApi extends ApiClient {
  SkillImportApi()
    : super(
        origin: Uri.parse('http://localhost'),
        bearer: () => 'test-account',
      );

  String? uploadedName;
  List<int>? uploadedBytes;
  final imports = <String>[];
  bool failSecond = true;

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/skills/import') {
      final form = data as FormData;
      expect(form.files.single.key, 'file');
      final file = form.files.single.value;
      uploadedName = file.filename;
      uploadedBytes = await file.finalize().expand((chunk) => chunk).toList();
      return {};
    }
    if (path.endsWith('/inspect-url')) {
      expect(data, {'url': 'owner/repo'});
      return {
        'canonicalUrl': 'https://github.com/owner/repo',
        'skills': [
          {
            'name': 'read-first',
            'description': '第一个',
            'skillPath': 'skills/read-first',
          },
          {
            'name': 'read-second',
            'description': '第二个',
            'skillPath': 'skills/read-second',
          },
          {
            'name': 'already',
            'description': '之前已安装',
            'skillPath': 'skills/already',
            'alreadyInstalled': true,
          },
          {
            'name': 'builtin',
            'description': '冲突的技能',
            'skillPath': 'skills/builtin',
            'conflictWithBuiltIn': true,
          },
        ],
      };
    }
    expect(path, '/api/v1/agent/skills/import-url');
    final body = data as Map<String, dynamic>;
    expect(body['url'], 'https://github.com/owner/repo');
    final skillPath = body['skillPath'] as String;
    imports.add(skillPath);
    if (skillPath == 'skills/read-second' && failSecond) {
      failSecond = false;
      throw const ApiException(message: '暂时失败');
    }
    return {};
  }
}

class OutputRepository extends AgentWorkspaceRepository {
  OutputRepository(super.api, this.bytes);

  final Uint8List bytes;
  String? requestedAsset;

  @override
  Future<Uint8List> asset(Map<String, dynamic> item) async {
    requestedAsset = item['assetId'] as String?;
    return bytes;
  }
}

Future<void> openImport(
  WidgetTester tester,
  SkillImportApi api, {
  Future<XFile?> Function()? pickFile,
}) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => showDialog<void>(
              context: context,
              builder: (_) => AgentSkillImport(api: api, pickFile: pickFile),
            ),
            child: const Text('打开导入'),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('打开导入'));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'workspace skill uses the selected version and waits for confirmation',
    (tester) async {
      final api = SkillImportApi();
      final bytes = Uint8List.fromList(
        utf8.encode(
          '---\nname: weekly-review\ndescription: 周报复核\n---\n\n核对每项风险。',
        ),
      );
      final repository = OutputRepository(api, bytes);
      final output = {
        'assetId': 'skill-v3',
        'fileName': 'SKILL.md',
        'version': 3,
        'size': bytes.length,
        'sha256': 'a' * 64,
      };
      expect(canSaveWorkspaceSkill(output), isTrue);
      expect(
        canSaveWorkspaceSkill({...output, 'fileName': 'skill.md'}),
        isFalse,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) {
                return TextButton(
                  onPressed: () =>
                      previewWorkspaceSkill(context, repository, output),
                  child: const Text('保存为技能'),
                );
              },
            ),
          ),
        ),
      );
      await tester.tap(find.text('保存为技能'));
      await tester.pumpAndSettle();
      expect(find.text('SKILL.md · v3'), findsOneWidget);
      expect(find.text('weekly-review'), findsOneWidget);
      expect(repository.requestedAsset, 'skill-v3');
      expect(api.uploadedName, isNull);
      await tester.tap(find.text('确认保存'));
      await tester.pumpAndSettle();
      expect(api.uploadedName, 'SKILL.md');
      expect(api.uploadedBytes, bytes);
    },
  );

  testWidgets(
    'skill file import sends the original bytes as a multipart file',
    (tester) async {
      final api = SkillImportApi();
      final bytes = Uint8List.fromList(
        utf8.encode('---\nname: file-review\ndescription: 校对\n---\n\n检查引用'),
      );
      await openImport(
        tester,
        api,
        pickFile: () async => XFile.fromData(bytes, path: 'SKILL.md'),
      );
      await tester.tap(find.text('文件'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('选择技能文件'));
      await tester.pumpAndSettle();
      expect(find.text('SKILL.md'), findsOneWidget);
      await tester.tap(find.text('导入文件'));
      await tester.pumpAndSettle();
      expect(api.uploadedName, 'SKILL.md');
      expect(api.uploadedBytes, bytes);
      expect(find.byType(AgentSkillImport), findsNothing);
    },
  );

  testWidgets('URL batch resumes only skills that were not installed', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1100, 850);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final api = SkillImportApi();
    await openImport(tester, api);
    await tester.enterText(find.byType(TextField), 'owner/repo');
    await tester.tap(find.text('检测链接'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('全选可导入技能'));
    await tester.pumpAndSettle();

    final install = find.text('导入所选技能');
    await tester.tap(install);
    await tester.pumpAndSettle();
    expect(find.textContaining('已导入 1 项'), findsOneWidget);
    expect(api.imports, ['skills/read-first', 'skills/read-second']);
    await tester.tap(install);
    await tester.pumpAndSettle();
    expect(api.imports, [
      'skills/read-first',
      'skills/read-second',
      'skills/read-second',
    ]);
    expect(find.byType(AgentSkillImport), findsNothing);
  });
}
