package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import org.springframework.stereotype.Component;

/**
 * 随包发布的只读内置 Agent Skills 目录；显式清单加载以保证 fat JAR 下完全确定性。
 */
@Component
public class BuiltInSkillCatalog {
  /** 内置技能稳定标识前缀。 */
  public static final String ID_PREFIX = "builtin:";

  /** 显式注册的内置技能资源清单（按固定展示顺序）。 */
  private static final List<BuiltInSpec> MANIFEST =
      List.of(
          new BuiltInSpec("knowledge-synthesis", List.of()),
          new BuiltInSpec("data-analysis-chart", List.of("references/chart-style.md")),
          new BuiltInSpec("technical-writing", List.of()));

  /** 按固定顺序保存的内置技能列表。 */
  private final List<AgentSkillDetail> ordered;

  /** 按稳定 ID 索引的内置技能映射。 */
  private final Map<String, AgentSkillDetail> byId;

  /** 按技能名称索引的内置技能映射。 */
  private final Map<String, AgentSkillDetail> byName;

  public BuiltInSkillCatalog(SkillMarkdownParser parser) {
    Objects.requireNonNull(parser, "SkillMarkdownParser is required");
    List<AgentSkillDetail> loaded = new ArrayList<>(MANIFEST.size());
    Map<String, AgentSkillDetail> idMap = new LinkedHashMap<>();
    Map<String, AgentSkillDetail> nameMap = new LinkedHashMap<>();
    for (BuiltInSpec spec : MANIFEST) {
      AgentSkillDetail skill = loadSkill(spec, parser);
      loaded.add(skill);
      idMap.put(skill.id(), skill);
      nameMap.put(skill.name(), skill);
    }
    this.ordered = List.copyOf(loaded);
    this.byId = Map.copyOf(idMap);
    this.byName = Map.copyOf(nameMap);
  }

  public List<AgentSkillDetail> all() {
    return ordered;
  }

  public Optional<AgentSkillDetail> findById(String id) {
    if (id == null) {
      return Optional.empty();
    }
    return Optional.ofNullable(byId.get(id));
  }

  public Optional<AgentSkillDetail> findByName(String name) {
    if (name == null) {
      return Optional.empty();
    }
    return Optional.ofNullable(byName.get(name));
  }

  public boolean isReservedName(String name) {
    return name != null && byName.containsKey(name);
  }

  public static boolean isBuiltInId(String id) {
    return id != null && id.startsWith(ID_PREFIX);
  }

  private static AgentSkillDetail loadSkill(BuiltInSpec spec, SkillMarkdownParser parser) {
    String base = "/agent-skills/" + spec.name() + "/";
    String skillMd = readResource(base + "SKILL.md");
    List<AgentSkillFileInput> fileInputs = new ArrayList<>(spec.filePaths().size());
    for (String relPath : spec.filePaths()) {
      String content = readResource(base + relPath);
      fileInputs.add(new AgentSkillFileInput(relPath, content));
    }
    ParsedSkillDocument parsed = SkillContentValidator.validate(skillMd, fileInputs, parser);
    if (!spec.name().equals(parsed.name())) {
      throw new IllegalStateException(
          "Built-in skill frontmatter name mismatch: expected "
              + spec.name()
              + " but got "
              + parsed.name());
    }
    return AgentSkillDetail.builder()
        .id(ID_PREFIX + parsed.name())
        .name(parsed.name())
        .description(parsed.description())
        .builtin(true)
        .enabled(true)
        .sourceKind(AgentSkillSourceKind.BUILTIN.getCode())
        .sourceRef(null)
        .fileCount(parsed.files().size())
        .skillMd(parsed.skillMd())
        .files(parsed.files())
        .revision(1L)
        .createdAt(null)
        .updatedAt(null)
        .build();
  }

  private static String readResource(String classpathLocation) {
    try (InputStream stream = BuiltInSkillCatalog.class.getResourceAsStream(classpathLocation)) {
      if (stream == null) {
        throw new IllegalStateException(
            "Missing bundled agent skill resource: " + classpathLocation);
      }
      return SkillContentValidator.decodeUtf8Strict(stream.readAllBytes());
    } catch (IOException failed) {
      throw new IllegalStateException(
          "Failed to read bundled agent skill resource: " + classpathLocation, failed);
    }
  }

  /**
   * 随包内置技能资源声明。
   *
   * @param name 技能目录与名称
   * @param filePaths 附带文件相对路径列表
   */
  private record BuiltInSpec(String name, List<String> filePaths) {}
}
