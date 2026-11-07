package com.donts.backend.knowledge.contentedit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.edit.EditableContent;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.BulletListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.ListItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableCellNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableRowNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockquoteNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HardBreakNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import java.util.ArrayList;
import java.util.List;
import java.util.function.UnaryOperator;
import org.junit.jupiter.api.Test;

class EditableContentTest {
  @Test
  void sequentialStructureEditsPreserveIdentitiesAndAllowTemporaryEmptyContainers() {
    ListItemNode oldItem = item("item", paragraph("old", "原内容"));
    BulletListNode list = new BulletListNode(block("list"), null, List.of(oldItem), null);
    DocNode original =
        new DocNode(List.of(paragraph("first", "开始"), list, paragraph("last", "末尾")));
    EditableContent edits = new EditableContent(original);

    edits.delete(List.of("item"));
    edits.insert("list", null, List.of(item("item", paragraph("new", "新内容"))));
    edits.move(List.of("last", "first"), null, "list");
    edits.replace("first", new HeadingNode("first", 2, List.of(new TextNode("标题", null))));
    edits.setContent("new", List.of(new TextNode("修订内容", null)));

    EditorNode result = edits.finish();
    assertThat(result.children())
        .extracting(EditorNode::blockId)
        .containsExactly("last", "first", "list");
    assertThat(edits.node("first")).isInstanceOf(HeadingNode.class);
    assertThat(edits.node("first").blockId()).isEqualTo("first");
    assertThat(EditorContent.plainText(edits.node("list"))).isEqualTo("修订内容");
    assertThat(original.children())
        .extracting(EditorNode::blockId)
        .containsExactly("first", "list", "last");
    assertThat(EditorContent.plainText(original)).contains("原内容").doesNotContain("修订内容");
  }

  @Test
  void replacementWithDifferentBlockIdentityRejectsWithoutChangingAcceptedEdits() {
    EditableContent edits = new EditableContent(new DocNode(List.of(paragraph("target", "原文"))));
    edits.insert(null, null, List.of(paragraph("added", "已接受")));
    EditorNode before = edits.finish();

    assertThatThrownBy(() -> edits.replace("target", paragraph("different", "错误身份")))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThat(edits.finish()).isEqualTo(before);
    assertThat(edits.node("target").blockId()).isEqualTo("target");
  }

  @Test
  void unchangedFieldsRetainNullEmptyAttributesAndInlineNodeIdentity() {
    TextNode unchangedText = new TextNode(null, "保留", List.of(), List.of());
    ParagraphNode untouched =
        new ParagraphNode(
            new TextBlockAttributes(FieldValue.of("untouched"), FieldValue.of(null)),
            null,
            null,
            List.of());
    ParagraphNode edited = new ParagraphNode("edited", List.of(unchangedText));
    EditableContent edits = new EditableContent(new DocNode(List.of(untouched, edited)));

    edits.insert(null, "edited", List.of(paragraph("inserted", "加入")));
    EditorNode result = edits.finish();
    assertThat(result.children().getFirst()).isSameAs(untouched);
    assertThat(edits.node("untouched").content()).isNull();
    assertThat(edits.node("untouched").marks()).isEmpty();
    assertThat(edits.node("edited").children().getFirst()).isSameAs(unchangedText);
    assertThat(((ParagraphNode) edits.node("untouched")).attributes().textAlign())
        .isEqualTo(FieldValue.of(null));
  }

