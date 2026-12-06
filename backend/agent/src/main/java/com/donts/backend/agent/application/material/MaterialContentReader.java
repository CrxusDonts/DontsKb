package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.common.cache.Cache;
import com.google.common.cache.CacheBuilder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 材料正文的权威加载、完整性校验、UTF-16 分页协议与跨任务材料按引用回读入口。
 */
@Service
@RequiredArgsConstructor
public class MaterialContentReader {
  /** 单页最大返回 UTF-16 代码单元数（与 32 KiB UTF-8 材料页上限对齐）。 */
  public static final int MAX_PAGE_CHARS = 32_000;

  /** 不可变卸载材料正文的短期内存缓存字节上限（8 MiB，按账号 + 资产 ID + SHA-256 隔离）。 */
  private static final long BLOB_CACHE_MAX_BYTES = 8L * 1024 * 1024;

  /** 不可变卸载材料正文缓存空闲过期时间。 */
  private static final Duration BLOB_CACHE_TTL = Duration.ofMinutes(15);

  /** 已通过 SHA-256 与字节长度校验的不可变材料正文短期缓存，避免翻页或跨轮复读重复往返对象存储。 */
  private final Cache<String, String> verifiedBlobs =
      CacheBuilder.newBuilder()
          .maximumWeight(BLOB_CACHE_MAX_BYTES)
          .weigher((String key, String value) -> value.length() * 2)
          .expireAfterAccess(BLOB_CACHE_TTL)
          .build();

  /**
   * 私有附件读取入口；未接入附件能力时只允许读取内联材料。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 冻结材料查询与跨任务阅读溯源持久化端口。
   */
  private final ObjectProvider<TaskMaterialStore> taskMaterials;

  /**
   * 加载并完整性校验冻结材料的权威正文。
   *
   * @param owner 可信账号标识
   * @param material 冻结材料元数据与载荷
   * @return 校验通过的完整正文
   */
  public String content(String owner, MaterialContent material) {
    // 1. 优先读取冻结的内联正文；卸载材料先命中经 SHA-256 校验的短期缓存，未命中再经可信 owner 读取私有附件。
    String body = material.body();
    String cacheKey = null;
    if (body == null) {
      if (owner != null
          && material.assetId() != null
          && material.metadata() != null
          && material.metadata().sha256() != null) {
        cacheKey = owner + ":" + material.assetId() + ":" + material.metadata().sha256();
        String cached = verifiedBlobs.getIfPresent(cacheKey);
        if (cached != null) {
          return cached;
        }
      }
      AssetApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      body = new String(api.read(owner, material.assetId()).bytes(), StandardCharsets.UTF_8);
    }

    // 2. 无论来源都复核 UTF-8 字节数与摘要，损坏内容不能成为模型证据。
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    if (bytes.length != material.metadata().byteSize()
        || !ContentDigests.sha256(bytes).equals(material.metadata().sha256())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    if (cacheKey != null) {
      verifiedBlobs.put(cacheKey, body);
    }
    return body;
  }

  /**
   * 以默认单页上限（12,000 UTF-16 单位）按偏移分页读取材料正文。
   *
   * @param owner 可信账号标识
   * @param material 冻结材料
   * @param offset 起始 UTF-16 偏移
   * @return 分页结果
   */
  public MaterialPage page(String owner, MaterialContent material, int offset) {
    return page(owner, material, offset, MAX_PAGE_CHARS);
  }

  /**
   * 按指定页大小有界分页读取材料正文，绝不切分 UTF-16 代理对。
   *
   * @param owner 可信账号标识
   * @param material 冻结材料
   * @param offset 起始 UTF-16 偏移
   * @param limit 单页字符上限，超过上限自动截断到 MAX_PAGE_CHARS
   * @return 分页结果
   */
  public MaterialPage page(String owner, MaterialContent material, int offset, int limit) {
    // 1. 先完整性复核，再校验公开游标；UTF-16 偏移不能落在代理对的后半部分。
    String body = content(owner, material);
    if (offset < 0
        || offset > body.length()
        || limit < 1
        || (offset < body.length() && Character.isLowSurrogate(body.charAt(offset)))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 2. 单页受 MAX_PAGE_CHARS 有界限制，必要时向前收缩，避免切断补充平面字符。
    int boundedLimit = Math.min(limit, MAX_PAGE_CHARS);
    int end = Math.min(body.length(), offset + boundedLimit);
    if (end < body.length() && Character.isLowSurrogate(body.charAt(end))) {
      end--;
    }
    return new MaterialPage(
        material.metadata(),
        offset,
        body.substring(offset, end),
        end == body.length() ? null : end,
        material.metadata().card());
  }

  /**
   * 通过强类型材料引用在当前运行租约下跨任务分页回读原始冻结材料，并登记阅读溯源证据。
   *
   * @param lease 当前运行租约
   * @param ref 指向来源任务与冻结材料的强类型引用
   * @param offset 起始 UTF-16 偏移
   * @param limit 本次读取字符上限
   * @return 分页内容与下一页偏移
   */
  public MaterialPage readByRef(RunLease lease, MaterialRef ref, int offset, int limit) {
    if (lease == null || ref == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    TaskMaterialStore store = taskMaterials == null ? null : taskMaterials.getIfAvailable();
    if (store == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    // 1. 按可信账号与材料引用核验归属与可选 SHA-256 摘要，加载原冻结版本。
    MaterialContent material = store.readMaterialByRef(lease.ownerId(), ref);
    int resolvedLimit = limit <= 0 ? MAX_PAGE_CHARS : Math.min(limit, MAX_PAGE_CHARS);
    MaterialPage page = page(lease.ownerId(), material, offset, resolvedLimit);
    // 2. 在当前运行租约围栏内登记本任务或跨任务阅读进度，保证后续引用可追溯。
    int end = offset + page.text().length();
    if (lease.taskId().equals(ref.sourceTaskId())) {
      store.recordRead(lease, material.metadata().id(), offset, end);
    } else if (!page.text().isEmpty()) {
      store.recordCrossTaskRead(lease, ref, end);
    }
    return page;
  }
}
