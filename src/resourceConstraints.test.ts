import { describe, expect, it } from 'bun:test';
import { evaluateResourceConstraints } from './resourceConstraints.ts';

describe('@pycentric/studio-chrome resourceConstraints', () => {
  it('flags AWS Step Functions 256 KB payload, 25K history events, and 4K/s transition rate breaches', () => {
    const report = evaluateResourceConstraints(
      [
        {
          id: 'sf-1',
          name: 'Order Saga Orchestrator',
          serviceType: 'AWS Step Functions',
          payloadKb: 512,
          historyEvents: 32000,
          estimatedTps: 4500,
          workflowMode: 'standard',
        },
      ],
      { mode: 'interactive' },
    );

    expect(report.exceededCount).toBe(3);
    expect(report.exportBlocked).toBe(false);
    const rules = new Set(report.evaluations.map((e) => e.ruleCode));
    expect(rules.has('STEPFN-256KB')).toBe(true);
    expect(rules.has('STEPFN-25K-HISTORY')).toBe(true);
    expect(rules.has('STEPFN-TRANSITION-RATE')).toBe(true);
    expect(report.topConstraintByNodeId['sf-1']?.status).toBe('exceeded');
  });

  it('enforces strict-gate block unless violated rules are explicitly waived', () => {
    const blocked = evaluateResourceConstraints(
      [{ id: 'sf-2', name: 'Workflow', serviceType: 'AWS Step Functions', payloadKb: 300 }],
      { mode: 'strict-gate' },
    );
    expect(blocked.exceededCount).toBe(1);
    expect(blocked.exportBlocked).toBe(true);

    const waived = evaluateResourceConstraints(
      [{ id: 'sf-2', name: 'Workflow', serviceType: 'AWS Step Functions', payloadKb: 300 }],
      {
        mode: 'strict-gate',
        waivers: [{ nodeId: 'sf-2', ruleCode: 'STEPFN-256KB', reason: 'S3 Claim-Check verified in handler' }],
      },
    );
    expect(waived.exceededCount).toBe(0);
    expect(waived.waivedCount).toBe(1);
    expect(waived.exportBlocked).toBe(false);
  });

  it('supports diagnostics-only mode and Express 300s duration checks cleanly', () => {
    const report = evaluateResourceConstraints(
      [
        {
          id: 'sf-exp',
          name: 'Express Enricher',
          serviceType: 'AWS Step Functions',
          workflowMode: 'express',
          payloadKb: 210,
          executionDurationSec: 360,
        },
      ],
      { mode: 'diagnostics-only' },
    );
    const expRule = report.evaluations.find((e) => e.ruleCode === 'STEPFN-EXPRESS-300S');
    const payloadRule = report.evaluations.find((e) => e.ruleCode === 'STEPFN-256KB');
    expect(expRule?.status).toBe('exceeded');
    expect(payloadRule?.status).toBe('near-limit');
    expect(report.mode).toBe('diagnostics-only');
    expect(report.exportBlocked).toBe(false);
  });
});
