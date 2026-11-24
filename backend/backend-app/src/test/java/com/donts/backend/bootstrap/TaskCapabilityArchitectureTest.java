package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * 守卫 Agent 存储端口的单职责拆分：每个 *Store / TaskFence 端口有唯一持久化适配实现，禁止恢复多重继承组合巨型端口。
 */
class TaskCapabilityArchitectureTest {
  /** 已废除并禁止重新引入的组合巨型端口名称。 */
  private static final Set<String> BANNED_COMPOSITE_PORTS =
      Set.of(
          "TaskManagementStore",
          "TaskRunContext",
          "TaskRuntimeContext",
          "TaskExecutionContext",
          "TaskMaterialContext",
          "FencedConversation",
          "FencedExecutionHistory",
          "FencedTaskMaterials",
          "TaskCommandStore",
          "TaskExecutionStore");

  @Test
  void everyStorePortHasUniqueSinglePurposeAdapterAndNoCompositeMegaPorts() {
    JavaClasses classes =
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.donts.backend.agent");
    List<String> bannedPorts = new ArrayList<>();
    List<String> compositeInheritance = new ArrayList<>();
    List<String> providerViolations = new ArrayList<>();

    for (JavaClass candidate : classes) {
      if (!candidate.isInterface()
          || !candidate.getPackageName().startsWith("com.donts.backend.agent.application.")
          || !candidate.getPackageName().endsWith(".port")) {
        continue;
      }
      String simpleName = candidate.getSimpleName();
      if (BANNED_COMPOSITE_PORTS.contains(simpleName)) {
        bannedPorts.add(candidate.getName());
      }
      boolean isStoreOrFence = simpleName.endsWith("Store") || "TaskFence".equals(simpleName);
      if (!isStoreOrFence) {
        continue;
      }
      // 禁止 *Store / TaskFence 端口通过接口多重继承重新拼接组合端口。
      for (JavaClass parent : candidate.getRawInterfaces()) {
        if (parent.getPackageName().startsWith("com.donts.backend.agent.application.")
            && (parent.getSimpleName().endsWith("Store")
                || "TaskFence".equals(parent.getSimpleName()))) {
          compositeInheritance.add(candidate.getName() + " extends " + parent.getSimpleName());
        }
      }
      // 核对每个 *Store 与 TaskFence 端口在基础设施层具备唯一适配器，且 MyBatis 持久化适配器按 1-to-1 命名。
      List<JavaClass> providers =
          classes.stream()
              .filter(
                  type ->
                      !type.isInterface()
                          && type.getPackageName()
                              .startsWith("com.donts.backend.agent.infrastructure.")
                          && type.getRawInterfaces().contains(candidate))
              .toList();
      if (providers.size() != 1) {
        providerViolations.add(
            candidate.getSimpleName()
                + " expected 1 provider but found "
                + providers.stream().map(JavaClass::getSimpleName).toList());
        continue;
      }
      JavaClass provider = providers.getFirst();
      if (provider
              .getPackageName()
              .startsWith("com.donts.backend.agent.infrastructure.persistence.")
          && !provider.getSimpleName().equals("Mybatis" + simpleName)) {
        providerViolations.add(provider.getName() + " must be named Mybatis" + simpleName);
      }
    }

    assertThat(bannedPorts).as("禁止重新引入已删除的组合巨型端口").isEmpty();
    assertThat(compositeInheritance).as("存储端口禁止通过接口继承拼接组合能力").isEmpty();
    assertThat(providerViolations).as("每个存储与围栏端口必须具备唯一对应的单一实现").isEmpty();
  }
}
