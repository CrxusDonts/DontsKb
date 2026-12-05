package com.donts.backend.agent.infrastructure.content.render;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.ActiveRenderSession;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxExecutionTemplate;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import io.agentscope.harness.agent.sandbox.SandboxException;
import java.io.InterruptedIOException;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.concurrent.Semaphore;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 业务进程只传递固定渲染数据；所有浏览器代码在E2B私有模板运行。
 */
@Component
@RequiredArgsConstructor
public class E2bArtifactRenderer implements ArtifactRenderer {
  /**
   * 隔离沙箱内预置的图表渲染程序标识。
   */
  private static final String PROGRAM_ID = "diagram-render";

  /**
   * 沙箱镜像内固定渲染脚本路径。
   */
  private static final String RENDER_SCRIPT_PATH = "/opt/dontskb-render/render.cjs";

  /**
   * 沙箱内渲染输入 JSON 文件路径。
   */
  private static final String INPUT_FILE_PATH = "/tmp/dontskb-render-input.json";

  /**
   * 沙箱内渲染输出 JSON 文件路径。
   */
  private static final String OUTPUT_FILE_PATH = "/tmp/dontskb-render-result.json";

  /**
   * 固定离线渲染命令行模板。
   */
  private static final String RENDER_COMMAND =
      "umask 077; timeout --signal=KILL 30s node "
          + RENDER_SCRIPT_PATH
          + " < "
          + INPUT_FILE_PATH
          + " > "
          + OUTPUT_FILE_PATH;

  /**
   * 渲染输入 JSON 最大字符数（20MiB）。
   */
  private static final int MAX_INPUT_CHARS = 20 * 1024 * 1024;

  /**
   * 有界结果协议大小（30MiB）。
   */
  private static final int MAX_OUTPUT_CHARS = 30 * 1024 * 1024;

  /**
   * 全部页面 PNG 合计最大字节数（20MiB）。
   */
  private static final int MAX_TOTAL_PNG_BYTES = 20 * 1024 * 1024;

  /**
   * 单页名称最大长度。
   */
  private static final int MAX_PAGE_NAME_LENGTH = 500;

  /**
   * 允许从远端透传的最大行列位置上界。
   */
  private static final int MAX_LOCATION_VALUE = 50_000;

  /**
   * 远端诊断字段名：行号。
   */
  private static final String FIELD_LINE = "line";

  /**
   * 远端诊断字段名：列号。
   */
  private static final String FIELD_COLUMN = "column";

  /**
   * 远端诊断字段名：执行阶段。
   */
  private static final String FIELD_STAGE = "stage";

  /**
   * 远端诊断字段名：失败原因。
   */
  private static final String FIELD_REASON = "reason";

  /**
   * 允许透传给调用方的受控远端错误编码集合，其余统一折叠为内容失败。
   */
  private static final Set<ArtifactIssueCode> REMOTE_REPORTABLE_CODES =
      EnumSet.of(
          ArtifactIssueCode.MERMAID_PARSE_FAILED,
          ArtifactIssueCode.RENDER_CONTENT_FAILED,
          ArtifactIssueCode.DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN,
          ArtifactIssueCode.RENDERER_UNAVAILABLE);

  /**
   * 图表仅为服务端预置程序；运行层不识别其内容类型。
   */
  private static final SandboxExecutionTemplate PROGRAM =
      SandboxExecutionTemplate.builder()
          .id(PROGRAM_ID)
          .command(RENDER_COMMAND)
          .inputFile(INPUT_FILE_PATH)
          .outputFile(OUTPUT_FILE_PATH)
          .maximumBytes(MAX_OUTPUT_CHARS)
          .commandTimeoutSeconds(35)
          .build();

  /**
   * 受控远端实例工厂。
   */
  private final E2bRuntime runtime;

  /**
   * 本实例最多两份远端渲染，避免无界计费与输出内存。
   */
  private final Semaphore active = new Semaphore(2, true);

  private static RenderOutcome decodeOutcome(String output, int expected) {
    try {
      if (output == null || output.length() > MAX_OUTPUT_CHARS) {
        throw new IllegalArgumentException();
      }
      RenderResult result = JsonUtils.fromJson(output, RenderResult.class);
      if (result == null) {
        throw new IllegalArgumentException();
      }
      if (result.error() != null) {
        throw remoteError(result.error(), result);
      }
      List<RenderPagePayload> pages = result.pages();
      if (pages == null || pages.size() != expected) {
        throw new IllegalArgumentException();
      }
      List<RenderedPage> verified = new ArrayList<>();
      long total = 0;
      for (RenderPagePayload page : pages) {
        if (page == null || page.png() == null) {
          throw new IllegalArgumentException();
        }
        byte[] bytes = Base64.getDecoder().decode(page.png());
        RenderedPage checked = RenderLimits.check(bytes);
        total += bytes.length;
        String name = page.name();
        if (total > MAX_TOTAL_PNG_BYTES || name == null || name.length() > MAX_PAGE_NAME_LENGTH) {
          throw new IllegalArgumentException();
        }
        verified.add(new RenderedPage(name, bytes, checked.width(), checked.height()));
      }
      return new RenderOutcome(
          List.copyOf(verified),
          Boolean.TRUE.equals(result.externalBlocked()),
          formatDiagnosticErrors(result.errors()));
    } catch (ArtifactSourceException invalid) {
      throw invalid;
    } catch (RuntimeException invalid) {
      throw RenderLimits.failure(ArtifactIssueCode.RENDER_CONTENT_FAILED, "无法核实完整远端渲染结果。");
    }
  }

