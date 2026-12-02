import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'app/dontskb_app.dart';
import 'data/session.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(() async* {
    final notice = await rootBundle.loadString('licenses/Cuelark-MIT.txt');
    yield LicenseEntryWithLineBreaks(const ['Cuelark UI'], notice);
    final fontNotice = await rootBundle.loadString(
      'licenses/Geist-Mono-OFL.txt',
    );
    yield LicenseEntryWithLineBreaks(const ['Geist Mono'], fontNotice);
  });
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
