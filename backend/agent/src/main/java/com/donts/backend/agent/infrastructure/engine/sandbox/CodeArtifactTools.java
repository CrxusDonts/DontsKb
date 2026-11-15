package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 模型的作品用例入口，错误保留具体code并回到同一个工具循环修正。
 */
@Component
@RequiredArgsConstructor
public class CodeArtifactTools {
  /**
   * 查询分页上限字段。
   */
  private static final String LIMIT = "limit";

  /**
   * 固定四个产品工具身份。
   */
  private static final Set<AgentTool> TOOLS =
      EnumSet.of(
          AgentTool.PREPARE_CODE_ARTIFACT,
          AgentTool.COMMIT_CODE_ARTIFACT,
          AgentTool.FIND_CODE_ARTIFACTS,
          AgentTool.LOAD_CODE_ARTIFACT);

  /**
   * 需要中止当前工具轮次并向上抛出的沙箱致命故障码集合。
   */
  private static final Set<SandboxFailureCode> RETHROWABLE_FAILURES =
      EnumSet.of(
          SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN,
          SandboxFailureCode.SANDBOX_CREATION_UNKNOWN,
          SandboxFailureCode.SANDBOX_CLEANUP_PENDING,
          SandboxFailureCode.SANDBOX_DEADLINE);

  /**
   * 作品标识参数名。
   */
  private static final String ARTIFACT_ID = "artifactId";

  /**
   * 作品版本参数名。
   */
  private static final String VERSION = "version";

  /**
   * 草稿标识参数名。
   */
  private static final String DRAFT_ID = "draftId";

  /** 原生对象清单参数名。 */
  private static final String MANIFEST = "manifest";

  /**
   * 发布时的基准版本参数名。
   */
  private static final String BASE = "baseVersion";

  /**
   * 准备、发布和查询代码作品。
   */
  private final CodeArtifacts code;

  /**
   * 读取当前工作区文件。
   */
  private final WorkspaceFiles files;

  /**
   * 调度阻塞的工具调用。
   */
  private final Scheduler agentBlockingScheduler;

