package com.donts.backend.agent.skill;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.skill.SkillArchiveReader;
import com.donts.backend.agent.application.skill.SkillContentValidator;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.DiscoveredArchiveSkill;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.agent.infrastructure.skill.AgentScopeSkillMarkdownParser;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.assertj.core.api.ThrowableAssert;
import org.junit.jupiter.api.Test;

class SkillValidationAndArchiveTest {
  private static final SkillMarkdownParser PARSER = new AgentScopeSkillMarkdownParser();

  private static final String VALID_SKILL_MD =
      """
      ---
      name: custom-brief
      description: 生成简洁会议纪要与行动项清单。
      ---

      # 会议纪要技能

      提取结论、责任人与截止日期。
      """;

  @Test
  void validatesFrontmatterAndSortsAttachedFilesWithDigests() {
    ParsedSkillDocument parsed =
        SkillContentValidator.validate(
            VALID_SKILL_MD,
            List.of(
                new AgentSkillFileInput("scripts/run.py", "print('ok')\n"),
                new AgentSkillFileInput("references/template.md", "# Template\n")),
            PARSER);

    assertThat(parsed.name()).isEqualTo("custom-brief");
    assertThat(parsed.description()).isEqualTo("生成简洁会议纪要与行动项清单。");
    assertThat(parsed.files())
        .extracting(file -> file.path())
        .containsExactly("references/template.md", "scripts/run.py");
    assertThat(parsed.files().getFirst().sha256()).hasSize(64);
  }

