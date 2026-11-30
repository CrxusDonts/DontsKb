import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:dontskb_client/features/agent/agent_submission_store.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'migrates legacy requests and restores the scoped application outbox',
    (tester) async {
      await tester.runAsync(() async {
        const origin = 'https://outbox-test.invalid';
        final owner = const Uuid().v4();
        const conversation = 'migration';
        const legacy = FlutterSecureStorage(
          mOptions: MacOsOptions(
            accountName: 'com.ddonts.dontskb.flutter.agent-submissions',
            usesDataProtectionKeychain: false,
          ),
        );
        final digest = sha256.convert(
          utf8.encode(jsonEncode([origin, owner, conversation])),
        );
        String oldKey(String operation) =>
            'agent-submission.v1:$digest:$operation';
        const first = {
          'operationId': 'first',
          'content': '先发送',
          '_localCreatedAt': '2026-01-01',
        };
        const second = {
          'operationId': 'second',
          'content': '后发送',
          '_localCreatedAt': '2026-01-02',
        };
        final support = await getApplicationSupportDirectory();
        final temp = await support.createTemp('dontskb-outbox-test-');
        final store = LocalAgentSubmissionStore(
          supportDirectory: () async => temp,
        );
        try {
          await legacy.write(key: oldKey('first'), value: jsonEncode(first));
          expect(await store.list(origin, owner, 'other'), isEmpty);
          expect(await legacy.read(key: oldKey('first')), isNotNull);
          expect(await store.list(origin, owner, conversation), [first]);
          expect(await legacy.read(key: oldKey('first')), isNull);
          await store.write(origin, owner, conversation, second);
          expect(await legacy.read(key: oldKey('second')), isNull);
          expect(await store.list(origin, owner, conversation), [
            first,
            second,
          ]);
          final reopened = LocalAgentSubmissionStore(
            supportDirectory: () async => temp,
          );
          final third = {
            ...second,
            'operationId': 'third',
            '_localCreatedAt': '2026-01-03',
          };
          await Future.wait([
            store.remove(origin, owner, conversation, 'first'),
            reopened.write(origin, owner, conversation, third),
          ]);
          expect(await reopened.list(origin, owner, conversation), [
            second,
            third,
          ]);
          expect(
            await reopened.list(origin, 'other-owner', conversation),
            isEmpty,
          );
          expect(
            await reopened.list('https://other.invalid', owner, conversation),
            isEmpty,
          );
          await Future.wait([
            reopened.remove(origin, owner, conversation, 'second'),
            store.remove(origin, owner, conversation, 'third'),
          ]);
          expect(await store.list(origin, owner, conversation), isEmpty);
        } finally {
          await temp.delete(recursive: true);
          for (final id in ['first', 'second']) {
            if (await legacy.read(key: oldKey(id)) != null) {
              await legacy.delete(key: oldKey(id));
            }
          }
        }
      });
    },
    skip: !(Platform.isMacOS || Platform.isAndroid),
  );
}
