# SPIDER dimensions

Walk through each dimension and identify applicable splits. Not every dimension applies to every story — only suggest splits that make sense.

## S — Spike

Is there uncertainty that blocks implementation?

- Unknown technology, library, or integration
- Feasibility question that needs investigation
- Performance or scalability concern

**Action:** Extract a time-boxed spike to answer the open question. The spike's output is a decision, not code. A human answers it — the overnight run never picks up a spike.

## P — Path

Does the story cover multiple user paths?

- Happy path vs. alternative flows
- Different user roles experiencing the same feature differently
- Multi-step workflows where each step is independently valuable

**Action:** Deliver the **happy path end-to-end first** as the initial story. Each alternative path becomes a follow-up story.

## I — Interface

Are there UI/UX variations that can be delivered separately?

- Desktop vs. mobile vs. tablet layouts
- Keyboard navigation or screen reader support
- Different views of the same data (list, grid, detail)

**Action:** Split by interface variation. Each variation must still be a full vertical slice (not "just CSS").

## D — Data

Are there data variations that create natural boundaries?

- Different input formats (CSV, Excel, JSON)
- Different entity types processed by the same feature
- Edge cases in data (empty, large, special characters)

**Action:** Start with the most common data type. Handle variations in follow-up stories.

## E — Exception

Is error handling or validation substantial enough for its own story?

- Complex validation rules
- Retry logic, fallback behavior
- Meaningful error messages with recovery guidance

**Action:** Only split out exceptions when they represent genuinely independent work. Simple validation stays in the main story.

## R — Refinement

Can polish follow the initial delivery?

- Performance optimization
- Accessibility improvements beyond basics
- Advanced sorting, filtering, or search
- Animations, transitions, micro-interactions

**Action:** Ship the functional version first. Refinement stories follow when the base is proven.
