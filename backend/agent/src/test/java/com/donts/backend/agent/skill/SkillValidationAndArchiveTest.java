package com.donts.backend.agent.skill;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.skill.SkillArchiveReader;
import com.donts.backend.agent.application.skill.SkillContentValidator;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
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
                new AgentSkillFileInput("references/template.md", "# Template\n")));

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
        () -> SkillContentValidator.validate("# No frontmatter", List.of()),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: InvalidName\ndescription: desc\n---\nbody", List.of()),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: -bad\ndescription: desc\n---\nbody", List.of()),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: ok-name\ndescription: \n---\nbody", List.of()),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            SkillContentValidator.validate(
                "---\nname: ok-name\ndescription: " + "a".repeat(513) + "\n---\nbody", List.of()),
        ErrorCode.INVALID_INPUT);
    assertError(
        () -> SkillContentValidator.validate(VALID_SKILL_MD + "\0", List.of()),
        ErrorCode.INVALID_INPUT);

    for (String badPath :
        List.of(
            "../escape.md",
            "/abs/path.md",
            "dir\\file.md",
            "dir//file.md",
            ".hidden/a.md",
            "a/.env",
            "a/b/c/d/e/too-deep.md",
            "SKILL.md",
            "skill.md",
            "scripts/bin.exe",
            "images/pic.png",
            "README")) {
      assertError(
          () ->
              SkillContentValidator.validate(
                  VALID_SKILL_MD, List.of(new AgentSkillFileInput(badPath, "content"))),
          ErrorCode.INVALID_INPUT);
    }

    assertError(
        () ->
            SkillContentValidator.validate(
                VALID_SKILL_MD,
                List.of(
                    new AgentSkillFileInput("references/a.md", "one"),
                    new AgentSkillFileInput("references/a.md", "two"))),
        ErrorCode.INVALID_INPUT);

    String huge = "x".repeat(SkillContentValidator.MAX_SINGLE_FILE_BYTES + 1);
    assertError(
        () ->
            SkillContentValidator.validate(
                VALID_SKILL_MD, List.of(new AgentSkillFileInput("references/huge.md", huge))),
        ErrorCode.PAYLOAD_TOO_LARGE);

    List<AgentSkillFileInput> tooManyFiles = new ArrayList<>();
    for (int i = 0; i < SkillContentValidator.MAX_ATTACHED_FILES + 1; i++) {
      tooManyFiles.add(new AgentSkillFileInput("references/f" + i + ".md", "ok"));
    }
    assertError(
        () -> SkillContentValidator.validate(VALID_SKILL_MD, tooManyFiles),
        ErrorCode.PAYLOAD_TOO_LARGE);

    List<AgentSkillFileInput> tooLargeTotal = new ArrayList<>();
    String chunk = "a".repeat(120 * 1024);
    for (int i = 0; i < 5; i++) {
      tooLargeTotal.add(new AgentSkillFileInput("references/chunk" + i + ".md", chunk));
    }
    assertError(
        () -> SkillContentValidator.validate(VALID_SKILL_MD, tooLargeTotal),
        ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void readsMarkdownAndZipWithWrapperStrippingAndMacOsJunkIgnored() throws Exception {
    SkillArchiveReader.ImportedSkill md =
        SkillArchiveReader.read(
            "folder/my-skill.md", VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8));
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

    SkillArchiveReader.ImportedSkill zip = SkillArchiveReader.read("bundle.zip", archive);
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
    assertError(() -> SkillArchiveReader.read("slip.zip", slip), ErrorCode.INVALID_INPUT);

    byte[] bomb =
        buildZip(
            Map.of(
                "SKILL.md",
                VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8),
                "references/bomb.txt",
                "A"
                    .repeat(SkillContentValidator.MAX_SINGLE_FILE_BYTES + 1024)
                    .getBytes(StandardCharsets.UTF_8)));
    assertError(() -> SkillArchiveReader.read("bomb.zip", bomb), ErrorCode.PAYLOAD_TOO_LARGE);

    Map<String, byte[]> manyEntries = new LinkedHashMap<>();
    manyEntries.put("SKILL.md", VALID_SKILL_MD.getBytes(StandardCharsets.UTF_8));
    for (int i = 0; i < SkillArchiveReader.MAX_ZIP_ENTRIES + 2; i++) {
      manyEntries.put("references/f" + i + ".md", "x".getBytes(StandardCharsets.UTF_8));
    }
    byte[] many = buildZip(manyEntries);
    assertError(() -> SkillArchiveReader.read("many.zip", many), ErrorCode.PAYLOAD_TOO_LARGE);

    byte[] noSkillMd =
        buildZip(Map.of("references/only.md", "hi".getBytes(StandardCharsets.UTF_8)));
    assertError(() -> SkillArchiveReader.read("missing.zip", noSkillMd), ErrorCode.INVALID_INPUT);

    byte[] oversizedUpload = new byte[SkillArchiveReader.MAX_UPLOAD_BYTES + 1];
    assertError(
        () -> SkillArchiveReader.read("huge.zip", oversizedUpload), ErrorCode.PAYLOAD_TOO_LARGE);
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
