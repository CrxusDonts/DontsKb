import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_skill_api.dart';
import 'package:dontskb_client/features/agent/agent_skill_document.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('form mode preserves descriptions and unrelated YAML metadata', () {
    final parsed = parseSkillFields('''
---
name: 'note-review' # maintained name
description: |- # human description
  第一行
  第二行
metadata:
  author: Notes team
---

检查文章。
''');
    expect(parsed?.name, 'note-review');
    expect(parsed?.description, '第一行\n第二行');
    expect(parsed?.body, '检查文章。\n');
    expect(
      composeSkillMd(parsed!),
      contains('metadata:\n  author: Notes team'),
    );
    expect(parseSkillFields(composeSkillMd(parsed)), parsed);
  });

  test('an alias in a required field stays in source mode', () {
    expect(
      parseSkillFields(
        '---\nauthor-note: &description Notes\nname: sample\ndescription: *description\n---\n正文',
      ),
      isNull,
    );
  });

  test(
    'parses lightweight AgentSkillDetail manifest and computes live budget',
    () {
      final detail = AgentSkillDetail.fromJson(<String, Object?>{
        'id': 'skill-1',
        'name': 'review',
        'description': '复核',
        'builtin': false,
        'enabled': true,
        'sourceKind': 'upload_zip',
        'sourceRef': 'https://github.com/org/repo',
        'fileCount': 2,
        'skillMd': '---\nname: review\ndescription: 复核\n---\n正文',
        'files': <Object?>[
          <String, Object?>{
            'path': 'references/a.md',
            'size': 1200,
            'sha256': 'a' * 64,
          },
          <String, Object?>{
            'path': 'scripts/run.py',
            'size': 800,
            'sha256': 'b' * 64,
          },
        ],
        'revision': 3,
        'createdAt': '2026-12-06T00:00:00Z',
        'updatedAt': '2026-12-06T01:00:00Z',
      });
      expect(detail.files, hasLength(2));
      expect(detail.files.first.path, 'references/a.md');
      expect(detail.files.first.size, 1200);
      expect(detail.files.first.sha256, 'a' * 64);

      final manifest = <String, AgentSkillFileSummary>{
        for (final file in detail.files) file.path: file,
      };
      final skillBytes = utf8.encode(detail.skillMd).length;
      expect(
        computeSkillBundleBytes(
          skillMd: detail.skillMd,
          manifest: manifest,
          dirtyFiles: const {},
          deletedPaths: const {},
        ),
        skillBytes + 1200 + 800,
      );

      // Replace a.md with Chinese UTF-8 content, delete run.py, add new.txt.
      const editedA = '中文修改'; // 12 UTF-8 bytes
      const addedNew = 'hello'; // 5 UTF-8 bytes
      expect(
        computeSkillBundleBytes(
          skillMd: detail.skillMd,
          manifest: manifest,
          dirtyFiles: const {
            'references/a.md': editedA,
            'notes/new.txt': addedNew,
          },
          deletedPaths: const {'scripts/run.py'},
        ),
        skillBytes + 12 + 5,
      );
      expect(
        activeSkillFilePaths(
          manifest: manifest,
          dirtyFiles: const {
            'references/a.md': editedA,
            'notes/new.txt': addedNew,
          },
          deletedPaths: const {'scripts/run.py'},
        ),
        ['references/a.md', 'notes/new.txt'],
      );
      expect(formatSkillBytes(512), '512 B');
      expect(formatSkillBytes(1536), '1.5 KiB');
      expect(formatSkillBytes(maxSkillTotalBytes), '10 MiB');
    },
  );

  test(
    'AgentSkillApiClient encodes getSkillFile query and omits empty diff keys',
    () async {
      final requests = <({String method, Uri uri, Object? data})>[];
      final dio = Dio();
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            requests.add((
              method: options.method,
              uri: options.uri,
              data: options.data,
            ));
            if (options.method == 'GET' &&
                options.uri.path.endsWith('/files')) {
              handler.resolve(
                Response<Object?>(
                  requestOptions: options,
                  statusCode: 200,
                  data: <String, Object?>{
                    'code': 'success',
                    'data': <String, Object?>{
                      'path': 'references/guide.md',
                      'content': '参考内容',
                      'size': utf8.encode('参考内容').length,
                      'sha256': 'c' * 64,
                    },
                  },
                ),
              );
              return;
            }
            handler.resolve(
              Response<Object?>(
                requestOptions: options,
                statusCode: 200,
                data: <String, Object?>{
                  'code': 'success',
                  'data': <String, Object?>{
                    'id': 'skill/1',
                    'name': 'review',
                    'description': '复核',
                    'builtin': false,
                    'enabled': true,
                    'sourceKind': 'manual',
                    'sourceRef': null,
                    'fileCount': 0,
                    'skillMd': '---\nname: review\ndescription: 复核\n---\n更新',
                    'files': const <Object>[],
                    'revision': 4,
                    'createdAt': null,
                    'updatedAt': null,
                  },
                },
              ),
            );
          },
        ),
      );
      final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);

      final file = await api.getSkillFile('skill/1', 'references/guide.md');
      expect(file.content, '参考内容');
      expect(requests.last.method, 'GET');
      expect(requests.last.uri.path, '/api/v1/agent/skills/skill%2F1/files');
      expect(requests.last.uri.queryParameters['path'], 'references/guide.md');

      await api.updateSkill(
        'skill/1',
        baseRevision: 3,
        skillMd: '---\nname: review\ndescription: 复核\n---\n更新',
      );
      final fastPathBody = requests.last.data as Map<String, dynamic>;
      expect(fastPathBody, <String, Object?>{
        'baseRevision': 3,
        'skillMd': '---\nname: review\ndescription: 复核\n---\n更新',
      });
      expect(fastPathBody.containsKey('files'), isFalse);
      expect(fastPathBody.containsKey('fileUpserts'), isFalse);
      expect(fastPathBody.containsKey('fileDeletes'), isFalse);

      await expectLater(
        api.updateSkill(
          'skill/1',
          baseRevision: 3,
          skillMd: '---\nname: review\ndescription: 复核\n---\n更新',
          fileUpserts: const [
            AgentSkillFileInput(path: 'references/a.md', content: 'x'),
          ],
          fileDeletes: const ['references/a.md'],
        ),
        throwsArgumentError,
      );
    },
  );
}
