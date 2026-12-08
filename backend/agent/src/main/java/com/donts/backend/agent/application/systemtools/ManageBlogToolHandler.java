package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInstant;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optStringList;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.putIfNonNull;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.SystemActionChange;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.blog.api.BlogManageApi;
import com.donts.backend.blog.api.BlogManageApi.PostDetail;
import com.donts.backend.blog.api.BlogManageApi.PostSummary;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 博客公开文章、标签与私密分享管理工具（publish 与 share_create 在任何模式下均强制人工显式确认）。 */
@Component
@RequiredArgsConstructor
public class ManageBlogToolHandler implements ToolHandler<Map<String, Object>, Object> {
  /** 只读操作：分页列出博客文章。 */
  static final String ACTION_LIST = "list";

  /** 只读操作：读取指定文档的博客发布状态。 */
  static final String ACTION_GET = "get";

  /** 只读操作：分页列出博客公开标签目录。 */
  static final String ACTION_TAGS_LIST = "tags_list";

  /** 只读操作：列出文章私密分享链接。 */
  static final String ACTION_SHARE_LIST = "share_list";

  /** 高敏对外写操作：公开发布博客文章（严禁 Bypass 绕过）。 */
  static final String ACTION_PUBLISH = "publish";

  /** 可逆内部写操作：撤回已发布的博客文章。 */
  static final String ACTION_UNPUBLISH = "unpublish";

  /** 可逆内部写操作：更新博客草稿元信息。 */
  static final String ACTION_UPDATE_META = "update_meta";

  /** 高敏对外写操作：创建文章公开只读分享链接（严禁 Bypass 绕过）。 */
  static final String ACTION_SHARE_CREATE = "share_create";

  /** 可逆内部写操作：撤销文章私密分享链接。 */
  static final String ACTION_SHARE_REVOKE = "share_revoke";

  /** 全部合法动作有序清单。 */
  private static final List<String> ALL_ACTIONS =
      List.of(
          ACTION_LIST,
          ACTION_GET,
          ACTION_TAGS_LIST,
          ACTION_SHARE_LIST,
          ACTION_PUBLISH,
          ACTION_UNPUBLISH,
          ACTION_UPDATE_META,
          ACTION_SHARE_CREATE,
          ACTION_SHARE_REVOKE);

  /** 合法动作白名单集合。 */
  private static final Set<String> VALID_ACTIONS = Set.copyOf(ALL_ACTIONS);

  /** 工具 JSON Schema 属性映射。 */
  private static final Map<String, Object> FIELDS = buildFields();

  /** 参数解码与校验 Schema。 */
  private static final ToolInputSchema<Map<String, Object>> SCHEMA = new ManageBlogInputSchema();

  /** 博客跨模块管理公开接口。 */
  private final BlogManageApi blog;

  /** 审批与提案准备服务。 */
  private final ApprovalService approvals;

  @Override
  public String name() {
    return AgentToolNames.MANAGE_BLOG;
  }

  @Override
  public String description() {
    return "管理博客文章与文章只读分享：只读查询 list/get/tags_list/share_list 直接返回；update_meta/unpublish/share_revoke 为可逆内部操作；publish（公开发布博客）与 share_create（创建对外分享链接）属于高敏对外操作，即使在 Bypass 模式下也始终挂起等待人工显式确认。";
  }

  @Override
  public ToolInputSchema<Map<String, Object>> schema(boolean sandboxEnabled) {
    return SCHEMA;
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.APPROVAL_REQUIRED;
  }

