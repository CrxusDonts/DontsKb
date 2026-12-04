package com.donts.backend.agent.application.content.tool;

import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.common.error.BusinessException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 文档候选工具对模型公开的参数定义、输入校验和结构化诊断。 */
final class CandidateToolProtocol {
  /** 编辑分段参数。 */
  private static final String FIELD_SEGMENT = "segment";

  /** 文档内连续段号。 */
  private static final String FIELD_ORDINAL = "ordinal";

  /** 本段改动说明。 */
  private static final String FIELD_LABEL = "label";

  /** 后续尚待处理的内容。 */
  private static final String FIELD_NEXT = "next";

  /** 诊断根路径指针。 */
  static final String POINTER_ROOT = "/";

  /** 协议字段 candidateRef。 */
  static final String FIELD_CANDIDATE_REF = "candidateRef";

  /** 协议字段 title。 */
  static final String FIELD_TITLE = "title";

  /** 协议字段 format。 */
  static final String FIELD_FORMAT = "format";

  /** 正文格式 markdown。 */
  static final String FORMAT_MARKDOWN = "markdown";

  /** 视图或格式 native。 */
  static final String VIEW_NATIVE = "native";

  /** 视图 summary。 */
  private static final String VIEW_SUMMARY = "summary";

  /** 协议字段 body。 */
  static final String FIELD_BODY = "body";

  /** 协议字段 markdownSandboxPath（从沙箱工作区直接读取 Markdown 文件）。 */
  static final String FIELD_MARKDOWN_SANDBOX_PATH = "markdownSandboxPath";

  /** 协议字段 parentBlockId。 */
  static final String FIELD_PARENT_BLOCK_ID = "parentBlockId";

  /** 协议字段 beforeBlockId。 */
  static final String FIELD_BEFORE_BLOCK_ID = "beforeBlockId";

  /** 沙箱 Markdown 块插入编辑操作类型。 */
  static final String OP_INSERT_MARKDOWN_FROM_SANDBOX = "insert_markdown_from_sandbox";

  /** 原生根节点 doc。 */
  static final String TYPE_DOC = "doc";

  /** 协议字段 artifactRef。 */
  static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** JSON Schema 类型 string。 */
  private static final String TYPE_STRING = "string";

  /** 协议字段 content。 */
  static final String FIELD_CONTENT = "content";

  /** 协议字段 text。 */
  private static final String FIELD_TEXT = "text";

  /** 协议字段 code。 */
  static final String FIELD_CODE = "code";

  /** 协议字段 path。 */
  private static final String FIELD_PATH = "path";

  /** 协议字段 message。 */
  private static final String FIELD_MESSAGE = "message";

  /** 协议字段 status。 */
  static final String FIELD_STATUS = "status";

  /** 协议字段 issues。 */
  static final String FIELD_ISSUES = "issues";

  /** 需要模型自纠的响应状态。 */
  static final String NEEDS_CORRECTION = "needs_correction";

  /** 协议字段 type。 */
  static final String FIELD_TYPE = "type";

  /** JSON Schema 类型 object。 */
  private static final String TYPE_OBJECT = "object";

  /** 协议字段 operations。 */
  static final String FIELD_OPERATIONS = "operations";

  /** 协议字段 view。 */
  static final String FIELD_VIEW = "view";

  /** 协议字段 documentId。 */
  static final String FIELD_DOCUMENT_ID = "documentId";

  /** 协议字段 baseRevision。 */
  static final String FIELD_BASE_REVISION = "baseRevision";

  /** 放弃原因字段。 */
  static final String FIELD_REASON = "reason";

  /** 剩余自动修复次数。 */
  static final String FIELD_REPAIR_ATTEMPTS = "repairAttemptsRemaining";

  /** 诊断码：包含未定义字段。 */
  private static final String UNEXPECTED_FIELD = "unexpected_field";

  /** 诊断码：参数不合法。 */
  static final String INVALID_ARGUMENT = "invalid_argument";

  /** 诊断码：引用已过期。 */
  static final String STALE_REFERENCE = "stale_reference";

  /** 诊断码：引用无效。 */
  static final String INVALID_REFERENCE = "invalid_reference";

  /** candidateRef 诊断指针。 */
  static final String CANDIDATE_REF_PATH = "/candidateRef";

