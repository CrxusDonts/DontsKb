package com.donts.backend.agent.application.material.port;

import com.donts.backend.agent.application.material.dto.ConversationReadMaterial;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * 任务冻结材料及跨任务材料回读溯源的单一职责持久化端口。
 */
public interface TaskMaterialStore {
  /**
   * 在租约围栏内更新当前任务冻结材料的连续已读字符位置。
   *
   * @param lease 当前运行租约
   * @param materialId 冻结材料标识
   * @param offset 本次分页读取起始偏移
   * @param end 本次分页读取结束偏移
   */
  void recordRead(RunLease lease, String materialId, int offset, int end);

  /**
   * 在租约围栏内登记当前任务通过 open_reference 跨任务回读其他来源材料的阅读进度，保证引用可追溯。
   *
   * @param lease 当前运行租约
   * @param ref 被读取材料的来源任务与材料标识引用
   * @param maxReadOffset 本次读到的最大字符偏移
   */
  void recordCrossTaskRead(RunLease lease, MaterialRef ref, int maxReadOffset);

  /**
   * 在租约围栏内读取当前任务冻结材料的元数据清单（不返回正文）。
   *
   * @param lease 当前运行租约
   * @return 冻结材料元数据列表
   */
  List<MaterialView> materialViews(RunLease lease);

  /**
   * 在租约围栏内按来源键查找当前任务已冻结的材料完整内容。
   *
   * @param lease 当前运行租约
   * @param sourceId 来源键（文档标识、capture: 前缀或 external: 前缀）
   * @return 冻结材料内容，未冻结时返回空
   */
  default Optional<MaterialContent> material(RunLease lease, String sourceId) {
    return material(lease, sourceId, 0);
  }

  /** 查指定来源修订，0 表示任务中该来源的最高修订。 */
  Optional<MaterialContent> material(RunLease lease, String sourceId, long revision);

  /**
   * 在租约围栏内为当前任务幂等冻结一份新材料，同来源优先复用原记录并校验数量与字节预算。
   *
   * @param lease 当前运行租约
   * @param material 待冻结材料内容
   * @return 已持久化的材料内容
   */
  MaterialContent saveMaterial(RunLease lease, MaterialContent material);

  /**
   * 在租约围栏内将内联冻结正文切换为私有附件引用（上传须在事务外完成）。
   *
   * @param lease 当前运行租约
   * @param materialId 本任务冻结材料的唯一标识
   * @param assetId 私有附件标识
   * @return 切换后的材料内容
   */
  MaterialContent materialBlob(RunLease lease, String materialId, String assetId);

  /**
   * 按账号、任务和材料标识读取冻结材料（校验归属）。
   *
   * @param ownerId 可信账号标识
   * @param taskId 材料所属任务标识
   * @param materialId 材料标识
   * @return 冻结材料内容
   */
  MaterialContent readMaterial(String ownerId, String taskId, String materialId);

  /**
   * 按可信账号与强类型材料引用跨任务回读原始冻结版本，校验账号归属与可选 SHA-256 一致性。
   *
   * @param ownerId 可信账号标识
   * @param ref 材料引用（含来源任务、材料标识与可选摘要）
   * @return 原始冻结材料内容
   */
  MaterialContent readMaterialByRef(String ownerId, MaterialRef ref);

  /**
   * 汇总指定任务与目标修订下全部具备阅读证据的材料标识集合（含本任务阅读与跨任务阅读溯源）。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 已读材料标识集合
   */
  Set<String> readMaterialIds(String ownerId, String taskId, long goalRevision);

  /**
   * 在本人会话范围内按文档或收集卡片来源查找最近一份已具备阅读进度（{@code read_characters > 0}）的冻结材料。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param sourceId 来源文档标识或带 capture: 前缀的卡片标识
   * @param revision 已选来源修订，0 表示未指定
   * @return 具备阅读证据的冻结材料摘要，未命中返回空
   */
  Optional<ConversationReadMaterial> findConversationReadMaterial(
      String ownerId, String conversationId, String sourceId, long revision);
}
