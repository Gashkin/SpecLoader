# SpecLoader

Evidence-based discovery, assessment and improvement of governed software development practices.

SpecLoader helps software projects understand how they actually work, identify gaps and contradictions, and make evidence-based improvements to their development practices.

SpecLoader is its own first internal consumer. Household-Finance-App is the first external brownfield pilot. Work in that project requires separate authorisation.

## Start here

Use the [project guide](docs/engineering/project-guide.md) to find a Story, trace a decision or contribute a change. Agents should start with [AGENTS.md](AGENTS.md). Product decisions and contracts live in Notion, engineering artefacts in GitHub and run evidence in GitHub Actions.

## Governance

Changes are developed on short-lived branches and proposed through pull requests targeting `main`. Ger retains product ownership and final merge authority.

No credentials, tokens, passwords or environment-specific secrets belong in this repository.

[Engineering assurance policy](docs/engineering/assurance.md) and [worked examples](docs/engineering/assurance-examples.md) describe approved quality, evidence, review and merge requirements. The policy does not itself enforce CI; check the actual runs on each PR.

## Knowledge packs

[Replay a knowledge pack](tools/knowledge-pack/README.md) from a reviewed seed and frozen source excerpts.

## ChatGPT Work task briefings

[Request and traverse a released task briefing](tools/work-reader/README.md) using an authorised private exact-ID lookup. Start with the [repository Work reader entry point](SpecLoader_Work_Reader_Setup.md) to locate the existing private setup through authorised saved-file access without manually attaching it to each project. The reader guide covers one-time Work project setup, synthetic routing checks, evidence expansion and the separate fresh-session demonstration gate. No real private packs are committed here.

## Task usage estimates

[Estimate and reconcile a Work task](tools/task-usage/README.md) using local, private receipts. The guide covers status lookups, refinement, and implementation with independent review.

## Internal Project Kit trial

[Install a pinned replay tool and preview an upgrade](tools/project-kit/README.md) using the SpecLoader consumer configuration. Release approval remains separate.