  @Override
  public ToolOutcome<Object> invoke(Map<String, Object> args, ToolCall call) {
    String ownerId = call.lease().ownerId();
    String action = reqString(args, SystemActionFields.ACTION);
    return switch (action) {
      case ACTION_LIST ->
          new ToolOutcome.Succeeded<>(
              blog.listPosts(
                  ownerId,
                  optString(args, SystemActionFields.QUERY),
                  optString(args, SystemActionFields.STATUS),
                  optString(args, SystemActionFields.TAG),
                  defaultInt(optInt(args, SystemActionFields.PAGE), 1),
                  defaultInt(optInt(args, SystemActionFields.PAGE_SIZE), 20)),
              "已读取博客文章列表",
              List.of(),
              Map.of());
      case ACTION_GET -> {
        PostDetail detail = blog.getPost(ownerId, reqString(args, SystemActionFields.DOCUMENT_ID));
        yield new ToolOutcome.Succeeded<>(
            detail,
            "已读取博客文章详情：" + detail.sourceTitle(),
            List.of(new DocumentRef(detail.documentId(), detail.sourceRevision())),
            Map.of());
      }
      case ACTION_TAGS_LIST ->
          new ToolOutcome.Succeeded<>(
              blog.listTags(
                  ownerId,
                  optString(args, SystemActionFields.QUERY),
                  defaultInt(optInt(args, SystemActionFields.PAGE), 1),
                  defaultInt(optInt(args, SystemActionFields.PAGE_SIZE), 50)),
              "已读取博客标签目录",
              List.of(),
              Map.of());
      case ACTION_SHARE_LIST ->
          new ToolOutcome.Succeeded<>(
              blog.listShares(ownerId, optString(args, SystemActionFields.DOCUMENT_ID)),
              "已读取文章分享列表",
              List.of(),
              Map.of());
      default ->
          SystemActionToolSupport.submitWrite(
              approvals, call, buildWritePayload(ownerId, action, args));
    };
  }

  private SystemActionPayload buildWritePayload(
      String ownerId, String action, Map<String, Object> args) {
    return switch (action) {
      case ACTION_PUBLISH -> buildPublishPayload(ownerId, args);
      case ACTION_UNPUBLISH -> buildUnpublishPayload(ownerId, args);
      case ACTION_UPDATE_META -> buildUpdateMetaPayload(ownerId, args);
      case ACTION_SHARE_CREATE -> buildShareCreatePayload(ownerId, args);
      case ACTION_SHARE_REVOKE -> buildShareRevokePayload(ownerId, args);
      default -> throw new IllegalArgumentException("不支持的博客管理操作：" + action);
    };
  }

  private SystemActionPayload buildPublishPayload(String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    PostDetail current = blog.getPost(ownerId, documentId);
    PostSummary post = current.post();
    String title = optString(args, SystemActionFields.TITLE);
    String slug = optString(args, SystemActionFields.SLUG);
    String summary = optString(args, SystemActionFields.SUMMARY);
    List<String> tags = optStringList(args, SystemActionFields.TAGS);
    Boolean pinned = optBool(args, SystemActionFields.PINNED);
    String coverAssetId = optString(args, SystemActionFields.COVER_ASSET_ID);
    Boolean clearCover = optBool(args, SystemActionFields.CLEAR_COVER);
    List<String> downloadAssetIds = optStringList(args, SystemActionFields.DOWNLOAD_ASSET_IDS);
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);

    String resolvedTitle =
        title != null
            ? title
            : (post != null && post.title() != null ? post.title() : current.sourceTitle());
    String resolvedSlug = slug != null ? slug : (post != null ? post.slug() : null);
    List<SystemActionChange> changes = new ArrayList<>();
    changes.add(
        new SystemActionChange("公开状态", post == null ? "未发布" : post.status(), "published（公开可见）"));
    changes.add(new SystemActionChange("公开标题", post == null ? null : post.title(), resolvedTitle));
    if (resolvedSlug != null) {
      changes.add(
          new SystemActionChange("公开路径 Slug", post == null ? null : post.slug(), resolvedSlug));
    }
    if (summary != null) {
      changes.add(new SystemActionChange("摘要", post == null ? null : post.summary(), summary));
    }
    if (tags != null) {
      changes.add(
          new SystemActionChange(
              SystemActionFields.LABEL_PUBLIC_TAGS,
              null,
              tags.isEmpty() ? SystemActionFields.LABEL_CLEARED : String.join("、", tags)));
    }
    if (pinned != null) {
      changes.add(new SystemActionChange("置顶", null, pinned ? "是" : "否"));
    }

