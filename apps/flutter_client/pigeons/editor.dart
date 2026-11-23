import 'package:pigeon/pigeon.dart';

enum EditorFocusTarget { title, body, findReplace }

@ConfigurePigeon(
  PigeonOptions(
    dartOut: 'lib/platform/editor_messages.g.dart',
    swiftOut: 'macos/Runner/EditorMessages.g.swift',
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