  @Test
  void rejectsInvalidFrontmatterNamesPathsExtensionsAndQuotas() {
    assertError(
        () -> SkillContentValidator.validate("# No frontmatter", List.of(), PARSER),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: InvalidName\ndescription: desc\n---\nbody", List.of(), PARSER),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: -bad\ndescription: desc\n---\nbody", List.of(), PARSER),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: ok-name\ndescription: \n---\nbody", List.of(), PARSER),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: ok-name\ndescription: "
                    + "a".repeat(SkillContentValidator.MAX_DESCRIPTION_CHARS + 1)
                    + "\n---\nbody",
                List.of(),
                PARSER),
        ErrorCode.INVALID_INPUT);
    assertError(
        () -> SkillContentValidator.validate(VALID_SKILL_MD + "\0", List.of(), PARSER),
        ErrorCode.INVALID_INPUT);

    for (String badPath :
        List.of(
            "../escape.md",
            "/abs/path.md",
            "dir\\file.md",
            "dir//file.md",
            ".hidden/a.md",
            "a/.env",
            "a/b/c/d/e/f/g/too-deep.md",
            "SKILL.md",
            "skill.md",
            "scripts/bin.exe",
            "images/pic.png",
            "README")) {
      assertError(
          () ->
              SkillContentValidator.validate(
                  VALID_SKILL_MD, List.of(new AgentSkillFileInput(badPath, "content")), PARSER),
          ErrorCode.INVALID_INPUT);
    }

    assertError(
        () ->
            SkillContentValidator.validate(
                VALID_SKILL_MD,
                List.of(
                    new AgentSkillFileInput("references/a.md", "one"),
                    new AgentSkillFileInput("references/a.md", "two")),
                PARSER),
        ErrorCode.INVALID_INPUT);

    String huge = "x".repeat(SkillContentValidator.MAX_SINGLE_FILE_BYTES + 1);
    assertError(
        () ->
            SkillContentValidator.validate(
                VALID_SKILL_MD,
                List.of(new AgentSkillFileInput("references/huge.md", huge)),
                PARSER),
        ErrorCode.PAYLOAD_TOO_LARGE);

    List<AgentSkillFileInput> tooManyFiles = new ArrayList<>();
    for (int i = 0; i < SkillContentValidator.MAX_ATTACHED_FILES + 1; i++) {
      tooManyFiles.add(new AgentSkillFileInput("references/f" + i + ".md", "ok"));
    }
    assertError(
        () -> SkillContentValidator.validate(VALID_SKILL_MD, tooManyFiles, PARSER),
        ErrorCode.PAYLOAD_TOO_LARGE);

    List<AgentSkillFileInput> tooLargeTotal = new ArrayList<>();
    String chunk = "a".repeat(500 * 1024);
    for (int i = 0; i < 21; i++) {
      tooLargeTotal.add(new AgentSkillFileInput("references/chunk" + i + ".md", chunk));
    }
    assertError(
        () -> SkillContentValidator.validate(VALID_SKILL_MD, tooLargeTotal, PARSER),
        ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void acceptsLongDescriptionsNestedMetadataAndDiscoversMultiSkillGitHubArchives()
      throws Exception {
    String longDesc = "Create branded architecture and technical diagrams. ".repeat(20).strip();
    assertThat(longDesc.length()).isGreaterThan(512).isLessThan(2048);
    String diagramSkillMd =
        """
        ---
        name: diagram-design
        description: %s
        license: MIT
        metadata:
          version: "2.6"
        ---

        # Diagram Design
        """
            .formatted(longDesc);

    ParsedSkillDocument parsed =
        SkillContentValidator.validate(
            diagramSkillMd,
            List.of(
                new AgentSkillFileInput("assets/sample.html", "<svg></svg>"),
                new AgentSkillFileInput("assets/icon.svg", "<svg/>"),
                new AgentSkillFileInput("scripts/render.py", "print('ok')")),
            PARSER);
    assertThat(parsed.name()).isEqualTo("diagram-design");
    assertThat(parsed.description()).isEqualTo(longDesc);
    assertThat(parsed.files()).hasSize(3);

    // 模拟 GitHub 仓库下载包（含顶层 wrapper、仓库根目录 .github 图片、嵌套 skills/diagram-design/ 与目录内二进制图）
    Map<String, byte[]> repoZip = new LinkedHashMap<>();
    repoZip.put("diagram-design-main/README.md", "# Repo README".getBytes(StandardCharsets.UTF_8));
    repoZip.put(
        "diagram-design-main/.github/pr-visual-proof/shot.png", new byte[] {(byte) 0x89, 0x50, 0});
    repoZip.put(
        "diagram-design-main/skills/diagram-design/SKILL.md",
        diagramSkillMd.getBytes(StandardCharsets.UTF_8));
    repoZip.put(
        "diagram-design-main/skills/diagram-design/references/style-guide.md",
        "# Style Guide\n".getBytes(StandardCharsets.UTF_8));
    repoZip.put(
        "diagram-design-main/skills/diagram-design/assets/template.html",
        "<html></html>".getBytes(StandardCharsets.UTF_8));
    repoZip.put(
        "diagram-design-main/skills/diagram-design/assets/preview.png",
        new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47, 0});
    byte[] singleSkillRepoBytes = buildZip(repoZip);

    // 本地直接上传 GitHub Download ZIP 也能自动发现嵌套技能
    SkillArchiveReader.ImportedSkill uploadedRepoZip =
        SkillArchiveReader.read("diagram-design-main.zip", singleSkillRepoBytes, PARSER);
    assertThat(uploadedRepoZip.document().name()).isEqualTo("diagram-design");
    assertThat(uploadedRepoZip.document().files())
        .extracting(file -> file.path())
        .containsExactly("assets/template.html", "references/style-guide.md");

    List<DiscoveredArchiveSkill> discoveredSingle =
        SkillArchiveReader.discoverSkillsFromZip(singleSkillRepoBytes, null, true, PARSER);
    assertThat(discoveredSingle).hasSize(1);
    assertThat(discoveredSingle.getFirst().skillPath()).isEqualTo("skills/diagram-design");
    assertThat(discoveredSingle.getFirst().skippedFileCount()).isEqualTo(1);

    // 多技能仓库（含 skills/*、.claude/skills/*、忽略 node_modules）与子路径过滤
    Map<String, byte[]> monoZip = new LinkedHashMap<>();
    monoZip.put(
        "skills-main/skills/alpha/SKILL.md",
        "---\nname: alpha-skill\ndescription: Alpha skill\n---\nBody A"
            .getBytes(StandardCharsets.UTF_8));
    monoZip.put(
        "skills-main/skills/alpha/references/a.md", "A ref".getBytes(StandardCharsets.UTF_8));
    monoZip.put(
        "skills-main/.claude/skills/beta/SKILL.md",
        "---\nname: beta-skill\ndescription: Beta skill\n---\nBody B"
            .getBytes(StandardCharsets.UTF_8));
    monoZip.put(
        "skills-main/node_modules/ignored/SKILL.md",
        "---\nname: ignored-skill\ndescription: Should ignore\n---\nIgnored"
            .getBytes(StandardCharsets.UTF_8));
    byte[] monoBytes = buildZip(monoZip);

    List<DiscoveredArchiveSkill> allMono =
        SkillArchiveReader.discoverSkillsFromZip(monoBytes, null, true, PARSER);
    assertThat(allMono)
        .extracting(DiscoveredArchiveSkill::skillPath)
        .containsExactly(".claude/skills/beta", "skills/alpha");

    List<DiscoveredArchiveSkill> filtered =
        SkillArchiveReader.discoverSkillsFromZip(monoBytes, "skills/alpha", true, PARSER);
    assertThat(filtered)
        .extracting(skill -> skill.document().name())
        .containsExactly("alpha-skill");
  }

  @Test
  void readsMarkdownAndZipWithWrapperStrippingAndMacOsJunkIgnored() throws Exception {
    SkillArchiveReader.ImportedSkill md =
        SkillArchiveReader.read(
            "folder/my-skill.md", VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8), PARSER);
    assertThat(md.sourceKind()).isEqualTo(AgentSkillSourceKind.UPLOAD_MD);
    assertThat(md.sourceRef()).isEqualTo("my-skill.md");
    assertThat(md.document().name()).isEqualTo("custom-brief");

    Map<String, byte[]> zipEntries = new LinkedHashMap<>();
    zipEntries.put("custom-brief/SKILL.md", VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8));
    zipEntries.put(
        "custom-brief/references/guide.md", "# Guide\n".getBytes(StandardCharsets.UTF_8));
    zipEntries.put("__MACOSX/custom-brief/._SKILL.md", new byte[] {0, 1, 2});
    zipEntries.put("custom-brief/.DS_Store", new byte[] {0, 1, 2});
    byte[] archive = buildZip(zipEntries);

    SkillArchiveReader.ImportedSkill zip = SkillArchiveReader.read("bundle.zip", archive, PARSER);
    assertThat(zip.sourceKind()).isEqualTo(AgentSkillSourceKind.UPLOAD_ZIP);
    assertThat(zip.document().name()).isEqualTo("custom-brief");
    assertThat(zip.document().files())
        .extracting(file -> file.path())
        .containsExactly("references/guide.md");
  }

  @Test
  void blocksZipSlipZipBombTooManyEntriesAndMissingSkillMd() throws Exception {
    byte[] slip =
        buildZip(
            Map.of(
                "SKILL.md",
                VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8),
                "../evil.md",
                "bad".getBytes(StandardCharsets.UTF_8)));
    assertError(() -> SkillArchiveReader.read("slip.zip", slip, PARSER), ErrorCode.INVALID_INPUT);

    byte[] bomb =
        buildZip(
            Map.of(
                "SKILL.md",
                VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8),
                "references/bomb.txt",
                "A"
                    .repeat(SkillContentValidator.MAX_SINGLE_FILE_BYTES + 1024)
                    .getBytes(StandardCharsets.UTF_8)));
    assertError(
        () -> SkillArchiveReader.read("bomb.zip", bomb, PARSER), ErrorCode.PAYLOAD_TOO_LARGE);

    Map<String, byte[]> manyEntries = new LinkedHashMap<>();
    manyEntries.put("SKILL.md", VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8));
    for (int i = 0; i < SkillArchiveReader.MAX_ZIP_ENTRIES + 2; i++) {
      manyEntries.put("references/f" + i + ".md", "x".getBytes(StandardCharsets.UTF_8));
    }
    byte[] many = buildZip(manyEntries);
    assertError(
        () -> SkillArchiveReader.read("many.zip", many, PARSER), ErrorCode.PAYLOAD_TOO_LARGE);

    byte[] noSkillMd =
        buildZip(Map.of("references/only.md", "hi".getBytes(StandardCharsets.UTF_8)));
    assertError(
        () -> SkillArchiveReader.read("missing.zip", noSkillMd, PARSER), ErrorCode.INVALID_INPUT);

    byte[] oversizedUpload = new byte[SkillArchiveReader.MAX_UPLOAD_BYTES + 1];
    assertError(
        () -> SkillArchiveReader.read("huge.zip", oversizedUpload, PARSER),
        ErrorCode.PAYLOAD_TOO_LARGE);
  }

  private static byte[] buildZip(Map<String, byte[]> files) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(out)) {
      for (Map.Entry<String, byte[]> entry : files.entrySet()) {
        zip.putNextEntry(new ZipEntry(entry.getKey()));
        zip.write(entry.getValue());
        zip.closeEntry();
      }
    }
    return out.toByteArray();
  }

  private static void assertError(ThrowableAssert.ThrowingCallable action, ErrorCode expected) {
    assertThatThrownBy(action)
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(expected);
  }
}
