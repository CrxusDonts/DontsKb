import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Whether the current host supports native embedded WebView platform views.
bool get supportsEmbeddedWebViews => Platform.isMacOS || Platform.isAndroid;

/// Builds a platform-native embedded WebView backed by `AppKitView` on macOS
/// and Hybrid Composition `AndroidViewSurface` on Android.
Widget buildEmbeddedWebView({
  Key? key,
  required String viewType,
  required Map<String, Object?> creationParams,
  required void Function(int viewId) onPlatformViewCreated,
  bool interactive = false,
}) {
  if (Platform.isMacOS) {
    return AppKitView(
      key: key,
      viewType: viewType,
      creationParams: creationParams,
      creationParamsCodec: const StandardMessageCodec(),
      onPlatformViewCreated: onPlatformViewCreated,
    );
  }

  return PlatformViewLink(
    key: key,
    viewType: viewType,
    surfaceFactory: (context, controller) {
      return AndroidViewSurface(
        controller: controller as AndroidViewController,
        hitTestBehavior: PlatformViewHitTestBehavior.opaque,
        gestureRecognizers: interactive
            ? const <Factory<OneSequenceGestureRecognizer>>{
                Factory<OneSequenceGestureRecognizer>(
                  EagerGestureRecognizer.new,
                ),
              }
            : const <Factory<OneSequenceGestureRecognizer>>{},
      );
    },
    onCreatePlatformView: (params) {
      final controller = PlatformViewsService.initExpensiveAndroidView(
        id: params.id,
        viewType: viewType,
        layoutDirection: TextDirection.ltr,
        creationParams: creationParams,
        creationParamsCodec: const StandardMessageCodec(),
        onFocus: () => params.onFocusChanged(true),
      );
      controller
        ..addOnPlatformViewCreatedListener(params.onPlatformViewCreated)
        ..addOnPlatformViewCreatedListener(onPlatformViewCreated)
        ..create();
      return controller;
    },
  );
}
