package com.donts.backend.agent.application.content;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;
import org.junit.jupiter.api.Test;

class DocumentEditCompilerTest {
  @Test
  void missingReplacementCannotDeleteTextButExplicitEmptyCan() {
    var doc =
        new DocumentContent(
            4,
            new DocNode(List.of(new ParagraphNode("b1", List.of(new TextNode("仅在本地运行", null))))));
    var missing = new DocumentEditOp.ReplaceText("b1", "本地", null);
    assertThatThrownBy(
            () -> DocumentEditCompiler.compile("owner", "op", doc, List.of(missing), null, null))
        .isInstanceOf(DocumentEditCompiler.CompileFailure.class)
        .hasMessageContaining("newText");
    var explicit = new DocumentEditOp.ReplaceText("b1", "本地", "");
    assertThat(
            DocumentEditCompiler.compile("owner", "op", doc, List.of(explicit), null, null)
                .operations())
        .hasSize(1);
  }
}