  @Test
  void invalidSelectionsAnchorsAndDuplicateIdsRejectWithoutChangingTheWorkingTree() {
    BlockquoteNode quote =
        new BlockquoteNode(block("quote"), null, List.of(paragraph("inside", "内部")), null);
    DocNode original = new DocNode(List.of(quote, paragraph("a", "甲"), paragraph("b", "乙")));
    EditableContent edits = new EditableContent(original);
    edits.insert(null, null, List.of(paragraph("added", "加入")));
    EditorNode beforeFailure = edits.finish();

    List<Runnable> invalidOperations =
        List.of(
            () -> edits.move(List.of("quote", "inside"), null, null),
            () -> edits.move(List.of("quote"), "inside", null),
            () -> edits.move(List.of("a"), null, "a"),
            () -> edits.move(List.of("a"), "quote", "b"),
            () -> edits.move(List.of("a", "a"), null, null),
            () -> edits.delete(List.of("quote", "inside")),
            () -> edits.delete(List.of("missing")),
            () -> edits.delete(List.of()),
            () -> edits.replace(null, paragraph("replacement", "拒绝根修改")),
            () -> edits.insert(null, null, List.of(paragraph("inside", "重复"))),
            () ->
                edits.replace(
                    "a", new BlockquoteNode(block("a"), null, List.of(paragraph("b", "冲突")), null)),
            () -> edits.setContent("quote", List.of(paragraph("quote", "与父身份冲突"))));
    for (Runnable invalidOperation : invalidOperations) {
      assertThatThrownBy(invalidOperation::run)
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
      assertThat(edits.finish()).isEqualTo(beforeFailure);
    }
    assertThat(original.children()).hasSize(3);
  }

  @Test
  void textReplacementSpansMarksPreservesUnchangedFragmentsAndDoesNotCrossBreaks() {
    List<EditorMark> bold = List.of(new EditorMark("bold", null));
    List<EditorMark> italic = List.of(new EditorMark("italic", null));
    ParagraphNode text =
        new ParagraphNode(
            "text",
            List.of(
                new TextNode("前ab", bold),
                new TextNode("cd后", italic),
                new HardBreakNode(),
                new TextNode("abcd", null)));
    EditableContent edits = new EditableContent(new DocNode(List.of(text)));

    assertThatThrownBy(() -> edits.replaceText("text", "abcd", "替换", 1))
        .isInstanceOf(BusinessException.class);
    assertThat(edits.node("text")).isEqualTo(text);
    edits.replaceText("text", "abcd", "替换", 2);
    List<EditorNode> result = edits.node("text").children();
    assertThat(result).extracting(EditorNode::text).containsExactly("前", "替换", "后", null, "替换");
    assertThat(result.get(0).marks()).isEqualTo(bold);
    assertThat(result.get(1).marks()).isEqualTo(bold);
    assertThat(result.get(2).marks()).isEqualTo(italic);
    assertThat(result.get(4).marks()).isNull();
    assertThatThrownBy(() -> edits.replaceText("text", "后替换", "不跨换行", 1))
        .isInstanceOf(BusinessException.class);
    edits.replaceText("text", "替换", "", 2);
    assertThat(EditorContent.plainText(edits.finish())).isEqualTo("前后\n");
  }

  @Test
  void finalStructureValidationAndInputBudgetsAreSeparateFromStaging() {
    DocNode original = new DocNode(List.of(paragraph("one", "初始")));
    EditableContent edits = new EditableContent(original);
    edits.delete(List.of("one"));
    assertThatThrownBy(edits::finish).isInstanceOf(BusinessException.class);
    edits.insert(null, null, List.of(paragraph("two", "恢复")));
    assertThat(EditorContent.plainText(edits.finish())).isEqualTo("恢复");

    EditorNode deep = paragraph("deep-text", "深度");
    for (int depth = 0; depth <= EditorContent.MAX_DEPTH; depth++) {
      deep = new BlockquoteNode(block("depth-" + depth), null, List.of(deep), null);
    }
    EditorNode tooDeep = deep;
    assertThatThrownBy(() -> edits.insert(null, null, List.of(tooDeep)))
        .isInstanceOf(BusinessException.class);
    String tooMuchText = "字".repeat(EditorContent.MAX_TEXT_LENGTH);
    assertThatThrownBy(() -> edits.insert(null, null, List.of(paragraph("large", tooMuchText))))
        .isInstanceOf(BusinessException.class);
    assertThat(EditorContent.plainText(edits.finish())).isEqualTo("恢复");
  }

