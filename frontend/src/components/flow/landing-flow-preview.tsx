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

interface PreviewNodeData extends Record<string, unknown> {
  step: string;
  title: string;
  detail: string;
  keyTag: string;
  tone: "neutral" | "accent" | "success";
}

function PreviewNode({ data }: NodeProps<Node<PreviewNodeData>>) {
  const dotColor =
    data.tone === "success"
      ? "bg-[var(--success)]"
      : data.tone === "accent"
        ? "bg-[var(--accent)]"
        : "bg-[var(--text-secondary)]";

  const borderColor =
    data.tone === "success"
      ? "border-[var(--success-border)]"
      : data.tone === "accent"
        ? "border-[var(--accent-border)]"
        : "border-[var(--border)]";

  return (
    <div className={`w-[200px] rounded-[6px] border bg-[var(--surface)] px-3.5 py-3 ${borderColor}`}>
      <Handle
        type="target"
        position={Position.Left}
        className="!h-1.5 !w-1.5 !border-0 !bg-[var(--flow-handle)]"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
          {data.step}
        </span>
        <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      </div>
      <p className="mt-1.5 text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
        {data.title}
      </p>
      <p className="mt-0.5 text-[11px] leading-4 text-[var(--text-secondary)]">{data.detail}</p>
      <p className="mt-2 border-t border-[var(--border-subtle)] pt-1.5 font-mono text-[10px] text-[var(--text-muted)]">
        {data.keyTag}
      </p>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-1.5 !w-1.5 !border-0 !bg-[var(--flow-handle)]"
      />
    </div>
  );
}

const nodeTypes = { preview: PreviewNode };

export function LandingFlowPreview() {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";

  const edgeColor = isLight ? "#059669" : "#10b981";
  const labelBg = isLight ? "#ffffff" : "#111113";
  const labelBorder = isLight ? "#e2e5e9" : "#222225";
  const labelColor = isLight ? "#111318" : "#ededef";

  const nodes: Node[] = [
    {
      id: "research",
      type: "preview",
      position: { x: 0, y: 24 },
      draggable: false,
      data: {
        step: "01 · Agent",
        title: "Research Agent",
        detail: "Gathers evidence and cites structured source records.",
        keyTag: "key:ed25519 · rep 50.0+",
        tone: "neutral",
      },
    },
    {
      id: "risk",
      type: "preview",
      position: { x: 268, y: 24 },
      draggable: false,
      data: {
        step: "02 · Agent",
        title: "Risk Analysis",
        detail: "Computes affected SKUs, revenue exposure, and mitigations.",
        keyTag: "key:ed25519 · math-checked",
        tone: "accent",
      },
    },
    {
      id: "verification",
      type: "preview",
      position: { x: 536, y: 24 },
      draggable: false,
      data: {
        step: "03 · Verifier",
        title: "Verification",
        detail: "Audits formulas and citations before updating the ledger.",
        keyTag: "deterministic rules + ledger",
        tone: "success",
      },
    },
  ];

  const edges: Edge[] = [
    {
      id: "e-res-risk",
      source: "research",
      target: "risk",
      label: "signed TASK_RESULT",
      labelStyle: { fill: labelColor, fontSize: 10, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: labelBg, stroke: labelBorder, strokeWidth: 1 },
      labelBgPadding: [5, 3],
      labelBgBorderRadius: 3,
      style: { stroke: edgeColor, strokeWidth: 1.4 },
      markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor, width: 13, height: 13 },
    },
    {
      id: "e-risk-ver",
      source: "risk",
      target: "verification",
      label: "signed VERIFY_REQ",
      labelStyle: { fill: labelColor, fontSize: 10, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: labelBg, stroke: labelBorder, strokeWidth: 1 },
      labelBgPadding: [5, 3],
      labelBgBorderRadius: 3,
      style: { stroke: edgeColor, strokeWidth: 1.4 },
      markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor, width: 13, height: 13 },
    },
  ];

  return (
    <div
      className="h-[210px] w-full overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--flow-bg)]"
      role="region"
      aria-label="Three-agent signed workflow diagram"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={16}
          size={1}
          color={isLight ? "#d4d8de" : "#1c1c1f"}
        />
      </ReactFlow>
    </div>
  );
}
