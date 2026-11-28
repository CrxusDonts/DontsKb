import 'dart:ui' show DisplayFeature, DisplayFeatureState, DisplayFeatureType;

import 'package:flutter/widgets.dart';

/// Viewport width below which the client uses single-column phone navigation
/// (slide-over drawer + bottom bar). Keeps 800x600 desktop/widget-test
/// surfaces on the multi-pane workspace layout.
const double kCompactViewportBreakpoint = 680.0;

/// Whether the active viewport should use compact mobile single-column chrome.
bool isCompactViewport(BuildContext context) =>
    MediaQuery.sizeOf(context).width < kCompactViewportBreakpoint;

/// Returns the bounding rectangle of a vertical separating hinge/fold when
/// running unfolded on a foldable Android device, or `null` otherwise.
Rect? verticalHingeBounds(BuildContext context) {
  for (final DisplayFeature feature in MediaQuery.displayFeaturesOf(context)) {
    final isFoldOrHinge =
        feature.type == DisplayFeatureType.hinge ||
        feature.type == DisplayFeatureType.fold;
    if (!isFoldOrHinge) continue;
    if (feature.state == DisplayFeatureState.postureHalfOpened ||
        feature.bounds.width > 0) {
      if (feature.bounds.height > feature.bounds.width) {
        return feature.bounds;
      }
    }
  }
  return null;
}