  private static List<String> formatDiagnosticErrors(List<RenderDiagnosticError> errors) {
    if (errors == null || errors.isEmpty()) {
      return List.of();
    }
    List<String> formatted = new ArrayList<>(errors.size());
    for (RenderDiagnosticError item : errors) {
      if (item == null) {
        continue;
      }
      String msg = item.message() == null ? "" : item.message().strip();
      String src = item.source() == null ? "" : item.source().strip();
      if (msg.isEmpty() && src.isEmpty()) {
        continue;
      }
      formatted.add(src.isEmpty() ? msg : (msg.isEmpty() ? src : src + ": " + msg));
    }
    return List.copyOf(formatted);
  }

  private static ArtifactSourceException remoteError(String remoteCode, RenderResult result) {
    ArtifactIssueCode issueCode =
        ArtifactIssueCode.findByCode(remoteCode)
            .filter(REMOTE_REPORTABLE_CODES::contains)
            .orElse(ArtifactIssueCode.RENDER_CONTENT_FAILED);
    Map<String, Object> location = new HashMap<>();
    putBoundedCoordinate(location, FIELD_LINE, result.line());
    putBoundedCoordinate(location, FIELD_COLUMN, result.column());
    RenderStage.findByCode(result.stage())
        .ifPresent(stage -> location.put(FIELD_STAGE, stage.getCode()));
    RenderFailureReason.findByCode(result.reason())
        .ifPresent(reason -> location.put(FIELD_REASON, reason.getCode()));
    String message =
        issueCode == ArtifactIssueCode.RENDERER_UNAVAILABLE
            ? "远端渲染环境未就绪；保留原源码，核实原作品状态后再试。"
            : "固定渲染器拒绝此源码，请核对语法和图形类型。";
    DraftIssue issue =
        new DraftIssue(
            issueCode.getCode(), RenderLimits.SOURCE_POINTER, message, location, Map.of());
    return new ArtifactSourceException(issue);
  }

  private static void putBoundedCoordinate(
      Map<String, Object> location, String field, Number value) {
    if (value != null && value.longValue() >= 0 && value.longValue() <= MAX_LOCATION_VALUE) {
      location.put(field, value.intValue());
    }
  }

  @Override
  public boolean supportsHtmlRender(RunLease lease) {
    try {
      String version = runtime.credentialVersion(lease.ownerId(), lease.taskId());
      return version != null && !version.isBlank();
    } catch (RuntimeException unavailable) {
      return false;
    }
  }

  @Override
  public List<RenderedPage> render(RunLease lease, ArtifactKind kind, ValidatedSource source) {
    return renderOutcome(lease, kind, source, null).pages();
  }

  /**
   * 复用活跃 E2B 沙箱会话（若健康）执行离线渲染；不可用时自动回落到一次性临时渲染实例。
   *
   * @param lease 当前运行租约
   * @param kind 作品类型
   * @param source 已校验源码
   * @param activeSession 可选的活跃任务沙箱会话
   * @return 完整渲染结果（含页面列表、外链拦截标记与受控错误列表）
   */
  public RenderOutcome render(
      RunLease lease, ArtifactKind kind, ValidatedSource source, E2bRunSession activeSession) {
    return renderOutcome(lease, kind, source, activeSession);
  }

  @Override
  public RenderOutcome renderOutcome(
      RunLease lease,
      ArtifactKind kind,
      ValidatedSource source,
      ActiveRenderSession activeSession) {
    if (kind == ArtifactKind.IMAGE) {
      throw RenderLimits.failure(ArtifactIssueCode.RENDER_CONTENT_FAILED, "位图作品无需远端渲染。");
    }
    byte[] inputBytes = encodeInput(kind, source);
    int expectedPages = kind == ArtifactKind.DRAWIO ? source.pages().size() : 1;
    if (!active.tryAcquire()) {
      throw RenderLimits.failure(ArtifactIssueCode.TEMPORARY_BUSY, "远端渲染繁忙，请稍后核实原作品。");
    }
    if (activeSession instanceof E2bRunSession warmSession && warmSession.isHealthy()) {
      return renderOnActiveSession(warmSession, inputBytes, expectedPages);
    }
    return renderOnEphemeralSession(lease, inputBytes, expectedPages);
  }

