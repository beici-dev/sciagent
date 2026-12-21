# sciagent

[![CI](https://github.com/beici-dev/sciagent/actions/workflows/ci.yml/badge.svg)](https://github.com/beici-dev/sciagent/actions/workflows/ci.yml)

A local scientific-agent workspace. It reads instrument output, runs a terminal session against a
model, and audits a manuscript before a reviewer does.

The organising claim: an automated research tool is only as good as its ability to refuse. Systems
in this space are built to produce a paper. This one is built to check whether the paper's numbers
and claims survive being read carefully, and it does that with the same rigour it applies to parsing.

![Figure 1. The sciagent audit and paper-builder gates.](docs/overview.png)

*Figure 1. Two-pass audit (number tracing plus six claim rules) and the three paper-builder gates. A rejected manuscript is kept as a draft for inspection and is never emitted as a deliverable.*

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

## The paper builder

`node cli.mjs paper <spec.md> --manifest results.json --results out/ --out paper.md`

A manuscript written this way has slots instead of prose numbers. Every quantitative claim is a
reference into a result file:

```
replacing a random split with 1-degree blocks moves AUC from {{auc.random:.3f}} to {{auc.blocked:.3f}},
a gap of {{gap.point:.4f}} with a 95 percent interval of [{{gap.lo:.4f}}, {{gap.hi:.4f}}]
```

Three gates, in this order:

1. **Binding.** A slot that no manifest key resolves ends the build, with the key, the section, and
   the line. There is no placeholder and no `TBD`: a slot that does not resolve is a claim the data
   do not support.
2. **Claim audit.** The bound text goes through the same six rules the `audit` command applies. An
   AUC with no stated split is a REJECT even when every slot resolved.
3. **Emission.** A rejected manuscript is kept as a draft for inspection and never offered as
   markdown, so no caller can write it out by accident.

```
$ node cli.mjs paper examples/bc-paper.md --manifest examples/bc-results.json --out built.md
22 slots bound across 3 sections.

verdict: PASS
...
manuscript emitted
written to built.md
```

```
$ node cli.mjs paper examples/unsupported-claim.md --manifest examples/bc-results.json
1 slots bound across 1 sections.

verdict: REJECT
  [REJECT] auc_without_stated_split (line 5): an AUC is reported and no validation scheme is ...

manuscript NOT emitted
```

The difference from every other paper-writing tool in this space: those are built to produce a
manuscript. This one is built to decline to produce an unsupportable one, and the decline is the
feature. Both errors caught in this line of published work — a wrong denominator and a factor-of-16
misstatement — would have been caught by gate 1, because neither number existed in a result file.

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
paper/spec.mjs        parse a manuscript whose numbers are slots
paper/bind.mjs        resolve slots against a result manifest
paper/build.mjs       bind, audit, emit or decline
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
