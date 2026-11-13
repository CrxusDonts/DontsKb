package com.donts.backend.knowledge.contentedit;

import static com.donts.backend.knowledge.contentedit.SemanticOperationsTest.*;
import static org.assertj.core.api.Assertions.*;

import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.util.*;
import org.junit.jupiter.api.Test;

class TableSemanticTest {
  @Test
  void mergePreservesRichChildIdentitiesStylesAndResourcesThenSplitKeepsContentAtTopLeft() {
    var strong =
        node(
            "paragraph",
            "p12",
            Map.of(),
            List.of(new TextNode("加粗", List.of(new EditorMark("bold", null)))));
    var code =
        node(
            "codeBlock",
            "code",
            Map.of("language", "java"),
            List.of(new TextNode("int x = 1;", null)));
    var list =
        node(
            "bulletList",
            "list",
            Map.of(),
            List.of(node("listItem", "item", Map.of(), List.of(p("lp", "列表")))));
    var image =
        TiptapNodes.node(
            "assetImage",
            Map.of(
                "blockId",
                "img",
                "assetId",
                "22222222-2222-4222-8222-222222222222",
                "filename",
                "image.png",
                "mimeType",
                "image/png",
                "size",
                10),
            null,
            null,
            null);
    var base =
        body(
            table(
                row(
                    "r1",
                    cell("c11", Map.of(), p("p11", "A")),
                    cell("c12", Map.of(), strong, code)),
                row(
                    "r2",
                    cell("c21", Map.of(), p("p21", "B"), list),
                    cell("c22", Map.of(), p("p22", "C"), image))));
    var merge =
        compile(
            base,
            Map.of(
                "type",
                "edit_table",
                "blockId",
                "table",
                "action",
                "merge_cells",
                "row",
                0,
                "column",
                0,
                "rowCount",
                2,
                "columnCount",
                2));
    var merged = merge.editor().children().getFirst().children().getFirst().children().getFirst();
    assertThat(merged.blockId()).isEqualTo("c11");
    assertThat(merged.children())
        .extracting(EditorNode::blockId)
        .containsExactly("p11", "p12", "code", "p21", "list", "p22", "img");
    assertThat(merged.children().get(1)).isEqualTo(strong);
    assertThat(merged.children().get(2)).isEqualTo(code);
    assertThat(merged.children().getLast()).isEqualTo(image);
    var split =
        compile(
            merge,
            Map.of(
                "type", "edit_table", "blockId", "table", "action", "split_cell", "cellId", "c11"));
    var rows = split.editor().children().getFirst().children();
    assertThat(rows).hasSize(2);
    assertThat(rows.getFirst().children()).hasSize(2);
    assertThat(rows.getFirst().children().getFirst().children())
        .containsExactlyElementsOf(merged.children());
    assertThat(rows.getLast().children().getLast().children().getFirst().children()).isEmpty();
  }

  @Test
  void rowAndColumnInsertionDeletionAdjustCrossingSpansWithoutLosingExistingData() {
    var base =
        body(
            table(
                row(
                    "r1",
                    cell("span", Map.of("rowspan", 2, "colwidth", List.of(100)), p("a", "跨行")),
                    cell("b", Map.of("colwidth", List.of(200)), p("bp", "B"))),
                row("r2", cell("c", Map.of("colwidth", List.of(200)), p("cp", "C")))));
    var inserted =
        compile(
            base,
            Map.of("type", "edit_table", "blockId", "table", "action", "insert_row", "index", 1),
            Map.of(
                "type", "edit_table", "blockId", "table", "action", "insert_column", "index", 1));
    var table = inserted.editor().children().getFirst();
    assertThat(table.children()).hasSize(3);
    assertThat(TiptapNodes.attributes(table.children().getFirst().children().getFirst()))
        .containsEntry("rowspan", 3);
    var restored =
        compile(
            inserted,
            Map.of("type", "edit_table", "blockId", "table", "action", "delete_row", "index", 1),
            Map.of(
                "type", "edit_table", "blockId", "table", "action", "delete_column", "index", 1));
    assertThat(restored).isEqualTo(base);
  }

