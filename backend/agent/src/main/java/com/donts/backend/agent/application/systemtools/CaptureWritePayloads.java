package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.excerpt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optStringList;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.putIfNonNull;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.dto.SystemActionChange;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureDetail;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 收集箱可逆写操作的 {@code SystemActionPayload} 构造协作者。 */
final class CaptureWritePayloads {
  /** 右书名引号常量。 */
  private static final String QUOTE_CLOSE = "」";

  private CaptureWritePayloads() {}

  static SystemActionPayload build(
      CaptureManageApi captures, String ownerId, String action, Map<String, Object> args) {
    return switch (action) {
      case CaptureToolHandler.ACTION_CREATE -> buildCreate(args);
      case CaptureToolHandler.ACTION_UPDATE -> buildUpdate(captures, ownerId, args);
      case CaptureToolHandler.ACTION_ADD_ENTRY -> buildAddEntry(captures, ownerId, args);
      case CaptureToolHandler.ACTION_UPDATE_ENTRY -> buildUpdateEntry(captures, ownerId, args);
      case CaptureToolHandler.ACTION_DELETE_ENTRY -> buildDeleteEntry(captures, ownerId, args);
      case CaptureToolHandler.ACTION_ADD_TAG -> buildTag(captures, ownerId, args, true);
      case CaptureToolHandler.ACTION_REMOVE_TAG -> buildTag(captures, ownerId, args, false);
      case CaptureToolHandler.ACTION_TRASH -> buildTrashRestore(captures, ownerId, args, true);
      case CaptureToolHandler.ACTION_RESTORE -> buildTrashRestore(captures, ownerId, args, false);
      case CaptureToolHandler.ACTION_PROMOTE -> buildPromote(captures, ownerId, args);
      case CaptureToolHandler.ACTION_REFRESH_SNAPSHOT ->
          buildRefreshSnapshot(captures, ownerId, args);
      default -> throw new IllegalArgumentException("不支持的收集操作：" + action);
    };
  }

