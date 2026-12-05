package com.donts.backend.knowledge.application.contentdraft;

import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.validation.UuidValidator;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.api.draft.*;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditOperationType;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentdraft.DraftNodeParser.DraftProblem;
import com.donts.backend.knowledge.application.contentdraft.semantic.SemanticOperations;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.google.common.base.Utf8;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 检查模型草稿的协议错误，再校验节点和全文；不写入文章。
 */
@Component
@RequiredArgsConstructor
public class ContentDrafts implements KnowledgeDraftApi {
  /**
   * 正式Markdown转换，不复制交换规则。
   */
  private final MarkdownExchangeService markdown;

  /**
   * 准备草稿时也校验资源归属，防止通过原生输入绕过检查。
   */
  private final DocumentAssetValidator assets;

  /**
   * 正文准备校验的根定位路径。
   */
  private static final String BODY_PATH = "/body";

  @Override
  public DraftResult prepare(String owner, String operation, String format, Object body) {
    return prepareBounded(owner, operation, format, body, 65536);
  }

  @Override
  public DraftResult prepareExpanded(String owner, String operation, String format, Object body) {
    return prepareBounded(owner, operation, format, body, 8 * 1024 * 1024);
  }

  private DraftResult prepareBounded(
      String owner, String operation, String format, Object body, int maxBytes) {
    try {
      UuidValidator.requireCanonical(operation);
      String encoded = JsonUtils.toJson(body);
      if (Utf8.encodedLength(encoded) > maxBytes) {
        throw DraftNodeParser.problem(
            DraftIssueCode.PAYLOAD_TOO_LARGE,
            BODY_PATH,
            "草稿超过当前准备预算；请缩小候选。",
            null,
            Map.of("maxBytes", maxBytes));
      }
      List<MarkdownWarning> warnings = List.of();
      EditorNode editor;
      DraftFormat parsedFormat = DraftFormat.findByCode(format).orElse(null);
      if (parsedFormat == DraftFormat.MARKDOWN) {
        if (!(body instanceof String text) || text.isBlank()) {
          throw DraftNodeParser.problem(
              DraftIssueCode.INVALID_ARGUMENT,
              BODY_PATH,
              "Markdown必须是非空字符串。",
              null,
              Map.of(TiptapWireKeys.TYPE, "string"));
        }
        MarkdownImportResult imported = markdown.preview(owner, text);
        warnings = imported.warnings();
        editor = DraftNodeParser.assignBlockIds(imported.content().editor(), BODY_PATH, operation);
      } else if (parsedFormat == DraftFormat.NATIVE) {
        editor = DraftNodeParser.parseNode(body, BODY_PATH, operation, 0);
      } else {
        throw DraftNodeParser.problem(
            DraftIssueCode.UNSUPPORTED_FORMAT,
            "/format",
            "只支持markdown或native。",
            format,
            Map.of(
                DraftNodeParser.EXPECTED_ALLOWED_KEY,
                List.of(DraftFormat.MARKDOWN.getCode(), DraftFormat.NATIVE.getCode())));
      }
      DocumentContent content = new DocumentContent(4, editor);
      assets.validateOwned(owner, content);
      return new DraftResult(content, List.of(), warnings);
    } catch (DraftProblem failure) {
      return new DraftResult(null, List.of(failure.issue()), List.of());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.INVALID_INPUT
          && failure.getCode() != ErrorCode.PAYLOAD_TOO_LARGE) {
        throw failure;
      }
      DraftIssue issue =
          DraftIssue.of(
              DraftIssueCode.CONTENT_INVALID,
              BODY_PATH,
              "草稿不满足当前原生结构、属性、marks或全文预算；请按内容能力说明修正。",
              null,
              Map.of(TiptapWireKeys.SCHEMA_VERSION, 4));
      return new DraftResult(null, List.of(issue), List.of());
    }
  }

  private DraftOperations operationsBounded(String operation, Object input, int maxBytes) {
    try {
      if (!(input instanceof List<?> list)
          || list.size() > 100
          || Utf8.encodedLength(JsonUtils.toJson(input)) > maxBytes) {
        throw DraftNodeParser.problem(
            DraftIssueCode.INVALID_ARGUMENT,
            "/operations",
            "operations必须是最多100项且在当前准备字节预算内的数组。",
            null,
            Map.of("maxItems", 100));
      }
      List<ContentEditOperation> result = new ArrayList<>();
      for (int index = 0; index < list.size(); index++) {
        String path = "/operations/" + index;
        Map<String, Object> entry = DraftNodeParser.parseAttributes(list.get(index), path);
        for (String field : List.of("nodes", "node", TiptapWireKeys.CONTENT)) {
          if (!entry.containsKey(field) || entry.get(field) == null) {
            continue;
          }
          Object raw = entry.get(field);
          if (field.equals("node")) {
            entry.put(field, DraftNodeParser.parseNode(raw, path + "/" + field, operation, 0));
          } else {
            if (!(raw instanceof List<?> nodes)) {
              throw DraftNodeParser.problem(
                  DraftIssueCode.INVALID_ARGUMENT,
                  path + "/" + field,
                  "原生子内容必须为数组。",
                  null,
                  Map.of(TiptapWireKeys.TYPE, DraftNodeParser.EXPECTED_ARRAY_TYPE));
            }
            List<EditorNode> typed = new ArrayList<>();
            for (int i = 0; i < nodes.size(); i++) {
              typed.add(
                  DraftNodeParser.parseNode(
                      nodes.get(i), path + "/" + field + "/" + i, operation, 0));
            }
            entry.put(field, typed);
          }
        }
        try {
          result.add(JsonUtils.fromJson(JsonUtils.toJson(entry), ContentEditOperation.class));
        } catch (RuntimeException failure) {
          throw DraftNodeParser.problem(
              DraftIssueCode.CONTENT_INVALID,
              path,
              "操作类型、字段或标量不符合内容计划协议。",
              null,
              Map.of(DraftNodeParser.EXPECTED_ALLOWED_KEY, ContentEditOperationType.codes()));
        }
      }
      return new DraftOperations(result, List.of());
    } catch (DraftProblem failure) {
      return new DraftOperations(List.of(), List.of(failure.issue()));
    }
  }

  @Override
  public DraftOperations operations(
      String owner, String operation, Object input, DocumentContent base) {
    return operationsBounded(owner, operation, input, base, 65536);
  }

  @Override
  public DraftOperations operationsExpanded(
      String owner, String operation, Object input, DocumentContent base) {
    return operationsBounded(owner, operation, input, base, 8 * 1024 * 1024);
  }

  private DraftOperations operationsBounded(
      String owner, String operation, Object input, DocumentContent base, int maxBytes) {
    if (!SemanticOperations.containsSemantic(input)) {
      return operationsBounded(operation, input, maxBytes);
    }
    if (base == null) {
      DraftIssue issue =
          DraftIssue.of(DraftIssueCode.READ_REQUIRED, "/operations", "语义修改需要已读的当前原生正文。");
      return new DraftOperations(List.of(), List.of(issue));
    }
    return new SemanticOperations(
            operation,
            base,
            (index, raw) -> nativeForSemantics(owner, operation, index, raw, maxBytes))
        .compile(input, maxBytes);
  }

  private DraftOperations nativeForSemantics(
      String owner, String operation, int index, Map<String, Object> raw, int maxBytes) {
    String step =
        UUID.nameUUIDFromBytes((operation + ":step:" + index).getBytes(StandardCharsets.UTF_8))
            .toString();
    DraftOperations adapted = operationsBounded(step, List.of(raw), maxBytes);
    if (!adapted.issues().isEmpty()) {
      return adapted;
    }
    ContentEditOperation value = adapted.operations().getFirst();
    if (value instanceof ContentEditOperation.Insert insert && insert.markdown() != null) {
      DraftResult parsed = prepare(owner, step, DraftFormat.MARKDOWN.getCode(), insert.markdown());
      if (!parsed.issues().isEmpty()) {
        return new DraftOperations(List.of(), parsed.issues());
      }
      return new DraftOperations(
          List.of(
              new ContentEditOperation.Insert(
                  insert.parentBlockId(),
                  insert.beforeBlockId(),
                  parsed.content().editor().children(),
                  null)),
          List.of(),
          parsed.warnings());
    }
    return adapted;
  }

  @Override
  public Map<String, Object> capabilities(String family) {
    Map<String, Object> result = new LinkedHashMap<>(ContentCapabilities.summary());
    if (family != null && !CapabilityFamily.SUMMARY.getCode().equals(family)) {
      result.put("details", ContentCapabilities.details(family));
    }
    CapabilityFamily effective =
        CapabilityFamily.findByCode(
                Objects.requireNonNullElse(family, CapabilityFamily.SUMMARY.getCode()))
            .orElse(null);
    if (effective == CapabilityFamily.ALL || effective == CapabilityFamily.TEXT) {
      result.put("markDetails", ContentCapabilities.markDetails());
    }
    if (effective == CapabilityFamily.SUMMARY
        || effective == CapabilityFamily.ALL
        || effective == CapabilityFamily.TEXT
        || effective == CapabilityFamily.LIST
        || effective == CapabilityFamily.TABLE
        || effective == CapabilityFamily.LAYOUT) {
      result.put("semanticOperations", ContentCapabilities.operations());
    }
    return Collections.unmodifiableMap(result);
  }
}
