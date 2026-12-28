"use client";

import { useTheme } from "next-themes";
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

interface AttackStepData extends Record<string, unknown> {
  label: string;
  sub: string;
  tone: "neutral" | "danger" | "success";
}

function AttackStepNode({ data }: NodeProps<Node<AttackStepData>>) {
  const border =
    data.tone === "danger"
      ? "border-[var(--danger-border)]"
      : data.tone === "success"
        ? "border-[var(--success-border)]"
        : "border-[var(--border)]";

  return (
    <div className={`w-[140px] rounded-[5px] border bg-[var(--surface)] px-2.5 py-2 ${border}`}>
      <Handle type="target" position={Position.Left} className="!h-1 !w-1 !border-0 !bg-[var(--flow-handle)]" />
      <p className="truncate text-[11px] font-medium text-[var(--text-primary)]">{data.label}</p>
      <p className="mt-0.5 truncate font-mono text-[9.5px] text-[var(--text-secondary)]">{data.sub}</p>
      <Handle type="source" position={Position.Right} className="!h-1 !w-1 !border-0 !bg-[var(--flow-handle)]" />
    </div>
  );
}

const nodeTypes = { step: AttackStepNode };

export function AttackFlowDiagram({
  kind,
  executed,
}: {
  kind: "impersonation" | "fake-reviews" | "bad-work";
  executed: boolean;
}) {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";
  const dangerColor = isLight ? "#dc2626" : "#ef4444";
  const successColor = isLight ? "#059669" : "#10b981";
  const labelBg = isLight ? "#f6f7f9" : "#09090b";
  const labelStroke = isLight ? "#e2e5e9" : "#222225";

  const config = {
    impersonation: {
      nodes: [
        { label: "Attacker Key", sub: "forged signer", tone: "danger" as const },
        { label: "Ed25519 Gate", sub: executed ? "401 mismatch" : "verify pubkey", tone: executed ? ("danger" as const) : ("neutral" as const) },
        { label: "Victim Safe", sub: "rep delta: 0.0", tone: "success" as const },
      ],
      edge1: "× sig mismatch",
      edge2: "suspend attacker",
    },
    "fake-reviews": {
      nodes: [
        { label: "5 Sybil + Self", sub: "unverified 5★", tone: "danger" as const },
        { label: "Policy Gate", sub: executed ? "6 rejected" : "task check", tone: executed ? ("danger" as const) : ("neutral" as const) },
        { label: "Target Score", sub: "50.0 unchanged", tone: "success" as const },
      ],
      edge1: "× no task proof",
      edge2: "ledger untouched",
    },
    "bad-work": {
      nodes: [
        { label: "Plaintext ==", sub: "insecure code", tone: "danger" as const },
        { label: "AST Verifier", sub: executed ? "4 checks failed" : "static rules", tone: executed ? ("danger" as const) : ("neutral" as const) },
        { label: "Ledger Penalty", sub: "50.0 → 40.0", tone: "danger" as const },
      ],
      edge1: "× KDF missing",
      edge2: "-10.0 penalty",
    },
  }[kind];

  const nodes: Node[] = config.nodes.map((n, i) => ({
    id: `${kind}-${i}`,
    type: "step",
    position: { x: i * 265, y: 20 },
    data: n,
    draggable: false,
  }));

  const edges: Edge[] = [
    {
      id: `${kind}-e1`,
      source: `${kind}-0`,
      target: `${kind}-1`,
      label: config.edge1,
      labelStyle: { fill: dangerColor, fontSize: 9, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: labelBg, stroke: labelStroke },
      style: { stroke: dangerColor, strokeWidth: 1.2, strokeDasharray: "4 3" },
      markerEnd: { type: MarkerType.ArrowClosed, color: dangerColor, width: 10, height: 10 },
    },
    {
      id: `${kind}-e2`,
      source: `${kind}-1`,
      target: `${kind}-2`,
      label: config.edge2,
      labelStyle: { fill: isLight ? "#4b5563" : "#8b8b93", fontSize: 9, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: labelBg, stroke: labelStroke },
      style: { stroke: kind === "bad-work" ? dangerColor : successColor, strokeWidth: 1.2 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: kind === "bad-work" ? dangerColor : successColor,
        width: 10,
        height: 10,
      },
    },
  ];

  return (
    <div className="h-[116px] w-full overflow-hidden rounded-[5px] border border-[var(--border)] bg-[var(--flow-bg)]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.16 }}
        nodesConnectable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={14}
          size={1}
          color={isLight ? "#d4d8de" : "#1c1c1f"}
        />
      </ReactFlow>
    </div>
  );
}
