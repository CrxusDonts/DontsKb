import 'dart:async';
import 'dart:io';

import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_workspace_asset.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class _AssetRepository extends AgentWorkspaceRepository {
  _AssetRepository() : super(ApiClient(origin: Uri.parse('http://localhost')));

  int fetchCount = 0;

  @override
  Future<Uint8List> asset(Map<String, dynamic> item) async {
    fetchCount += 1;
    return Uint8List.fromList((item['assetId'] as String).codeUnits);
  }
}

void main() {
  final binding = TestWidgetsFlutterBinding.ensureInitialized();

  test('download keeps the original bytes when another output opens', () async {
    final directory = await Directory.systemTemp.createTemp(
      'agent_asset_save_',
    );
    addTearDown(() => directory.delete(recursive: true));
    final destination = File('${directory.path}/original.txt');
    final dialogOpened = Completer<void>();
    final savePath = Completer<String>();
    const channel = MethodChannel('plugins.flutter.io/file_selector');
    binding.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) {
      expect(call.method, 'getSavePath');
      expect(call.arguments['suggestedName'], 'original.txt');
      dialogOpened.complete();
      return savePath.future;
    });
    addTearDown(
      () => binding.defaultBinaryMessenger.setMockMethodCallHandler(
        channel,
        null,
      ),
    );

    final asset = AgentWorkspaceAsset(_AssetRepository());
    addTearDown(asset.dispose);
    final original = {
      'assetId': 'original',
      'fileName': 'original.txt',
      'size': 8,
    };
    final next = {'assetId': 'next', 'fileName': 'next.txt', 'size': 4};
    asset.select(original, taskId: 'task', goalRevision: 1);
    await Future<void>.delayed(Duration.zero);
    expect(asset.text, 'original');

    final download = asset.save(original);
    await dialogOpened.future;
    asset.select(next, taskId: 'task', goalRevision: 1);
    await Future<void>.delayed(Duration.zero);
    expect(asset.text, 'next');

    savePath.complete(destination.path);
    await download;
    expect(await destination.readAsString(), 'original');
  });

  test('LRU memory cache reuses verified bytes across A -> B -> A and force bypasses cache', () async {
    final repo = _AssetRepository();
    final asset = AgentWorkspaceAsset(repo);
    addTearDown(asset.dispose);
    final a = {'assetId': 'alpha', 'fileName': 'alpha.txt', 'size': 5};
    final b = {'assetId': 'beta', 'fileName': 'beta.txt', 'size': 4};

    asset.select(a, taskId: 'task', goalRevision: 1);
    await Future<void>.delayed(Duration.zero);
    expect(asset.text, 'alpha');
    expect(repo.fetchCount, 1);

    asset.select(b, taskId: 'task', goalRevision: 1);
    await Future<void>.delayed(Duration.zero);
    expect(asset.text, 'beta');
    expect(repo.fetchCount, 2);

    // Switching back to A hits per-repository LRU cache synchronously with zero refetch
    asset.select(a, taskId: 'task', goalRevision: 1);
    expect(asset.loading, isFalse);
    expect(asset.text, 'alpha');
    expect(repo.fetchCount, 2);

    // Manual force reload bypasses cache
    asset.select(a, taskId: 'task', goalRevision: 1, force: true);
    await Future<void>.delayed(Duration.zero);
    expect(repo.fetchCount, 3);
  });

  testWidgets(
    'copy() sets copiedRecently and auto-clears actionStatus after 2 seconds',
    (tester) async {
      String? copiedText;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copiedText = (call.arguments as Map?)?['text'] as String?;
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

      final asset = AgentWorkspaceAsset(_AssetRepository());
      addTearDown(asset.dispose);
      asset.select(
        {'assetId': 'hello', 'fileName': 'hello.txt', 'size': 5},
        taskId: 'task',
        goalRevision: 1,
      );
      await tester.pump();
      expect(asset.text, 'hello');

      await asset.copy('outputs/hello.txt');
      expect(copiedText, 'hello');
      expect(asset.copiedRecently, isTrue);
      expect(asset.actionStatus, isNotNull);

      await tester.pump(const Duration(seconds: 2));
      expect(asset.copiedRecently, isFalse);
      expect(asset.actionStatus, isNull);
    },
  );
}
