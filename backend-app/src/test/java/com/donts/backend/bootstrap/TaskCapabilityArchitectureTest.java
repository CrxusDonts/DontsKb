package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.infrastructure.persistence.task.MybatisTaskStore;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class TaskCapabilityArchitectureTest {
  @Test
  void taskAdapterProvidesEveryCapabilityRequestedByProductionConsumers() {
    JavaClasses classes =
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.donts.backend.agent");
    Set<JavaClass> capabilities = classes.get(MybatisTaskStore.class).getAllRawInterfaces();
    List<String> missing = new ArrayList<>();
    for (JavaClass consumer : classes) {
      for (var field : consumer.getFields()) {
        JavaClass port = field.getRawType();
        if (port.getPackageName().equals("com.donts.backend.agent.application.task.port")
            && port.isInterface()
            && !port.getSimpleName().equals("AgentEngine")
            && !capabilities.contains(port)) {
          missing.add(consumer.getName() + " -> " + port.getSimpleName());
        }
      }
    }
    assertThat(missing).as("任务存储必须提供调用者请求的能力组合").isEmpty();
  }
}
