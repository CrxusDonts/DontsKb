import 'package:pigeon/pigeon.dart';

enum EditorFocusTarget { title, body, findReplace }

@ConfigurePigeon(
  PigeonOptions(
    dartOut: 'lib/platform/editor_messages.g.dart',
    swiftOut: 'macos/Runner/EditorMessages.g.swift',
    kotlinOut: 'android/app/src/main/kotlin/com/ddonts/dontskb/mobile/EditorMessages.g.kt',
    kotlinOptions: KotlinOptions(package: 'com.ddonts.dontskb.mobile'),
    dartPackageName: 'dontskb_client',
  ),
)
@HostApi()
abstract class EditorPlatformApi {
  void send(int viewId, String json);

  @async
  bool focusEditor(int viewId, String session, EditorFocusTarget target);

  @async
  bool setTitle(int viewId, String session, String title);
}

@FlutterApi()
abstract class EditorFlutterApi {
  void receive(int viewId, String json);
}
