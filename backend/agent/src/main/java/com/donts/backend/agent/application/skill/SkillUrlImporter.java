package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlCandidate;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.application.skill.dto.DiscoveredArchiveSkill;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 远程技能 URL 抓取、GitHub 归档候选发现与导入前校验协作者（非 Spring Bean，由 {@link AgentSkills} 持有）。
 */
@RequiredArgsConstructor
final class SkillUrlImporter {
  /**
   * 技能来源引用文本最大长度限制。
   */
  private static final int MAX_SOURCE_REF_LENGTH = 512;

  /**
   * GitHub 仓库未指定分支或标签时使用的默认引用名。
   */
  private static final String DEFAULT_GITHUB_REF = "HEAD";

  /**
   * 公开单文件链接对应的来源类型标识。
   */
  private static final String SOURCE_TYPE_DIRECT_URL = "direct_url";

  /**
   * 只读内置技能目录，用于检测保留技能名冲突。
   */
  private final BuiltInSkillCatalog builtIns;

  /**
   * 用户技能查询存储，用于标记已安装技能状态。
   */
  private final AgentSkillStore store;

  /**
   * 受 SSRF 防护的公开链接抓取器。
   */
  private final SkillUrlFetcher urlFetcher;

  /**
   * 可选工具服务配置，用于解析账号已启用的出站代理。
   */
  private final ToolServiceConnections toolServices;

  /**
   * 技能 SKILL.md frontmatter 解析端口。
   */
  private final SkillMarkdownParser markdownParser;

