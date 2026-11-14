package com.donts.backend.bootstrap;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import org.junit.jupiter.api.Test;

/** 图表只是通用执行模板；业务适配不另建SDK、HTTP或文件传输栈。 */
class SandboxRuntimeArchitectureTest {
  final JavaClasses classes =
      new ClassFileImporter()
          .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
          .importPackages("com.donts.backend.agent");

  @Test
  void diagramRenderingUsesTheSharedRuntimeRatherThanItsOwnSdkAndTransport() {
    noClasses()
        .that()
        .resideInAPackage("..infrastructure.content.render..")
        .should()
        .dependOnClassesThat()
        .resideInAnyPackage("io.agentscope.extensions.sandbox.e2b..", "okhttp3..")
        .check(classes);
  }

  @Test
  void theTaskBridgeDoesNotConstructItsOwnE2bClientOrHttpStack() {
    noClasses()
        .that()
        .haveSimpleName("E2bSessionBridge")
        .should()
        .dependOnClassesThat()
        .resideInAnyPackage("io.agentscope.extensions.sandbox.e2b..", "okhttp3..")
        .check(classes);
  }

  @Test
  void guardedWorkspaceFilesDelegateNativeTransportToTheSharedRuntime() {
    noClasses()
        .that()
        .haveSimpleName("E2bWorkspaceFiles")
        .should()
        .dependOnClassesThat()
        .resideInAnyPackage("io.agentscope.extensions.sandbox.e2b..", "okhttp3..")
        .check(classes);
  }
}
