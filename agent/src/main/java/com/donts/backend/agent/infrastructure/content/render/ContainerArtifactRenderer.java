package com.donts.backend.agent.infrastructure.content.render;

import static com.donts.backend.agent.infrastructure.content.render.RenderLimits.failure;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.common.json.JsonUtils;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Java应用拥有的一次性离线渲染容器；无脚本/文件/网络工具接口。
 */
@Component
public class ContainerArtifactRenderer implements ArtifactRenderer {
  /**
   * 固定渲染协议字段。
   */
  private static final String SOURCE_LINE = "line";

  /**
   * 固定协议常量。
   */
  private static final String HOST_ENV = "DOCKER_HOST";

  /**
   * 固定协议常量。
   */
  private static final String UNAVAILABLE = "RENDERER_UNAVAILABLE";

  /**
   * 固定镜像内容身份，空值为明确不可用。
   */
  private final String image;

  /**
   * 实际渲染并发。
   */
  private final Semaphore active = new Semaphore(2, true);

  /**
   * 进行中加等待最多10个。
   */
  private final Semaphore capacity = new Semaphore(10, true);

  public ContainerArtifactRenderer(
      @Value("${backend.agent.artifacts.renderer-image:}") String image) {
    this.image = Objects.requireNonNull(image);
  }

  @Override
  public List<RenderedPage> render(ArtifactKind kind, ValidatedSource source) {
    if (kind == ArtifactKind.HTML) {
      throw failure("RENDER_CONTENT_FAILED", "HTML只能结构校验，不在服务端执行。");
    }
    if (!image.matches("sha256:[0-9a-f]{64}")) {
      throw failure(UNAVAILABLE, "未配置固定离线渲染镜像的sha256身份。");
    }
    if (!capacity.tryAcquire()) {
      throw failure("TEMPORARY_BUSY", "渲染队列已满，请稍后核实原作品。");
    }
    boolean acquired = false;
    try {
      acquired = active.tryAcquire(30, TimeUnit.SECONDS);
      if (!acquired) {
        throw failure("TEMPORARY_BUSY", "渲染等待超过期限。");
      }
      return invoke(kind, source);
    } catch (InterruptedException cancelled) {
      Thread.currentThread().interrupt();
      throw new CancellationException("render cancelled");
    } finally {
      if (acquired) {
        active.release();
      }
      capacity.release();
    }
  }