  private static SystemActionPayload buildCreate(Map<String, Object> args) {
    String rawText = optString(args, SystemActionFields.RAW_TEXT);
    String sourceUrl = optString(args, SystemActionFields.SOURCE_URL);
    if (rawText == null && sourceUrl == null) {
      throw new IllegalArgumentException("创建收集卡片至少需要提供 rawText 或 sourceUrl");
    }
    String title = optString(args, SystemActionFields.TITLE);
    String entry = optString(args, SystemActionFields.ENTRY);
    List<String> tags = optStringList(args, SystemActionFields.TAGS);
    List<String> assetIds = optStringList(args, SystemActionFields.ASSET_IDS);
    List<SystemActionChange> changes = new ArrayList<>();
    if (title != null) {
      changes.add(new SystemActionChange(SystemActionFields.LABEL_TITLE, null, title));
    }
    if (rawText != null) {
      changes.add(new SystemActionChange("内容", null, excerpt(rawText, 120)));
    }
    if (sourceUrl != null) {
      changes.add(new SystemActionChange("来源链接", null, sourceUrl));
    }
    if (tags != null && !tags.isEmpty()) {
      changes.add(
          new SystemActionChange(SystemActionFields.LABEL_TAG, null, String.join("、", tags)));
    }
    Map<String, Object> params = new LinkedHashMap<>();
    putIfNonNull(params, SystemActionFields.RAW_TEXT, rawText);
    putIfNonNull(params, SystemActionFields.SOURCE_URL, sourceUrl);
    putIfNonNull(params, SystemActionFields.TITLE, title);
    putIfNonNull(params, SystemActionFields.ENTRY, entry);
    putIfNonNull(params, SystemActionFields.TAGS, tags);
    putIfNonNull(params, SystemActionFields.ASSET_IDS, assetIds);
    String label = title != null ? title : excerpt(rawText != null ? rawText : sourceUrl, 60);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_CREATE)
            .title("新建收集卡片")
            .summary("创建收集卡片「" + label + QUOTE_CLOSE)
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetLabel(label)
            .changes(changes)
            .build();
    return new SystemActionPayload(detail, "new-inbox", params);
  }

  private static SystemActionPayload buildUpdate(
      CaptureManageApi captures, String ownerId, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    CaptureDetail current = captures.get(ownerId, captureId);
    Boolean clearTitle = optBool(args, SystemActionFields.CLEAR_TITLE);
    String title = optString(args, SystemActionFields.TITLE);
    Boolean pinned = optBool(args, SystemActionFields.PINNED);
    Boolean archived = optBool(args, SystemActionFields.ARCHIVED);
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);
    List<SystemActionChange> changes = new ArrayList<>();
    if (Boolean.TRUE.equals(clearTitle)) {
      changes.add(
          new SystemActionChange(
              SystemActionFields.LABEL_TITLE, current.title(), SystemActionFields.LABEL_CLEARED));
    } else if (title != null) {
      changes.add(new SystemActionChange(SystemActionFields.LABEL_TITLE, current.title(), title));
    }
    if (pinned != null) {
      changes.add(
          new SystemActionChange("置顶状态", current.pinned() ? "已置顶" : "未置顶", pinned ? "已置顶" : "未置顶"));
    }
    if (archived != null) {
      changes.add(
          new SystemActionChange(
              "归档状态", current.archived() ? "已归档" : "收件箱", archived ? "已归档" : "收件箱"));
    }
    if (changes.isEmpty()) {
      throw new IllegalArgumentException("update 至少需要修改 title/clearTitle/pinned/archived 之一");
    }
    Map<String, Object> params = new LinkedHashMap<>();
    params.put(SystemActionFields.CAPTURE_ID, captureId);
    putIfNonNull(params, SystemActionFields.CLEAR_TITLE, clearTitle);
    putIfNonNull(params, SystemActionFields.TITLE, title);
    putIfNonNull(params, SystemActionFields.PINNED, pinned);
    putIfNonNull(params, SystemActionFields.ARCHIVED, archived);
    putIfNonNull(params, SystemActionFields.BASE_REVISION, baseRevision);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_UPDATE)
            .title("更新收集卡片")
            .summary("更新收集卡片「" + current.displayTitle() + "」的属性")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(changes)
            .build();
    return new SystemActionPayload(detail, captureId, params);
  }

  private static SystemActionPayload buildAddEntry(
      CaptureManageApi captures, String ownerId, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    String body = reqString(args, SystemActionFields.BODY);
    CaptureDetail current = captures.get(ownerId, captureId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_ADD_ENTRY)
            .title("追加收集追记")
            .summary("为收集卡片「" + current.displayTitle() + "」追加一条追记")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(List.of(new SystemActionChange("新增追记", null, excerpt(body, 120))))
            .build();
    return new SystemActionPayload(
        detail,
        captureId,
        Map.of(SystemActionFields.CAPTURE_ID, captureId, SystemActionFields.BODY, body));
  }

  private static SystemActionPayload buildUpdateEntry(
      CaptureManageApi captures, String ownerId, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    String entryId = reqString(args, SystemActionFields.ENTRY_ID);
    String body = reqString(args, SystemActionFields.BODY);
    CaptureDetail current = captures.get(ownerId, captureId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_UPDATE_ENTRY)
            .title("修改收集追记")
            .summary("修改收集卡片「" + current.displayTitle() + "」的追记内容")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(List.of(new SystemActionChange("追记内容", null, excerpt(body, 120))))
            .build();
    return new SystemActionPayload(
        detail,
        captureId,
        Map.of(
            SystemActionFields.CAPTURE_ID,
            captureId,
            SystemActionFields.ENTRY_ID,
            entryId,
            SystemActionFields.BODY,
            body));
  }

  private static SystemActionPayload buildDeleteEntry(
      CaptureManageApi captures, String ownerId, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    String entryId = reqString(args, SystemActionFields.ENTRY_ID);
    CaptureDetail current = captures.get(ownerId, captureId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_DELETE_ENTRY)
            .title("删除收集追记")
            .summary("删除收集卡片「" + current.displayTitle() + "」中的指定追记")
            .riskLevel(SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(List.of(new SystemActionChange("追记 ID", entryId, "（删除）")))
            .build();
    return new SystemActionPayload(
        detail,
        captureId,
        Map.of(SystemActionFields.CAPTURE_ID, captureId, SystemActionFields.ENTRY_ID, entryId));
  }

  private static SystemActionPayload buildTag(
      CaptureManageApi captures, String ownerId, Map<String, Object> args, boolean add) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    String tagName = reqString(args, SystemActionFields.TAG_NAME);
    CaptureDetail current = captures.get(ownerId, captureId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(add ? CaptureToolHandler.ACTION_ADD_TAG : CaptureToolHandler.ACTION_REMOVE_TAG)
            .title(add ? "添加收集标签" : "移除收集标签")
            .summary(
                (add ? "为" : "从")
                    + "收集卡片「"
                    + current.displayTitle()
                    + QUOTE_CLOSE
                    + (add ? "添加" : "移除")
                    + "标签「"
                    + tagName
                    + QUOTE_CLOSE)
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(
                List.of(
                    add
                        ? new SystemActionChange(SystemActionFields.LABEL_TAG, null, tagName)
                        : new SystemActionChange(SystemActionFields.LABEL_TAG, tagName, "（移除）")))
            .build();
    return new SystemActionPayload(
        detail,
        captureId,
        Map.of(SystemActionFields.CAPTURE_ID, captureId, SystemActionFields.TAG_NAME, tagName));
  }

  private static SystemActionPayload buildTrashRestore(
      CaptureManageApi captures, String ownerId, Map<String, Object> args, boolean trash) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    CaptureDetail current = captures.get(ownerId, captureId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(trash ? CaptureToolHandler.ACTION_TRASH : CaptureToolHandler.ACTION_RESTORE)
            .title(trash ? "移入收集回收站" : "恢复收集卡片")
            .summary((trash ? "将收集卡片移入回收站：" : "从回收站恢复收集卡片：") + current.displayTitle())
            .riskLevel(trash ? SystemActionDetail.RISK_MEDIUM : SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(
                List.of(
                    new SystemActionChange("位置", trash ? "活跃收集箱" : "回收站", trash ? "回收站" : "活跃收集箱")))
            .build();
    return new SystemActionPayload(
        detail, captureId, Map.of(SystemActionFields.CAPTURE_ID, captureId));
  }

  private static SystemActionPayload buildPromote(
      CaptureManageApi captures, String ownerId, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    CaptureDetail current = captures.get(ownerId, captureId);
    String title = optString(args, SystemActionFields.TITLE);
    String parentId = optString(args, SystemActionFields.PARENT_ID);
    Integer position = optInt(args, SystemActionFields.POSITION);
    Map<String, Object> params = new LinkedHashMap<>();
    params.put(SystemActionFields.CAPTURE_ID, captureId);
    putIfNonNull(params, SystemActionFields.TITLE, title);
    putIfNonNull(params, SystemActionFields.PARENT_ID, parentId);
    putIfNonNull(params, SystemActionFields.POSITION, position);
    String targetTitle = title != null ? title : current.displayTitle();
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_PROMOTE)
            .title("将收集晋升为知识文档")
            .summary("将收集卡片「" + current.displayTitle() + "」晋升为知识文档「" + targetTitle + QUOTE_CLOSE)
            .riskLevel(SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(List.of(new SystemActionChange("新文档标题", null, targetTitle)))
            .build();
    return new SystemActionPayload(detail, captureId, params);
  }

  private static SystemActionPayload buildRefreshSnapshot(
      CaptureManageApi captures, String ownerId, Map<String, Object> args) {
    String captureId = reqString(args, SystemActionFields.CAPTURE_ID);
    CaptureDetail current = captures.get(ownerId, captureId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_CAPTURE)
            .action(CaptureToolHandler.ACTION_REFRESH_SNAPSHOT)
            .title("刷新网页快照")
            .summary("重新抓取收集卡片「" + current.displayTitle() + "」的来源网页快照")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new CaptureRef(current.id(), current.revision()))
            .targetLabel(current.displayTitle())
            .changes(
                List.of(new SystemActionChange("来源链接", current.sourceUrl(), current.sourceUrl())))
            .build();
    return new SystemActionPayload(
        detail, captureId, Map.of(SystemActionFields.CAPTURE_ID, captureId));
  }
}
