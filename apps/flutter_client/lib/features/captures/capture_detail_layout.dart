import 'package:flutter/widgets.dart';

import '../../ui/core/ui_core.dart';

/// The divider and the full-width reading surface travel together. Only the
/// inbox reflows during a desktop reveal. In a narrow window it stays behind
/// the detail so returning preserves its scroll position.
class CaptureDetailLayout extends StatefulWidget {
  const CaptureDetailLayout({
    super.key,
    required this.narrow,
    required this.detailWidth,
    required this.inbox,
    required this.detail,
  });

  final bool narrow;
  final double detailWidth;
  final Widget inbox;
  final Widget? detail;

  @override
  State<CaptureDetailLayout> createState() => _CaptureDetailLayoutState();
}

class _CaptureDetailLayoutState extends State<CaptureDetailLayout>
    with SingleTickerProviderStateMixin {
  late final _reveal = AnimationController(
    vsync: this,
    value: widget.detail == null ? 0 : 1,
  )..addStatusListener(_onStatus);
  Widget? _closingDetail;

  void _onStatus(AnimationStatus status) {
    if (status == AnimationStatus.dismissed && _closingDetail != null) {
      setState(() => _closingDetail = null);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reveal.duration = KbMotion.panelOf(context);
    if (_reveal.duration == Duration.zero) {
      _reveal.value = widget.detail == null ? 0 : 1;
    }
  }

  @override
  void didUpdateWidget(covariant CaptureDetailLayout oldWidget) {
    super.didUpdateWidget(oldWidget);
    final open = widget.detail != null;
    if (open == (oldWidget.detail != null)) return;
    _closingDetail = open ? null : oldWidget.detail;
    if (KbMotion.isReduced(context)) {
      _closingDetail = null;
      _reveal.value = open ? 1 : 0;
    } else if (open) {
      _reveal.animateTo(1, curve: KbMotion.curve);
    } else {
      _reveal.animateBack(0, curve: KbMotion.curve);
    }
  }

  @override
  void dispose() {
    _reveal.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final open = widget.detail != null;
    final detail = widget.detail ?? _closingDetail;
    final coverInbox = widget.narrow && open;
    final inbox = _interactive(enabled: !coverInbox, child: widget.inbox);
    final extent = widget.detailWidth + (widget.narrow ? 0 : 12);
    final surface = detail == null
        ? null
        : _interactive(
            enabled: open,
            child: widget.narrow
                ? KbGlassPanel.reading(
                    radius: 0,
                    shadows: const <BoxShadow>[],
                    child: detail,
                  )
                : Padding(
                    padding: const EdgeInsets.fromLTRB(4, 12, 12, 12),
                    child: KbGlassPanel.reading(
                      radius: kb.radiusPanel,
                      shadows: kb.shadowGlass,
                      child: detail,
                    ),
                  ),
          );
    return AnimatedBuilder(
      animation: _reveal,
      builder: (context, _) {
        final visibleWidth = extent * _reveal.value;
        return Stack(
          children: [
            Positioned.fill(
              right: widget.narrow ? 0 : visibleWidth,
              child: Visibility(
                visible: !(coverInbox && _reveal.isCompleted),
                maintainState: true,
                child: inbox,
              ),
            ),
            if (surface != null)
              Positioned(
                top: 0,
                bottom: 0,
                right: visibleWidth - extent,
                width: extent,
                child: surface,
              ),
          ],
        );
      },
    );
  }

  Widget _interactive({required bool enabled, required Widget child}) =>
      ExcludeSemantics(
        excluding: !enabled,
        child: ExcludeFocus(
          excluding: !enabled,
          child: AbsorbPointer(absorbing: !enabled, child: child),
        ),
      );
}

/// Replace the reader immediately so its inputs, focus nodes and actions never
/// coexist with those of the new card. Keep the header outside the transition.
class CaptureCardTransition extends StatefulWidget {
  const CaptureCardTransition({
    super.key,
    required this.id,
    required this.index,
    required this.child,
  });

  final String id;
  final int index;
  final Widget child;

  @override
  State<CaptureCardTransition> createState() => _CaptureCardTransitionState();
}

class _CaptureCardTransitionState extends State<CaptureCardTransition>
    with SingleTickerProviderStateMixin {
  late final _turn = AnimationController(
    vsync: this,
    duration: KbMotion.crossFade,
    value: 1,
  );
  late final _progress = _turn.drive(CurveTween(curve: KbMotion.curve));
  bool _backwards = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) _turn.value = 1;
  }

  @override
  void didUpdateWidget(covariant CaptureCardTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.id == oldWidget.id) return;
    _backwards = widget.index >= 0 && widget.index < oldWidget.index;
    if (KbMotion.isReduced(context)) {
      _turn.value = 1;
    } else {
      _turn.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _turn.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ClipRect(
    child: FadeTransition(
      opacity: _progress,
      child: SlideTransition(
        position: _progress.drive(
          Tween(
            begin: Offset(_backwards ? -0.035 : 0.035, 0),
            end: Offset.zero,
          ),
        ),
        child: KeyedSubtree(key: ValueKey(widget.id), child: widget.child),
      ),
    ),
  );
}