  public Toolkit attachV2(
      Toolkit toolkit,
      ExecutionLease lease,
      ManagedSandbox sandbox,
      BooleanSupplier active,
      Consumer<ToolCallParam> afterLoad) {
    for (AgentTool tool : TOOLS) {
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(tool.getCode())
              .description(description(tool))
              .readOnly(tool == AgentTool.FIND_CODE_ARTIFACTS)
              .concurrencySafe(false)
              .inputSchema(schema(tool));
      toolkit.registerTool(
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
              return Mono.fromCallable(() -> invoke(lease, sandbox, active, tool, call))
                  .doOnNext(
                      result -> {
                        if (tool == AgentTool.LOAD_CODE_ARTIFACT
                            && result.getState() != ToolResultState.ERROR) {
                          afterLoad.accept(call);
                        }
                      })
                  .doOnError(sandbox::recordFatal)
                  .subscribeOn(agentBlockingScheduler);
            }
          });
    }
    return toolkit;
  }

  private ToolResultBlock invoke(
      ExecutionLease lease,
      ManagedSandbox sandbox,
      BooleanSupplier active,
      AgentTool tool,
      ToolCallParam call)
      throws Exception {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    Object result;
    boolean error = false;
    try {
      Map<String, Object> input = call.getInput();
      if (input == null
          || !fields(tool).containsAll(input.keySet())
          || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      if (tool == AgentTool.PREPARE_CODE_ARTIFACT) {
        sandbox.materialize();
      }
      result =
          switch (tool) {
            case PREPARE_CODE_ARTIFACT ->
                code.reserve(
                    lease,
                    JsonUtils.fromJson(manifest(input), CodeArtifactManifest.class),
                    call.getToolUseBlock().getId(),
                    number(input, BASE, 0));
            case COMMIT_CODE_ARTIFACT -> code.commit(lease, text(input, DRAFT_ID));
            case FIND_CODE_ARTIFACTS ->
                code.find(
                    lease.ownerId(),
                    input.get("query") instanceof String query ? query : "",
                    number(input, LIMIT, 10));
            case LOAD_CODE_ARTIFACT ->
                files.load(
                    lease,
                    sandbox.materialize(),
                    new CodeArtifactRef(text(input, ARTIFACT_ID), number(input, VERSION, 0)));
            default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
          };
    } catch (BusinessException invalid) {
      if (Set.of(
              ErrorCode.AGENT_LEASE_LOST,
              ErrorCode.UNAUTHENTICATED,
              ErrorCode.AGENT_BUDGET_EXHAUSTED)
          .contains(invalid.getCode())) {
        throw invalid;
      }
      result = problem(invalid.getCode().getCode());
      error = true;
    } catch (SandboxFailure invalid) {
      if (SandboxFailureCode.findByCode(invalid.getCode())
          .filter(RETHROWABLE_FAILURES::contains)
          .isPresent()) {
        throw invalid;
      }
      result = problem(invalid.getCode());
      error = true;
    } catch (IllegalArgumentException invalid) {
      result = problem(ErrorCode.INVALID_INPUT.getCode());
      error = true;
    }
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    ToolResultBlock output = ToolResultBlock.text(JsonUtils.toJson(result));
    if (error) {
      output = output.withState(ToolResultState.ERROR);
    }
    return output.withIdAndName(call.getToolUseBlock().getId(), tool.getCode());
  }

  private Map<String, Object> problem(String code) {
    return Map.of(
        "status",
        "needs_correction",
        "code",
        code,
        "path",
        "/",
        "expected",
        "核对错误与冻结清单；修正工作区文件或字段。已交付字节不能覆盖；版本冲突需按新baseVersion准备候选。未知命令不要重跑。");
  }

  private String text(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof String value) || value.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value;
  }

  private int number(Map<String, Object> input, String key, int fallback) {
    if (!input.containsKey(key)) {
      return fallback;
    }
    Object value = input.get(key);
    if (!(value instanceof Number number) || number.doubleValue() != number.intValue()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return number.intValue();
  }

  private String manifest(Map<String, Object> input) {
    if (!(input.get(MANIFEST) instanceof Map<?, ?> value)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return JsonUtils.toJson(value);
  }

  private Set<String> fields(AgentTool tool) {
    return switch (tool) {
      case PREPARE_CODE_ARTIFACT -> Set.of(MANIFEST, BASE);
      case COMMIT_CODE_ARTIFACT -> Set.of(DRAFT_ID);
      case FIND_CODE_ARTIFACTS -> Set.of("query", LIMIT);
      case LOAD_CODE_ARTIFACT -> Set.of(ARTIFACT_ID, VERSION);
      default -> Set.of();
    };
  }

  private String description(AgentTool tool) {
    return switch (tool) {
      case PREPARE_CODE_ARTIFACT ->
          "冻结代码作品清单，不是保存成功。manifest例：{\"title\":\"绘图\",\"entrypoint\":\"main.py\",\"runtime\":\"python\",\"files\":[{\"role\":\"source\",\"relativePath\":\"main.py\",\"workspacePath\":\"main.py\"},{\"role\":\"environment\",\"relativePath\":\"requirements.txt\",\"workspacePath\":\"requirements.txt\"},{\"role\":\"outputs\",\"relativePath\":\"plot.png\",\"workspacePath\":\"plot.png\"}]}。先完成运行与修正，再准备清单，逐文件deliver_artifact后commit_code_artifact。修改已有作品在清单指定artifactId，另传已读baseVersion；不要携带asset或随意选择templateId。";
      case COMMIT_CODE_ARTIFACT -> "全清单交付完成后原子发布正式不可变版本。返回receipt才代表保存，冲突保留候选。";
      case FIND_CODE_ARTIFACTS -> "查询本人已发布作品；返回固定版本。匹配多项时向用户澄清，不擅自选择。";
      case LOAD_CODE_ARTIFACT ->
          "按本人明确artifactId/version装载原源码/依赖/资源/结果，校验字节SHA。模板不同要新任务选择reuse，不重生成代替原源码。";
      default -> tool.getDesc();
    };
  }

  private Map<String, Object> schema(AgentTool tool) {
    Map<String, Object> properties = new LinkedHashMap<>();
    for (String field : fields(tool)) {
      properties.put(
          field,
          Set.of(BASE, VERSION, LIMIT).contains(field)
              ? ToolSchemas.integer()
              : field.equals(MANIFEST) ? ToolSchemas.openObject() : ToolSchemas.string());
    }
    List<String> required =
        switch (tool) {
          case PREPARE_CODE_ARTIFACT -> List.of(MANIFEST);
          case COMMIT_CODE_ARTIFACT -> List.of(DRAFT_ID);
          case LOAD_CODE_ARTIFACT -> List.of(ARTIFACT_ID, VERSION);
          default -> List.of();
        };
    return ToolSchemas.object(properties, required);
  }
}
