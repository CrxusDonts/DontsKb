package com.donts.backend.bootstrap;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.Dependency;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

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
   * 所有当前业务模块及应用组装层只使用彼此的公开契约，不只约束知识模块的调用方。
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
              "com.donts.backend.configuration..",
              "com.donts.backend.http..",
              "com.donts.backend.application..")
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
                            || (origin.getName().startsWith(BASE_PACKAGE + "http.activity.")
                                && target.startsWith(BASE_PACKAGE + "application.activity."))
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
   * 持久化层禁止反向依赖非端口/非 DTO 的应用编排服务；其余业务模块整个基础设施层均不得反向依赖应用服务。
   */
  @ArchTest
  static final ArchRule persistenceMustNotDependOnApplicationServices =
      noClasses()
          .that()
          .resideInAnyPackage(
              "..infrastructure..persistence..",
              "com.donts.backend.identity.infrastructure..",
              "com.donts.backend.asset.infrastructure..",
              "com.donts.backend.knowledge.infrastructure..",
              "com.donts.backend.capture.infrastructure..",
              "com.donts.backend.blog.infrastructure..")
          .should()
          .dependOnClassesThat(
              new DescribedPredicate<>(
                  "application service classes outside port and dto packages") {
                @Override
                public boolean test(JavaClass target) {
                  String pkg = target.getPackageName();
                  if (!pkg.startsWith(BASE_PACKAGE)) {
                    return false;
                  }
                  boolean inApplication =
                      pkg.contains(".application.") || pkg.endsWith(".application");
                  boolean allowedPortOrDto =
                      pkg.contains(".port.")
                          || pkg.endsWith(".port")
                          || pkg.contains(".dto.")
                          || pkg.endsWith(".dto");
                  return inApplication && !allowedPortOrDto;
                }
              });

  /**
   * 接口适配层只能通过应用服务或端口协作，禁止直接依赖基础设施实现。
   */
  @ArchTest
  static final ArchRule interfacesMustNotDependOnInfrastructure =
      noClasses()
          .that()
          .resideInAPackage("..interfaces..")
          .should()
          .dependOnClassesThat()
          .resideInAPackage("..infrastructure..");

  /**
   * 非 Agent 应用层只通过领域/应用端口协作，禁止直接依赖基础设施实现（搜索只读查询与离线归档工具除外）。
   */
  @ArchTest
  static final ArchRule applicationMustNotDependOnInfrastructure =
      noClasses()
          .that()
          .resideInAnyPackage(
              "com.donts.backend.identity.application..",
              "com.donts.backend.asset.application..",
              "com.donts.backend.knowledge.application..",
              "com.donts.backend.capture.application..",
              "com.donts.backend.blog.application..")
          .and()
          .resideOutsideOfPackages(
              "com.donts.backend.knowledge.application.search..",
              "com.donts.backend.knowledge.application.exchange.workspace..")
          .should()
          .dependOnClassesThat()
          .resideInAPackage("..infrastructure..");

  /**
   * Agent 应用层禁止反向依赖本模块基础设施实现或直接依赖 AgentScope SDK。
   */
  @ArchTest
  static final ArchRule agentApplicationMustNotDependOnInfrastructureOrAgentScope =
      noClasses()
          .that()
          .resideInAPackage("com.donts.backend.agent.application..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage("com.donts.backend.agent.infrastructure..", "io.agentscope..");

  /**
   * AgentScope SDK 类型仅允许停留在明确的基础设施适配包内，不向应用层、领域层、HTTP 或持久化核心泄漏。
   */
  @ArchTest
  static final ArchRule agentScopeSdkMustStayInExplicitAdapters =
      noClasses()
          .that()
          .resideInAPackage("com.donts.backend.agent..")
          .and()
          .resideOutsideOfPackages(
              "com.donts.backend.agent.infrastructure.engine..",
              "com.donts.backend.agent.infrastructure.skill..",
              "com.donts.backend.agent.infrastructure.sandbox..",
              "com.donts.backend.agent.infrastructure.mcp..",
              "com.donts.backend.agent.infrastructure.content.render..",
              "com.donts.backend.agent.infrastructure.persistence.checkpoint..")
          .should()
          .dependOnClassesThat()
          .resideInAPackage("io.agentscope..");

  /**
   * 禁止在生产代码中新建通用基础工具类，统一复用 JDK 25、Spring、Apache Commons 或 Guava。
   */
  @ArchTest
  static final ArchRule productionMustNotRedefineGenericUtilityClasses =
      noClasses()
          .should()
          .haveSimpleName("StringUtils")
          .orShould()
          .haveSimpleName("CollectionUtils")
          .orShould()
          .haveSimpleName("DateUtils")
          .orShould()
          .haveSimpleName("FileUtils")
          .orShould()
          .haveSimpleName("IoUtils")
          .orShould()
          .haveSimpleName("NumberUtils")
          .orShould()
          .haveSimpleName("ArrayUtils")
          .orShould()
          .haveSimpleName("ObjectUtils");

  /**
   * 业务模块的 MyBatis SQL 与静态 SQL 常量只能访问本模块物理表，彻底禁止跨模块 SQL 耦合。
   */
  @ArchTest
  static final ArchRule sqlMappersMustOnlyReferenceOwnModuleTables =
      classes()
          .that()
          .resideInAnyPackage(
              "com.donts.backend.identity..",
              "com.donts.backend.asset..",
              "com.donts.backend.knowledge..",
              "com.donts.backend.capture..",
              "com.donts.backend.blog..",
              "com.donts.backend.agent..")
          .should(
              new ArchCondition<>(
                  "only reference SQL tables belonging to the same business module") {
                @Override
                public void check(JavaClass origin, ConditionEvents events) {
                  String originModule =
                      origin.getName().substring(BASE_PACKAGE.length()).split("\\.")[0];
                  for (Map.Entry<String, String> entry : collectSqlFragments(origin).entrySet()) {
                    for (String table : extractReferencedTables(entry.getValue())) {
                      String owner = tableOwner(table);
                      if (owner != null && !owner.equals(originModule)) {
                        events.add(
                            SimpleConditionEvent.violated(
                                origin,
                                origin.getName()
                                    + "#"
                                    + entry.getKey()
                                    + " references table '"
                                    + table
                                    + "' owned by module '"
                                    + owner
                                    + "' instead of '"
                                    + originModule
                                    + "'"));
                      }
                    }
                  }
                }
              });

  private static Map<String, String> collectSqlFragments(JavaClass origin) {
    Map<String, String> fragments = new LinkedHashMap<>();
    Class<?> raw = origin.reflect();
    if (raw.isInterface()) {
      for (Field field : raw.getDeclaredFields()) {
        if (Modifier.isStatic(field.getModifiers()) && field.getType() == String.class) {
          try {
            field.setAccessible(true);
            Object value = field.get(null);
            if (value instanceof String sql) {
              fragments.put("field:" + field.getName(), sql);
            }
          } catch (IllegalAccessException ignored) {
            throw new IllegalStateException("Cannot read SQL constant " + field, ignored);
          }
        }
      }
    }
    for (Method method : raw.getDeclaredMethods()) {
      addSqlAnnotation(fragments, method, "Select", method.getAnnotation(Select.class));
      addSqlAnnotation(fragments, method, "Insert", method.getAnnotation(Insert.class));
      addSqlAnnotation(fragments, method, "Update", method.getAnnotation(Update.class));
      addSqlAnnotation(fragments, method, "Delete", method.getAnnotation(Delete.class));
    }
    return fragments;
  }

  private static void addSqlAnnotation(
      Map<String, String> fragments, Method method, String kind, Object annotation) {
    String[] parts =
        switch (annotation) {
          case Select s -> s.value();
          case Insert i -> i.value();
          case Update u -> u.value();
          case Delete d -> d.value();
          case null, default -> null;
        };
    if (parts != null && parts.length > 0) {
      fragments.put(kind + ":" + method.getName(), String.join(" ", parts));
    }
  }

  private static Set<String> extractReferencedTables(String rawSql) {
    Set<String> tables = new LinkedHashSet<>();
    Matcher regclass = TO_REGCLASS_PATTERN.matcher(rawSql);
    while (regclass.find()) {
      tables.add(regclass.group(1).toLowerCase(java.util.Locale.ROOT));
    }
    String cleaned = SQL_COMMENT_PATTERN.matcher(rawSql).replaceAll(" ");
    cleaned = SINGLE_QUOTED_PATTERN.matcher(cleaned).replaceAll(" ");
    cleaned = MYBATIS_PARAM_PATTERN.matcher(cleaned).replaceAll(" ");
    cleaned = XML_TAG_PATTERN.matcher(cleaned).replaceAll(" ");
    cleaned = cleaned.replaceAll("\\s+", " ");
    Matcher keywordMatcher = TABLE_KEYWORD_PATTERN.matcher(cleaned);
    while (keywordMatcher.find()) {
      tables.add(keywordMatcher.group(1).toLowerCase(java.util.Locale.ROOT));
    }
    collectCommaJoinedTables(cleaned, tables);
    return tables;
  }

  private static void collectCommaJoinedTables(String sql, Set<String> tables) {
    Matcher fromMatcher = FROM_CLAUSE_PATTERN.matcher(sql);
    while (fromMatcher.find()) {
      int pos = fromMatcher.end();
      int depth = 0;
      while (pos < sql.length()) {
        char ch = sql.charAt(pos);
        if (ch == '(') {
          depth++;
          pos++;
        } else if (ch == ')') {
          if (depth == 0) {
            break;
          }
          depth--;
          pos++;
        } else if (ch == ';' && depth == 0) {
          break;
        } else if (depth == 0 && CLAUSE_END_PATTERN.matcher(sql.substring(pos)).lookingAt()) {
          break;
        } else if (ch == ',' && depth == 0) {
          Matcher next = COMMA_TABLE_PATTERN.matcher(sql.substring(pos + 1));
          if (next.lookingAt()) {
            tables.add(next.group(1).toLowerCase(java.util.Locale.ROOT));
          }
          pos++;
        } else {
          pos++;
        }
      }
    }
  }

  private static String tableOwner(String table) {
    if (table.startsWith("identity_")) {
      return "identity";
    }
    if (table.startsWith("asset_") || table.equals("assets")) {
      return "asset";
    }
    if (table.startsWith("knowledge_") || table.startsWith("exchange_")) {
      return "knowledge";
    }
    if (table.startsWith("capture_") || table.equals("captures")) {
      return "capture";
    }
    if (table.startsWith("publishing_")
        || table.startsWith("blog_")
        || table.equals("document_shares")) {
      return "blog";
    }
    if (table.startsWith("agent_")) {
      return "agent";
    }
    return null;
  }

  /**
   * 识别 {@code to_regclass('...')} 中的物理表引用。
   */
  private static final Pattern TO_REGCLASS_PATTERN =
      Pattern.compile("(?i)to_regclass\\s*\\(\\s*'(?:public\\.)?([a-z_][a-z0-9_]*)'\\s*\\)");

  /**
   * 去除 SQL 单行与块注释。
   */
  private static final Pattern SQL_COMMENT_PATTERN =
      Pattern.compile("--[^\\r\\n]*|/\\*[\\s\\S]*?\\*/");

  /**
   * 去除单引号字符串字面量，避免误判 JSON 键或文本内容。
   */
  private static final Pattern SINGLE_QUOTED_PATTERN = Pattern.compile("'(?:''|[^'])*'");

  /**
   * 去除 MyBatis 参数占位符。
   */
  private static final Pattern MYBATIS_PARAM_PATTERN = Pattern.compile("[#$]\\{[^}]*}");

  /**
   * 去除 MyBatis 动态 SQL XML 标签。
   */
  private static final Pattern XML_TAG_PATTERN = Pattern.compile("<[^>]+>");

  /**
   * 匹配 SQL 语句中直接位于表关键字后的物理表名（排除 {@code IS DISTINCT FROM}）。
   */
  private static final Pattern TABLE_KEYWORD_PATTERN =
      Pattern.compile(
          "(?i)(?<!DISTINCT\\s)\\b(?:FROM|JOIN|INTO|UPDATE|TABLE|USING)\\s+(?:ONLY\\s+)?(?:public\\.)?([a-z_][a-z0-9_]*)\\b");

  /**
   * 匹配用于扫描逗号连接表列表的 {@code FROM}/{@code USING} 起始位置。
   */
  private static final Pattern FROM_CLAUSE_PATTERN =
      Pattern.compile("(?i)(?<!DISTINCT\\s)\\b(?:FROM|USING)\\b");

  /**
   * 匹配结束当前 {@code FROM}/{@code USING} 表列表的子句关键字。
   */
  private static final Pattern CLAUSE_END_PATTERN =
      Pattern.compile(
          "(?i)\\b(?:WHERE|JOIN|LEFT|RIGHT|INNER|FULL|CROSS|NATURAL|GROUP|ORDER|HAVING|LIMIT|OFFSET|FETCH|FOR|UNION|EXCEPT|INTERSECT|RETURNING|ON|SET|VALUES|WINDOW)\\b");

  /**
   * 匹配 {@code FROM} 列表中逗号后的表名。
   */
  private static final Pattern COMMA_TABLE_PATTERN =
      Pattern.compile("\\s*(?i)(?:ONLY\\s+)?(?:public\\.)?([a-z_][a-z0-9_]*)\\b");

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
