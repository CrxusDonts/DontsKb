import 'package:flutter/services.dart';

const _pasteboard = MethodChannel('dontskb/pasteboard');

/// Reads a PNG from the desktop pasteboard. Other representations stay with
/// Flutter's standard text paste action.
Future<Uint8List?> readClipboardImage() =>
    _pasteboard.invokeMethod<Uint8List>('readImage');