  /**
   * 解析公开 HTTPS SKILL.md、.zip 或 GitHub 仓库中包含的可安装技能列表（不落库）。
   *
   * @param ownerId 可信当前账号标识
   * @param url 公开技能链接或 GitHub 仓库地址
   * @return 可安装候选技能检查结果
   */
  AgentSkillUrlInspection inspectUrl(String ownerId, String url) {
    // 1. 通过可选出站代理拉取远端源文件或归档，并收集当前账号已安装技能名。
    SkillUrlFetcher.FetchedSkillSource fetched = fetchSkillSource(ownerId, url);
    Set<String> installedNames = new LinkedHashSet<>();
    for (AgentSkillSummary summary : store.listSummariesByOwner(ownerId)) {
      installedNames.add(summary.name());
    }

    // 2. 按单文件或归档分支解析并校验候选技能目录。
    String sourceType;
    List<DiscoveredArchiveSkill> discovered;
    if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.SingleFile single) {
      sourceType = SOURCE_TYPE_DIRECT_URL;
      ParsedSkillDocument parsed =
          SkillContentValidator.validate(single.content(), List.of(), markdownParser);
      discovered =
          List.of(
              new DiscoveredArchiveSkill("", parsed, 0, SkillContentValidator.totalBytes(parsed)));
    } else if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.Archive archive) {
      sourceType = archive.sourceType();
      discovered =
          SkillArchiveReader.discoverSkillsFromZip(
              archive.zipBytes(), archive.subpathFilter(), true, markdownParser);
    } else {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 3. 投影每个候选技能的安装状态与内置保留名冲突状态。
    List<AgentSkillUrlCandidate> candidates = new ArrayList<>(discovered.size());
    for (DiscoveredArchiveSkill item : discovered) {
      ParsedSkillDocument doc = item.document();
      AgentSkillUrlCandidate candidate =
          AgentSkillUrlCandidate.builder()
              .skillPath(item.skillPath())
              .name(doc.name())
              .description(doc.description())
              .fileCount(doc.files().size())
              .totalBytes(item.totalBytes())
              .skippedFileCount(item.skippedFileCount())
              .alreadyInstalled(installedNames.contains(doc.name()))
              .conflictWithBuiltIn(builtIns.isReservedName(doc.name()))
              .build();
      candidates.add(candidate);
    }
    return new AgentSkillUrlInspection(sourceType, fetched.canonicalUrl(), candidates);
  }

  /**
   * 在事务外完成远端抓取、目标目录筛选与技能正文校验，产出待持久化的规范化结果。
   *
   * @param ownerId 可信当前账号标识
   * @param url 公开技能链接或 GitHub 仓库地址
   * @param skillPath 多技能仓库中指定安装的技能相对目录，单技能源可为空
   * @return 校验通过的技能文档与截断后的来源引用
   */
  PreparedUrlImport prepareImport(String ownerId, String url, String skillPath) {
    String requestedPath = normalizeOptionalSkillPath(skillPath);
    SkillUrlFetcher.FetchedSkillSource fetched = fetchSkillSource(ownerId, url);
    if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.SingleFile single) {
      if (StringUtils.isNotEmpty(requestedPath)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      ParsedSkillDocument parsed =
          SkillContentValidator.validate(single.content(), List.of(), markdownParser);
      String sourceRef = StringUtils.truncate(single.normalizedUrl(), MAX_SOURCE_REF_LENGTH);
      return new PreparedUrlImport(parsed, sourceRef);
    }
    if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.Archive archive) {
      DiscoveredArchiveSkill selected = selectArchiveSkillFromZip(archive, requestedPath);
      String rawSourceRef = buildArchiveSourceRef(archive, selected.skillPath());
      String sourceRef = StringUtils.truncate(rawSourceRef, MAX_SOURCE_REF_LENGTH);
      return new PreparedUrlImport(selected.document(), sourceRef);
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  private SkillUrlFetcher.FetchedSkillSource fetchSkillSource(String ownerId, String url) {
    SkillUrlFetcher.OutboundProxy proxy = resolveOutboundProxy(ownerId);
    return proxy == null ? urlFetcher.fetchSource(url) : urlFetcher.fetchSource(url, proxy);
  }

  private SkillUrlFetcher.OutboundProxy resolveOutboundProxy(String ownerId) {
    if (toolServices == null) {
      return null;
    }
    Optional<ToolServiceConnection> connection =
        toolServices.current(ownerId, ToolServiceProvider.OUTBOUND_PROXY);
    if (connection.isEmpty()) {
      return null;
    }
    ToolServiceConnection proxy = connection.get();
    return new SkillUrlFetcher.OutboundProxy(proxy.endpointUrl(), proxy.apiKey());
  }

  private DiscoveredArchiveSkill selectArchiveSkillFromZip(
      SkillUrlFetcher.FetchedSkillSource.Archive archive, String requestedPath) {
    if (requestedPath != null) {
      String baseFilter = archive.subpathFilter();
      if (!baseFilter.isEmpty()
          && !requestedPath.equals(baseFilter)
          && !requestedPath.startsWith(baseFilter + "/")) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      List<DiscoveredArchiveSkill> matched =
          SkillArchiveReader.discoverSkillsFromZip(
              archive.zipBytes(), requestedPath, true, true, markdownParser);
      return selectArchiveSkill(matched, requestedPath);
    }
    List<DiscoveredArchiveSkill> discovered =
        SkillArchiveReader.discoverSkillsFromZip(
            archive.zipBytes(), archive.subpathFilter(), true, markdownParser);
    return selectArchiveSkill(discovered, null);
  }

  private static DiscoveredArchiveSkill selectArchiveSkill(
      List<DiscoveredArchiveSkill> discovered, String requestedPath) {
    if (requestedPath == null) {
      if (discovered.size() != 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return discovered.getFirst();
    }
    for (DiscoveredArchiveSkill item : discovered) {
      if (item.skillPath().equals(requestedPath)) {
        return item;
      }
    }
    throw new BusinessException(ErrorCode.NOT_FOUND);
  }

  private static String buildArchiveSourceRef(
      SkillUrlFetcher.FetchedSkillSource.Archive archive, String selectedPath) {
    if (archive.githubOwner() != null && archive.githubRepo() != null) {
      String base = "https://github.com/" + archive.githubOwner() + "/" + archive.githubRepo();
      String ref = StringUtils.defaultIfBlank(archive.githubRef(), DEFAULT_GITHUB_REF);
      if (StringUtils.isEmpty(selectedPath)) {
        return DEFAULT_GITHUB_REF.equals(ref) ? base : base + "/tree/" + ref;
      }
      return base + "/tree/" + ref + "/" + selectedPath;
    }
    return archive.canonicalUrl();
  }

  private static String normalizeOptionalSkillPath(String rawPath) {
    if (rawPath == null) {
      return null;
    }
    return StringUtils.strip(rawPath.strip(), "/");
  }

  /**
   * 远程 URL 抓取与校验后的待持久化技能载荷。
   *
   * @param document 校验通过的规范化技能文档
   * @param sourceRef 截断到上限的规范来源引用链接
   */
  record PreparedUrlImport(ParsedSkillDocument document, String sourceRef) {}
}
