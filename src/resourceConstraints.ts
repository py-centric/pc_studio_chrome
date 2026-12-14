export type ConstraintStatus = 'ok' | 'near-limit' | 'exceeded';

export type ConstraintEnforcementMode = 'interactive' | 'diagnostics-only' | 'strict-gate';

export type ConstraintDimension =
  | 'message-size'
  | 'payload-size'
  | 'connection-pool'
  | 'execution-timeout'
  | 'history-events'
  | 'transition-rate'
  | 'concurrency';

export type MitigationAction =
  | 'claim-check-s3'
  | 'chunked-streaming'
  | 'connection-pooler'
  | 'async-decouple'
  | 'express-workflow-split'
  | 'sqs-transition-buffer'
  | 'distributed-map-batch';

export interface ConstraintNodeInput {
  id: string;
  name: string;
  serviceType: string;
  category?: string;
  workflowMode?: 'standard' | 'express' | 'distributed';
  payloadKb?: number;
  estimatedTps?: number;
  stateCount?: number;
  historyEvents?: number;
  executionDurationSec?: number;
  mapConcurrency?: number;
  activeConnections?: number;
  maxConnections?: number;
  latencyMs?: number;
  hasGrpcEdge?: boolean;
}

export interface NodeConstraintEvaluation {
  id: string;
  nodeId: string;
  nodeName: string;
  serviceType: string;
  ruleCode: string;
  dimension: ConstraintDimension;
  limitTitle: string;
  hardLimitValue: number;
  currentDemandValue: number;
  unit: 'KB' | 'conns' | 'ms' | 'events' | 'tps' | 's' | 'execs';
  utilizationPct: number;
  status: ConstraintStatus;
  badgeLabel: string;
  explanation: string;
  mitigationLabel: string;
  mitigationAction: MitigationAction;
  waived?: boolean;
  waiverReason?: string;
}

export interface ConstraintWaiver {
  nodeId: string;
  ruleCode: string;
  reason: string;
  waivedBy?: string;
}

export interface ResourceConstraintsReport {
  mode: ConstraintEnforcementMode;
  simulatedPayloadKb: number;
  simulatedTransitionsPerSec: number;
  exceededCount: number;
  nearLimitCount: number;
  okCount: number;
  waivedCount: number;
  exportBlocked: boolean;
  evaluations: NodeConstraintEvaluation[];
  topConstraintByNodeId: Record<string, NodeConstraintEvaluation>;
}

const STEPFN_MAX_PAYLOAD_KB = 256;
const STEPFN_STANDARD_MAX_HISTORY_EVENTS = 25000;
const STEPFN_STANDARD_BURST_TPS = 4000;
const STEPFN_EXPRESS_MAX_DURATION_S = 300;
const STEPFN_DIST_MAP_MAX_CONCURRENCY = 10000;

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function classifyStatus(utilizationPct: number): ConstraintStatus {
  if (utilizationPct > 100) return 'exceeded';
  if (utilizationPct >= 75) return 'near-limit';
  return 'ok';
}

function makeCompactBadge(ruleCode: string, pct: number, status: ConstraintStatus): string {
  const shortTag =
    ruleCode === 'STEPFN-256KB'
      ? '256KB'
      : ruleCode === 'STEPFN-25K-HISTORY'
        ? '25K Hist'
        : ruleCode === 'STEPFN-TRANSITION-RATE'
          ? '4K/s TPS'
          : ruleCode === 'STEPFN-EXPRESS-300S'
            ? '300s Exp'
            : ruleCode === 'STEPFN-DIST-MAP-10K'
              ? '10K Map'
              : ruleCode;
  if (status === 'exceeded') return `! ${shortTag} (${Math.round(pct)}%)`;
  if (status === 'near-limit') return `~ ${shortTag} (${Math.round(pct)}%)`;
  return `${shortTag} OK`;
}

