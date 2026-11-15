package com.donts.backend.integration;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class TestProcessEnvironment {
  /**
   * 只继承 Java 启动所需的操作系统环境，不继承应用配置、连接或 JVM 选项。
   */
  private static final Set<String> OS_VARIABLES =
      Set.of(
          "PATH",
          "HOME",
          "LANG",
          "LC_ALL",
          "LC_CTYPE",
          "TMPDIR",
          "TEMP",
          "TMP",
          "SYSTEMROOT",
          "WINDIR",
          "USERPROFILE");

  static Map<String, String> inheritOsOnly(Map<String, String> source) {
    Map<String, String> safe = new HashMap<>();
    for (String name : OS_VARIABLES) {
      String value = source.get(name);
      if (value != null) {
        safe.put(name, value);
      }
    }
    return safe;
  }
}
