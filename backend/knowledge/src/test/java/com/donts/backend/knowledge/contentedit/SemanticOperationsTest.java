package com.donts.backend.knowledge.contentedit;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.draft.DraftOperations;
import com.donts.backend.knowledge.api.edit.*;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentdraft.ContentDrafts;
import com.donts.backend.knowledge.application.contentedit.ContentEditCompiler;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class SemanticOperationsTest {
  @Test
  void formatsOnlyMatchedTextAcrossMarksAndPreservesSurroundingStyles() {
    var italic = new EditorMark("italic", null);
    var bold = new EditorMark("bold", null);
    var base =
        body(
            new ParagraphNode(
                "p",
                List.of(
                    new TextNode("前he", List.of(italic)), new TextNode("llo后", List.of(bold)))));
    var result =
        compile(
            base,
            Map.of(
                "type",
                "format_text",
                "blockId",
                "p",
                "text",
                "hello",
                "expectedOccurrences",
                1,
                "addMarks",
                List.of(Map.of("type", "underline")),
                "removeMarks",
                List.of()));
    var parts = result.editor().children().getFirst().children();
    assertThat(parts).extracting(EditorNode::text).containsExactly("前", "he", "llo", "后");
    assertThat(parts.get(0).styles()).containsExactly(italic);
    assertThat(parts.get(1).styles())
        .extracting(EditorMark::type)
        .containsExactly("italic", "underline");
    assertThat(parts.get(2).styles())
        .extracting(EditorMark::type)
        .containsExactly("bold", "underline");
    assertThat(parts.get(3).styles()).containsExactly(bold);
    assertThat(base.editor().children().getFirst().children()).hasSize(2);
  }

  @Test
  void rejectsAmbiguousMatchesAndCannotFormatAcrossInlineAtomsOrCodeConflicts() {
    var base =
        body(
            new ParagraphNode(
                "p",
                List.of(
                    new TextNode("ab", null),
                    TiptapNodes.node("hardBreak", null, null, null, null),
                    new TextNode("cd", null))));
    var failed =
        draft(
            base,
            Map.of(
                "type",
                "format_text",
                "blockId",
                "p",
                "text",
                "bc",
                "expectedOccurrences",
                1,
                "addMarks",
                List.of(Map.of("type", "bold"))));
    assertThat(failed.issues())
        .anySatisfy(i -> assertThat(i.code()).isEqualTo("TEXT_MATCH_MISMATCH"));
    var styled =
        body(
            new ParagraphNode(
                "p", List.of(new TextNode("原样", List.of(new EditorMark("italic", null))))));
    var conflict =
        draft(
            styled,
            Map.of(
                "type",
                "format_text",
                "blockId",
                "p",
                "text",
                "原样",
                "addMarks",
                List.of(Map.of("type", "code"))));
    assertThat(conflict.issues())
        .anySatisfy(i -> assertThat(i.code()).isEqualTo("FORMAT_CONFLICT"));
    assertThat(
            draft(
                    styled,
                    Map.of(
                        "type",
                        "format_text",
                        "blockId",
                        "p",
                        "text",
                        "原样",
                        "expectedOccurrences",
                        2,
                        "addMarks",
                        List.of(Map.of("type", "bold"))))
                .issues())
        .isNotEmpty();
  }

  @Test
  void convertsWrapsAndUnwrapsWithoutReplacingOriginalBlockIdentities() {
    var original = body(p("a", "保留A"), p("b", "保留B"), p("untouched", "其他"));
    var changed =
        compile(
            original,
            Map.of("type", "convert_block", "blockId", "a", "kind", "heading", "level", 3),
            Map.of(
                "type",
                "wrap_blocks",
                "blockIds",
                List.of("a", "b"),
                "kind",
                "details",
                "summary",
                "重点"));
    var wrapper = changed.editor().children().getFirst();
    assertThat(wrapper.type()).isEqualTo(EditorNodeType.DETAILS);
    assertThat(wrapper.children().getLast().children())
        .extracting(EditorNode::blockId)
        .containsExactly("a", "b");
    assertThat(changed.editor().children().getLast())
        .isEqualTo(original.editor().children().getLast());
    var unwrapped = compile(changed, Map.of("type", "unwrap_block", "blockId", wrapper.blockId()));
    assertThat(unwrapped.editor().children())
        .extracting(EditorNode::blockId)
        .containsExactly(wrapper.children().getFirst().blockId(), "a", "b", "untouched");
    assertThat(unwrapped.editor().children().getFirst().children())
        .extracting(EditorNode::text)
        .containsExactly("重点");
    assertThat(unwrapped.editor().children().get(1).type()).isEqualTo(EditorNodeType.HEADING);
  }

  @Test
  void convertingTaskListsPreservesItemsAndReportsDiscardedCheckedState() {
    var item = node("taskItem", "item", Map.of("checked", true), List.of(p("p", "任务")));
    var base = body(node("taskList", "list", Map.of(), List.of(item)));
    var prepared =
        draft(
            base,
            Map.of(
                "type",
                "edit_list",
                "blockId",
                "list",
                "action",
                "convert",
                "kind",
                "orderedList",
                "start",
                4));
    assertThat(prepared.issues()).isEmpty();
    assertThat(prepared.warnings())
        .anySatisfy(w -> assertThat(w.code()).isEqualTo("TASK_CHECKED_STATE_REMOVED"));
    var after = apply(base, prepared).editor().children().getFirst();
    assertThat(after.type()).isEqualTo(EditorNodeType.ORDERED_LIST);
    assertThat(after.children().getFirst().blockId()).isEqualTo("item");
    assertThat(after.children().getFirst().children()).containsExactly(p("p", "任务"));
    assertThat(TiptapNodes.attributes(after)).containsEntry("start", 4);
  }

  @Test
  void reducingColumnsRequiresCompleteContentMappingAndStableGeneratedIds() {
    var columns =
        node(
            "columns",
            "cols",
            Map.of("ratios", List.of(34, 33, 33)),
            List.of(
                node("column", "c1", Map.of(), List.of(p("p1", "一"))),
                node("column", "c2", Map.of(), List.of(p("p2", "二"))),
                node("column", "c3", Map.of(), List.of(p("p3", "三")))));
    var base = body(columns);
    assertThat(
            draft(
                    base,
                    Map.of(
                        "type",
                        "edit_columns",
                        "blockId",
                        "cols",
                        "action",
                        "repartition",
                        "ratios",
                        List.of(60, 40)))
                .issues())
        .anySatisfy(i -> assertThat(i.code()).isEqualTo("COLUMNS_CONTENT_MAPPING_REQUIRED"));
    var command =
        Map.of(
            "type",
            "edit_columns",
            "blockId",
            "cols",
            "action",
            "repartition",
            "columns",
            List.of(List.of("p1", "p3"), List.of("p2")),
            "ratios",
            List.of(60, 40));
    var first = compile(base, command);
    var repeat = compile(base, command);
    assertThat(first).isEqualTo(repeat);
    assertThat(first.editor().children().getFirst().children().getFirst().children())
        .extracting(EditorNode::blockId)
        .containsExactly("p1", "p3");
    assertThat(first.plainText()).contains("一", "二", "三");
  }

  @Test
  void listIndentOutdentInsertionAndCheckedStateKeepOriginalRichSubtrees() {
    var first = node("listItem", "item1", Map.of(), List.of(p("p1", "原一")));
    var second = node("listItem", "item2", Map.of(), List.of(p("p2", "原二")));
    var base = body(node("bulletList", "list", Map.of(), List.of(first, second)));
    var indented =
        compile(
            base,
            Map.of(
                "type",
                "edit_list",
                "blockId",
                "list",
                "action",
                "indent_item",
                "itemId",
                "item2"));
    var nested = indented.editor().children().getFirst().children().getFirst().children().getLast();
    assertThat(nested.children()).containsExactly(second);
    assertThat(
            compile(
                indented,
                Map.of(
                    "type",
                    "edit_list",
                    "blockId",
                    nested.blockId(),
                    "action",
                    "outdent_item",
                    "itemId",
                    "item2")))
        .isEqualTo(base);
    var inserted =
        compile(
            base,
            Map.of(
                "type",
                "edit_list",
                "blockId",
                "list",
                "action",
                "insert_item",
                "index",
                1,
                "text",
                "新项目"));
    assertThat(inserted.editor().children().getFirst().children()).hasSize(3);
    assertThat(inserted.editor().children().getFirst().children().getLast()).isEqualTo(second);
    var task =
        body(
            node(
                "taskList",
                "tasks",
                Map.of(),
                List.of(
                    node("taskItem", "task", Map.of("checked", false), List.of(p("tp", "任务"))))));
    var checked =
        compile(
            task,
            Map.of(
                "type",
                "edit_list",
                "blockId",
                "tasks",
                "action",
                "set_checked",
                "itemId",
                "task",
                "checked",
                true));
    assertThat(TiptapNodes.attributes(checked.editor().children().getFirst().children().getFirst()))
        .containsEntry("checked", true);
  }

  @Test
  void convertingTheSameOrderedListDoesNotResetItsExistingStartOrNumberingStyle() {
    var base =
        body(
            node(
                "orderedList",
                "list",
                Map.of("start", 8, "type", "a"),
                List.of(node("listItem", "item", Map.of(), List.of(p("p", "保留"))))));
    var converted =
        compile(
            base,
            Map.of(
                "type",
                "edit_list",
                "blockId",
                "list",
                "action",
                "convert",
                "kind",
                "orderedList"));
    assertThat(converted).isEqualTo(base);
    assertThat(
            draft(
                    base,
                    Map.of(
                        "type",
                        "edit_list",
                        "blockId",
                        "list",
                        "action",
                        "convert",
                        "kind",
                        "orderedList",
                        "madeUp",
                        true))
                .issues())
        .anySatisfy(i -> assertThat(i.code()).isEqualTo("UNKNOWN_FIELD"));
  }

  @Test
  void settingTaskCheckedStateRequiresAnExplicitBoolean() {
    var base =
        body(
            node(
                "taskList",
                "list",
                Map.of(),
                List.of(node("taskItem", "item", Map.of("checked", true), List.of(p("p", "待办"))))));
    assertThat(
            draft(
                    base,
                    Map.of(
                        "type",
                        "edit_list",
                        "blockId",
                        "list",
                        "action",
                        "set_checked",
                        "itemId",
                        "item"))
                .issues())
        .anySatisfy(issue -> assertThat(issue.code()).isEqualTo("INVALID_ARGUMENT"));
  }

  @Test
  void outdentNonFinalItemPreservesReadingOrderIdentitiesAndMarks() {
    var marked =
        new ParagraphNode(
            "b-text", List.of(new TextNode("B", List.of(new EditorMark("bold", null)))));
    var b = node("listItem", "b", Map.of(), List.of(marked));
    var c = node("listItem", "c", Map.of(), List.of(p("c-text", "C")));
    var nested = node("bulletList", "nested", Map.of(), List.of(b, c));
    var a = node("listItem", "a", Map.of(), List.of(p("a-text", "A"), nested, p("trailing", "T")));
    var d = node("listItem", "d", Map.of(), List.of(p("d-text", "D")));
    var before = body(node("bulletList", "outer", Map.of(), List.of(a, d)));
    var after =
        compile(
            before,
            Map.of(
                "type", "edit_list", "blockId", "nested", "action", "outdent_item", "itemId", "b"));
    assertThat(reading(after.editor())).containsExactly("A", "B", "C", "T", "D");
    var moved = after.editor().children().getFirst().children().get(1);
    assertThat(moved.blockId()).isEqualTo("b");
    assertThat(moved.children().getFirst()).isEqualTo(marked);
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(after))
        .contains("c-text", "trailing", "d-text");
  }

  static List<String> reading(EditorNode node) {
    var result = new ArrayList<String>();
    if (node.text() != null) result.add(node.text());
    for (var child : node.children()) result.addAll(reading(child));
    return result;
  }

  static final String OP = "11111111-1111-4111-8111-111111111111";
  static final MarkdownExchangeService EXCHANGE =
      new MarkdownExchangeService(
          new CommonMarkMarkdownCodec(), mock(DocumentService.class), mock(ObjectProvider.class));
  static final ContentDrafts DRAFTS =
      new ContentDrafts(EXCHANGE, new DocumentAssetValidator(mock(ObjectProvider.class)));

  static EditorNode p(String id, String text) {
    return new ParagraphNode(id, List.of(new TextNode(text, null)));
  }

  static EditorNode node(
      String type, String id, Map<String, Object> attrs, List<EditorNode> children) {
    var all = new LinkedHashMap<>(attrs);
    all.put("blockId", id);
    return TiptapNodes.node(type, all, null, children, null);
  }

  static DocumentContent body(EditorNode... children) {
    return new DocumentContent(4, new DocNode(List.of(children)));
  }

  static DraftOperations draft(DocumentContent base, Map<String, ?>... operations) {
    return DRAFTS.operations("owner", OP, List.of(operations), base);
  }

  static DocumentContent compile(DocumentContent base, Map<String, ?>... operations) {
    var prepared = draft(base, operations);
    assertThat(prepared.issues()).isEmpty();
    return apply(base, prepared);
  }

  static DocumentContent apply(DocumentContent base, DraftOperations prepared) {
    var document = Document.create("owner", "标题", base, Instant.EPOCH);
    var compiler = new ContentEditCompiler(EXCHANGE);
    var plan = new ContentEditPlan(OP, 1, null, prepared.operations());
    return compiler.compile(document, plan, compiler.requestHash(plan)).content();
  }
}