  @Test
  void tableHeaderColumnWidthsAlignmentAndCellContentAreAppliedSequentially() {
    var base =
        body(
            table(
                row("r1", cell("a", Map.of(), p("ap", "A")), cell("b", Map.of(), p("bp", "B"))),
                row("r2", cell("c", Map.of(), p("cp", "C")), cell("d", Map.of(), p("dp", "D")))));
    var result =
        compile(
            base,
            Map.of(
                "type",
                "edit_table",
                "blockId",
                "table",
                "action",
                "set_header",
                "cellIds",
                List.of("a", "b"),
                "header",
                true),
            Map.of(
                "type",
                "edit_table",
                "blockId",
                "table",
                "action",
                "set_column_width",
                "column",
                0,
                "width",
                180),
            Map.of(
                "type",
                "edit_table",
                "blockId",
                "table",
                "action",
                "set_cell_alignment",
                "cellId",
                "b",
                "align",
                "center"),
            Map.of(
                "type",
                "edit_table",
                "blockId",
                "table",
                "action",
                "set_cell_content",
                "cellId",
                "d",
                "content",
                List.of(
                    Map.of(
                        "type",
                        "paragraph",
                        "content",
                        List.of(Map.of("type", "text", "text", "更新"))))));
    var rows = result.editor().children().getFirst().children();
    assertThat(rows.getFirst().children())
        .extracting(EditorNode::type)
        .containsOnly(EditorNodeType.TABLE_HEADER);
    assertThat(TiptapNodes.attributes(rows.getFirst().children().getFirst()))
        .containsEntry("colwidth", List.of(180));
    assertThat(TiptapNodes.attributes(rows.getLast().children().getFirst()))
        .containsEntry("colwidth", List.of(180));
    assertThat(TiptapNodes.attributes(rows.getFirst().children().getLast()))
        .containsEntry("align", "center");
    assertThat(result.plainText()).contains("更新").doesNotContain("D");
    assertThat(result)
        .isEqualTo(
            compile(
                base,
                Map.of(
                    "type",
                    "edit_table",
                    "blockId",
                    "table",
                    "action",
                    "set_header",
                    "cellIds",
                    List.of("a", "b"),
                    "header",
                    true),
                Map.of(
                    "type",
                    "edit_table",
                    "blockId",
                    "table",
                    "action",
                    "set_column_width",
                    "column",
                    0,
                    "width",
                    180),
                Map.of(
                    "type",
                    "edit_table",
                    "blockId",
                    "table",
                    "action",
                    "set_cell_alignment",
                    "cellId",
                    "b",
                    "align",
                    "center"),
                Map.of(
                    "type",
                    "edit_table",
                    "blockId",
                    "table",
                    "action",
                    "set_cell_content",
                    "cellId",
                    "d",
                    "content",
                    List.of(
                        Map.of(
                            "type",
                            "paragraph",
                            "content",
                            List.of(Map.of("type", "text", "text", "更新")))))));
  }

  @Test
  void cannotMergeThroughAnExistingSpanOrImplicitlyDeleteTheEntireTable() {
    var base =
        body(
            table(
                row("r1", cell("span", Map.of("colspan", 2), p("p", "跨列"))),
                row("r2", cell("a", Map.of(), p("ap", "A")), cell("b", Map.of(), p("bp", "B")))));
    assertThat(
            draft(
                    base,
                    Map.of(
                        "type",
                        "edit_table",
                        "blockId",
                        "table",
                        "action",
                        "merge_cells",
                        "row",
                        0,
                        "column",
                        1,
                        "rowCount",
                        2,
                        "columnCount",
                        1))
                .issues())
        .anySatisfy(i -> assertThat(i.code()).isEqualTo("TABLE_RANGE_INVALID"));
    var single = body(table(row("r", cell("cell", Map.of(), p("only", "保留")))));
    assertThat(
            draft(
                    single,
                    Map.of(
                        "type",
                        "edit_table",
                        "blockId",
                        "table",
                        "action",
                        "delete_column",
                        "index",
                        0))
                .issues())
        .anySatisfy(i -> assertThat(i.code()).isEqualTo("TABLE_DIMENSIONS_INVALID"));
  }

  static EditorNode cell(String id, Map<String, Object> attrs, EditorNode... children) {
    return node("tableCell", id, attrs, List.of(children));
  }

  static EditorNode row(String id, EditorNode... cells) {
    return node("tableRow", id, Map.of(), List.of(cells));
  }

  static EditorNode table(EditorNode... rows) {
    return node("table", "table", Map.of(), List.of(rows));
  }
}