  private List<RenderedPage> invoke(ArtifactKind kind, ValidatedSource source)
      throws InterruptedException {
    String name = "dontskb-render-" + UUID.randomUUID();
    Path home = null;
    Process process = null;
    try (ExecutorService io = Executors.newVirtualThreadPerTaskExecutor()) {
      home = Files.createTempDirectory("dontskb-render-client-");
      Path seccomp = home.resolve("seccomp.json");
      try (InputStream resource =
          ContainerArtifactRenderer.class.getResourceAsStream("/agent-renderer/seccomp.json")) {
        if (resource == null) {
          throw new IOException();
        }
        Files.copy(resource, seccomp);
      }
      List<String> command =
          List.of(
              "docker",
              "run",
              "--rm",
              "--pull=never",
              "--init",
              "--name",
              name,
              "--network",
              "none",
              "--read-only",
              "--cap-drop",
              "ALL",
              "--cap-add",
              "SYS_CHROOT",
              "--security-opt",
              "no-new-privileges",
              "--security-opt",
              "seccomp=" + seccomp,
              "--user",
              "pwuser",
              "--memory",
              "768m",
              "--cpus",
              "2",
              "--pids-limit",
              "256",
              "--shm-size",
              "128m",
              "--tmpfs",
              "/tmp:rw,nosuid,nodev,size=192m,mode=1777",
              "-i",
              image);
      ProcessBuilder builder = client(command, home);
      process = builder.start();
      Process child = process;
      Future<byte[]> output = io.submit(() -> read(child.getInputStream(), 30 * 1024 * 1024));
      Future<?> drain =
          io.submit(
              () -> {
                try (InputStream error = child.getErrorStream()) {
                  error.transferTo(OutputStream.nullOutputStream());
                }
                return null;
              });
      byte[] request =
          JsonUtils.toJson(
                  Map.of(
                      "kind", kind.getCode(), "source", source.source(), "pages", source.pages()))
              .getBytes(java.nio.charset.StandardCharsets.UTF_8);
      Future<?> send =
          io.submit(
              () -> {
                try (OutputStream input = child.getOutputStream()) {
                  input.write(request);
                }
                return null;
              });
      boolean exited;
      try {
        exited = process.waitFor(30, TimeUnit.SECONDS);
      } catch (InterruptedException cancelled) {
        stop(name, home);
        process.destroyForcibly();
        throw cancelled;
      }
      if (!exited) {
        stop(name, home);
        process.destroyForcibly();
        throw failure("RENDER_TIMEOUT", "渲染超过30秒，已终止该作品运行。");
      }
      send.get(2, TimeUnit.SECONDS);
      drain.get(2, TimeUnit.SECONDS);
      if (process.exitValue() != 0) {
        throw failure(UNAVAILABLE, "固定渲染运行环境启动失败，请检查镜像与沙箱。");
      }
      Map<?, ?> result =
          JsonUtils.fromJson(
              new String(output.get(2, TimeUnit.SECONDS), java.nio.charset.StandardCharsets.UTF_8),
              Map.class);
      if (result.get("error") instanceof String code) {
        throw new ArtifactSourceException(
            new com.donts.backend.knowledge.api.draft.DraftIssue(
                code,
                "/source",
                "源码无法由固定离线渲染器完整导入或渲染，请检查语法、图形类型和布局。",
                result.containsKey(SOURCE_LINE)
                    ? Map.of(SOURCE_LINE, result.get(SOURCE_LINE), "column", result.get("column"))
                    : null,
                Map.of()));
      }
      if (!(result.get("pages") instanceof List<?> pages)
          || pages.size() != (kind == ArtifactKind.MERMAID ? 1 : source.pages().size())) {
        throw new IOException();
      }
      List<RenderedPage> verified = new ArrayList<>();
      long bytes = 0;
      for (Object item : pages) {
        Map<?, ?> page = (Map<?, ?>) item;
        byte[] png = Base64.getDecoder().decode((String) page.get("png"));
        RenderedPage checked = RenderLimits.check(png);
        bytes += png.length;
        if (bytes > 20 * 1024 * 1024) {
          throw new IOException();
        }
        verified.add(
            new RenderedPage((String) page.get("name"), png, checked.width(), checked.height()));
      }
      return List.copyOf(verified);
    } catch (IOException
        | ExecutionException
        | TimeoutException
        | IllegalArgumentException invalid) {
      throw failure(UNAVAILABLE, "无法核实受控渲染结果，未发布READY作品。");
    } finally {
      if (process != null && process.isAlive()) {
        stop(name, home);
        process.destroyForcibly();
      }
      if (home != null) {
        try (java.util.stream.Stream<Path> paths = Files.walk(home)) {
          for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
            Files.deleteIfExists(path);
          }
        } catch (IOException ignored) {
          /* 仅本次无凭据临时目录；由OS清理。 */
        }
      }
    }
  }

  private static byte[] read(InputStream input, int maximum) throws IOException {
    try (input) {
      byte[] bytes = input.readNBytes(maximum + 1);
      if (bytes.length > maximum) {
        throw new IOException();
      }
      return bytes;
    }
  }

  private static ProcessBuilder client(List<String> command, Path home) {
    ProcessBuilder builder = new ProcessBuilder(command);
    String path = System.getenv("PATH"), host = System.getenv(HOST_ENV);
    builder.environment().clear();
    builder.environment().put("PATH", path == null ? "/usr/bin:/bin:/usr/local/bin" : path);
    builder.environment().put("HOME", home.toString());
    if (host != null && (host.startsWith("unix://") || host.startsWith("npipe://"))) {
      builder.environment().put(HOST_ENV, host);
    } else if (Files.exists(Path.of(System.getProperty("user.home"), ".docker/run/docker.sock"))) {
      builder
          .environment()
          .put(
              HOST_ENV,
              "unix://" + Path.of(System.getProperty("user.home"), ".docker/run/docker.sock"));
    }
    return builder;
  }

  private static void stop(String name, Path home) {
    if (home == null) {
      return;
    }
    try {
      Process killer =
          client(List.of("docker", "rm", "-f", name), home)
              .redirectOutput(ProcessBuilder.Redirect.DISCARD)
              .redirectError(ProcessBuilder.Redirect.DISCARD)
              .start();
      if (!killer.waitFor(3, TimeUnit.SECONDS)) {
        killer.destroyForcibly();
      }
    } catch (IOException ignored) {
      /* 运行进程仍由finally终止；容器带--rm。 */
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
    }
  }
}