export function evaluateNodeConstraints(
  node: ConstraintNodeInput,
  opts: {
    simulatedPayloadKb?: number;
    simulatedTransitionsPerSec?: number;
  } = {},
): NodeConstraintEvaluation[] {
  const svc = node.serviceType.toLowerCase();
  const nameLower = node.name.toLowerCase();
  const payloadKb = node.payloadKb ?? opts.simulatedPayloadKb ?? 64;
  const estTps = node.estimatedTps ?? opts.simulatedTransitionsPerSec ?? 250;
  const evals: NodeConstraintEvaluation[] = [];

  const pushRule = (
    ruleCode: string,
    dimension: ConstraintDimension,
    limitTitle: string,
    hardLimitValue: number,
    currentDemandValue: number,
    unit: NodeConstraintEvaluation['unit'],
    explanation: string,
    mitigationLabel: string,
    mitigationAction: MitigationAction,
  ) => {
    const utilizationPct = round1((currentDemandValue / Math.max(1, hardLimitValue)) * 100);
    const status = classifyStatus(utilizationPct);
    evals.push({
      id: `${node.id}:${ruleCode}`,
      nodeId: node.id,
      nodeName: node.name,
      serviceType: node.serviceType,
      ruleCode,
      dimension,
      limitTitle,
      hardLimitValue,
      currentDemandValue: round1(currentDemandValue),
      unit,
      utilizationPct,
      status,
      badgeLabel: makeCompactBadge(ruleCode, utilizationPct, status),
      explanation,
      mitigationLabel,
      mitigationAction,
    });
  };

  const isStepFn =
    svc.includes('step functions') ||
    svc.includes('step_functions') ||
    svc.includes('stepfunctions') ||
    svc.includes('workflow') ||
    svc.includes('saga') ||
    nameLower.includes('step function');

  if (isStepFn) {
    pushRule(
      'STEPFN-256KB',
      'message-size',
      'AWS Step Functions 256 KB State/Task Payload Limit',
      STEPFN_MAX_PAYLOAD_KB,
      payloadKb,
      'KB',
      `State I/O payload (${payloadKb} KB) vs 256 KB hard quota.`,
      'Apply Claim-Check S3 Offload',
      'claim-check-s3',
    );

    const historyEvents =
      node.historyEvents ??
      Math.max(100, Math.round((node.stateCount ?? 6) * 2 + (estTps * 12)));
    pushRule(
      'STEPFN-25K-HISTORY',
      'history-events',
      'Step Functions Standard 25,000 History Event Cap',
      STEPFN_STANDARD_MAX_HISTORY_EVENTS,
      historyEvents,
      'events',
      `Execution history (${historyEvents.toLocaleString()} events) vs 25,000 Standard ceiling.`,
      'Split into Child Express Workflows',
      'express-workflow-split',
    );

    pushRule(
      'STEPFN-TRANSITION-RATE',
      'transition-rate',
      'Step Functions State Transition Bucket (4,000/s Burst)',
      STEPFN_STANDARD_BURST_TPS,
      estTps,
      'tps',
      `Peak state transitions (${estTps}/s) vs 4,000/s burst quota (1,500/s sustained).`,
      'Insert SQS / EventBridge Smoothing Buffer',
      'sqs-transition-buffer',
    );

    if (node.workflowMode === 'express' && (node.executionDurationSec ?? 0) > 0) {
      const dur = node.executionDurationSec ?? 0;
      pushRule(
        'STEPFN-EXPRESS-300S',
        'execution-timeout',
        'Step Functions Express Max 5-Min (300s) Duration',
        STEPFN_EXPRESS_MAX_DURATION_S,
        dur,
        's',
        `Express workflow duration (${dur}s) vs 300s hard cap.`,
        'Decouple Long Steps to Async Standard Branch',
        'async-decouple',
      );
    }

    if (node.workflowMode === 'distributed' || (node.mapConcurrency ?? 0) > 0) {
      const conc = node.mapConcurrency ?? 0;
      pushRule(
        'STEPFN-DIST-MAP-10K',
        'concurrency',
        'Step Functions Distributed Map 10,000 Child Execution Limit',
        STEPFN_DIST_MAP_MAX_CONCURRENCY,
        conc,
        'execs',
        `Map fan-out (${conc}) vs 10,000 concurrent child executions.`,
        'Configure Distributed Map MaxConcurrency & ItemBatcher',
        'distributed-map-batch',
      );
    }
  } else if (svc.includes('eventbridge') || svc.includes('sqs')) {
    pushRule(
      'EVENT-256KB',
      'message-size',
      'EventBridge / SQS 256 KB Max Message Payload',
      256,
      payloadKb,
      'KB',
      `Message payload (${payloadKb} KB) vs 256 KB quota.`,
      'Apply Claim-Check S3 Offload',
      'claim-check-s3',
    );
  } else if (node.category === 'messaging' || svc.includes('kafka') || svc.includes('pub/sub')) {
    pushRule(
      'BROKER-1MB',
      'message-size',
      'Event Stream 1 MB Record Limit',
      1024,
      payloadKb,
      'KB',
      `Record size (${payloadKb} KB) vs 1,024 KB default broker ceiling.`,
      'Apply Claim-Check S3 Offload',
      'claim-check-s3',
    );
  }

  if (node.hasGrpcEdge || svc.includes('grpc')) {
    pushRule(
      'GRPC-4MB',
      'payload-size',
      'gRPC 4 MB Default Frame Limit',
      4096,
      payloadKb,
      'KB',
      `Frame payload (${payloadKb} KB) vs 4,096 KB gRPC frame default.`,
      'Enable Client/Server Streaming Chunking',
      'chunked-streaming',
    );
  }

  if (svc.includes('lambda') || svc.includes('cloud functions')) {
    pushRule(
      'LAMBDA-6MB',
      'payload-size',
      'Serverless Sync 6 MB Request/Response Payload Limit',
      6144,
      payloadKb,
      'KB',
      `Invocation payload (${payloadKb} KB) vs 6,144 KB sync ceiling.`,
      'Switch to Async S3 Event Invoke',
      'async-decouple',
    );
  }

  if (svc.includes('api gateway') || (node.category === 'ingress' && svc.includes('gateway'))) {
    const lat = node.latencyMs ?? 45;
    pushRule(
      'APIGW-29S',
      'execution-timeout',
      'API Gateway 29s Hard Integration Timeout',
      29000,
      lat,
      'ms',
      `Tail response (${lat} ms) vs 29,000 ms integration cap.`,
      'Offload Long Work to Async Queue',
      'async-decouple',
    );
  }

  if (node.category === 'database' || svc.includes('postgres') || svc.includes('aurora') || svc.includes('mysql')) {
    const maxConn = node.maxConnections ?? 100;
    const active = node.activeConnections ?? Math.round(estTps * 0.15);
    pushRule(
      'DB-MAX-CONNS',
      'connection-pool',
      'Managed Database Connection Pool Limit',
      maxConn,
      active,
      'conns',
      `Projected active connections (${active}) vs max_connections (${maxConn}).`,
      'Insert PgBouncer / RDS Proxy Connection Pooler',
      'connection-pooler',
    );
  }

  return evals;
}

