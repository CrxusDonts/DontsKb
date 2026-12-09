import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Whether the current host supports native embedded WebView platform views.
bool get supportsEmbeddedWebViews => Platform.isMacOS || Platform.isAndroid;

/// Routes `MethodChannel` events keyed by `viewId` to active platform-view
/// listeners and buffers a bounded set of early events arriving before attach.
class PlatformViewEventRegistry<T> {
  PlatformViewEventRegistry({
    required this.channel,
    required this.decode,
    this.maxEarlyEvents = 20,
  });

  final MethodChannel channel;
  final ({int viewId, T event})? Function(MethodCall call) decode;
  final int maxEarlyEvents;

  final Map<int, void Function(T)> _listeners = {};
  final Map<int, List<T>> _early = {};
  bool _installed = false;

  /// Installs the shared channel handler once before any view is created.
  void ensureInitialized() {
    if (_installed) return;
    _installed = true;
    channel.setMethodCallHandler((call) async {
      final decoded = decode(call);
      if (decoded == null) return;
      final listener = _listeners[decoded.viewId];
      if (listener != null) {
        listener(decoded.event);
      } else {
        final queue = _early.putIfAbsent(decoded.viewId, () => <T>[]);
        if (queue.length >= 4) {
          queue.removeAt(0);
        }
        queue.add(decoded.event);
        if (_early.length > maxEarlyEvents) {
          _early.remove(_early.keys.first);
        }
      }
    });
  }

  /// Registers [listener] for [viewId] and delivers any buffered early events.
  void attach(int viewId, void Function(T) listener) {
    ensureInitialized();
    _listeners[viewId] = listener;
    final early = _early.remove(viewId);
    if (early != null) {
      for (final event in early) {
        listener(event);
      }
    }
  }

  /// Removes listener and any buffered early event for [viewId].
  void detach(int viewId) {
    _listeners.remove(viewId);
    _early.remove(viewId);
  }
}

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
