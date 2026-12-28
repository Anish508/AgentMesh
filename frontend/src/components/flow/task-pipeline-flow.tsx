"use client";

import { useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { TaskExecutionTimeline } from "@/lib/api";

type StepState = "idle" | "active" | "done" | "error";

interface PipelineNodeData extends Record<string, unknown> {
  label: string;
  meta: string;
  state: StepState;
  selected: boolean;
}

function PipelineNode({ data }: NodeProps<Node<PipelineNodeData>>) {
  const { label, meta, state, selected } = data;
  const borderClass =
    state === "error"
      ? "border-[#ef4444]"
      : state === "active"
        ? "border-[#3b82f6] node-active-pulse"
        : state === "done"
          ? selected
            ? "border-[#3b82f6]"
            : "border-[#10b981]/50"
          : selected
            ? "border-[#3b82f6]"
            : "border-[#2a2a2e]";

  const dotClass =
    state === "error"
      ? "bg-[#ef4444]"
      : state === "active"
        ? "bg-[#3b82f6] animate-pulse"
        : state === "done"
          ? "bg-[#10b981]"
          : "bg-[#52525b]";

  return (
    <div className={`w-[168px] rounded-[6px] border bg-[#111113] px-3 py-2.5 ${borderClass}`}>
      <Handle type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-[#52525b]" />
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
        <p className="truncate text-[12px] font-medium text-[#ededef]">{label}</p>
      </div>
      <p className="mt-1 truncate font-mono text-[10px] text-[#8b8b93]">{meta}</p>
      <Handle type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-[#52525b]" />
    </div>
  );
}

const nodeTypes = { pipeline: PipelineNode };

export function TaskPipelineFlow({
  status,
  timeline,
  selectedId,
  onSelectNode,
  onSelectEdge,
}: {
  status: string;
  timeline: TaskExecutionTimeline | null;
  selectedId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
}) {
  const { nodes, edges } = useMemo(() => {
    const failed = status === "FAILED" || status === "CANCELLED";
    const order = ["PENDING", "DISCOVERING", "ASSIGNED", "IN_PROGRESS", "VERIFYING", "COMPLETED"];
    const idx = failed ? order.indexOf("VERIFYING") : order.indexOf(status);

    const resolveState = (stepIdx: number): StepState => {
      if (failed && stepIdx === order.length - 1) return "error";
      if (status === "COMPLETED") return "done";
      if (idx < 0) return "idle";
      if (stepIdx < idx) return "done";
      if (stepIdx === idx) return "active";
      return "idle";
    };

    const researchOut = timeline?.outputs.some((o) => o.agent_role === "research");
    const riskOut = timeline?.outputs.some((o) => o.agent_role === "risk_analysis");
    const verDone = (timeline?.verifications.length ?? 0) > 0;

    const specs: Array<{ id: string; label: string; meta: string; state: StepState }> = [
      { id: "task", label: "Task Submitted", meta: timeline?.task.domain ?? "supply-chain", state: resolveState(0) },
      {
        id: "discovery",
        label: "Discovery Engine",
        meta: timeline ? `${timeline.assignments.length} assigned` : "0.40/0.30/0.15/0.15",
        state: (timeline?.assignments.length ?? 0) > 0 ? "done" : resolveState(1),
      },
      {
        id: "research",
        label: "Research Agent",
        meta: researchOut ? "Output validated" : "Gemini synthesis",
        state: researchOut ? "done" : resolveState(3),
      },
      {
        id: "risk",
        label: "Risk Analysis",
        meta: riskOut ? "Math computed" : "SKU impact + risk",
        state: riskOut ? "done" : resolveState(3),
      },
      {
        id: "verification",
        label: "Verification Agent",
        meta: verDone
          ? `${timeline?.verifications[0]?.status ?? "DONE"}`
          : "Deterministic + Groq",
        state: verDone
          ? timeline?.verifications[0]?.status === "PASSED"
            ? "done"
            : "error"
          : resolveState(4),
      },
      {
        id: "report",
        label: "Report & Ledger",
        meta:
          (timeline?.reputation_events.length ?? 0) > 0
            ? `${timeline?.reputation_events.length} ledger delta(s)`
            : "Immutable update",
        state:
          status === "COMPLETED"
            ? "done"
            : failed
              ? "error"
              : "idle",
      },
    ];

    const builtNodes: Node[] = specs.map((s, i) => ({
      id: s.id,
      type: "pipeline",
      position: { x: i * 210, y: 40 },
      data: { label: s.label, meta: s.meta, state: s.state, selected: selectedId === s.id },
      draggable: false,
    }));

    const edgeLabels: Array<{ id: string; source: string; target: string; label: string }> = [
      { id: "e-task-disc", source: "task", target: "discovery", label: "SEARCH" },
      { id: "e-disc-res", source: "discovery", target: "research", label: "ASSIGN" },
      { id: "e-res-risk", source: "research", target: "risk", label: "TASK_RESULT" },
      { id: "e-risk-ver", source: "risk", target: "verification", label: "VERIFY_REQ" },
      { id: "e-ver-rep", source: "verification", target: "report", label: "VERIFY_RES" },
    ];

    const builtEdges: Edge[] = edgeLabels.map((el) => {
      const done = specs.find((s) => s.id === el.source)?.state === "done";
      const color = done ? "#10b981" : "#323236";
      return {
        id: el.id,
        source: el.source,
        target: el.target,
        label: el.label,
        labelStyle: { fill: "#8b8b93", fontSize: 9, fontFamily: "var(--font-mono)" },
        labelBgStyle: { fill: "#09090b", stroke: "#222225", strokeWidth: 1 },
        labelBgPadding: [3, 2],
        labelBgBorderRadius: 3,
        style: { stroke: color, strokeWidth: 1.4 },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 12, height: 12 },
      };
    });

    return { nodes: builtNodes, edges: builtEdges };
  }, [status, timeline, selectedId]);

  return (
    <div className="h-[168px] w-full overflow-hidden rounded-[6px] border border-[var(--border)] bg-[#09090b]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        nodesConnectable={false}
        onNodeClick={(_, node) => onSelectNode(node.id)}
        onEdgeClick={(_, edge) => onSelectEdge(edge.id)}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#1c1c1f" />
        <Controls showInteractive={false} showZoom={false} />
      </ReactFlow>
    </div>
  );
}
