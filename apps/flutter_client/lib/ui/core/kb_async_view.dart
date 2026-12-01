import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'kb_empty_state.dart';
import 'kb_skeleton.dart';

/// Runs one read for this view. Dismissing or replacing the view discards its
/// result. Use a new key when changing the requested item in place.
class KbAsyncView<T extends Object> extends StatefulWidget {
  const KbAsyncView({
    super.key,
    required this.load,
    required this.loadingLabel,
    required this.errorLabel,
    required this.builder,
    this.pendingFrame,
  });

  final Future<T> Function() load;
  final String loadingLabel;
  final String errorLabel;
  final Widget Function(BuildContext, T) builder;
  final Widget Function(BuildContext, Widget)? pendingFrame;

  @override
  State<KbAsyncView<T>> createState() => _KbAsyncViewState<T>();
}

class _KbAsyncViewState<T extends Object> extends State<KbAsyncView<T>> {
  late Future<T> _request = Future.sync(widget.load);

  @override
  Widget build(BuildContext context) => FutureBuilder<T>(
    future: _request,
    builder: (context, snapshot) {
      if (snapshot.connectionState == ConnectionState.done &&
          !snapshot.hasError) {
        return widget.builder(context, snapshot.requireData);
      }
      final body = snapshot.connectionState == ConnectionState.done
          ? SingleChildScrollView(
              child: KbEmptyState(
                title: widget.errorLabel,
                description: '${snapshot.error}',
                action: ShadButton.outline(
                  onPressed: () => setState(() {
                    _request = Future.sync(widget.load);
                  }),
                  child: const Text('重试'),
                ),
              ),
            )
          : SingleChildScrollView(
              child: KbDetailLoading(label: widget.loadingLabel),
            );
      return widget.pendingFrame?.call(context, body) ?? body;
    },
  );
}