  @Test
  void replacingSubtreeCanReuseRemovedDescendantIdsButCannotCreateRootOrOwnIdCycles() {
    BlockquoteNode quote =
        new BlockquoteNode(block("quote"), null, List.of(paragraph("child", "原内容")), null);
    EditableContent edits = new EditableContent(new DocNode(List.of(quote)));
    edits.replace(
        "quote",
        new BlockquoteNode(block("quote"), null, List.of(paragraph("child", "保留身份")), null));
    assertThat(edits.node("quote").blockId()).isEqualTo("quote");
    assertThat(EditorContent.plainText(edits.finish())).isEqualTo("保留身份");
    assertThatThrownBy(
            () -> edits.replace("quote", new DocNode(List.of(paragraph("another", "根")))))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.setContent(null, List.of(paragraph("new-root-child", "根"))))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.replaceText("quote", "保留", "容器不是文本块", 1))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void literalTextMatchingIsNonOverlappingUnicodeSafeAndStopsAtInternalLinks() {
    InternalLinkNode link =
        new InternalLinkNode(
            new InternalLinkAttributes(
                FieldValue.of("00000000-0000-4000-8000-000000000001"),
                FieldValue.absent(),
                FieldValue.of("链接")),
            null,
            null,
            null);
    EditableContent edits =
        new EditableContent(
            new DocNode(
                List.of(
                    new ParagraphNode(
                        "text",
                        List.of(new TextNode("aaa😀", null), link, new TextNode("尾部", null))))));

    edits.replaceText("text", "aa", "匹配", 1);
    assertThat(EditorContent.plainText(edits.finish())).isEqualTo("匹配a😀链接尾部");
    edits.replaceText("text", "😀", "🙂", 1);
    assertThatThrownBy(() -> edits.replaceText("text", "🙂尾部", "禁止跨链接", 1))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.replaceText("text", "链接", "禁止改标签", 1))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.replaceText("text", "", "拒绝空搜索", 1))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.replaceText("text", "a", "", 0))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.replaceText("text", "a", "", 101))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> edits.replaceText("text", "\uD83D", "", 1))
        .isInstanceOf(BusinessException.class);
    assertThat(edits.node("text").children()).contains(link);
    assertThat(EditorContent.plainText(edits.finish())).isEqualTo("匹配a🙂链接尾部");
  }

  @Test
  void layoutAndTableConstraintsAreCheckedAtFinishAndTypedMediaAttributesSurvive() {
    ColumnsNode left = columns("left");
    ColumnsNode right = columns("right");
    EditableContent layout = new EditableContent(new DocNode(List.of(left, right)));
    layout.move(List.of("right"), "left-column-a", null);
    assertThatThrownBy(layout::finish).isInstanceOf(BusinessException.class);
    layout.move(List.of("right"), null, null);
    assertThat(layout.finish()).isEqualTo(new DocNode(List.of(left, right)));

    TableNode table =
        new TableNode(
            block("table"),
            null,
            List.of(
                new TableRowNode(block("row-a"), null, List.of(cell("cell-a", 120)), null),
                new TableRowNode(block("row-b"), null, List.of(cell("cell-b", 120)), null)),
            null);
    EditableContent tableEdit = new EditableContent(new DocNode(List.of(table)));
    tableEdit.replace("cell-b", cell("cell-b", 121));
    assertThatThrownBy(tableEdit::finish).isInstanceOf(BusinessException.class);
    tableEdit.replace("cell-b", cell("cell-b", 120));
    assertThat(((TableCellNode) tableEdit.node("cell-b")).attributes().colwidth().value())
        .containsExactly(120);
    assertThat(tableEdit.finish().children()).hasSize(1);

    AssetImageAttributes attributes =
        new AssetImageAttributes(
            FieldValue.of("image"),
            FieldValue.of("00000000-0000-4000-8000-000000000002"),
            FieldValue.of("图片.png"),
            FieldValue.of("image/png"),
            FieldValue.of(123L),
            FieldValue.of(null),
            FieldValue.of(75),
            FieldValue.of("right"),
            FieldValue.of(null));
    EditableContent media = new EditableContent(new DocNode(List.of(paragraph("image", "占位"))));
    media.replace("image", new AssetImageNode(attributes, null, List.of(), List.of()));
    AssetImageNode result = (AssetImageNode) media.finish().children().getFirst();
    assertThat(result.attributes()).isSameAs(attributes);
    assertThat(result.content()).isEmpty();
    assertThat(result.marks()).isEmpty();
  }

  @Test
  void cumulativeNodeAndTextBudgetsRejectBeforeAdoptingCandidate() {
    EditableContent edits = new EditableContent(new DocNode(List.of(paragraph("initial", "初始"))));
    List<EditorNode> many = new ArrayList<>();
    for (int index = 0; index < EditorContent.MAX_NODES / 2; index++) {
      many.add(paragraph("node-" + index, "字"));
    }
    assertThatThrownBy(() -> edits.insert(null, null, many)).isInstanceOf(BusinessException.class);
    assertThat(edits.finish().children())
        .extracting(EditorNode::blockId)
        .containsExactly("initial");

    edits.insert(
        null, null, List.of(paragraph("large", "字".repeat(EditorContent.MAX_TEXT_LENGTH - 2))));
    assertThatThrownBy(() -> edits.replaceText("initial", "初始", "多一个字", 1))
        .isInstanceOf(BusinessException.class);
    assertThat(EditorContent.plainText(edits.node("initial"))).isEqualTo("初始");
    edits.replaceText("initial", "初始", "", 1);
    assertThat(edits.node("initial").content()).isEmpty();
    assertThat(EditorContent.plainText(edits.finish()).length())
        .isEqualTo(EditorContent.MAX_TEXT_LENGTH - 1);
  }

  @Test
  void attributeUpdatesKeepStagedChildrenSeparateAndReadStillReturnsTheCurrentSubtree() {
    OrderedListNode source =
        new OrderedListNode(
            new OrderedListAttributes(
                FieldValue.of("ordered"), FieldValue.absent(), FieldValue.absent()),
            null,
            List.of(item("removed", paragraph("removed-paragraph", "旧条目"))),
            null);
    EditableContent edits = new EditableContent(new DocNode(List.of(source)));
    edits.delete(List.of("removed"));
    edits.setAttributes(
        "ordered",
        original -> {
          OrderedListNode list = (OrderedListNode) original;
          return new OrderedListNode(
              new OrderedListAttributes(
                  list.attributes().blockId(), FieldValue.of(2), list.attributes().type()),
              list.text(),
              list.content(),
              list.marks());
        });
    assertThatThrownBy(() -> edits.node("ordered")).isInstanceOf(BusinessException.class);
    ListItemNode inserted = item("inserted", paragraph("inserted-paragraph", "新条目"));
    edits.insert("ordered", null, List.of(inserted));
    OrderedListNode result = (OrderedListNode) edits.node("ordered");
    assertThat(result.children()).containsExactly(inserted);
    assertThat(result.attributes().start().value()).isEqualTo(2);
    assertThat(edits.finish().children()).containsExactly(result);
    assertThat(source.children()).extracting(EditorNode::blockId).containsExactly("removed");
  }

  @Test
  void attributeOnlyUpdatesRejectChangesToIdentityTypeContentAndMarksAtomically() {
    ParagraphNode source = paragraph("attributes-only", "保持原文");
    EditableContent edits = new EditableContent(new DocNode(List.of(source)));
    edits.setContent(source.blockId(), List.of(new TextNode("暂存新正文", null)));
    EditorNode before = edits.finish();
    List<UnaryOperator<EditorNode>> invalidUpdates =
        List.of(
            original -> null,
            original -> paragraph("another-id", "保持原文"),
            original -> new HeadingNode(source.blockId(), 2, original.content()),
            original -> new ParagraphNode(source.blockId(), List.of(new TextNode("被覆盖", null))),
            original ->
                new ParagraphNode(
                    ((ParagraphNode) original).attributes(),
                    original.text(),
                    original.content(),
                    List.of()));
    for (UnaryOperator<EditorNode> update : invalidUpdates) {
      assertThatThrownBy(() -> edits.setAttributes(source.blockId(), update))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
      assertThat(edits.finish()).isEqualTo(before);
    }
    edits.setAttributes(
        source.blockId(),
        original ->
            new ParagraphNode(
                new TextBlockAttributes(FieldValue.of(source.blockId()), FieldValue.of("center")),
                original.text(),
                original.content(),
                original.marks()));
    assertThat(EditorContent.plainText(edits.node(source.blockId()))).isEqualTo("暂存新正文");
    assertThat(EditorContent.plainText(source)).isEqualTo("保持原文");
  }

  @Test
  void attributeTextBudgetRejectsTheCandidateBeforeAdoptingThePatch() {
    AssetImageAttributes attributes =
        new AssetImageAttributes(
            FieldValue.of("budget-image"),
            FieldValue.of("00000000-0000-4000-8000-000000000002"),
            FieldValue.of("x"),
            FieldValue.of("image/png"),
            FieldValue.of(1L),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent());
    AssetImageNode image = new AssetImageNode(attributes, null, null, null);
    EditableContent edits =
        new EditableContent(
            new DocNode(
                List.of(
                    paragraph("budget-text", "字".repeat(EditorContent.MAX_TEXT_LENGTH - 2)),
                    image)));
    assertThatThrownBy(
            () ->
                edits.setAttributes(
                    image.blockId(),
                    original ->
                        new AssetImageNode(
                            new AssetImageAttributes(
                                attributes.blockId(),
                                attributes.assetId(),
                                attributes.filename(),
                                attributes.mimeType(),
                                attributes.size(),
                                FieldValue.of("超预算"),
                                attributes.widthPercent(),
                                attributes.alignment(),
                                attributes.blockHeight()),
                            original.text(),
                            original.content(),
                            original.marks())))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThat(edits.node(image.blockId())).isEqualTo(image);
    assertThat(edits.finish().children().getLast()).isEqualTo(image);
  }

  @Test
  void nativeSetContentStillDistinguishesMissingContentFromAnExplicitEmptyArray() {
    EditableContent edits = new EditableContent(new DocNode(List.of(paragraph("nullable", "原文"))));
    edits.setContent("nullable", null);
    assertThat(edits.node("nullable").content()).isNull();
    edits.setContent("nullable", List.of());
    assertThat(edits.node("nullable").content()).isEmpty();
    assertThat(edits.finish().children().getFirst().content()).isEmpty();
  }

  private static BlockAttributes block(String id) {
    return new BlockAttributes(FieldValue.of(id));
  }

  private static ParagraphNode paragraph(String id, String text) {
    return new ParagraphNode(id, List.of(new TextNode(text, null)));
  }

  private static ListItemNode item(String id, EditorNode paragraph) {
    return new ListItemNode(block(id), null, List.of(paragraph), null);
  }

  private static ColumnsNode columns(String id) {
    return new ColumnsNode(
        new ColumnsAttributes(FieldValue.of(id), FieldValue.of(List.of(50, 50))),
        null,
        List.of(
            new ColumnNode(
                block(id + "-column-a"), null, List.of(paragraph(id + "-p-a", "甲")), null),
            new ColumnNode(
                block(id + "-column-b"), null, List.of(paragraph(id + "-p-b", "乙")), null)),
        null);
  }

  private static TableCellNode cell(String id, int width) {
    return new TableCellNode(
        new CellAttributes(
            FieldValue.of(id),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.of(List.of(width)),
            FieldValue.of("center")),
        null,
        List.of(paragraph(id + "-paragraph", "格子")),
        null);
  }
}
