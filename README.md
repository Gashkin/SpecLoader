# SpecLoader

Evidence-based discovery, assessment and improvement of governed software development practices.

SpecLoader helps software projects understand how they actually work, identify gaps and contradictions, and make evidence-based improvements to their development practices.

It is an independent product and repository. It is not part of Household Budget Manager (HBM); HBM is intended to be its first brownfield pilot and consumer.

Product requirements, priorities, delivery decisions and Story status are maintained in the SpecLoader Notion project. This repository is the source of truth for source code, engineering specifications, architecture, ADRs, tests and engineering guidance.

## Project status

SpecLoader is in its initial foundation stage. Product discovery and refinement are ongoing. This repository currently establishes the independent project home and its initial repository validation.

## Governance

Changes are developed on short-lived branches and proposed through pull requests targeting `main`. Ger retains product ownership and final merge authority.

No credentials, tokens, passwords or environment-specific secrets belong in this repository.

[Engineering assurance policy](docs/engineering/assurance.md) and [worked examples](docs/engineering/assurance-examples.md) describe approved quality, evidence, review and merge requirements. The policy does not itself enforce CI; see SL-T-003 for automation.

## Knowledge packs

[Replay a knowledge pack](tools/knowledge-pack/README.md) from a reviewed seed and frozen source excerpts.

## ChatGPT Work task briefings

[Request and traverse a released task briefing](tools/work-reader/README.md) using an authorised private exact-ID lookup. Start with the [repository Work reader entry point](SpecLoader_Work_Reader_Setup.md) to locate the existing private setup through authorised saved-file access without manually attaching it to each project. The reader guide covers one-time Work project setup, synthetic routing checks, evidence expansion and the separate fresh-session demonstration gate. No real private packs are committed here.

## Task usage estimates

[Estimate and reconcile a Work task](tools/task-usage/README.md) using local, private receipts. The guide covers status lookups, refinement, and implementation with independent review.
