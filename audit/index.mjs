// The audit set. This is the part of the tool that no existing automated-research system provides.
//
// Those systems are organised around producing a manuscript. This one is organised around refusing
// to accept a claim that a reader cannot act on. The two are complementary: a pipeline that writes
// is worth little without a check that reads.

import { auditSpatialClaims } from './spatial.mjs';
import { auditNumbers, collectKnown } from './numbers.mjs';

export { auditSpatialClaims, auditNumbers, collectKnown };

const RANK = { PASS: 0, WARN: 1, REJECT: 2 };

/**
 * Run every audit and combine the verdicts.
 *
 * @param {{manuscript: string, results?: Record<string,string>, tolerance?: number}} input
 */
export function auditAll({ manuscript, results = {}, tolerance, allow = [] }) {
  const reports = [auditSpatialClaims(manuscript)];

  if (Object.keys(results).length) {
    const known = collectKnown(results);
    reports.push(auditNumbers(manuscript, known, { tolerance, allow }));
  } else {
    reports.push({
      kind: 'numbers',
      severity: 'PASS',
      rejected: false,
      checksRun: 0,
      checked: 0,
      traced: 0,
      unexplained: [],
      issues: [],
      rules: [],
      summary: () => 'no result files supplied, number tracing skipped.',
    });
  }

  const severity = reports.reduce((worst, r) => (RANK[r.severity] > RANK[worst] ? r.severity : worst), 'PASS');
  const issues = reports.flatMap((r) => r.issues);

  return {
    severity,
    rejected: severity === 'REJECT',
    reports,
    issues,
    scores: Object.fromEntries(reports.map((r) => [r.kind, r.severity])),
    summary() {
      const parts = [`verdict: ${severity}`];
      for (const r of reports) parts.push(`\n[${r.kind}] ${r.summary()}`);
      return parts.join('\n');
    },
    toJSON() {
      return {
        severity,
        rejected: this.rejected,
        scores: this.scores,
        issues,
        reports: reports.map((r) => ({
          kind: r.kind, severity: r.severity, checksRun: r.checksRun,
          traced: r.traced ?? null, unexplained: r.unexplained ?? null,
        })),
      };
    },
  };
}