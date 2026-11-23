import 'package:dontskb_client/data/session.dart';

class MemorySessionStore implements SessionStore {
  final Map<String, String> tokens = {};

  @override
  Future<void> delete(String origin) async {
    tokens.remove(origin);
  }

  @override
  Future<String?> read(String origin) async => tokens[origin];

  @override
  Future<void> write(String origin, String token) async {
    tokens[origin] = token;
  }
}