  private byte[] encodeInput(ArtifactKind kind, ValidatedSource source) {
    RenderInput request =
        new RenderInput(
            kind.getCode(),
            source.source(),
            kind == ArtifactKind.DRAWIO ? source.pages() : List.of(),
            kind == ArtifactKind.HTML ? "HTML" : null);
    String input = JsonUtils.toJson(request);
    if (input.length() > MAX_INPUT_CHARS) {
      throw RenderLimits.failure(ArtifactIssueCode.RENDER_CONTENT_FAILED, "渲染输入超过预算。");
    }
    return input.getBytes(StandardCharsets.UTF_8);
  }

  private RenderOutcome renderOnActiveSession(
      E2bRunSession warmSession, byte[] inputBytes, int expectedPages) {
    try {
      byte[] output = warmSession.runProgram(PROGRAM, inputBytes);
      return decodeOutcome(new String(output, StandardCharsets.UTF_8), expectedPages);
    } catch (InterruptedException stopped) {
      Thread.currentThread().interrupt();
      throw new CancellationException("remote render cancelled");
    } catch (Exception failure) {
      throw mapRemoteFailure(failure);
    } finally {
      active.release();
    }
  }

  private RenderOutcome renderOnEphemeralSession(
      RunLease lease, byte[] inputBytes, int expectedPages) {
    E2bExecutionSession sandbox = null;
    RuntimeException primary = null;
    try {
      SandboxSessionSpec session =
          SandboxSessionSpec.builder()
              .ownerId(lease.ownerId())
              .credentialVersion(runtime.credentialVersion(lease.ownerId(), lease.taskId()))
              .operationId(UUID.randomUUID().toString())
              .deadline(Instant.now().plusSeconds(90))
              .mayCreate(true)
              .allowInternet(false)
              .readTimeout(Duration.ofSeconds(40))
              .callTimeout(Duration.ofSeconds(45))
              .build();
      sandbox = runtime.prepare(session);
      sandbox.start();
      byte[] output = sandbox.execute(PROGRAM, inputBytes);
      return decodeOutcome(new String(output, StandardCharsets.UTF_8), expectedPages);
    } catch (InterruptedException stopped) {
      Thread.currentThread().interrupt();
      primary = new CancellationException("remote render cancelled");
      throw primary;
    } catch (Exception failure) {
      primary = mapRemoteFailure(failure);
      throw primary;
    } finally {
      try {
        if (sandbox != null) {
          sandbox.close();
        }
      } catch (RuntimeException cleanup) {
        ArtifactSourceException pending =
            RenderLimits.failure(ArtifactIssueCode.RENDER_CLEANUP_PENDING, "远端释放尚未确认，硬超时将回收实例。");
        if (primary == null) {
          throw pending;
        }
        primary.addSuppressed(pending);
      } finally {
        active.release();
      }
    }
  }

  private static RuntimeException mapRemoteFailure(Exception failure) {
    if (failure instanceof CancellationException cancelled) {
      return cancelled;
    }
    if (failure instanceof ArtifactSourceException content) {
      return content;
    }
    if (Thread.currentThread().isInterrupted()) {
      return new CancellationException("remote program cancelled");
    }
    ArtifactIssueCode code =
        failure instanceof SandboxException.ExecTimeoutException
                || failure instanceof InterruptedIOException
            ? ArtifactIssueCode.RENDER_TIMEOUT
            : ArtifactIssueCode.RENDERER_UNAVAILABLE;
    return RenderLimits.failure(code, "远端程序执行结果未确认；保留原源码，核实后再试。");
  }

  /**
   * 传给预置渲染脚本的结构化请求载体。
   *
   * @param kind   作品类型稳定编码
   * @param source 已校验的源码全文
   * @param pages  展开后的多页图源列表
   * @param name   可选页名（HTML 渲染使用）
   */
  @com.fasterxml.jackson.annotation.JsonInclude(
      com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
  private record RenderInput(String kind, String source, List<SourcePage> pages, String name) {}

  /**
   * 远端渲染器返回的单页图像条目；忽略未知扩展字段以免透传内部细节。
   *
   * @param name 页面名称
   * @param png  Base64 编码的 PNG 图像字节
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record RenderPagePayload(String name, String png) {}

  /**
   * HTML 离线渲染期间捕获的受控前端诊断项。
   *
   * @param source 错误来源（pageerror 或 console.error）
   * @param message 单行脱敏说明
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record RenderDiagnosticError(String source, String message) {}

  /**
   * 远端渲染脚本的结构化输出结果；忽略未声明的调试细节字段以防泄露上下文。
   *
   * @param error  远端错误编码，成功时为空
   * @param pages  渲染产出的单页或多页图像列表
   * @param line   语法诊断行号（如有）
   * @param column 语法诊断列号（如有）
   * @param stage  远端执行阶段编码（如有）
   * @param reason 远端失败原因编码（如有）
   * @param externalBlocked HTML 离线渲染期间是否拦截了外链请求
   * @param errors HTML 离线渲染期间捕获的有界页面/控制台错误
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record RenderResult(
      String error,
      List<RenderPagePayload> pages,
      Number line,
      Number column,
      String stage,
      String reason,
      Boolean externalBlocked,
      List<RenderDiagnosticError> errors) {}
}
