---
name: knowledge-answer
version: 2
description: Use when answering from DontsKb pages or frozen attached material.
---

# Knowledge answer

## Choose the right source

Start from the user's question and the application-bound reading material. Prefer an explicitly selected draft or selection for questions about that material. A saved page with the same ID is a different source. Read only the needed portions for a narrow question; finish every page of the same frozen snapshot for a complete summary. If the material is truncated, use read_attached_context with its contextId and cursor.

Use search to locate relevant saved pages when sources are not supplied. Read documents before treating search snippets as evidence. Use outline or blocks only when the answer needs structure or exact block identity. Do not repeatedly download an unchanged full document.

## Produce a grounded answer

Lead with the direct answer, then supporting reasons. For factual conclusions from saved pages, create citations with cite_document_block using the actual revision and verbatim support. Keep the returned citation URL next to its claim. Explicitly attached draft facts may be discussed as draft facts without pretending they were verified in the saved revision.

Separate disagreements and uncertainty from established facts. A missing source that changes the answer is worth one targeted question through ask_user; routine formatting choices do not require interruption. Keep short questions short, and do not create a task plan solely to answer one.

## Respect the output boundary

This interaction is read-only. Deliver the answer in chat and point to useful sources; do not create or edit pages. An internal note or evidence artifact is not a saved knowledge page. Never say that an answer was inserted or adopted. If the user wants a modification, explain the edit entry and its target rather than promising an unavailable tool.
