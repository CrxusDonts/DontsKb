package com.donts.backend.agent.application.content.tool;

import static com.donts.backend.agent.application.content.tool.CandidateToolProtocol.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 在进入候选事务前解析沙箱 Markdown、作品占位符和文件插块操作。 */
@Component
@RequiredArgsConstructor
public class CandidateContentSources {
  /** 沙箱 Markdown 字节上限 512 KiB。 */
  private static final int MAX_SANDBOX_MARKDOWN_BYTES = 512 * 1024;

  /** Markdown 中嵌入已准备作品的固定语法：![alt](dontskb-artifact:<ref>)。 */
  private static final Pattern ARTIFACT_EMBED_PATTERN =
      Pattern.compile("!\\[([^\\]]*)\\]\\(dontskb-artifact:([^)\\s]+)\\)");

  /** 复用文档候选的 Markdown 解析入口。 */
  private final DocumentCandidates candidates;

  ResolvedBody resolveBody(SandboxFiles sandbox, String format, Map<String, Object> input) {
    String sandboxPath =
        input.get(FIELD_MARKDOWN_SANDBOX_PATH) instanceof String path ? path : null;
    if (sandboxPath != null) {
      String markdown = readSandboxMarkdown(sandbox, sandboxPath);
      return compileMarkdownBody(markdown);
    }
    Object rawBody = input.get(FIELD_BODY);
    if (FORMAT_MARKDOWN.equals(format) && rawBody instanceof String markdown) {
      return compileMarkdownBody(markdown);
    }
    return new ResolvedBody(format, rawBody);
  }

  private ResolvedBody compileMarkdownBody(String markdown) {
    if (!ARTIFACT_EMBED_PATTERN.matcher(markdown).find()) {
      return new ResolvedBody(FORMAT_MARKDOWN, markdown);
    }
    List<Map<String, Object>> nodes = compileMarkdownWithArtifacts(markdown);
    Map<String, Object> doc = Map.of(FIELD_TYPE, TYPE_DOC, FIELD_CONTENT, nodes);
    return new ResolvedBody(VIEW_NATIVE, doc);
  }

  private List<Map<String, Object>> compileMarkdownWithArtifacts(String markdown) {
    List<Map<String, Object>> nodes = new ArrayList<>();
    Matcher matcher = ARTIFACT_EMBED_PATTERN.matcher(markdown);
    int cursor = 0;
    while (matcher.find()) {
      String before = markdown.substring(cursor, matcher.start());
      if (!before.isBlank()) {
        nodes.addAll(candidates.parseMarkdownNodes(before));
      }
      String alt = matcher.group(1);
      String ref = matcher.group(2);
      Map<String, Object> placeholder = new LinkedHashMap<>();
      placeholder.put(FIELD_TYPE, "artifact");
      placeholder.put(FIELD_ARTIFACT_REF, ref);
      if (alt != null && !alt.isBlank()) {
        placeholder.put("attrs", Map.of("alt", alt));
      }
      nodes.add(placeholder);
      cursor = matcher.end();
    }
    String tail = markdown.substring(cursor);
    if (!tail.isBlank()) {
      nodes.addAll(candidates.parseMarkdownNodes(tail));
    }
    return List.copyOf(nodes);
  }

  Object expandOperations(SandboxFiles sandbox, Object rawOperations) {
    if (!(rawOperations instanceof List<?> list)) {
      return rawOperations;
    }
    List<Object> result = new ArrayList<>(list.size());
    for (Object item : list) {
      if (item instanceof Map<?, ?> map
          && OP_INSERT_MARKDOWN_FROM_SANDBOX.equals(map.get(FIELD_TYPE))) {
        Object pathObj = map.get(FIELD_MARKDOWN_SANDBOX_PATH);
        if (!(pathObj instanceof String path) || path.isBlank()) {
          throw new ArtifactSourceException(
              new DraftIssue(
                  INVALID_ARGUMENT,
                  "/operations",
                  "insert_markdown_from_sandbox 需要非空 markdownSandboxPath。",
                  null,
                  Map.of()));
        }
        String markdown = readSandboxMarkdown(sandbox, path);
        List<Map<String, Object>> nodes = compileMarkdownWithArtifacts(markdown);
        Map<String, Object> insert = new LinkedHashMap<>();
        insert.put(FIELD_TYPE, "insert_blocks");
        if (map.get(FIELD_PARENT_BLOCK_ID) != null) {
          insert.put(FIELD_PARENT_BLOCK_ID, map.get(FIELD_PARENT_BLOCK_ID));
        }
        if (map.get(FIELD_BEFORE_BLOCK_ID) != null) {
          insert.put(FIELD_BEFORE_BLOCK_ID, map.get(FIELD_BEFORE_BLOCK_ID));
        }
        insert.put("nodes", nodes);
        result.add(insert);
      } else {
        result.add(item);
      }
    }
    return List.copyOf(result);
  }

  private String readSandboxMarkdown(SandboxFiles sandbox, String sandboxPath) {
    if (sandbox == null) {
      throw new ArtifactSourceException(
          new DraftIssue(
              "dependency_unavailable",
              "/" + FIELD_MARKDOWN_SANDBOX_PATH,
              "当前任务未启用沙箱，无法读取 markdownSandboxPath。",
              null,
              Map.of()));
    }
    try {
      byte[] bytes = sandbox.downloadFile(sandboxPath);
      if (bytes == null || bytes.length == 0) {
        throw new ArtifactSourceException(
            new DraftIssue(
                INVALID_ARGUMENT,
                "/" + FIELD_MARKDOWN_SANDBOX_PATH,
                "指定的沙箱 Markdown 文件为空或不存在。",
                null,
                Map.of()));
      }
      if (bytes.length > MAX_SANDBOX_MARKDOWN_BYTES) {
        throw new ArtifactSourceException(
            new DraftIssue(
                "payload_too_large",
                "/" + FIELD_MARKDOWN_SANDBOX_PATH,
                "沙箱 Markdown 文件超过 512 KiB 上限。",
                null,
                Map.of()));
      }
      return new String(bytes, StandardCharsets.UTF_8);
    } catch (ArtifactSourceException invalid) {
      throw invalid;
    } catch (SandboxFailure failed) {
      if (SandboxFailureCode.findByCode(failed.getCode())
          .filter(SandboxFailureCode::isFatal)
          .isPresent()) {
        sandbox.recordFatal(failed);
        throw failed;
      }
      throw new ArtifactSourceException(
          new DraftIssue(
              INVALID_ARGUMENT,
              "/" + FIELD_MARKDOWN_SANDBOX_PATH,
              "无法读取指定的沙箱 Markdown 文件，请确认路径正确。",
              null,
              Map.of()));
    } catch (BusinessException business) {
      throw business;
    } catch (Exception failed) {
      throw new ArtifactSourceException(
          new DraftIssue(
              INVALID_ARGUMENT,
              "/" + FIELD_MARKDOWN_SANDBOX_PATH,
              "无法读取指定的沙箱 Markdown 文件。",
              null,
              Map.of()));
    }
  }

  /**
   * 解析沙箱或内联 Markdown 后的最终格式与正文载荷。
   *
   * @param format 最终候选格式（markdown 或 native）
   * @param body 最终正文对象或字符串
   */
  record ResolvedBody(String format, Object body) {}
}
