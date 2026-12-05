package com.donts.backend.agent.infrastructure.engine.sandbox;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.EXECUTE;

import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.tool.ToolCallParam;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * 负责沙箱工具参数中的路径/命令提取、只读目录保护检查以及冻结技能路径的兜底懒挂载解析。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class SandboxSkillPathResolver {
  /**
   * 文件路径字段名。
   */
  static final String FIELD_PATH = "path";

  /**
   * 匹配命令或路径参数中引用的沙箱技能目录段。
   */
  private static final Pattern SKILL_PATH_PATTERN =
      Pattern.compile("/home/user/workspace/skills/([^\\s\"'`;|&<>]+)");

  /**
   * 合法技能名模式（拒绝前导点与路径分隔符）。
   */
  private static final Pattern SAFE_SKILL_NAME = Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9._-]*");

  /**
   * 按名称索引所有含附带文件且可按需挂载的冻结技能。
   *
   * @param frozenSkills 任务冻结技能列表
   * @return 不可变技能名到冻结技能映射
   */
  static Map<String, FrozenSkill> indexMountableSkills(List<FrozenSkill> frozenSkills) {
    Map<String, FrozenSkill> map = new LinkedHashMap<>();
    for (FrozenSkill item : frozenSkills) {
      if (item != null && item.hasFiles() && StringUtils.isNotBlank(item.name())) {
        map.put(item.name().strip(), item);
      }
    }
    return Map.copyOf(map);
  }

  /**
   * 扫描 {@code execute} 命令与 {@code read_file} 路径中引用的 {@code /home/user/workspace/skills/<name>}；
   * 仅对冻结且含附带文件的合法技能名触发同步补挂，严格忽略路径穿越（如 {@code ..}）与未冻结名称。
   *
   * @param toolName 当前工具名
   * @param input 工具入参
   * @param sandbox 按需沙箱门面
   * @param mountableSkills 冻结且含附带文件的技能索引
   */
  static void ensureReferencedSkillsMounted(
      String toolName,
      Map<String, Object> input,
      DemandSandbox sandbox,
      Map<String, FrozenSkill> mountableSkills) {
    if (sandbox == null || input == null || CollectionUtils.isEmpty(mountableSkills)) {
      return;
    }
    String rawText =
        EXECUTE.getCode().equals(toolName) ? extractCommand(input) : extractReadPath(input);
    if (StringUtils.isBlank(rawText)) {
      return;
    }
    Set<String> matched = extractSafeReferencedSkillNames(rawText, mountableSkills.keySet());
    for (String skillName : matched) {
      sandbox.ensureSkillMounted(skillName);
    }
  }

  /**
   * 从命令或路径文本中提取受控的沙箱技能名集合，自动过滤含 {@code ..} 越级或不在允许列表中的路径。
   *
   * @param rawText 命令或路径原文
   * @param allowedNames 冻结且允许挂载的技能名集合
   * @return 合法的技能名有序集合
   */
  static Set<String> extractSafeReferencedSkillNames(String rawText, Set<String> allowedNames) {
    if (StringUtils.isBlank(rawText) || CollectionUtils.isEmpty(allowedNames)) {
      return Set.of();
    }
    Set<String> names = new LinkedHashSet<>();
    Matcher matcher = SKILL_PATH_PATTERN.matcher(rawText);
    while (matcher.find()) {
      String tail = matcher.group(1);
      if (StringUtils.isEmpty(tail) || containsTraversalSegment(tail)) {
        continue;
      }
      String candidate = StringUtils.substringBefore(tail, "/");
      if (SAFE_SKILL_NAME.matcher(candidate).matches() && allowedNames.contains(candidate)) {
        names.add(candidate);
      }
    }
    return Set.copyOf(names);
  }

  /**
   * 提取 {@code read_file} 常见路径别名字段中的非空白路径文本。
   *
   * @param input 工具入参映射
   * @return 去除首尾空白的路径或空
   */
  static String extractReadPath(Map<String, Object> input) {
    if (input == null) {
      return null;
    }
    for (String key : List.of(FIELD_PATH, "file_path", "filePath")) {
      if (input.get(key) instanceof String path && StringUtils.isNotBlank(path)) {
        return path.strip();
      }
    }
    return null;
  }

  /**
   * 检查写/改工具调用的参数是否指向只读保护目录（{@code inputs/} 或 {@code skills/}）。
   *
   * @param parameter 工具调用参数
   * @return 命中只读保护目录返回 {@code true}
   */
  static boolean targetsReadOnlyDirectory(ToolCallParam parameter) {
    if (parameter.getInput() == null) {
      return false;
    }
    for (Map.Entry<String, Object> argument : parameter.getInput().entrySet()) {
      if (argument.getKey().toLowerCase(Locale.ROOT).contains(FIELD_PATH)
          && argument.getValue() instanceof String path) {
        String relative = WorkspacePaths.relative(path);
        if (relative.equals("inputs")
            || relative.startsWith("inputs/")
            || relative.equals("skills")
            || relative.startsWith("skills/")) {
          return true;
        }
      }
    }
    return false;
  }

  private static String extractCommand(Map<String, Object> input) {
    Object raw = input.get("command");
    if (raw instanceof String cmd && StringUtils.isNotBlank(cmd)) {
      return cmd;
    }
    Object alias = input.get("cmd");
    return alias instanceof String cmd && StringUtils.isNotBlank(cmd) ? cmd : null;
  }

  private static boolean containsTraversalSegment(String tail) {
    if (tail.contains("\\")) {
      return true;
    }
    String[] segments = tail.split("/");
    for (String segment : segments) {
      if ("..".equals(segment) || ".".equals(segment)) {
        return true;
      }
    }
    return false;
  }
}
