import 'package:integration_test/integration_test.dart';

import '../test/features/agent/agent_conversation_fork_test.dart' as fork;

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  fork.registerForkInteraction();
}
