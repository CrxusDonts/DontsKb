package com.donts.backend.bootstrap;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.core.domain.Dependency;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import java.util.Set;

@AnalyzeClasses(
    packages = "com.donts.backend",
    importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {
  /**
   * Agent 的 DTO、端口、HTTP 和持久化类型按真实功能归属，禁止恢复统一平铺包。
   */
  @ArchTest
  static final ArchRule agentTypesUseFeaturePackages =
      classes()
          .that()
          .resideInAPackage("com.donts.backend.agent..")
          .should()
          .resideOutsideOfPackages(
              "com.donts.backend.agent.application.dto..",
              "com.donts.backend.agent.application.port..",
              "com.donts.backend.agent.infrastructure.persistence",
              "com.donts.backend.agent.interfaces.http",
              "com.donts.backend.agent.interfaces.http.dto..");

  /**
   * 运行代码不能依赖测试库。
   */
  @ArchTest
  static final ArchRule productionMustNotDependOnTestLibraries =
      noClasses()
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(
              "org.junit..",
              "org.assertj..",
              "org.testcontainers..",
              "org.springframework.boot.test..",
              "com.tngtech.archunit..");

  /**
   * 领域规则保持纯业务，不依赖框架、其他业务实现或 HTTP。
   */
  @ArchTest
  static final ArchRule domainMustNotDependOnFrameworks =
      noClasses()
          .that()
          .resideInAnyPackage("..domain..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(
              "io.agentscope..",
              "reactor..",
              "org.springframework..",
              "com.baomidou..",
              "org.apache.ibatis..",
              "cn.dev33..",
              "tools.jackson..",
              "com.donts.backend.common.json..",
              "com.donts.backend.common.dto..",
              "..interfaces..",
              "..infrastructure..",
              "..application..");

  /**
   * 所有当前业务模块只使用彼此的公开契约，不只约束知识模块的调用方。
   */
  @ArchTest
  static final ArchRule businessModulesUsePublicContracts =
      classes()
          .that()
          .resideInAnyPackage(
              "com.donts.backend.identity..",
              "com.donts.backend.knowledge..",
              "com.donts.backend.asset..",
              "com.donts.backend.capture..",
              "com.donts.backend.blog..",
              "com.donts.backend.agent..",
              "com.donts.backend.application.search..",
              "com.donts.backend.http.search..")
          .should(
              new ArchCondition<JavaClass>("use only public contracts of other business modules") {
                @Override
                public void check(JavaClass origin, ConditionEvents events) {
                  String originModule =
                      origin.getName().substring(BASE_PACKAGE.length()).split("\\.")[0];
                  for (Dependency dependency : origin.getDirectDependenciesFromSelf()) {
                    String target = dependency.getTargetClass().getName();
                    if (!target.startsWith(BASE_PACKAGE)) {
                      continue;
                    }
                    String targetModule = target.substring(BASE_PACKAGE.length()).split("\\.")[0];
                    boolean publicContract =
                        targetModule.equals(originModule)
                            || (isSearchComposition(origin.getName())
                                && isSearchComposition(target))
                            || targetModule.equals("common")
                            || (BUSINESS_MODULES.contains(targetModule)
                                && target.startsWith(BASE_PACKAGE + targetModule + ".api."));
                    // 原生正文的确切纯值类型已被公开为跨模块契约，不放开正文服务与知识聚合。
                    boolean sharedContentValue =
                        target.startsWith(BASE_PACKAGE + "knowledge.domain.content.model.")
                            || target.startsWith(
                                BASE_PACKAGE + "knowledge.domain.content.editor.model.");
                    if (!publicContract && !sharedContentValue) {
                      events.add(
                          SimpleConditionEvent.violated(dependency, dependency.getDescription()));
                    }
                  }
                }
              });

  /**
   * 公共基础不能反向依赖业务或应用组装，也不能成为 Spring 容器的一部分。
   */
  @ArchTest
  static final ArchRule sharedFoundationIsIndependent =
      noClasses()
          .that()
          .resideInAnyPackage("com.donts.backend.common..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(
              "com.donts.backend.identity..",
              "com.donts.backend.asset..",
              "com.donts.backend.knowledge..",
              "com.donts.backend.capture..",
              "com.donts.backend.blog..",
              "com.donts.backend.agent..",
              "com.donts.backend.application..",
              "com.donts.backend.configuration..",
              "com.donts.backend.http..",
              "com.donts.backend.maintenance..",
              "org.springframework..");

  /**
   * 错误约定与通用JSON共处一个工程后，仍只允许JDK和编译期Lombok依赖。
   */
  @ArchTest
  static final ArchRule businessErrorsRemainPure =
      classes()
          .that()
          .resideInAPackage("com.donts.backend.common.error..")
          .should()
          .onlyDependOnClassesThat()
          .resideInAnyPackage("java..", "lombok..", "com.donts.backend.common.error..");

  /**
   * 模块之间不得形成循环依赖。
   */
  @ArchTest
  static final ArchRule modulesAreAcyclic =
      slices().matching("com.donts.backend.(*)..").should().beFreeOfCycles();

  /**
   * 实现类不作为公开DTO命名空间；私有算法状态和接口契约族不受此限制。
   */
  @ArchTest
  static final ArchRule implementationsMustNotContainPublicTypes =
      classes()
          .that()
          .arePublic()
          .should(
              new ArchCondition<JavaClass>("keep public types outside implementation classes") {
                @Override
                public void check(JavaClass type, ConditionEvents events) {
                  type.getEnclosingClass()
                      .filter(
                          owner ->
                              !owner.isInterface()
                                  && (owner.getSimpleName().endsWith("Controller")
                                      || owner.getSimpleName().endsWith("Service")
                                      || owner.getSimpleName().endsWith("Compiler")))
                      .ifPresent(
                          owner ->
                              events.add(
                                  SimpleConditionEvent.violated(
                                      type,
                                      type.getName()
                                          + " must have its own feature dto/model location")));
                }
              });

  /**
   * 业务模块统一使用公共 JSON 工具，不能各自持有 Mapper 或创建解析器。
   */
  @ArchTest
  static final ArchRule businessModulesUseSharedJson =
      noClasses()
          .that()
          .resideInAnyPackage(
              "com.donts.backend.identity..",
              "com.donts.backend.knowledge..",
              "com.donts.backend.asset..",
              "com.donts.backend.capture..",
              "com.donts.backend.blog..",
              "com.donts.backend.agent..",
              "com.donts.backend.application.search..",
              "com.donts.backend.http.search..")
          .and()
          .resideOutsideOfPackage("com.donts.backend.knowledge.infrastructure.content.json..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage("tools.jackson..");

  /**
   * JSON格式适配器可实现官方扩展，但不能创建第二套mapper或自行读取JSON。
   */
  @ArchTest
  static final ArchRule contentJsonAdaptersUseSharedMapper =
      noClasses()
          .that()
          .resideInAPackage("com.donts.backend.knowledge.infrastructure.content.json..")
          .should()
          .dependOnClassesThat()
          .haveFullyQualifiedName("tools.jackson.databind.ObjectMapper")
          .orShould()
          .dependOnClassesThat()
          .haveFullyQualifiedName("tools.jackson.databind.json.JsonMapper");

  /** 业务进程不能启动本机浏览器或子进程；固定渲染只在E2B模板内执行。 */
  @ArchTest
  static final ArchRule agentMustNotLaunchHostProcessesOrBrowsers =
      noClasses()
          .that()
          .resideInAPackage("com.donts.backend.agent..")
          .should()
          .dependOnClassesThat()
          .resideInAPackage("com.microsoft.playwright..")
          .orShould()
          .dependOnClassesThat()
          .haveFullyQualifiedName("java.lang.ProcessBuilder")
          .orShould()
          .dependOnClassesThat()
          .haveFullyQualifiedName("java.lang.Runtime");

  /** 运行日志只通过SLF4J，业务进程无stdout IPC例外。 */
  @ArchTest
  static final ArchRule productionMustNotWriteSystemOut =
      noClasses().should().accessField(System.class, "out");

  /**
   * 标准错误也不能替代日志级别、格式和输出策略。
   */
  @ArchTest
  static final ArchRule productionMustNotWriteSystemErr =
      noClasses().should().accessField(System.class, "err");

  /**
   * 运行时业务模块；应用组装与公共基础不属于互相访问实现的业务模块。
   */
  private static final Set<String> BUSINESS_MODULES =
      Set.of("identity", "asset", "knowledge", "capture", "blog", "agent");

  /**
   * 项目运行代码的统一包前缀，用于区分业务模块与第三方类型。
   */
  private static final String BASE_PACKAGE = "com.donts.backend.";

  /**
   * 搜索HTTP与应用编排属于同一应用功能；对业务仍只能访问公开契约。
   */
  private static boolean isSearchComposition(String className) {
    return className.startsWith(BASE_PACKAGE + "application.search.")
        || className.startsWith(BASE_PACKAGE + "http.search.");
  }
}
