package com.donts.backend.agent.application.skill.port;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Builder;

/** 受 SSRF 防护与体积上限约束的公开 HTTPS SKILL.md、.zip 与 GitHub 仓库抓取端口。 */
public interface SkillUrlFetcher {
  /**
   * 规范化并抓取远程技能来源（单文件 SKILL.md、.zip 技能包或 GitHub 仓库归档）。
   *
   * @param rawUrl 用户提交的 GitHub 仓库地址（支持 owner/repo、tree、blob）、.zip 或 SKILL.md 链接
   * @return 抓取到的远程技能来源
   */
  FetchedSkillSource fetchSource(String rawUrl);

  /**
   * 规范化并抓取远程技能来源，按需经由已启用的出站代理转发。
   *
   * @param rawUrl 用户提交的 GitHub 仓库地址（支持 owner/repo、tree、blob）、.zip 或 SKILL.md 链接
   * @param proxy 可选出站代理配置，null 表示服务端直接出站抓取
   * @return 抓取到的远程技能来源
   */
  default FetchedSkillSource fetchSource(String rawUrl, OutboundProxy proxy) {
    return fetchSource(rawUrl);
  }

  /**
   * 技能抓取可选的出站代理配置（仅服务端解密持有，不输出日志）。
   *
   * @param endpointUrl 已规范化的出站代理根地址（无末尾斜杠）
   * @param bearerToken 代理鉴权 Bearer 令牌
   */
  record OutboundProxy(String endpointUrl, String bearerToken) {
    @Override
    public String toString() {
      return "OutboundProxy[endpointUrl=" + endpointUrl + ", bearerToken=REDACTED]";
    }
  }

  /**
   * 规范化并抓取公开 SKILL.md 文本内容（仅适用于单文件直链场景）。
   *
   * @param rawUrl 用户提交的公开 HTTPS 链接
   * @return 规范化后的源 URL 与抓取到的 UTF-8 文本
   */
  default FetchedSkillUrl fetch(String rawUrl) {
    FetchedSkillSource source = fetchSource(rawUrl);
    if (source instanceof FetchedSkillSource.SingleFile single) {
      return new FetchedSkillUrl(single.normalizedUrl(), single.content());
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  /** 单文件文本抓取结果。 */
  sealed interface FetchedSkillSource
      permits FetchedSkillSource.SingleFile, FetchedSkillSource.Archive {
    /** 规范化后的来源地址。 */
    String canonicalUrl();

    /**
     * 单文件 SKILL.md 抓取结果。
     *
     * @param normalizedUrl 规范化后的实际抓取 URL
     * @param content 校验通过的 UTF-8 文本内容
     */
    record SingleFile(String normalizedUrl, String content) implements FetchedSkillSource {
      @Override
      public String canonicalUrl() {
        return normalizedUrl;
      }
    }

    /**
     * ZIP 技能包或 GitHub 仓库归档抓取结果。
     *
     * @param sourceType 来源识别类型（github_repo 或 zip_url）
     * @param canonicalUrl 规范化后的公开展示地址
     * @param githubOwner GitHub 仓库拥有者（非 GitHub 源为 null）
     * @param githubRepo GitHub 仓库名（非 GitHub 源为 null）
     * @param githubRef GitHub 分支/标签/提交引用（非 GitHub 源为 null）
     * @param subpathFilter 可选子目录过滤路径（无过滤为 ""）
     * @param zipBytes 归档原始 ZIP 字节
     */
    @Builder
    record Archive(
        String sourceType,
        String canonicalUrl,
        String githubOwner,
        String githubRepo,
        String githubRef,
        String subpathFilter,
        byte[] zipBytes)
        implements FetchedSkillSource {
      public Archive {
        subpathFilter = subpathFilter == null ? "" : subpathFilter;
      }
    }
  }

  /**
   * 单文件抓取结果。
   *
   * @param normalizedUrl 规范化后的实际抓取 URL
   * @param content 校验通过的 UTF-8 文本内容
   */
  record FetchedSkillUrl(String normalizedUrl, String content) {}
}
