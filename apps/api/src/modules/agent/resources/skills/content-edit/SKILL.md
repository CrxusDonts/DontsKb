---
name: content-edit
version: 2
description: Use when preparing a scoped document or exact-selection suggestion.
---

# Content edit

## Establish the binding

Use the application's mode, documentId, baseRevision and any selectionRanges as the editing boundary. Other materials inform the result but are not additional targets. Read frozen context and the correct saved baseline as needed. An unsaved snapshot must not be silently substituted for the saved document; the application establishes a matching saved revision before editing.

For an explicitly bound proposal refinement, read_proposal returns the immutable suggested snapshot. Continue that suggestion, not the old saved prose. Prior operations are retained by the application and must not be repeated. No approved write has happened.

## Exact selections

When selectionRanges are present, use prepare_selection_change. Supply a replacement text for each bound block and a brief summary; get block IDs from the bound ranges, never invent them. Preserve selected meaning while making the requested change. Do not add new facts merely to make a passage longer. Only text within the ranges may change. Paragraph structure, title, outside text, code, tables, media and outside marks stay intact.

The application performs positional replacement. A repeated phrase does not authorize editing its other occurrence. On refinement, use the proposal's transformed ranges, not original offsets; replacement lengths may have changed. Do not switch to whole-block replacement to bypass selection limits. Unsupported non-text content requires another valid scope, not an approximate destructive edit.

## Whole-document suggestions

For the bound document use prepare_change and its current schema. Read outline to locate stable block IDs and blocks when exact structure is needed. Prefer small edits matching the request. Preserve code, tables, diagrams, links and formatting unless the user asked to change them. New prose, lists, quotes, tables and fenced code use Markdown; editor-specific structures use the supported structured fragment. The application assigns IDs to new content.

A title-only request changes only the title. A request to improve wording does not authorize deleting sections or rewriting protected examples. Do not include cross-document or page-operation changes.

## Check and hand off

Check that the suggestion solves the requested problem and that the target, baseline and scope remain valid. Repair structured tool errors using their exact detail. Do not repeatedly issue the same invalid operation. For structured work submit_task_result must name the actual suggestions and every current criterion exactly once.

If the application reports a frozen editing conflict with needsNewInteraction, stop editing this request. Explain that a new request must attach the current saved article or select the text again. Do not ask a clarification that tries to renew the old revision, or resubmit an edit with a newer revision yourself.

End with a concise description of the suggested change and the preview entry. Say 'suggested' or 'ready to review' until an authoritative applied receipt exists. A prepared preview, an answered clarification or a finished model turn is not a saved edit.
