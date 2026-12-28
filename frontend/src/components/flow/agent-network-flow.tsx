"use client";

import { useMemo } from "react";
import { useTheme } from "next-themes";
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
import type { AgentMessageItem, AgentProfile } from "@/lib/api";
import { formatScore } from "@/lib/format";

interface AgentNodeData extends Record<string, unknown> {
  agent: AgentProfile;
  selected: boolean;
}

function AgentCardNode({ data }: NodeProps<Node<AgentNodeData>>) {
  const { agent, selected } = data;
  const dotColor =
    agent.availability_status === "suspended"
      ? "bg-[var(--danger)]"
      : agent.availability_status === "available"
        ? "bg-[var(--success)]"
        : "bg-[var(--warning)]";
  const activePerms = agent.permissions.filter((p) => !p.revoked_at);

  return (
    <div
      className={`w-[220px] rounded-[6px] border bg-[var(--surface)] px-3 py-2.5 text-left transition-colors ${
        selected
          ? "border-[var(--accent)]"
          : agent.availability_status === "suspended"
            ? "border-[var(--danger-border)]"
            : "border-[var(--border)] hover:border-[var(--border-strong)]"
      }`}
    >
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-[var(--flow-handle)]" />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
            <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">{agent.name}</p>
          </div>
          <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
            {agent.active_key_id ?? "key:revoked"}
          </p>
        </div>
        <span className="tabular-nums shrink-0 rounded-[4px] border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
          {formatScore(agent.reputation_score)}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {activePerms.slice(0, 2).map((p) => (
          <span
            key={p.permission}
            className="rounded-[3px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
          >
            {p.permission}
          </span>
        ))}
        {activePerms.length > 2 && (
          <span className="rounded-[3px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
            +{activePerms.length - 2}
          </span>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-[var(--flow-handle)]" />
    </div>
  );
}

function HubNode() {
  return (
    <div className="rounded-[6px] border border-[var(--accent-border)] bg-[var(--surface-elevated)] px-4 py-2 text-center">
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-[var(--accent)]" />
      <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
        AgentMesh Router
      </p>
      <p className="font-mono text-[10px] text-[var(--text-secondary)]">Ed25519 Verify · Policy Gate</p>
      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-[var(--accent)]" />
    </div>
  );
}

const nodeTypes = {
  agentCard: AgentCardNode,
  hub: HubNode,
};

export function AgentNetworkFlow({
  agents,
  messages,
  selectedAgentId,
  onSelectAgent,
  onSelectEdgeMessages,
}: {
  agents: AgentProfile[];
  messages: AgentMessageItem[];
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string | null) => void;
  onSelectEdgeMessages?: (edgeMessages: AgentMessageItem[], label: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";

  const { nodes, edges } = useMemo(() => {
    const builtNodes: Node[] = [
      {
        id: "__hub__",
        type: "hub",
        position: { x: 340, y: 200 },
        data: {},
        draggable: false,
      },
    ];

    const rx = 310;
    const ry = 180;
    const visibleIds = new Set(agents.map((a) => a.id));
    agents.forEach((agent, idx) => {
      const angle = (idx / Math.max(1, agents.length)) * Math.PI * 2 - Math.PI / 2;
      builtNodes.push({
        id: agent.id,
        type: "agentCard",
        position: {
          x: 320 + Math.cos(angle) * rx,
          y: 190 + Math.sin(angle) * ry,
        },
        data: { agent, selected: agent.id === selectedAgentId },
      });
    });

    const grouped = new Map<string, AgentMessageItem[]>();
    messages.forEach((m) => {
      if (!visibleIds.has(m.sender_agent_id)) return;
      const target =
        m.receiver_agent_id && visibleIds.has(m.receiver_agent_id)
          ? m.receiver_agent_id
          : "__hub__";
      const key = `${m.sender_agent_id}->${target}`;
      const list = grouped.get(key) ?? [];
      list.push(m);
      grouped.set(key, list);
    });

    const builtEdges: Edge[] = Array.from(grouped.entries()).map(([key, edgeMsgs]) => {
      const [source, target] = key.split("->");
      const hasRejected = edgeMsgs.some((m) => !m.signature_verified || Boolean(m.rejected_reason));
      const color = hasRejected
        ? isLight ? "#dc2626" : "#ef4444"
        : isLight ? "#059669" : "#10b981";
      return {
        id: key,
        source,
        target,
        type: "smoothstep",
        label: `${edgeMsgs.length} msg${edgeMsgs.length === 1 ? "" : "s"}`,
        labelStyle: {
          fill: isLight ? "#111318" : "#ededef",
          fontSize: 10,
          fontFamily: "var(--font-mono)",
        },
        labelBgStyle: {
          fill: isLight ? "#ffffff" : "#111113",
          stroke: isLight ? "#e2e5e9" : "#222225",
          strokeWidth: 1,
        },
        labelBgPadding: [4, 2],
        labelBgBorderRadius: 3,
        style: {
          stroke: color,
          strokeWidth: 1.4,
          strokeDasharray: hasRejected ? "4 3" : undefined,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
        data: { edgeMsgs },
      };
    });

    return { nodes: builtNodes, edges: builtEdges };
  }, [agents, messages, selectedAgentId, isLight]);

  return (
    <div className="h-[460px] w-full overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--flow-bg)]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.28 }}
        onNodeClick={(_, node) => {
          if (node.id === "__hub__") {
            onSelectAgent(null);
          } else {
            onSelectAgent(node.id === selectedAgentId ? null : node.id);
          }
        }}
        onEdgeClick={(_, edge) => {
          if (!onSelectEdgeMessages) return;
          const msgs = (edge.data?.edgeMsgs as AgentMessageItem[]) ?? [];
          onSelectEdgeMessages(msgs, edge.id);
        }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={18}
          size={1}
          color={isLight ? "#d4d8de" : "#1c1c1f"}
        />
        <Controls position="top-right" showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
