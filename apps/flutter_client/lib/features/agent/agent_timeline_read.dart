import 'package:flutter/widgets.dart';

/// Sent before a user reveals or loads inline conversation content. The
/// timeline owns follow-latest behavior and preserves the reading position.
class AgentTimelineRead extends Notification {
  const AgentTimelineRead();
}
