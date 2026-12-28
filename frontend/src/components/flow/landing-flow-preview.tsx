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
  hasTarget: boolean;
  hasSource: boolean;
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
    <div className={`w-[280px] rounded-[8px] border bg-[var(--surface)] px-5 py-4 ${borderColor}`}>
      {data.hasTarget && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-2 !w-2 !border-0 !bg-[var(--flow-handle)]"
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--text-muted)]">
          {data.step}
        </span>
        <span className={`h-2 w-2 rounded-full ${dotColor}`} />
      </div>
      <p className="mt-2 text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
        {data.title}
      </p>
      <p className="mt-1.5 text-[13.5px] leading-5 text-[var(--text-secondary)]">
        {data.detail}
      </p>
      <p className="mt-3.5 border-t border-[var(--border-subtle)] pt-2.5 font-mono text-[11.5px] text-[var(--text-muted)]">
        {data.keyTag}
      </p>
      {data.hasSource && (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-2 !w-2 !border-0 !bg-[var(--flow-handle)]"
        />
      )}
    </div>
  );
}

const nodeTypes = { preview: PreviewNode };

export function LandingFlowPreview() {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";

  const edgeColor = isLight ? "#059669" : "#10b981";
  const labelBg = isLight ? "#ffffff" : "#111113";
  const labelBorder = isLight ? "#cbd2d9" : "#2a2a2f";
  const labelColor = isLight ? "#111318" : "#ededef";

  const nodes: Node[] = [
    {
      id: "research",
      type: "preview",
      position: { x: 0, y: 20 },
      draggable: false,
      data: {
        step: "Stage 1 · Research",
        title: "Research Agent",
        detail: "Gathers evidence and cites structured source records from your data.",
        keyTag: "key:ed25519 · rep 50.0+",
        tone: "neutral",
        hasTarget: false,
        hasSource: true,
      },
    },
    {
      id: "risk",
      type: "preview",
      position: { x: 470, y: 20 },
      draggable: false,
      data: {
        step: "Stage 2 · Analysis",
        title: "Risk Analysis",
        detail: "Analyzes attached datasets, quantifies key drivers and risks, and proposes mitigations.",
        keyTag: "key:ed25519 · schema-checked",
        tone: "accent",
        hasTarget: true,
        hasSource: true,
      },
    },
    {
      id: "verification",
      type: "preview",
      position: { x: 940, y: 20 },
      draggable: false,
      data: {
        step: "Stage 3 · Verifier",
        title: "Verification",
        detail: "Audits formulas and citations before updating the ledger.",
        keyTag: "deterministic rules + ledger",
        tone: "success",
        hasTarget: true,
        hasSource: false,
      },
    },
  ];

  const edges: Edge[] = [
    {
      id: "e-res-risk",
      source: "research",
      target: "risk",
      type: "straight",
      label: "TASK_RESULT",
      labelStyle: {
        fill: labelColor,
        fontSize: 11,
        fontWeight: 500,
        fontFamily: "var(--font-mono)",
      },
      labelBgStyle: { fill: labelBg, stroke: labelBorder, strokeWidth: 1 },
      labelBgPadding: [8, 4],
      labelBgBorderRadius: 4,
      style: { stroke: edgeColor, strokeWidth: 1.6 },
      markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor, width: 15, height: 15 },
    },
    {
      id: "e-risk-ver",
      source: "risk",
      target: "verification",
      type: "straight",
      label: "VERIFY_REQ",
      labelStyle: {
        fill: labelColor,
        fontSize: 11,
        fontWeight: 500,
        fontFamily: "var(--font-mono)",
      },
      labelBgStyle: { fill: labelBg, stroke: labelBorder, strokeWidth: 1 },
      labelBgPadding: [8, 4],
      labelBgBorderRadius: 4,
      style: { stroke: edgeColor, strokeWidth: 1.6 },
      markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor, width: 15, height: 15 },
    },
  ];

  return (
    <div
      className="h-[248px] w-full overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--flow-bg)]"
      role="region"
      aria-label="Three-agent signed workflow diagram"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.16, maxZoom: 1.05 }}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color={isLight ? "#d4d8de" : "#1f1f23"}
        />
      </ReactFlow>
    </div>
  );
}