export function evaluateResourceConstraints(
  nodes: ReadonlyArray<ConstraintNodeInput>,
  opts: {
    mode?: ConstraintEnforcementMode;
    simulatedPayloadKb?: number;
    simulatedTransitionsPerSec?: number;
    waivers?: ReadonlyArray<ConstraintWaiver>;
  } = {},
): ResourceConstraintsReport {
  const mode = opts.mode ?? 'interactive';
  const simulatedPayloadKb = opts.simulatedPayloadKb ?? 64;
  const simulatedTransitionsPerSec = opts.simulatedTransitionsPerSec ?? 250;
  const waiverMap = new Map<string, ConstraintWaiver>();
  for (const w of opts.waivers ?? []) {
    waiverMap.set(`${w.nodeId}:${w.ruleCode}`, w);
  }

  const evaluations: NodeConstraintEvaluation[] = [];
  const topConstraintByNodeId: Record<string, NodeConstraintEvaluation> = {};

  let exceededCount = 0;
  let nearLimitCount = 0;
  let okCount = 0;
  let waivedCount = 0;

  for (const node of nodes) {
    const nodeEvals = evaluateNodeConstraints(node, {
      simulatedPayloadKb,
      simulatedTransitionsPerSec,
    });
    for (const ev of nodeEvals) {
      const waiver = waiverMap.get(ev.id);
      if (waiver) {
        ev.waived = true;
        ev.waiverReason = waiver.reason;
        waivedCount += 1;
      }
      evaluations.push(ev);

      if (ev.status === 'exceeded' && !ev.waived) exceededCount += 1;
      else if (ev.status === 'near-limit' && !ev.waived) nearLimitCount += 1;
      else okCount += 1;

      const curTop = topConstraintByNodeId[node.id];
      const evWeight = ev.waived ? -1 : ev.utilizationPct;
      const curWeight = curTop ? (curTop.waived ? -1 : curTop.utilizationPct) : -2;
      if (!curTop || evWeight > curWeight) {
        topConstraintByNodeId[node.id] = ev;
      }
    }
  }

  return {
    mode,
    simulatedPayloadKb,
    simulatedTransitionsPerSec,
    exceededCount,
    nearLimitCount,
    okCount,
    waivedCount,
    exportBlocked: mode === 'strict-gate' && exceededCount > 0,
    evaluations,
    topConstraintByNodeId,
  };
}
