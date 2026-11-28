import 'package:dontskb_client/platform/file_saver.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'saveUserFile forwards Android save requests to native file channel',
    () async {
      const channel = MethodChannel('dontskb/test_android_files');
      MethodCall? captured;
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, (call) async {
            captured = call;
            return true;
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(channel, null);
      });

      final payload = Uint8List.fromList([80, 75, 3, 4]);
      final saved = await saveUserFile(
        suggestedName: 'dontskb-export.zip',
        mimeType: 'application/zip',
        bytes: payload,
        useAndroidSaver: true,
        androidChannel: channel,
      );

      expect(saved, isTrue);
      expect(captured?.method, 'saveFile');
      final args = captured?.arguments as Map<Object?, Object?>;
      expect(args['name'], 'dontskb-export.zip');
      expect(args['mimeType'], 'application/zip');
      expect(args['bytes'], payload);
    },
  );
}
