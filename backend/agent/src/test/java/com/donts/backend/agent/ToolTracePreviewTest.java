package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.infrastructure.engine.trace.ToolTracePreview;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ToolTracePreviewTest {
  @Test
  void extractsWorkspaceRelativePathForFileToolsWithoutLeakingContent() {
    String largeCode = "# -*- coding: utf-8 -*-\n" + "print('hello')\n".repeat(400);

    assertThat(
            ToolTracePreview.inputPreview(
                "write_file",
                Map.of("path", "/home/user/workspace/draw_arch.py", "content", largeCode)))
        .isEqualTo("draw_arch.py");
    assertThat(
            ToolTracePreview.inputPreview(
                "edit_file",
                Map.of(
                    "path", "/home/user/workspace/outputs/chart.py",
                    "old_text", "a",
                    "new_text", "b")))
        .isEqualTo("outputs/chart.py");
    assertThat(ToolTracePreview.inputPreview("read_file", Map.of("path", "./outputs/report.md")))
        .isEqualTo("outputs/report.md");
    assertThat(
            ToolTracePreview.inputPreview(
                "load_skill_through_path",
                Map.of(
                    "skillId", "data-analysis-chart_dontskb-agent-skills-v1",
                    "path", "references/chart-style.md")))
        .isEqualTo("references/chart-style.md");
    assertThat(ToolTracePreview.inputPreview("write_file", Map.of("content", largeCode))).isEmpty();
  }

  @Test
  void compressesAndBoundsExecuteCommandAndScrubsSecrets() {
    String multilineCommand =
        "python3   /home/user/workspace/draw_arch.py\n"
            + "  --header \"Authorization: Bearer synthetic-token-123\"\n"
            + "  --url https://alice:hunter2@example.test/api?api_key=synthetic-key";
    String preview = ToolTracePreview.inputPreview("execute", Map.of("command", multilineCommand));

    assertThat(preview)
        .doesNotContain("\n", "\r", "synthetic-token-123", "hunter2", "synthetic-key")
        .contains("python3 /home/user/workspace/draw_arch.py", "[redacted]");

    String longCommand = "python3 -c \"" + "a".repeat(300) + "\"";
    assertThat(ToolTracePreview.inputPreview("execute", Map.of("command", longCommand)))
        .hasSize(180);
  }

  @Test
  void extractsPatternAndPathForWorkspaceDiscoveryTools() {
    assertThat(
            ToolTracePreview.inputPreview(
                "list_files", Map.of("path", "/home/user/workspace/outputs")))
        .isEqualTo("outputs");
    assertThat(ToolTracePreview.inputPreview("list_files", Map.of("path", "/home/user/workspace")))
        .isEqualTo(".");
    assertThat(
            ToolTracePreview.inputPreview(
                "glob_files",
                Map.of("pattern", "**/*.png", "path", "/home/user/workspace/outputs")))
        .isEqualTo("**/*.png · outputs");
    assertThat(
            ToolTracePreview.inputPreview(
                "grep_files", Map.of("pattern", "def draw", "path", "/home/user/workspace")))
        .isEqualTo("def draw");
  }

  @Test
  void extractsWorkspaceOutputAndImageInspectionPreviews() {
    assertThat(
            ToolTracePreview.inputPreview(
                "publish_workspace_output",
                Map.of("sandboxPath", "/home/user/workspace/outputs/chart.png")))
        .isEqualTo("outputs/chart.png");
    assertThat(
            ToolTracePreview.inputPreview(
                "publish_workspace_output",
                Map.of("sandboxPath", "outputs/chart.png", "title", "系统架构图")))
        .isEqualTo("系统架构图 · outputs/chart.png");
    assertThat(
            ToolTracePreview.inputPreview(
                "inspect_sandbox_image",
                Map.of("sandboxPath", "/home/user/workspace/outputs/arch.png")))
        .isEqualTo("outputs/arch.png");
  }

  @Test
  void extractsSearchAndTavilyPreviewsWithUrlScrubbing() {
    assertThat(ToolTracePreview.inputPreview("tavily_search", Map.of("query", "Java 25 虚拟线程")))
        .isEqualTo("Java 25 虚拟线程");
    assertThat(ToolTracePreview.inputPreview("search_knowledge", Map.of("q", "分布式事务")))
        .isEqualTo("分布式事务");
    assertThat(ToolTracePreview.inputPreview("search_knowledge", Map.of("query", "MySQL")))
        .isEqualTo("MySQL");
    assertThat(
            ToolTracePreview.inputPreview(
                "tavily_extract",
                Map.of(
                    "urls",
                    List.of(
                        "https://example.test/post?token=secret-value",
                        "https://example.test/second"))))
        .isEqualTo("https://example.test/post?token=[redacted]");
    assertThat(
            ToolTracePreview.inputPreview(
                "tavily_crawl", Map.of("url", "https://docs.example.test/guide", "limit", 5)))
        .isEqualTo("https://docs.example.test/guide");
    assertThat(
            ToolTracePreview.inputPreview(
                "tavily_research", Map.of("input", "Compare PostgreSQL\n  and MySQL indexing")))
        .isEqualTo("Compare PostgreSQL and MySQL indexing");
  }

  @Test
  void extractsDocumentAndConnectionToolPreviews() {
    assertThat(
            ToolTracePreview.inputPreview(
                "prepare_document_create",
                Map.of("title", "架构设计", "format", "markdown", "body", "# 正文\n" + "x".repeat(500))))
        .isEqualTo("架构设计");
    assertThat(
            ToolTracePreview.inputPreview(
                "prepare_document_create",
                Map.of(
                    "title", "架构设计",
                    "format", "markdown",
                    "markdownSandboxPath", "/home/user/workspace/outputs/arch.md")))
        .isEqualTo("架构设计 · outputs/arch.md");
    assertThat(
            ToolTracePreview.inputPreview(
                "prepare_document_artifact",
                Map.of("kind", "image", "sandboxPath", "/home/user/workspace/outputs/arch.png")))
        .isEqualTo("outputs/arch.png");
    assertThat(
            ToolTracePreview.inputPreview(
                "prepare_document_artifact",
                Map.of("kind", "mermaid", "source", "flowchart TD\nA-->B")))
        .isEqualTo("mermaid");
    assertThat(
            ToolTracePreview.inputPreview(
                "revise_document_candidate",
                Map.of("candidateRef", "cand-1", "markdownSandboxPath", "outputs/v2.md")))
        .isEqualTo("outputs/v2.md");
    assertThat(
            ToolTracePreview.inputPreview(
                "apply_document_candidate", Map.of("candidateRef", "cand-9")))
        .isEqualTo("cand-9");
    assertThat(ToolTracePreview.inputPreview("read_document", Map.of("documentId", "doc-123")))
        .isEqualTo("doc-123");
    assertThat(
            ToolTracePreview.inputPreview(
                "read_document_blocks", Map.of("documentId", "doc-456", "view", "outline")))
        .isEqualTo("doc-456");

    assertThat(
            ToolTracePreview.inputPreview(
                "query_connection",
                Map.of(
                    "connectionId", "conn-1", "tool", "list_issues", "args", Map.of("q", "bug"))))
        .isEqualTo("list_issues");
    assertThat(
            ToolTracePreview.inputPreview(
                "query_connection", Map.of("connectionId", "conn-1", "toolName", "search_docs")))
        .isEqualTo("search_docs");
    assertThat(
            ToolTracePreview.inputPreview(
                "prepare_connection_action",
                Map.of("connectionId", "conn-2", "action", "create_issue")))
        .isEqualTo("create_issue");
    assertThat(
            ToolTracePreview.inputPreview(
                "prepare_connection_action", Map.of("connectionId", "conn-2")))
        .isEqualTo("conn-2");
  }

  @Test
  void genericFallbackPicksSafeScalarAndNeverDumpsRawJsonOrContent() {
    Map<String, Object> withTitle = new LinkedHashMap<>();
    withTitle.put("content", "very long content ".repeat(100));
    withTitle.put("title", "季度汇总");
    assertThat(ToolTracePreview.inputPreview("custom_tool", withTitle)).isEqualTo("季度汇总");

    Map<String, Object> onlyContent = new LinkedHashMap<>();
    onlyContent.put("content", "very long content ".repeat(100));
    onlyContent.put("body", "more body");
    assertThat(ToolTracePreview.inputPreview("custom_tool", onlyContent)).isEmpty();
    assertThat(ToolTracePreview.inputPreview("list_connection_tools", Map.of())).isEmpty();
    assertThat(ToolTracePreview.inputPreview("custom_tool", null)).isEmpty();
  }

  @Test
  void extractsStructuredErrorAndDiagnosticOutputPreviewsWithoutHalfJson() {
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"status\":\"needs_correction\",\"diagnostics\":[{\"path\":\"query\",\"message\":\"更换关键词\"}]}"))
        .isEqualTo("更换关键词");
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"status\":\"invalid\",\"issues\":[{\"code\":\"invalid_argument\",\"path\":\"/title\",\"message\":\"标题不能为空\"}]}"))
        .isEqualTo("标题不能为空");
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"status\":\"needs_correction\",\"code\":\"image_empty\",\"message\":\"指定的沙箱图片为空或不存在。\"}"))
        .isEqualTo("指定的沙箱图片为空或不存在。");
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"error\":{\"code\":\"upstream\",\"message\":\"Authorization: Bearer secret-abc 失败\"}}"))
        .doesNotContain("secret-abc")
        .contains("[redacted]", "失败");
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"status\":\"needs_correction\",\"code\":\"invalid_input\",\"expected\":\"核对错误与冻结清单\"}"))
        .isEqualTo("核对错误与冻结清单");
    assertThat(ToolTracePreview.outputPreview("{\"status\":\"failed\",\"code\":\"timeout\"}"))
        .isEqualTo("timeout");
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"sandboxPath\":\"/home/user/workspace/outputs/arch.png\",\"width\":800}\n[非文本结果]\n已附沙箱图片"))
        .isEqualTo("outputs/arch.png");
    assertThat(
            ToolTracePreview.outputPreview(
                "{\"materialId\":\"m1\",\"content\":\"" + "x".repeat(500)))
        .isEmpty();
    assertThat(ToolTracePreview.outputPreview("[Errno 2] No such file or directory: 'missing.py'"))
        .isEqualTo("[Errno 2] No such file or directory: 'missing.py'");
  }
}