  /** 文章格式可选枚举。 */
  private static final List<String> FORMAT_ENUM = List.of(FORMAT_MARKDOWN, VIEW_NATIVE);

  /** 允许的候选新建字段集合（不含沙箱）。 */
  private static final Set<String> CREATE_FIELDS = Set.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY);

  /** 允许的候选新建字段集合（含沙箱）。 */
  private static final Set<String> CREATE_SANDBOX_FIELDS =
      Set.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY, FIELD_MARKDOWN_SANDBOX_PATH);

  /** 允许的候选检查字段集合。 */
  private static final Set<String> INSPECT_FIELDS = Set.of(FIELD_CANDIDATE_REF, FIELD_VIEW);

  /** 允许的候选放弃字段集合。 */
  private static final Set<String> DISCARD_FIELDS = Set.of(FIELD_CANDIDATE_REF, FIELD_REASON);

  /** 新建候选编辑计划允许的字段。 */
  private static final Set<String> EDIT_FIELDS =
      Set.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_TITLE, FIELD_OPERATIONS, FIELD_SEGMENT);

  /** 修订候选允许的字段。 */
  private static final Set<String> REVISE_FIELDS =
      Set.of(FIELD_CANDIDATE_REF, FIELD_TITLE, FIELD_FORMAT, FIELD_BODY, FIELD_OPERATIONS);

  /** 修订候选允许的字段，含沙箱路径。 */
  private static final Set<String> REVISE_SANDBOX_FIELDS =
      Set.of(
          FIELD_CANDIDATE_REF,
          FIELD_TITLE,
          FIELD_FORMAT,
          FIELD_BODY,
          FIELD_OPERATIONS,
          FIELD_MARKDOWN_SANDBOX_PATH);

  private CandidateToolProtocol() {}

  static Map<String, Object> approvalSchema() {
    return ToolSchemas.object(
        Map.of(FIELD_CANDIDATE_REF, ToolSchemas.string()), List.of(FIELD_CANDIDATE_REF));
  }

  static Map<String, Object> createSchema(boolean hasSandbox) {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(FIELD_TITLE, ToolSchemas.string());
    fields.put(FIELD_FORMAT, ToolSchemas.stringEnum(FORMAT_ENUM));
    fields.put(FIELD_BODY, Map.of(FIELD_TYPE, List.of(TYPE_STRING, TYPE_OBJECT)));
    if (hasSandbox) {
      fields.put(
          FIELD_MARKDOWN_SANDBOX_PATH,
          ToolSchemas.described(
              ToolSchemas.string(), "读取沙箱中的 Markdown 正文，仅用于 format=markdown，与 body 二选一。"));
    }
    List<String> required =
        hasSandbox
            ? List.of(FIELD_TITLE, FIELD_FORMAT)
            : List.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY);
    return ToolSchemas.object(fields, required);
  }

  static Map<String, Object> editSchema(boolean hasSandbox) {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(FIELD_DOCUMENT_ID, ToolSchemas.string());
    fields.put(
        FIELD_SEGMENT,
        ToolSchemas.described(
            ToolSchemas.object(
                Map.of(
                    FIELD_ORDINAL,
                    ToolSchemas.integerMin(1),
                    FIELD_LABEL,
                    ToolSchemas.string(),
                    FIELD_NEXT,
                    ToolSchemas.string()),
                List.of(FIELD_ORDINAL, FIELD_LABEL)),
            "多段编辑每次提交一段。ordinal 从 1 连续递增，label 写本段位置和改动，next 写剩余工作，最后一段省略 next。"));
    fields.put(FIELD_BASE_REVISION, ToolSchemas.integerMin(1));
    fields.put(FIELD_TITLE, ToolSchemas.string());
    fields.put(FIELD_OPERATIONS, ToolSchemas.array(operationSchema(hasSandbox), 100));
    return ToolSchemas.object(
        fields, List.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_OPERATIONS));
  }

  static Map<String, Object> reviseSchema(boolean hasSandbox) {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(FIELD_CANDIDATE_REF, ToolSchemas.string());
    fields.put(FIELD_TITLE, ToolSchemas.string());
    fields.put(FIELD_FORMAT, ToolSchemas.stringEnum(FORMAT_ENUM));
    fields.put(FIELD_BODY, Map.of(FIELD_TYPE, List.of(TYPE_STRING, TYPE_OBJECT)));
    if (hasSandbox) {
      fields.put(
          FIELD_MARKDOWN_SANDBOX_PATH,
          ToolSchemas.described(
              ToolSchemas.string(), "读取沙箱中的 Markdown 正文，仅用于 format=markdown，与 body 二选一。"));
    }
    fields.put(FIELD_OPERATIONS, ToolSchemas.array(operationSchema(hasSandbox), 100));
    return ToolSchemas.object(fields, List.of(FIELD_CANDIDATE_REF));
  }

  static Map<String, Object> inspectSchema() {
    return ToolSchemas.object(
        Map.of(
            FIELD_CANDIDATE_REF, ToolSchemas.string(),
            FIELD_VIEW, ToolSchemas.stringEnum(List.of(VIEW_SUMMARY, VIEW_NATIVE))),
        List.of(FIELD_CANDIDATE_REF));
  }

  static Map<String, Object> discardSchema() {
    return ToolSchemas.object(
        Map.of(FIELD_CANDIDATE_REF, ToolSchemas.string(), FIELD_REASON, ToolSchemas.string()),
        List.of(FIELD_CANDIDATE_REF, FIELD_REASON));
  }

  static String approvalReference(Map<String, Object> input) {
    if (input == null
        || !input.keySet().equals(Set.of(FIELD_CANDIDATE_REF))
        || !(input.get(FIELD_CANDIDATE_REF) instanceof String ref)
        || ref.isBlank()) {
      return null;
    }
    return ref;
  }

  private static Map<String, Object> operationSchema(boolean hasSandbox) {
    List<String> opTypes =
        new ArrayList<>(
            List.of(
                "insert_blocks",
                "replace_block",
                "set_content",
                "set_attributes",
                "replace_text",
                "move_blocks",
                "delete_blocks",
                "format_text",
                "convert_block",
                "wrap_blocks",
                "unwrap_block",
                "edit_list",
                "edit_columns",
                "edit_table",
                "replace_artifact"));
    if (hasSandbox) {
      opTypes.add(OP_INSERT_MARKDOWN_FROM_SANDBOX);
    }
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_TYPE, ToolSchemas.stringEnum(opTypes));
    properties.put("blockId", ToolSchemas.string());
    properties.put("blockIds", ToolSchemas.array(ToolSchemas.string(), 100));
    properties.put(FIELD_PARENT_BLOCK_ID, ToolSchemas.string());
    properties.put(FIELD_BEFORE_BLOCK_ID, ToolSchemas.string());
    properties.put("nodes", ToolSchemas.array(ToolSchemas.openObject(), 100));
    properties.put("node", ToolSchemas.openObject());
    properties.put(FIELD_CONTENT, ToolSchemas.array(ToolSchemas.openObject(), 100));
    properties.put("attributes", ToolSchemas.openObject());
    properties.put(FIELD_TEXT, ToolSchemas.string());
    properties.put("replacement", ToolSchemas.string());
    properties.put("expectedOccurrences", ToolSchemas.integerMin(1));
    properties.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    if (hasSandbox) {
      properties.put(FIELD_MARKDOWN_SANDBOX_PATH, ToolSchemas.string());
    }
    return Map.of(
        FIELD_TYPE,
        TYPE_OBJECT,
        "properties",
        properties,
        "required",
        List.of(FIELD_TYPE),
        "additionalProperties",
        true);
  }

  static ToolOutcome<Object> validateCreateInput(Map<String, Object> input, boolean hasSandbox) {
    Set<String> allowed = hasSandbox ? CREATE_SANDBOX_FIELDS : CREATE_FIELDS;
    if (input != null) {
      for (String key : input.keySet()) {
        if (!allowed.contains(key)) {
          return error(UNEXPECTED_FIELD, POINTER_ROOT + key, "删除该字段，仅填写标题、格式和正文。");
        }
      }
    }
    if (!isValidCreateFields(input, hasSandbox)) {
      return error(
          INVALID_ARGUMENT,
          POINTER_ROOT,
          hasSandbox
              ? "填写 title、format，并恰好提供 body 或 markdownSandboxPath（仅 markdown）之一。"
              : "填写 title、format 和对应格式的 body。");
    }
    if (input.containsKey(FIELD_MARKDOWN_SANDBOX_PATH)) {
      if (!FORMAT_MARKDOWN.equals(input.get(FIELD_FORMAT))
          || !(input.get(FIELD_MARKDOWN_SANDBOX_PATH) instanceof String path)
          || path.isBlank()) {
        return error(
            INVALID_ARGUMENT,
            "/" + FIELD_MARKDOWN_SANDBOX_PATH,
            "markdownSandboxPath 仅用于 format=markdown 且不能为空。");
      }
      return null;
    }
    return bodyError(input);
  }

  private static boolean isValidCreateFields(Map<String, Object> input, boolean hasSandbox) {
    if (input == null
        || !(input.get(FIELD_TITLE) instanceof String title)
        || title.isBlank()
        || !(input.get(FIELD_FORMAT) instanceof String format)
        || !Set.of(FORMAT_MARKDOWN, VIEW_NATIVE).contains(format)) {
      return false;
    }
    boolean hasBody = input.containsKey(FIELD_BODY);
    boolean hasSandboxPath = hasSandbox && input.containsKey(FIELD_MARKDOWN_SANDBOX_PATH);
    return hasBody != hasSandboxPath;
  }

  static ToolOutcome<Object> validateEditInput(Map<String, Object> input) {
    if (input == null || !EDIT_FIELDS.containsAll(input.keySet())) {
      return error(UNEXPECTED_FIELD, POINTER_ROOT, "仅填写文档、修订、标题和操作。");
    }
    if (input.containsKey(FIELD_SEGMENT) && segment(input.get(FIELD_SEGMENT)) == null) {
      return error(
          INVALID_ARGUMENT, "/segment", "提供从 1 开始的整数 ordinal、本段 label 和可选的 next。描述各限 160 字。");
    }
    if (!isValidEditPayload(input)) {
      return error(INVALID_ARGUMENT, POINTER_ROOT, "提供已读文档、修订及操作数组。");
    }
    return null;
  }

  static EditSegment segment(Object value) {
    if (!(value instanceof Map<?, ?> raw)
        || !Set.of(FIELD_ORDINAL, FIELD_LABEL, FIELD_NEXT).containsAll(raw.keySet())
        || !(raw.get(FIELD_ORDINAL) instanceof Number number)
        || number.intValue() != number.doubleValue()
        || !(raw.get(FIELD_LABEL) instanceof String label)
        || (raw.containsKey(FIELD_NEXT) && !(raw.get(FIELD_NEXT) instanceof String))) {
      return null;
    }
    try {
      return new EditSegment(number.intValue(), label, (String) raw.get(FIELD_NEXT));
    } catch (BusinessException invalid) {
      return null;
    }
  }

  private static boolean isValidEditPayload(Map<String, Object> input) {
    boolean validTitle =
        !input.containsKey(FIELD_TITLE) || input.get(FIELD_TITLE) instanceof String;
    return input.get(FIELD_DOCUMENT_ID) instanceof String id
        && !id.isBlank()
        && input.get(FIELD_BASE_REVISION) instanceof Number revision
        && revision.longValue() >= 1
        && revision.doubleValue() == revision.longValue()
        && input.get(FIELD_OPERATIONS) instanceof List<?>
        && validTitle;
  }

  static ToolOutcome<Object> validateReviseInput(Map<String, Object> input, boolean hasSandbox) {
    Set<String> allowed = hasSandbox ? REVISE_SANDBOX_FIELDS : REVISE_FIELDS;
    if (input == null) {
      return error(INVALID_ARGUMENT, POINTER_ROOT, "参数必须是对象。");
    }
    for (String key : input.keySet()) {
      if (!allowed.contains(key)) {
        return error(UNEXPECTED_FIELD, POINTER_ROOT + key, "删除未知字段。");
      }
    }
    if (!(input.get(FIELD_CANDIDATE_REF) instanceof String ref) || ref.isBlank()) {
      return error(INVALID_ARGUMENT, CANDIDATE_REF_PATH, "提供服务端返回的引用。");
    }
    if (input.containsKey(FIELD_MARKDOWN_SANDBOX_PATH)) {
      if (input.containsKey(FIELD_BODY)
          || !FORMAT_MARKDOWN.equals(input.get(FIELD_FORMAT))
          || !(input.get(FIELD_MARKDOWN_SANDBOX_PATH) instanceof String path)
          || path.isBlank()) {
        return error(
            INVALID_ARGUMENT,
            "/" + FIELD_MARKDOWN_SANDBOX_PATH,
            "markdownSandboxPath 仅用于 format=markdown 且不可与 body 同传。");
      }
      return null;
    }
    return bodyError(input);
  }

  static boolean isValidInspectInput(Map<String, Object> input) {
    boolean validView =
        !input.containsKey(FIELD_VIEW)
            || (input.get(FIELD_VIEW) instanceof String view
                && Set.of(VIEW_SUMMARY, VIEW_NATIVE).contains(view));
    return INSPECT_FIELDS.containsAll(input.keySet())
        && input.get(FIELD_CANDIDATE_REF) instanceof String ref
        && !ref.isBlank()
        && validView;
  }

  static boolean isValidDiscardInput(Map<String, Object> input) {
    return input != null
        && input.keySet().equals(DISCARD_FIELDS)
        && input.get(FIELD_CANDIDATE_REF) instanceof String ref
        && !ref.isBlank()
        && input.get(FIELD_REASON) instanceof String reason
        && !reason.isBlank();
  }

  private static ToolOutcome<Object> bodyError(Map<String, Object> input) {
    Object format = input.get(FIELD_FORMAT);
    if (!input.containsKey(FIELD_BODY)
        || !(format instanceof String)
        || !Set.of(FORMAT_MARKDOWN, VIEW_NATIVE).contains(format)) {
      return null;
    }
    Object body = input.get(FIELD_BODY);
    boolean valid =
        FORMAT_MARKDOWN.equals(format)
            ? body instanceof String
            : body instanceof Map<?, ?> map && TYPE_DOC.equals(map.get(FIELD_TYPE));
    if (valid) {
      return null;
    }
    Map<String, Object> issue = buildBodyIssue((String) format, body);
    return correction(INVALID_ARGUMENT, issue);
  }

  private static Map<String, Object> buildBodyIssue(String format, Object body) {
    Map<String, Object> issue = new LinkedHashMap<>();
    issue.put(FIELD_CODE, INVALID_ARGUMENT);
    issue.put(FIELD_PATH, "/body");
    issue.put(
        FIELD_MESSAGE,
        FORMAT_MARKDOWN.equals(format)
            ? "Markdown 正文必须是字符串。"
            : "原生正文必须是 doc 对象。可以使用服务端返回的 artifactRef。 ");
    issue.put("expected", FORMAT_MARKDOWN.equals(format) ? TYPE_STRING : "native doc object");
    issue.put("actual", actualType(body));
    if (VIEW_NATIVE.equals(format)) {
      issue.put(
          "example",
          Map.of(
              FIELD_TYPE,
              TYPE_DOC,
              FIELD_CONTENT,
              List.of(
                  Map.of(
                      FIELD_TYPE,
                      "paragraph",
                      FIELD_CONTENT,
                      List.of(Map.of(FIELD_TYPE, FIELD_TEXT, FIELD_TEXT, "正文"))))));
    }
    return issue;
  }

  private static String actualType(Object body) {
    if (body == null) {
      return "null";
    }
    if (body instanceof String) {
      return TYPE_STRING;
    }
    if (body instanceof Map<?, ?>) {
      return TYPE_OBJECT;
    }
    if (body instanceof List<?>) {
      return "array";
    }
    if (body instanceof Boolean) {
      return "boolean";
    }
    return body instanceof Number ? "number" : "unknown";
  }

  static ToolOutcome<Object> fromArtifactIssue(ArtifactSourceException failure) {
    return error(
        failure.getIssue().code(), failure.getIssue().path(), failure.getIssue().message());
  }

  static ToolOutcome<Object> error(String code, String path, String message) {
    Map<String, String> issue = Map.of(FIELD_CODE, code, FIELD_PATH, path, FIELD_MESSAGE, message);
    return correction(code, issue);
  }

  private static ToolOutcome<Object> correction(String code, Map<String, ?> issue) {
    return new ToolOutcome.NeedsCorrection<>(
        code, Map.of(FIELD_STATUS, NEEDS_CORRECTION, FIELD_ISSUES, List.of(issue)));
  }

  static ToolOutcome<Object> success(Object value) {
    return new ToolOutcome.Succeeded<>(value, null, List.of(), Map.of());
  }
}
