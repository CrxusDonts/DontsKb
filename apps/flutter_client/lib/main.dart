import 'dart:async';

import 'package:flutter/widgets.dart';

import 'app/dontskb_app.dart';
import 'data/session.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  const endpoint = String.fromEnvironment(
    'DONTSKB_API_ORIGIN',
    defaultValue: 'https://kb.ddonts.com',
  );
  final session = SessionController(
    origin: Uri.parse(endpoint),
    store: const KeychainSessionStore(),
  );
  runApp(DontsKbApp(session: session));
  unawaited(session.restore());
}
