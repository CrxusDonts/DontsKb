package com.donts.backend.knowledge.editor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableCellNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableRowNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class NodeBehaviorGroupsTest {
  @Test
  void typedConstructorsOwnTheirLocalStructureWithoutDocumentValidation() {
    ParagraphNode paragraph = new ParagraphNode("paragraph", List.of());
    assertThatThrownBy(() -> new HeadingNode("heading", 2, List.of(paragraph)))
        .isInstanceOf(BusinessException.class);

    TextNode styled = new TextNode("代码", List.of(new EditorMark("bold", null)));
    CodeBlockAttributes attributes =
        new CodeBlockAttributes(
            FieldValue.of("code"),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent());
    assertThatThrownBy(() -> new CodeBlockNode(attributes, null, List.of(styled), null))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void tableOwnsSpanCoverageAndColumnWidthConsistency() {
    TableRowNode first = row("r1", cell("a", 2, List.of(100)), cell("b", 1, List.of(200)));
    TableRowNode second = row("r2", cell("c", 1, List.of(200)));
    TableNode valid = new TableNode(block("table"), null, List.of(first, second), null);
    assertThat(valid.children()).hasSize(2);

    TableRowNode mismatched = row("r3", cell("d", 1, List.of(201)));
    assertThatThrownBy(
            () -> new TableNode(block("bad-width"), null, List.of(first, mismatched), null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> new TableNode(block("bad-span"), null, List.of(first), null))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void typedFieldsPreserveAbsenceNullAndRejectScalarCoercion() {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put("blockId", "heading");
    attrs.put("textAlign", null);
    HeadingNode heading = (HeadingNode) TiptapNodes.node("heading", attrs, null, null, List.of());
    assertThat(heading.attributes().level().present()).isFalse();
    assertThat(heading.attributes().textAlign().present()).isTrue();
    assertThat(heading.attributes().textAlign().value()).isNull();
    assertThat(TiptapNodes.attributes(heading)).isEqualTo(attrs);
    assertThat(heading.content()).isNull();
    assertThat(heading.marks()).isEmpty();

    attrs.put("level", 2.0);
    assertThatThrownBy(() -> TiptapNodes.node("heading", attrs, null, null, null))
        .isInstanceOf(BusinessException.class);
    attrs.put("level", null);
    assertThatThrownBy(() -> TiptapNodes.node("heading", attrs, null, null, null))
        .isInstanceOf(BusinessException.class);
    // 可变Number不能在构造后改变已验证的比例，即使通过Java直接构造也必须拒绝。
    assertThatThrownBy(
            () ->
                new ColumnsAttributes(
                    FieldValue.of("mutable-ratio"),
                    FieldValue.of(List.<Number>of(new AtomicInteger(50), 50))))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void mediaOwnsTextBudgetProjectionAndLocalResourceDeclaration() {
    String assetId = "00000000-0000-4000-8000-000000000001";
    AssetImageNode image =
        (AssetImageNode)
            TiptapNodes.node(
                "assetImage",
                Map.of(
                    "blockId",
                    "image",
                    "assetId",
                    assetId,
                    "filename",
                    "图片.png",
                    "mimeType",
                    "image/png",
                    "size",
                    12,
                    "alt",
                    "替代说明"),
                null,
                null,
                null);
    StringBuilder text = new StringBuilder();
    image.appendPlainText(text);
    assertThat(text.toString()).isEqualTo("替代说明");
    assertThat(image.ownTextLength()).isEqualTo("图片.png".length() + "替代说明".length());
    assertThat(image.localAssetReferences())
        .singleElement()
        .satisfies(
            reference -> {
              assertThat(reference.assetId()).isEqualTo(assetId);
              assertThat(reference.blockId()).isEqualTo("image");
              assertThat(reference.usage()).isEqualTo(EditorAssetUsage.IMAGE);
              assertThat(reference.size()).isEqualTo(12L);
            });
  }

  private static BlockAttributes block(String id) {
    return new BlockAttributes(FieldValue.of(id));
  }

  private static TableRowNode row(String id, EditorNode... cells) {
    return new TableRowNode(block(id), null, List.of(cells), null);
  }

  private static TableCellNode cell(String id, int rowspan, List<Integer> widths) {
    CellAttributes attrs =
        new CellAttributes(
            FieldValue.of(id),
            FieldValue.absent(),
            FieldValue.of(rowspan),
            FieldValue.of(widths),
            FieldValue.absent());
    return new TableCellNode(attrs, null, List.of(new ParagraphNode(id + "-p", List.of())), null);
  }
}