    Map<String, Object> params =
        buildMetaParams(
            documentId,
            title,
            slug,
            summary,
            tags,
            pinned,
            coverAssetId,
            clearCover,
            downloadAssetIds,
            baseRevision);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_BLOG)
            .action(ACTION_PUBLISH)
            .title("公开发布博客文章")
            .summary("将文档「" + resolvedTitle + "」公开发布到博客（对外公开，必须人工确认）")
            .riskLevel(SystemActionDetail.RISK_HIGH)
            .requiresExplicitApproval(true)
            .targetRef(new DocumentRef(current.documentId(), current.sourceRevision()))
            .targetLabel(resolvedTitle)
            .changes(changes)
            .build();
    return new SystemActionPayload(detail, documentId, params);
  }

  private SystemActionPayload buildUnpublishPayload(String ownerId, Map<String, Object> args) {
    String documentId = optString(args, SystemActionFields.DOCUMENT_ID);
    String postId = optString(args, SystemActionFields.POST_ID);
    if (documentId == null && postId == null) {
      throw new IllegalArgumentException("unpublish 至少需要提供 documentId 或 postId");
    }
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);
    String label = documentId != null ? documentId : postId;
    DocumentRef ref = null;
    if (documentId != null) {
      PostDetail current = blog.getPost(ownerId, documentId);
      label = current.sourceTitle();
      ref = new DocumentRef(current.documentId(), current.sourceRevision());
    }
    Map<String, Object> params = new LinkedHashMap<>();
    putIfNonNull(params, SystemActionFields.DOCUMENT_ID, documentId);
    putIfNonNull(params, SystemActionFields.POST_ID, postId);
    putIfNonNull(params, SystemActionFields.BASE_REVISION, baseRevision);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_BLOG)
            .action(ACTION_UNPUBLISH)
            .title("撤回博客公开文章")
            .summary("将博客文章「" + label + "」从公开站点下线（保留草稿）")
            .riskLevel(SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(ref)
            .targetLabel(label)
            .changes(List.of(new SystemActionChange("公开状态", "published", "withdrawn（已下线）")))
            .build();
    return new SystemActionPayload(detail, documentId != null ? documentId : postId, params);
  }

  private SystemActionPayload buildUpdateMetaPayload(String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    PostDetail current = blog.getPost(ownerId, documentId);
    PostSummary post = current.post();
    String title = optString(args, SystemActionFields.TITLE);
    String slug = optString(args, SystemActionFields.SLUG);
    String summary = optString(args, SystemActionFields.SUMMARY);
    List<String> tags = optStringList(args, SystemActionFields.TAGS);
    Boolean pinned = optBool(args, SystemActionFields.PINNED);
    String coverAssetId = optString(args, SystemActionFields.COVER_ASSET_ID);
    Boolean clearCover = optBool(args, SystemActionFields.CLEAR_COVER);
    List<String> downloadAssetIds = optStringList(args, SystemActionFields.DOWNLOAD_ASSET_IDS);
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);
    List<SystemActionChange> changes = new ArrayList<>();
    if (title != null) {
      changes.add(
          new SystemActionChange(
              SystemActionFields.LABEL_TITLE, post == null ? null : post.title(), title));
    }
    if (slug != null) {
      changes.add(new SystemActionChange("Slug", post == null ? null : post.slug(), slug));
    }
    if (summary != null) {
      changes.add(new SystemActionChange("摘要", post == null ? null : post.summary(), summary));
    }
    if (tags != null) {
      changes.add(
          new SystemActionChange(
              SystemActionFields.LABEL_PUBLIC_TAGS,
              null,
              tags.isEmpty() ? SystemActionFields.LABEL_CLEARED : String.join("、", tags)));
    }
    if (pinned != null) {
      changes.add(new SystemActionChange("置顶", null, pinned ? "是" : "否"));
    }
    if (Boolean.TRUE.equals(clearCover)) {
      changes.add(
          new SystemActionChange(
              "封面", post == null ? null : post.coverAssetId(), SystemActionFields.LABEL_CLEARED));
    } else if (coverAssetId != null) {
      changes.add(
          new SystemActionChange("封面附件", post == null ? null : post.coverAssetId(), coverAssetId));
    }
    if (downloadAssetIds != null) {
      changes.add(
          new SystemActionChange(
              "允许下载附件",
              null,
              downloadAssetIds.isEmpty()
                  ? SystemActionFields.LABEL_CLEARED
                  : String.join(", ", downloadAssetIds)));
    }
    if (changes.isEmpty()) {
      throw new IllegalArgumentException("update_meta 至少需要提供一个待修改字段");
    }
    Map<String, Object> params =
        buildMetaParams(
            documentId,
            title,
            slug,
            summary,
            tags,
            pinned,
            coverAssetId,
            clearCover,
            downloadAssetIds,
            baseRevision);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_BLOG)
            .action(ACTION_UPDATE_META)
            .title("更新博客文章元信息")
            .summary("更新博客草稿「" + current.sourceTitle() + "」的标题、摘要或标签")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(current.documentId(), current.sourceRevision()))
            .targetLabel(current.sourceTitle())
            .changes(changes)
            .build();
    return new SystemActionPayload(detail, documentId, params);
  }

  private SystemActionPayload buildShareCreatePayload(String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    Instant expiresAt = optInstant(args, SystemActionFields.EXPIRES_AT);
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);
    PostDetail current = blog.getPost(ownerId, documentId);
    Map<String, Object> params = new LinkedHashMap<>();
    params.put(SystemActionFields.DOCUMENT_ID, documentId);
    putIfNonNull(
        params, SystemActionFields.EXPIRES_AT, expiresAt == null ? null : expiresAt.toString());
    putIfNonNull(params, SystemActionFields.BASE_REVISION, baseRevision);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_BLOG)
            .action(ACTION_SHARE_CREATE)
            .title("创建文章公开只读分享链接")
            .summary("为文档「" + current.sourceTitle() + "」创建对外只读分享链接（对外公开，必须人工确认）")
            .riskLevel(SystemActionDetail.RISK_HIGH)
            .requiresExplicitApproval(true)
            .targetRef(new DocumentRef(current.documentId(), current.sourceRevision()))
            .targetLabel(current.sourceTitle())
            .changes(
                List.of(
                    new SystemActionChange(
                        "有效期", null, expiresAt == null ? "永久有效" : "截止 " + expiresAt)))
            .build();
    return new SystemActionPayload(detail, documentId, params);
  }

  private SystemActionPayload buildShareRevokePayload(String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    PostDetail current = blog.getPost(ownerId, documentId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_BLOG)
            .action(ACTION_SHARE_REVOKE)
            .title("撤销文章分享链接")
            .summary("撤销文档「" + current.sourceTitle() + "」的公开只读分享链接")
            .riskLevel(SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(current.documentId(), current.sourceRevision()))
            .targetLabel(current.sourceTitle())
            .changes(List.of(new SystemActionChange("分享状态", "已启用", "已撤销（令牌失效）")))
            .build();
    return new SystemActionPayload(
        detail, documentId, Map.of(SystemActionFields.DOCUMENT_ID, documentId));
  }

  private static Map<String, Object> buildMetaParams(
      String documentId,
      String title,
      String slug,
      String summary,
      List<String> tags,
      Boolean pinned,
      String coverAssetId,
      Boolean clearCover,
      List<String> downloadAssetIds,
      Long baseRevision) {
    Map<String, Object> params = new LinkedHashMap<>();
    params.put(SystemActionFields.DOCUMENT_ID, documentId);
    putIfNonNull(params, SystemActionFields.TITLE, title);
    putIfNonNull(params, SystemActionFields.SLUG, slug);
    putIfNonNull(params, SystemActionFields.SUMMARY, summary);
    putIfNonNull(params, SystemActionFields.TAGS, tags);
    putIfNonNull(params, SystemActionFields.PINNED, pinned);
    putIfNonNull(params, SystemActionFields.COVER_ASSET_ID, coverAssetId);
    putIfNonNull(params, SystemActionFields.CLEAR_COVER, clearCover);
    putIfNonNull(params, SystemActionFields.DOWNLOAD_ASSET_IDS, downloadAssetIds);
    putIfNonNull(params, SystemActionFields.BASE_REVISION, baseRevision);
    return params;
  }

  private static int defaultInt(Integer value, int fallback) {
    return value == null ? fallback : value;
  }

  private static Map<String, Object> buildFields() {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put(SystemActionFields.ACTION, ToolSchemas.stringEnum(ALL_ACTIONS));
    map.put(
        SystemActionFields.DOCUMENT_ID, ToolSchemas.described(ToolSchemas.string(), "来源知识文档 ID"));
    map.put(
        SystemActionFields.POST_ID,
        ToolSchemas.described(ToolSchemas.string(), "unpublish 可选博客文章 ID"));
    map.put(
        SystemActionFields.QUERY,
        ToolSchemas.described(ToolSchemas.string(), "list/tags_list 搜索关键词"));
    map.put(
        SystemActionFields.STATUS,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("published", "unpublished", "withdrawn")),
            "list 发布状态过滤"));
    map.put(SystemActionFields.TAG, ToolSchemas.described(ToolSchemas.string(), "list 标签 slug 过滤"));
    map.put(
        SystemActionFields.TITLE,
        ToolSchemas.described(ToolSchemas.string(), "publish/update_meta 公开标题"));
    map.put(
        SystemActionFields.SLUG,
        ToolSchemas.described(ToolSchemas.string(), "publish/update_meta 公开路径 slug"));
    map.put(
        SystemActionFields.SUMMARY,
        ToolSchemas.described(ToolSchemas.string(), "publish/update_meta 公开摘要"));
    map.put(
        SystemActionFields.TAGS,
        ToolSchemas.described(
            ToolSchemas.array(ToolSchemas.string(), 20), "publish/update_meta 公开标签名列表"));
    map.put(
        SystemActionFields.PINNED,
        ToolSchemas.described(ToolSchemas.bool(), "publish/update_meta 是否置顶"));
    map.put(
        SystemActionFields.COVER_ASSET_ID,
        ToolSchemas.described(ToolSchemas.string(), "publish/update_meta 封面附件 ID"));
    map.put(
        SystemActionFields.CLEAR_COVER,
        ToolSchemas.described(ToolSchemas.bool(), "publish/update_meta 是否清空封面"));
    map.put(
        SystemActionFields.DOWNLOAD_ASSET_IDS,
        ToolSchemas.described(
            ToolSchemas.array(ToolSchemas.string(), 50), "publish/update_meta 允许公开下载的附件 ID 列表"));
    map.put(
        SystemActionFields.EXPIRES_AT,
        ToolSchemas.described(ToolSchemas.string(), "share_create 可选过期时间（ISO-8601 UTC，省略表示永久有效）"));
    map.put(
        SystemActionFields.BASE_REVISION,
        ToolSchemas.described(ToolSchemas.integerMin(0), "可选 CAS 基线修订号"));
    map.put(SystemActionFields.PAGE, ToolSchemas.described(ToolSchemas.integerMin(1), "页码"));
    map.put(
        SystemActionFields.PAGE_SIZE,
        ToolSchemas.described(ToolSchemas.integerRange(1, 100), "每页条数"));
    return Map.copyOf(map);
  }

  private static final class ManageBlogInputSchema implements ToolInputSchema<Map<String, Object>> {
    @Override
    public Map<String, Object> jsonSchema() {
      return ToolSchemas.object(FIELDS, List.of(SystemActionFields.ACTION));
    }

    @Override
    public Map<String, Object> decode(Map<String, Object> args) {
      if (args == null || !FIELDS.keySet().containsAll(args.keySet())) {
        throw new IllegalArgumentException("manage_blog 参数包含未知字段");
      }
      String action = reqString(args, SystemActionFields.ACTION);
      if (!VALID_ACTIONS.contains(action)) {
        throw new IllegalArgumentException("无效的 manage_blog 操作：" + action);
      }
      return args;
    }
  }
}
