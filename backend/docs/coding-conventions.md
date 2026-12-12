# 开发规范

[首页](../../README.md) / [后端文档](README.md) / 入门与工程约定

> [!NOTE]
> 本文为 `backend/` 现行有效的 Java 开发规范，由 Spotless、Checkstyle（[公共规则](../config/checkstyle.xml)、[Agent 专项规则](../config/checkstyle-agent.xml)）、ArchUnit（[ArchitectureTest](../backend-app/src/test/java/com/donts/backend/bootstrap/ArchitectureTest.java)、[DtoConstructionArchitectureTest](../backend-app/src/test/java/com/donts/backend/bootstrap/DtoConstructionArchitectureTest.java)、[AgentStoreNamingTest](../backend-app/src/test/java/com/donts/backend/bootstrap/AgentStoreNamingTest.java)）与 [ProductionExpressionStyleTest](../backend-app/src/test/java/com/donts/backend/bootstrap/ProductionExpressionStyleTest.java) 在 `validate` 与 `test` 阶段自动门禁，核心设计粒度、流程注释与业务语义由评审把关。

## 速查目录

1. [阅读顺序与方法拆分](#1-阅读顺序与方法拆分)
2. [导入与类型引用](#2-导入与类型引用)
3. [排版、表达式与控制流](#3-排版表达式与控制流)
4. [枚举、业务编码与描述](#4-枚举业务编码与描述)
5. [命名、对象与注释](#5-命名对象与注释)（含 [类型归属与嵌套类型](#51-类型归属与嵌套类型)、[字段必须有注释](#52-字段必须有注释)、[业务流程必须有流程注释](#53-业务流程必须有流程注释)、[长参数 DTO 与快照](#长参数-dto-与快照)、[Agent 模块命名词汇表](#agent-模块命名词汇表)）
6. [设计模式的使用](#6-设计模式的使用)
7. [基础库与工具方法](#7-基础库与工具方法)
8. [SQL、异常与外部调用](#8-sql异常与外部调用)（含 [前后端数据边界](#81-前后端数据边界)、[共用 DTO 与统一 JSON](#82-共用-dto-与统一-json)、[统一业务响应](#83-统一业务响应)、[并发与虚拟线程](#84-并发与虚拟线程)）
9. [日志、配置与验证](#9-日志配置与验证)（含 [AgentScope 扩展位置](#agentscope-扩展位置)、[按功能组织回归测试](#91-按功能组织回归测试并完成真实集成验收)）
10. [评审时如何执行](#10-评审时如何执行)

## 1. 阅读顺序与方法拆分

生产方法圈复杂度上限为20，由固定版本Checkstyle在`validate`阶段检查。配置明确排除`case`分派计数，分支内的循环、条件、三元和短路表达式照常计数；不启用会跳过整个
`switch`内部控制点的`switchBlockAsSingleDecisionPoint`
选项。这保留协议类型分派的可读性，同时限制分支里继续堆流程。优先按完整职责拆开校验、规划、转换和持久化，不以一行一方法、层层转发或提高阈值消除告警。规则见[配置](../config/checkstyle.xml)。

代码应让维护者顺着主要流程读懂业务，命名表达动作与对象。优先保持相关逻辑相邻；不要为了显得“分层清晰”让一次简单操作在多个类、多个私有方法之间跳转。

- **单文件行数上限（600 行硬约束）**：单个生产 Java 源文件不得超过 600 行（Checkstyle `FileLength max=600` 门禁；跨端 Web `apps/web/src/**/*.{ts,tsx}` 与 Flutter `apps/flutter_client/lib/**/*.dart` 由根 `corepack pnpm check:file-length` / `scripts/check-file-length.mjs` 同步门禁，仅显式豁免纯设计令牌声明表 `apps/flutter_client/lib/ui/core/kb_tokens.dart`）。文件接近或超过 600 行时，按内聚业务职责拆分为独立协作者（如解析器、编译器、校验器、投影器），而非机械拆成碎片转发层。
- 方法围绕一个完整职责组织，不规定机械的最大行数。几十行连续、清晰的业务流程可以保留在一个方法中。
- 抽取方法应有具体收益：封装独立业务规则、复用相同语义、隔离复杂算法或外部交互。能准确命名这个职责，再考虑抽取。
- 禁止为满足行数限制，把每个判断、赋值、字段读取、单次调用分别抽成私有方法。
- 只有一两行的方法也可以合理存在，例如有业务含义的资格判断、公开契约或必要适配；判断依据是语义，不是长度。
- 不为方便测试而把无意义的碎片改成 public；通过业务行为验证，确有独立职责时再形成测试边界。
- 一个方法开始混杂多种职责、出现深层分支、重复规则或难以命名的局部流程时，应重新组织。不要用“不拆细”作为堆积代码的理由。

以下为方法粒度示意，省略了类型声明；不代表已经确定业务接口或事务设计。

不推荐：这些方法只是给取值与调用改了名字，读者必须逐个跳转才能知道发生了什么。

```java
public void renameDocument(RenameCommand command) {
  Document document = load(command);
  check(document, command);
  apply(document, command);
  persist(document);
}

private void apply(Document document, RenameCommand command) {
  document.rename(command.title());
}

private void persist(Document document) {
  documentRepository.save(document);
}
```

推荐：在主流程保留直接操作，独立的权限规则保留明确边界。

```java
public void renameDocument(RenameCommand command) {
  // 1. 加载目标文档并校验写权限，只有授权通过后才修改标题。
  Document document = documentRepository.getRequired(command.documentId());
  permissionChecker.requireWrite(command.actorId(), document);

  // 2. 应用标题规则并保存结果；修改或保存失败时向调用方报告失败。
  document.rename(command.title());
  documentRepository.save(document);
}
```

这里 `requireWrite` 有独立授权语义；它与仅转发一次 `save` 的 `persist` 方法不同。

## 2. 导入与类型引用

- Java 源码通过 `import` 引用类型，正文使用简单类名。字段、参数、返回值、泛型、注解和方法体均适用。
- 不写 `java.util.List<String>`、`java.time.Instant.now()`、`@org.springframework.stereotype.Service` 这类可直接导入的引用。
- 允许普通导入和静态导入使用星号（`*`），不要求逐个展开；不保留未使用导入。出现名称冲突时用显式导入消除歧义，业务调用仍应保留足够的来源信息。
- 两个必要类型确实同名时，优先检查命名或职责是否可以澄清；仍无法避免，可对其中一个类型使用全限定名。不要为了消除冲突随意修改外部类型或引入无意义包装。
- 配置文件需要类全名、文档展示包路径、代码生成工具的输出属于不同场景，不按手写 Java 正文处理。

```java
import java.time.Instant;
import java.util.List;

List<String> titles = List.of("开发规范", "架构讨论");
Instant createdAt = clock.instant();
```

## 3. 排版、表达式与控制流

- 一行一个语句。`if`、循环等控制块使用大括号；禁止把多个分支、循环体压在同一行。
- 按读取、校验、计算、持久化等有意义的阶段留空行。不在每条语句之间机械插空行。
- 使用有含义的局部变量分解复杂表达式；不把多次远程调用、多层对象构造、嵌套三元运算塞入同一个表达式。
- 请求、命令、查询、快照等对象先用有业务含义的明确类型局部变量构建，再传给业务、持久化、网络或集合操作；不把完整 Builder 链嵌在另一个调用或构造器的参数里。SDK 接收 Builder 本身时也先命名该 Builder。
- 构造请求、执行查询/写入、转换结果分步表达。不要把 `search(..., Query.builder()...build()).stream()...` 连写；JSON 编解码、对象构造与数据库/外部写入也按实际步骤展开。
- 拆表达式必须保留副作用与校验次序、调用次数和短路逻辑。分支、循环、`Optional`、事务回调或异步 lambda 内才应发生的构造与查询仍放在该作用域，不能为了提局部变量提前执行。
- 简单取值、小值对象与纯映射可保留内联；工厂方法直接返回构建结果、Stream 纯映射直接返回 Builder 结果也是独立构造。不要给每个 getter、字面量或简单条件单独起变量，不新增只转发一步的私有方法。
- 简单的纯转换可以使用 Stream；多分支、有状态累积、异常处理和副作用较多时优先普通循环。禁止在 `peek` 中执行写库、远程调用等业务动作。
- 简单二选一可以使用三元表达式；禁止嵌套三元表达式。优先提前处理无效输入与失败分支，减少层层嵌套。
- 链式调用按可读性换行。多行 lambda 开始承担独立职责时，考虑提取有意义的方法，或者改为直观的循环。
- 局部变量默认显式声明类型，尽量少用 `var`。方法返回值、集合、循环变量和业务对象均写清类型，让读者无需跳转或依赖 IDE
  推断；不因右侧是构造器调用就自动改用 `var`。仅在显式类型确实妨碍表达的特殊场景考虑局部例外，不把 `var` 当作常规简写。
- 使用 Java 25 正式语言特性，不启用 preview。Spotless / Google Java Format 负责统一格式；格式化不能代替逻辑组织与评审。

例如，搜索条件、查询执行和候选映射分别表达：

```java
Query searchQuery = Query.builder().q(query.strip()).limit(10).build();
List<SearchHit> matches = search.search(ownerId, searchQuery);
return matches.stream()
    .map(hit -> new DocumentCandidate(hit.documentId(), hit.title(), hit.snippet()))
    .toList();
```

[表达式源码守卫](../backend-app/src/test/java/com/donts/backend/bootstrap/ProductionExpressionStyleTest.java)检查生产调用参数中的 Builder 链，并用反例验证规则。查询、序列化与副作用的职责分步、命名和求值边界仍需人工评审；不把纯方法名检查当成完整行为分析。

不推荐：

```java
for (TaskOption item : items) { if (item.isEnabled()) { codes.add(item.getCode()); } }
```

推荐：

```java
for (TaskOption item : items) {
  if (item.isEnabled()) {
    codes.add(item.getCode());
  }
}
```

## 4. 枚举、业务编码与描述

本仓库自定义枚举统一包含 `code` 和 `desc`，即使 `desc` 暂时没有调用方，也作为枚举含义的一部分保留。不要以“没有使用”为由删除。第三方枚举不要求包装改造。

| 项目       | 现行约定                                                                    |
|------------|-----------------------------------------------------------------------------|
| 枚举常量名 | 大写下划线，表达含义，例如 `RUNNING`；名称是代码实现标识                    |
| `code`     | 显式赋值、同一枚举内唯一、不可变；新增枚举默认建议使用有含义的小写字符串    |
| `desc`     | 非空中文描述，说明业务含义；不可变，展示文案可以另行国际化                  |
| 访问方法   | 统一 `getCode()`、`getDesc()`；不为两个字段先建设通用枚举继承体系           |
| 历史兼容   | 已有数字编码或对外契约时沿用其类型和取值；不得为统一风格直接改协议          |
| 稳定性     | 对外使用或持久化后，`code` 不随枚举名、排序或描述调整而改变；停用编码不复用 |
| 比较       | 业务代码使用枚举值比较；不得依赖中文 `desc` 做判断                          |

```java
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum TaskStatus {
  /**
   * 任务已创建，等待执行。
   */
  PENDING("pending", "等待执行"),
  /**
   * 任务正在执行，尚未产生最终结果。
   */
  RUNNING("running", "执行中"),
  /**
   * 任务已成功完成。
   */
  SUCCEEDED("succeeded", "执行成功"),
  /**
   * 任务执行失败。
   */
  FAILED("failed", "执行失败");

  /**
   * 稳定的任务状态编码，用于接口传输和持久化映射。
   */
  private final String code;

  /**
   * 状态的中文含义，供阅读和展示使用，不参与业务判断。
   */
  private final String desc;

}
```

示例使用 Lombok 生成纯赋值构造与 getter，仍在源码中显式声明并注释 code、desc。注解不能替代业务编码、枚举含义或转换规则。

Agent 的内置工具及审批规则由 `domain.task.model.AgentToolNames` 和 `AgentToolCatalog` 定义。准入（`CapabilityAdmission`）按账号实际配置与开关条件挂载并冻结任务快照，`application.capability.TaskToolCatalog` 校验冻结目录。Harness 在 SDK 装配前后核对实际注册名称，协议传输继续使用稳定的工具编码。按需加载的管理工具在 `AgentTool` 中用 `ToolExposure.deferred` 声明分组与用途，模型可见性由 `ModelToolCatalog` 根据实际加载回执计算。动态 MCP 工具仍由连接目录及服务端权限校验。

枚举与协议、数据库之间的转换遵循以下约定：

- 禁止使用 `ordinal()` 作为业务编码，也不直接依赖 `name()` 作为持久化或接口值。
- 采用 `code` 作为对外值时，必须显式实现并验证 JSON、请求参数、数据库各自的转换。仅声明 `code` 字段不代表框架已经按它序列化或存储。
- 确有转换入口时提供清楚的 `fromCode` 等方法或适配器，不为每个枚举预建用不到的查询 Map、工具类和转换器。
- 现行默认：必填输入的空值或未知 `code` 明确报错，由边界转换为对应的参数错误；禁止静默返回第一个枚举值、成功状态或 `null`
  。可选字段的缺失由字段契约单独处理。
- 需要兼容未来未知值的读取场景，应专门定义兼容策略；不能凭空补一个 `UNKNOWN` 掩盖脏数据。
- 新增或调整实际使用的枚举时，验证编码唯一、描述非空以及实际输入输出转换；枚举升级还需检查历史值兼容。

错误码同样应有稳定 `code` 与清晰描述；当前统一错误响应为 `ApiResponse` 的 `{code, desc, data}`，错误 `data` 显式为
null，HTTP 状态按 `ErrorCode` 映射。不要把需要动态新增的用户数据硬编码成枚举。

## 5. 命名、对象与注释

- 代码标识符用英文。名称表达业务对象与动作，避免 `data`、`info`、`handle`、`process` 这类缺乏上下文的泛称。
- 布尔值表达完整含义，例如 `enabled`、`hasWritePermission`。避免连续多个难以辨认的布尔参数；有真实需要时用明确的参数对象或枚举表达选择。
- 使用构造器注入，依赖字段声明为 `final`，常规纯赋值构造默认由 Lombok `@RequiredArgsConstructor` 生成，不手写只做字段赋值的构造器。
- 简单 getter/setter 使用 Lombok `@Getter` / `@Setter`，不手写无附加语义的访问器；不默认使用 `@Data`，避免同时生成不需要的
  setter、equals/hashCode 或 toString。持有密码、凭据等字段时尤其避免自动输出敏感内容。
- 构造器执行校验、派生值初始化或父类初始化时保留手写实现，例如 `IdentityService` 的 dummyHash、`DocumentTree` 的结构校验、
  `BusinessException` 的 super 调用；不为套注解搬散业务构造逻辑。
- 简单不可变 DTO 与已明确公开 schema 的状态优先用 record；record 自带构造、访问器和相等语义，不额外生成这些方法。长参数对象可使用下面的 `@Builder` 例外。敏感 record
  显式覆盖 `toString()` 防止凭据泄漏，Builder 在构造期间也必须脱敏。
- 不为每个实现创建接口，不为单个使用场景搭建泛型基类，不创建万能 `BaseService`、`BaseManager` 或持续堆积功能的
  `CommonUtils`。
- 同一种业务语义出现重复时再评估复用；代码形似但规则不同，不强行抽象成大量开关参数控制的通用方法。
- 注释与 Javadoc 默认中文。字段注释与流程注释按下面的要求编写；不要求给每个显然的 getter 重复字段说明。
- TODO 说明缺少什么、为何暂留及后续处理条件；不要留下没有上下文的“待优化”。

组织原则已确认：外层按业务领域拆 Maven 模块，模块内按需采用 DDD
分层，层内按功能分包；现行八模块清单见[架构现状](architecture.md)。`bootstrap` 测试包承载模块与架构约束。功能包内按真实职责进一步组织
model、repository、service 或 dto，禁止把领域模型、仓储与服务全平铺在同一功能包；接口和持久化也按功能分包。仅有实际职责时建立目录，不批量创建空的
Controller/Service/Repository 或预设继承体系。

### 5.1 类型归属与嵌套类型

- Controller、Service、Compiler 等实现类不充当请求、响应或跨类协作结果的命名空间。这些类型放在所属功能的 `dto` 或 `model`
  包中，调用方通过类型本身表达依赖，不引用 `SomeService.SomeResult`。
- 有独立规则和生命周期的职责形成完整对象。例如正文读取由用例服务校验归属、游标编解码器维护分页协议、投影器处理树选择和内容呈现；不要只搬出几个
  record，却继续把所有行为堆在服务里。
- 只服务于单个算法的遍历帧、定位结果、暂存状态可以保留为 `private` 嵌套类型。它们不作为其他类的入参或返回值，不为减少嵌套数量暴露内部状态。
- 接口专属的契约类型族、sealed 接口的变体、与父值对象共同定义的组成项，可以保持嵌套；前提是有明确归属，而非把一个实现文件当成类型收纳箱。类型获得独立职责或被不同流程共同使用时重新评估归属。
- 提取类型时同步迁移构造校验、字段注解、防御复制、敏感字段脱敏及缺省/显式 null 语义；DTO 不反向调用 Controller
  的校验方法。不为源码类型移动改变 JSON 或持久化格式，也不保留空转的兼容包装类。

### 5.2 字段必须有注释

- 手写 Java 中每个字段都要有中文注释，包括实体、请求/响应 DTO、配置对象、枚举字段、常量、注入依赖和测试类字段。字段名清楚也不能省略。
- 字段声明上方统一使用多行 Javadoc 文档注释：`/**`、正文的 ` * ...`、` */` 分别独占一行。即使只有一句说明也展开书写，不压缩成单行。枚举常量同样说明含义；
  `desc` 是运行时元数据，不替代源码注释。
- 注释至少说明字段的具体含义；适用时补充单位、取值范围、空值含义、默认值、来源或归属。例如“重试间隔，单位毫秒，0
  表示立即重试”，而不是只写“间隔”。不为不适用的项目填模板。
- record 的组件在类型 Javadoc 中逐个使用 `@param` 说明，覆盖全部组件；生成的字段和访问器无需重复手写。
- 局部变量不要求逐个注释；其含义优先由命名和所属流程说明。第三方及自动生成代码不手工补注释，必要说明维护在生成源或模板中。

```java
/**
 * 单次模型请求的超时时间，单位毫秒，必须大于 0。
 */
private long requestTimeoutMillis;

/**
 * 任务所属工作区标识，用于数据归属和权限校验，不允许为空。
 */
private String workspaceId;

/**
 * 文档存储访问入口，由构造器注入。
 */
private final DocumentRepository documentRepository;
```

record 示例：

```java
/**
 * 重命名文档的输入。
 *
 * @param documentId 目标文档标识，不允许为空
 * @param title 新标题，不允许为空白
 */
public record RenameRequest(String documentId, String title) {}
```

### 5.3 业务流程必须有流程注释

- 多步骤业务方法在关键阶段前写流程注释，说明这一步做什么，以及必要的执行顺序和原因。按流程复杂度组织，可使用 `// 1. ...`、
  `// 2. ...`；保持编号与代码一致。
- 读者结合方法内的阶段注释，应能看懂输入校验、权限校验、核心处理、持久化和结果返回的实际顺序。只注释真实存在的阶段，不机械补齐模板。
- 涉及事务、版本冲突、幂等、重试、降级或异步提交时，在对应位置说明关键约束。例如“在同一事务中写入正文与历史，任一步失败都回滚”。注释必须与实际实现一致，不能用注释代替正确性保障。
- 特殊分支解释触发条件和处理原因；普通逐行操作不重复翻译，例如不在 `repository.save(...)` 上仅写“调用 save”。
- 简单 getter、直接委托及单一步骤方法不强行添加编号；完整业务流程可以通过阶段注释保持可读，不必为了展示步骤拆成一堆细碎方法。
- 修改流程时同步修改注释；删除失效说明。流程注释用于解释代码，必要的运行日志仍按日志规范单独处理。

第 1 节的重命名示例展示了阶段注释的粒度。较复杂的流程应进一步解释失败路径和一致性要求，而不是只在方法顶部写一句“处理业务”。

### 长参数 DTO 与快照

本节已按用户确认实施，属于当前项目约定。

- 6个及以上构造参数的 DTO、公开 API 数据对象、快照及持久化 Row 投影使用现有 Lombok `@Builder`，生产调用按字段名赋值。少于6个但相同类型可选参数难以分辨时也可按实际需要使用；简单小值对象保持直接构造。
- Builder 的 `build()` 必须经过既有 canonical 构造器或受校验工厂。必填、条件必填与集合防御复制继续集中在原入口；不能把校验只放在某个调用方，也不能因为改用 Builder 增减必填规则。
- 逐个保留原参数表达式和求值顺序；包括原来显式传入的 null、0、false。不要用 `@Builder.Default`、`@Singular` 或悄悄补值改变默认值、空值和集合语义；省略便捷重载参数时核对原默认值。
- 保留 record 组件、JSON 注解与现有 Jackson/MyBatis 构造映射；本规则不要求 `@Jacksonized`，也不把 HTTP 反序列化改成 Builder。Builder 是内部构造方式，不能借机修改公开协议。
- Builder 默认 `toString()` 会输出待构造字段。包含凭据等敏感字段时同时覆盖 Builder 的 `toString()`；不能仅给最终 record 脱敏。
- Service 构造器参数很多时审视实际职责与依赖；不要用 Builder 隐藏依赖注入问题。领域聚合仍按其业务构造入口处理，不机械套用 DTO 规则。
- [构造契约测试](../backend-app/src/test/java/com/donts/backend/bootstrap/DtoBuilderContractTest.java)核对字段、JSON、构造校验、集合语义与脱敏；[架构守卫](../backend-app/src/test/java/com/donts/backend/bootstrap/DtoConstructionArchitectureTest.java)禁止生产侧重新出现6参数以上 DTO/快照/Row 的位置构造，允许 Builder 生成代码与 record 内部构造委托。

### Agent 模块命名词汇表

同一角色使用稳定词汇，名称表达能力与职责；类名不能代替实际分层。存储实现统一为 `Mybatis<端口名>`，例如 `ApprovalStore` 对应 `MybatisApprovalStore`。

| 名称 | 职责 |
| --- | --- |
| `*Controller` | HTTP输入、认证上下文与协议映射 |
| `*Service` | 跨能力应用编排；当前为AgentService、ApprovalService |
| `*Decisions` / `*Operations` / `*Curation` / `*Grants` | 能力内用例，分别表达决定、操作、整理和授权；只在真实职责迁移后采用 |
| `*Store` + `Mybatis<端口名>` | 应用所需的存储端口及MyBatis适配器 |
| `*Toolset` | 引擎工具集；既有 `*Tools` 本轮不额外批量改名 |
| `*Worker` | 生命周期受控的后台执行 |
| `*Policy` | 不依赖存储或网络的纯业务规则 |
| `*Mapper` / `*Row` | 持久化内部SQL和行映射，不作为应用层依赖 |
| `*Transport` / `*Client` | 网络协议及传输适配，具体实现不放应用端口包 |

门面拆包级协作者时保留公开签名、构造装配及事务边界；协作者本身不成为新Spring Bean，不新增事务或改变回调、锁与副作用顺序。当前TaskLifecycle/BudgetReservations是持久化内部协作者，CatalogProbes/ActionExecutor/CredentialCodec是MCP内部协作者，均不冒充应用用例。

当前审批、外部操作、收集授权和记忆决策仍由原存储门面承担；迁移到ProposalDecisions等应用用例需要调整既有端口与测试装配，本轮严格不改这些契约，因此尚未迁移。能力优先子打包与该决策迁移标注为**后置，逐切片演进**，不创建未使用的占位类。命名守卫见 [AgentStoreNamingTest](../backend-app/src/test/java/com/donts/backend/bootstrap/AgentStoreNamingTest.java)。

## 6. 设计模式的使用

设计模式按实际问题使用。当业务存在明确的变化点、重复规则或复杂分支时，选择合适的设计模式组织代码，并说明它解决的问题。保持主流程直观、职责清晰，避免为了套用模式增加无意义的接口、抽象类、工厂和转发层。本节原则已由用户确认。

- **有明确收益再引入。** 多种处理方式独立变化时考虑策略模式，复杂状态转换考虑状态模式；能说明当前问题和采用后的收益，再引入对应结构。
- **简单逻辑直接表达。** 清晰的 `if`、`switch` 可以保留，不因出现分支就改成策略工厂。
- **抽象围绕真实变化。** 不为假设中的扩展提前搭建整套体系；已有明确扩展需求时可以预留边界。
- **控制调用层次。** 一个简单操作不应穿过多个仅负责转发的类。抽象应封装有意义的规则或变化点，主流程仍应容易追踪。
- **注释解释设计理由。** 在承担该设计的类或接口上说明变化点在哪里、为何采用这种组织方式，而不只是写“这里使用策略模式”。涉及跨模块的重要取舍时，另用
  ADR 记录理由与边界。

对于正文节点等具有明确类型差异和自身规则的对象，使用具体类型、类型化属性与组合封装行为。局部不变式由对象构造或业务方法保证，整篇唯一性/预算由所属整体检查；不得用一个通用type字符串加任意属性Map承接所有领域规则，或把节点校验集中为不断增长的switch。record同样可以承载行为；接口与继承只表达实际角色，不建设深层父类或每类配一套空转服务。格式转换的type派发放在协议适配边界，数据库/网络/鉴权留应用或基础设施。

对象不变量覆盖所有构造入口，包括直接构造、工厂和存储重建，不能只在 Controller 或某个创建用例校验。已有明确状态转换时，使用含
`code` / `desc` 的领域枚举及 `consume`、`complete` 等业务操作保护转换前提，避免用一个布尔参数任意改状态或在服务里反复拼完整对象。应用层仍负责事务和外部协作；协议必须使用稳定编码时，在
JSON/存储边界显式转换，不把框架依赖带入领域。

评审时检查设计是否降低实际维护成本、扩展是否发生在明确边界、调用关系是否仍然清楚。无需为了使用模式重构已有清晰代码，也不能以避免过度设计为由继续堆积已经需要分离的职责。

## 7. 基础库与工具方法

重复字符串先确定语义归属：固定状态用枚举，协议键放该协议的命名常量，HTTP标准名称复用框架，局部告警和格式标记归实际责任类。不要建汇总所有业务字符串的全局Constants，也不要因两个相同单词恰好一致就强行共用。原生正文属性键使用
`TiptapAttributes`，领域继续使用类型化属性，不导入协议常量操作动态Map。

Checkstyle限制同一生产文件内相同字符串最多出现两次；注解、空白/纯标点及转义换行/制表分隔符不计。测试夹具不启用此规则，以免断言只引用实现常量而无法发现协议值被改错。跨文件的相同业务语义继续在评审中检查归属，不能把单文件规则误称为跨项目重复检测。

先用 JDK 25 清晰且完整的能力，再复用 Spring 与已接入的基础工具库（`commons-lang3`、`commons-io`、`guava`；模块直接声明清单见[依赖指南](dependencies.md)）。同一用途统一实现，严禁在业务类里反复手写字符串判空/截断、异常链遍历、路径后缀解析、UTF-8 字节长度计算或集合判空；`ArchitectureTest.productionMustNotRedefineGenericUtilityClasses` 强制禁止在生产代码新建 `StringUtils`、`CollectionUtils`、`DateUtils`、`FileUtils`、`IoUtils`、`NumberUtils`、`ArrayUtils`、`ObjectUtils`。跨端公共格式化与基础校验同步复用 Web `apps/web/src/ui/format-utils.ts` 与 Flutter `apps/flutter_client/lib/ui/core/kb_formatters.dart`。

| 用途                         | 约定                                                                                                              |
|------------------------------|-------------------------------------------------------------------------------------------------------------------|
| 时间                         | `java.time`；需可控时间时注入 `Clock`                                                                             |
| 常规集合、Optional、Base64、Clamp/Hex | 优先 JDK 25（`Math.clamp`、`Objects.requireNonNullElse`、`HexFormat` 等）                                      |
| 字符串、数组、异常链辅助     | Apache Commons Lang 3（`StringUtils`、`ExceptionUtils`）                                                          |
| 文件名、扩展名与流辅助       | Apache Commons IO（`FilenameUtils`、`IOUtils`；流所有者负责关闭）                                                 |
| UTF-8 长度、集合/Range 等    | Guava（`Utf8.encodedLength`、`Sets` 等）                                                                          |
| 集合判空与 URI 查询构造      | Spring（`CollectionUtils.isEmpty`、`UriComponentsBuilder`）                                                       |
| ZIP、归档                    | Commons Compress；应用仍负责路径与资源大小约束                                                                    |
| 文本算法、额外编解码         | Commons Text、Codec，需求出现时引入                                                                               |
| JSON                         | 统一调用 common.json.JsonUtils；单一不可变 Jackson 3 mapper 同时用于 HTTP 与持久化，不自行注入或创建 ObjectMapper |
| 本地缓存                     | 有明确需求时使用 Caffeine                                                                                         |
| 共享 Redis                   | 统一 RedissonClient；复用官方会话适配及 RRateLimiter，不手写同类 Lua 计数/限流或自建 RedisTemplate 方案           |
| 对象映射                     | 简单映射直接写清楚；映射较多时评估 MapStruct，避免反射式拷贝掩盖字段遗漏                                          |

实际使用哪个组件，就在目标模块 POM 显式声明直接依赖（版本由根 `backend/pom.xml` 统一管理，`common` 模块保持无第三方工具库依赖以维护领域纯度），不依靠传递依赖偶然提供
API。项目工具应承载已经确定的共用约定；JsonUtils 负责统一 JSON 配置与入口，其他场景不为了隐藏第三方类名增加一对一转发层。Lombok
已作为使用模块显式声明的编译期依赖接入，根 compiler plugin 显式配置注解处理器；纯赋值构造、简单访问器和日志字段按本规范使用注解，不逐类重复手写。

## 8. SQL、异常与外部调用

- MyBatis-Plus 普通 CRUD 和自定义 SQL 可以并用。复杂查询使用可读、可审查的 SQL；避免循环查库和无边界的全量读取。
- 数据库事务由 application 围绕完整用例声明，允许使用 Spring `@Transactional`；domain 保持纯业务，不依赖
  Spring。Repository/Mapper 参与调用方事务，不各自使用 `REQUIRES_NEW`
  拆散用例原子性。正文保存的版本、历史和投影按契约共同提交，插件不能代替并发控制；远程调用与长时间模型执行不放在数据库事务中。
- 业务错误与 HTTP 状态的映射集中且可测试。保留原始异常原因；禁止空 `catch`、吞异常后返回成功、用空集合掩盖查询失败。
- 异常在有能力处理的边界捕获。不要每层捕获、记录并重新抛出同一异常，制造重复日志。
- 外部调用显式设置超时、取消与资源上限；仅对确认可重试的操作重试，并核对框架是否已重试。
- 返回集合通常使用空集合表示“查询成功但没有结果”；单对象不存在、字段缺失、请求失败分别按明确契约表达。

### 8.1 前后端数据边界

接口字段按业务语义定义公开协议，明确 JSON 类型、单位、精度、编码和空值，不直接返回数据库 PO 或框架分页对象。当前发生时刻统一为
ISO 8601 UTC 字符串，ID 用字符串，枚举使用稳定 code，精确小数按实际业务定义十进制编码，展示由对应展示端格式化。纯日期和当地时间规则保留自身语义。简单不可变领域
record 的字段已作为公开 schema 明确定义时，可作为 `ApiResponse<T>` 的 data，不为形式上分层再复制一套相同
DTO；内部字段新增仍须审查是否扩大公开协议。完整约定和示例见[公开契约](contracts.md)。

每个请求/响应字段继续使用多行中文 Javadoc，适用时写清单位、精度、取值和 null/缺省行为。接口落地时通过真实 JSON 契约测试验证，不能仅依赖
Java 类型或全局序列化配置猜测传输结果。

### 8.2 共用 DTO 与统一 JSON

- 共用协议类型放 common，统一响应从 `common.dto.ApiResponse` 导入；业务特有的请求、响应或状态保留在所属模块，不把所有 DTO 收进
  common。纯业务错误码与异常放 common.error，该包只允许JDK、本包和编译期Lombok依赖；领域只可依赖common.error，不可依赖common.json/common.dto。
- 业务与基础设施统一使用 `common.json.JsonUtils.toJson(Object)`、`fromJson(String, Class<T>)`。禁止自行声明/注入
  ObjectMapper、临时创建 JsonMapper 或各自维护序列化配置；泛型 TypeReference 等入口只在实际需求出现时增加。
- JsonUtils 持有单一不可变 Jackson 3 mapper，统一拒绝未知字段与隐式标量转换、拒绝基础类型 null、普通 null 字段省略、ISO 8601
  时刻。字段契约要求显式 null 时使用字段级配置保留，不能改变 ApiResponse.data 或树根 parentId 的公开语义。
- `JsonUtils.sharedMapper()` 仅供 app 的 JsonConfiguration 启动组装 HTTP Bean，不用于业务与持久化调用；不使用静态注入、可变全局
  setter 或运行期间修改 mapper。domain 不依赖 common.json 或 Jackson，JSON 只在适配边界转换为纯业务对象。

### 8.3 统一业务响应

- `/api/**` 的 JSON Controller 显式返回 `ApiResponse<T>`，JSON 固定为 `code`、`desc`、`data` 三字段。成功固定
  `code="success"`、`desc="成功"`；失败使用既有 `ErrorCode`。成功无数据与所有失败的 `data` 都显式为 null，不能被非空字段过滤省略。
- 保留真实 HTTP 状态语义；创建仍为 201 并提供 `Location`，注销为 200 且 `data: null`。HTTP 状态、响应头按接口适配层明确设置，不使用
  `ResponseEntity`，不返回裸实体、集合或框架分页类型，也不全局盲目包装。
- 明确的附件原始下载是媒体协议例外，以 void HttpServletResponse 输出二进制；禁止 ResponseEntity 与 base64 套
  JSON，仍校验可信归属、设置 attachment/no-store/nosniff 并在响应前完成完整性检查。健康/Actuator 与静态 OpenAPI
  不套业务包装。当前有界列表作为 `data` 数组；未来实际需要分页时统一 `PageResult` 的 `items`、`total`、`page`、`pageSize`
  ，在该需求落地前不创建空结果类。
- 实际 JSON 契约测试校验包装字段、状态码和载荷，不仅检查 Java 返回类型；业务时刻采用当前契约的 ISO 8601 UTC 字符串，严格拒绝隐式
  JSON 标量类型转换。

### 8.4 并发与虚拟线程

等待外部I/O的独立任务按需并发，明确上限、超时和取消；领域规则与数据库事务保持清晰的顺序执行。本节原则已由用户确认。

- **按任务性质选择。** Java 25下，独立的网络、对象存储及其他阻塞I/O任务优先评估JDK虚拟线程，保留直观的同步调用风格。普通请求没有明确并发需求时沿用现有实现；引入新的协程或响应式框架需要说明实际收益。
- **并发必须有界。** 按外部服务、数据库连接池和内存预算限制在途任务及排队数量；虚拟线程数量不能代替资源限额。优先使用JDK或Spring已有执行器、信号量和生命周期管理，不自建通用调度框架。
- **超时与取消必须落实到依赖。**
  显式设置完整操作时间预算，核对底层网络连接及任务能否真正停止。Future超时或cancel成功不代表DNS、上传或其他副作用已经结束；不能因此无限提交替代任务。不可中断操作保留专用有界隔离，超时后的结果和重试按幂等及租约规则处理。
- **事务不跨线程拆分。**
  Spring事务上下文不因新建线程或提交任务自动传播；一个完整写入事务内保持所需顺序和原子性，不将其步骤分发到其他线程。允许独立的外部准备任务先有界并发，确认结果后再进入原子数据库提交；网络等待不占用该事务。
- **显式传递上下文和管理任务。**
  跨线程传递可信账号、任务标识和必要的不可变输入，不假定ThreadLocal中的身份或请求上下文自动可用。后台任务具备明确的启动、停止和异常处理；需跨重启恢复的任务继续由持久化状态和租约保证，线程执行器只负责执行。
- **计算任务限制CPU并行度。** 正文校验、Markdown解析、ZIP压缩等按计算与内存预算处理；虚拟线程不作为加速计算或无上限并行解包的手段。
- **验证可观察的并发行为。**
  按功能集中覆盖并发上限、失败、超时和迟到结果等实际边界，用可控阻塞或同步信号建立顺序，不依赖固定sleep。常规测试Mock外部依赖；涉及持久化任务或事务协作时，再执行对应真实集成验收。

当前收集模块的 `CaptureSnapshotRunner` 与 `CaptureEnrichmentRunner` 虚拟线程调度、数据库租约/短事务与无事务网络隔离见[收集模块并发与隔离边界](features/captures.md#后台任务并发与隔离边界)
。Agent 后台调度、审批恢复和工具执行须遵守现有 AgentScope 适配、持久租约与预算边界，见[运行说明](agent-runtime.md)
；不能仅因虚拟线程创建成本低就放开并发或跨线程拆事务。JDK适用范围见[Java 25虚拟线程说明](https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html)。

## 9. 日志、配置与验证

### AgentScope 扩展位置

模型直接使用AgentScope官方实现。模型调用前的业务预算、活动租约检查和临时上下文注入，使用固定版本公开的`MiddlewareBase.onModelCall`，不为这些职责另写`Model`包装；不为额外检查或自设参数约定增加协议适配层。计数与任务完成判定仍属于应用，不复制框架的执行循环、重试、流式累加或取消机制。固定版本兼容问题先以原生完整流程复现并报告，不静默添加过滤、状态转换或异常包装来掩盖。

日志统一通过 SLF4J 参数化调用，运行实现沿用 Spring Boot 默认 Logback。普通业务类默认通过 Lombok `@Slf4j` 生成 SLF4J
Logger，不重复手写日志字段；禁止 `System.out`、`System.err`、`printStackTrace()`、`java.util.logging`，以及直接调用 Logback
或其他日志后端 API。只有出现明确的输出、轮转或结构化需求时才添加自定义 Logback 配置，不预建无用途配置。

日志记录事件与必要的关联标识，不记录原始密码、会话凭据、正文、模型完整上下文、数据库 URL、签名 URL 或 API
Key。异常只在能够处理或映射错误的边界记录一次，不逐层重复记录；用户可见响应不包含堆栈或底层异常原文。请求关联 ID
的实现与传播在接口架构确定后落地。

新配置项记录用途、默认值、是否必需及敏感性；必要配置缺失时给出可操作的错误。禁止将测试连接回退到日常或生产环境。

### 9.1 按功能组织回归测试，并完成真实集成验收

- 常规功能测试以稳定的业务入口为单位，使用真实业务对象执行完整逻辑；数据库访问、缓存、对象存储、远程接口和模型调用等外部依赖默认使用
  Mockito 替换。不要求启动真实中间件、访问外网或提供真实凭据。
- Mock 放在外部依赖边界，例如 Repository、Mapper 或外部客户端；按实际结构选择边界，不把被测功能的核心规则和每个内部协作者全部
  Mock 掉。纯业务规则与简单数据对象直接使用真实实现。
- 同一功能的成功、拒绝、失败等场景集中组织，每个场景独立可运行、失败可定位。不要求一类一测试文件、一方法一单测，也不合成一个依赖执行顺序的超大测试。
- 断言业务结果、状态变化、实际提交给依赖的数据及关键副作用。只在必要时验证调用，例如无权限不能写入、失败后不能继续发送；不逐条锁定内部调用次数和顺序。
- 纯算法、复杂规则及重要边界可保留聚焦单测。不以覆盖率或用例数量作为质量目标，不重复断言 Mock 自己配置的返回值。
- 功能完成前整理测试：合并重复覆盖，移除失效或与实现细节强绑定且无独立价值的用例，保留关键业务场景与故障回归。实现内部重构但行为不变时，测试应尽量保持稳定。

基于 Mock 的功能测试不宣称已经验证真实数据库事务、SQL 或外部协议。涉及中间件协作的功能开发完成后，使用本地
Docker/Testcontainers 启动 PostgreSQL、按需 Redis 等真实依赖，运行对应适配器与后端 HTTP 关键链路验收。不要为每个 Mock
场景重复建立重型集成用例，也不能仅凭 Mock 测试通过就报告功能已真实验收。隔离、命令、清理与报告要求见[测试说明](testing.md)。

## 10. 评审时如何执行

评审重点是：主流程能否连贯阅读、抽取是否有明确语义、设计模式是否解决实际问题且调用层次合理、是否存在全限定名或密集表达式、枚举是否具有稳定编码与描述、字段注释是否完整、流程注释是否解释关键阶段且与实现一致、是否重复造工具、错误和边界是否表达清楚。

当前自动检查覆盖格式、未使用导入、工具链、圈复杂度、单文件重复字符串、600 行单文件长度门禁（后端 Checkstyle `FileLength` + 跨端 `scripts/check-file-length.mjs`）、ArchUnit 模块边界与通用工具类禁令（`productionMustNotRedefineGenericUtilityClasses`）和已有测试。完整职责的方法粒度、跨文件语义复用、枚举语义等仍由人工与
Agent 评审，不能把这些判断都说成已有CI门禁。当前没有全文件豁免或遗留问题基线白名单。

Agent 生产源码另外执行[模块规范门禁](../config/checkstyle-agent.xml)：明确计入分支内部条件的复杂度上限20、控制块大括号、禁用
`var`、字段 Javadoc 和 record 文档/参数完整性；由 `agent/pom.xml` 的附加 validate execution 执行，不替代公共质量规则。ArchUnit
还限制 DTO、端口、持久化和 HTTP 不恢复统一平铺包。字段注释是否准确、流程顺序和抽象收益仍需评审。
