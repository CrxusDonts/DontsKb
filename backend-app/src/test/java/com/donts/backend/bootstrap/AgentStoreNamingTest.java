package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Agent存储适配器按实现的能力端口命名，避免同一角色出现多套后缀。 */
class AgentStoreNamingTest {
  @Test
  void mybatisAdaptersUseTheirStorePortName() {
    List<String> violations = new ArrayList<>();
    for (JavaClass adapter :
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.donts.backend.agent.infrastructure.persistence")) {
      for (JavaClass port : adapter.getAllRawInterfaces()) {
        if (port.getPackageName().startsWith("com.donts.backend.agent.application.")
            && port.getPackageName().endsWith(".port")
            && port.getSimpleName().endsWith("Store")
            && !adapter.getSimpleName().equals("Mybatis" + port.getSimpleName())) {
          violations.add(adapter.getName() + " -> Mybatis" + port.getSimpleName());
        }
      }
    }
    assertThat(violations).as("存储适配器与端口使用统一词汇").isEmpty();
  }
}
