import 'dart:async';
import 'dart:io';

import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_workspace_asset.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class _AssetRepository extends AgentWorkspaceRepository {
  _AssetRepository() : super(ApiClient(origin: Uri.parse('http://localhost')));

  @override
  Future<Uint8List> asset(Map<String, dynamic> item) async =>
      Uint8List.fromList((item['assetId'] as String).codeUnits);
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
}
