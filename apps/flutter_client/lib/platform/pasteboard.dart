import 'package:flutter/services.dart';

const _pasteboard = MethodChannel('dontskb/pasteboard');

/// Reads a PNG from the desktop pasteboard. Other representations stay with
/// Flutter's standard text paste action.
Future<Uint8List?> readClipboardImage() =>
    _pasteboard.invokeMethod<Uint8List>('readImage');

typedef BlogCoverFile = ({String filename, Uint8List bytes});

Future<BlogCoverFile?> _readCoverFile(String method, [String? path]) async {
  final file = await _pasteboard.invokeMapMethod<String, Object?>(method, path);
  if (file == null) return null;
  return (
    filename: file['filename'] as String,
    bytes: file['bytes'] as Uint8List,
  );
}

Future<BlogCoverFile?> readClipboardCoverFile() =>
    _readCoverFile('readCoverFile');

Future<BlogCoverFile?> readMacCoverFileAtPath(String input) =>
    _readCoverFile('readCoverFileAtPath', input);
