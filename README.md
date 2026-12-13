# sciagent

A local scientific-agent workspace. It reads instrument output, runs a terminal session against a
model, and audits a manuscript before a reviewer does.

The organising claim: an automated research tool is only as good as its ability to refuse. Systems
in this space are built to produce a paper. This one is built to check whether the paper's numbers
and claims survive being read carefully, and it does that with the same rigour it applies to parsing.

---

## The audit

`node cli.mjs audit <manuscript> [--results <dir>] [--allow <numbers>]`

Two passes. Exit code 1 when the verdict is REJECT, so it drops into a pre-submission hook.

### Claim audit

A score can trace perfectly to a result file and still mislead. On a public British Columbia
geochemical survey the same data gives:

| split | AUC |
|---|---|
| random 5-fold | 0.931 |
| grouped folds, 1-degree blocks | 0.881 |
| every training sample within 25 km of a known deposit withheld | 0.856 |

A paper that prints the first without the second is not wrong about the arithmetic. It is wrong about
the claim. Six rules, each from a failure measured in this line of work:

| rule | severity | catches |
|---|---|---|
| `auc_without_stated_split` | REJECT | an AUC with no validation scheme described |
| `unpaired_random_score` | REJECT | a random split with no blocked companion |
| `block_size_unstated` | REJECT | blocked validation with no block size in degrees and km |
| `residual_range_missing` | WARN | a gap without the range that explains its size |
| `locatability_without_grid_caveat` | WARN | the index without its grid dependence, 1.76x to 3.72x on one feature set |
| `proportion_without_interval` | WARN | a percentage without an interval |

### Number tracing

Every number in the manuscript is matched against the values stored in `--results`. Two traps:

- Never compare at coarser precision than the manuscript writes. `round(7.82, 0)` is `8.0`, which
  matches any 8 in any file; accepting that reports coincidence as provenance.
- Match both representations. Results are stored as proportions and written as percentages, so a
  stored `0.262` must match a written `26.2`, or every percentage escapes.

Numbers that describe an external dataset rather than a result — "74,408 sites" from a survey
description — cannot trace to a file this repository produces. Pass them to `--allow`.

---

## What it borrows, and from where

Nothing here is written from scratch where a better version exists under a permissive licence.

- **Skill format** — the `SKILL.md` convention with YAML frontmatter, from
  [AutoResearchClaw](https://github.com/aiming-lab/AutoResearchClaw) (MIT) and
  [ARIS](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep) (MIT).
- **Domain profile shape** — `profiles/*.yaml`, from AutoResearchClaw (MIT). A profile characterises
  a domain; it does not replace the prompt bank, which is a distinction that tool makes and that
  matters more than it looks.
- **Colour discipline** — [cmcrameri](https://github.com/GenericMappingTools/cmcrameri) and
  [SciencePlots](https://github.com/garrettj403/scienceplots) for figures, not for text.

The audit layer is the part that does not exist elsewhere. The systems above check whether a number
matches an experiment log. None of them checks whether the number is reported in a way a reader can
act on.

---

## Layout

```
audit/spatial.mjs     claim-level audit of a spatial result
audit/numbers.mjs     number traceability against stored values
audit/index.mjs       run both, combine the verdict
cli.mjs               entry point

formats/              Gaussian, LAMMPS, KML, CIF parsers
daemon/               PTY-over-WebSocket session server
agent/                model providers, including a local claude CLI bridge
catalog/              220 scientific packages across 12 domains
skills/               SKILL.md files for a harness to load
web/                  local UI
tests/                54 tests, fixtures in the shape the real tools emit
```

---

## Usage

```
node cli.mjs audit paper.tex --results out/ --json
node cli.mjs audit paper.tex --results out/ --allow 74408,266599
```

See [USAGE.md](USAGE.md) for the daemon, the formatters and the web UI.

---

## Licence

Apache-2.0 for this repository. The skill-file format and the profile shape are conventions borrowed
from MIT-licensed projects and are used, not copied.