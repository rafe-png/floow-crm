"use client";

import { useCallback, useMemo, useState } from "react";
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position, MarkerType,
  applyNodeChanges, applyEdgeChanges, addEdge,
  type Node, type Edge, type NodeChange, type EdgeChange, type Connection, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Plus, Trash2, Palette } from "lucide-react";

// ── Modelo salvo (JSON em playbooks.conteudo) ─────────────────────────────
type GNode = { id: string; label: string; x: number; y: number; color?: string };
type GEdge = { id: string; source: string; target: string; label?: string; sh?: string | null; th?: string | null };
export type Graph = { nodes: GNode[]; edges: GEdge[] };

// Detecta se o conteúdo é um grafo JSON (novo editor visual) e não Mermaid legado.
export function isGraphJson(s: string): boolean {
  const t = (s || "").trim();
  if (!t.startsWith("{")) return false;
  try { const g = JSON.parse(t); return Array.isArray(g?.nodes); } catch { return false; }
}

const PALETTE: Record<string, { bg: string; bd: string }> = {
  zinc: { bg: "#27272a", bd: "#a1a1aa" },
  blue: { bg: "#0c2a3f", bd: "#38bdf8" },
  yellow: { bg: "#3b2f0b", bd: "#f5c518" },
  green: { bg: "#052e16", bd: "#22c55e" },
  red: { bg: "#3f1214", bd: "#ef4444" },
  purple: { bg: "#2e1065", bd: "#a78bfa" },
};
const colorOf = (c?: string) => PALETTE[c || "zinc"] || PALETTE.zinc;

// ── Nó customizado (caixa arredondada, editável no duplo-clique) ──────────
type FloowData = {
  label: string; color?: string; editable?: boolean;
  editing?: boolean; onStart?: (id: string) => void; onCommit?: (id: string, v: string) => void;
};
function FloowNode({ id, data, selected }: NodeProps<Node<FloowData>>) {
  const c = colorOf(data.color);
  return (
    <div
      style={{ background: c.bg, borderColor: c.bd }}
      className={`min-w-[90px] max-w-[240px] rounded-xl border-2 px-3 py-2 text-center text-sm text-white shadow-lg ${selected ? "ring-2 ring-[#f5c518] ring-offset-2 ring-offset-[#0c0c0e]" : ""}`}
    >
      <Handle type="target" position={Position.Top} id="t" className="!h-2 !w-2 !border-0 !bg-white/40" />
      <Handle type="target" position={Position.Left} id="l" className="!h-2 !w-2 !border-0 !bg-white/40" />
      {data.editing ? (
        <input
          autoFocus
          defaultValue={data.label}
          onBlur={(e) => data.onCommit?.(id, e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="nodrag w-full min-w-[120px] bg-transparent text-center outline-none"
        />
      ) : (
        <span
          onDoubleClick={() => data.editable && data.onStart?.(id)}
          className="block whitespace-pre-wrap leading-snug"
        >
          {data.label || "—"}
        </span>
      )}
      <Handle type="source" position={Position.Right} id="r" className="!h-2 !w-2 !border-0 !bg-white/40" />
      <Handle type="source" position={Position.Bottom} id="b" className="!h-2 !w-2 !border-0 !bg-white/40" />
    </div>
  );
}
const nodeTypes = { floow: FloowNode };
const defaultEdgeOptions = { markerEnd: { type: MarkerType.ArrowClosed, color: "#a1a1aa" }, style: { stroke: "#a1a1aa", strokeWidth: 1.5 } };

// ── Editor / visualizador ─────────────────────────────────────────────────
export function GraphEditor({ value, onChange, editable }: { value: string; onChange?: (json: string) => void; editable?: boolean }) {
  const [nodes, setNodes] = useState<Node<FloowData>[]>(() => parseNodes(value));
  const [edges, setEdges] = useState<Edge[]>(() => parseEdges(value));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);

  const push = useCallback((ns: Node<FloowData>[], es: Edge[]) => {
    onChange?.(serialize(ns, es));
  }, [onChange]);

  const onNodesChange = useCallback((ch: NodeChange<Node<FloowData>>[]) => {
    setNodes((cur) => { const nx = applyNodeChanges(ch, cur); push(nx, edges); return nx; });
  }, [edges, push]);
  const onEdgesChange = useCallback((ch: EdgeChange[]) => {
    setEdges((cur) => { const nx = applyEdgeChanges(ch, cur); push(nodes, nx); return nx; });
  }, [nodes, push]);
  const onConnect = useCallback((c: Connection) => {
    setEdges((cur) => { const nx = addEdge({ ...c, id: crypto.randomUUID() }, cur); push(nodes, nx); return nx; });
  }, [nodes, push]);

  const startEdit = useCallback((id: string) => setEditingId(id), []);
  const commit = useCallback((id: string, v: string) => {
    setEditingId(null);
    setNodes((cur) => { const nx = cur.map((n) => n.id === id ? { ...n, data: { ...n.data, label: v } } : n); push(nx, edges); return nx; });
  }, [edges, push]);

  function addNode() {
    const n: Node<FloowData> = {
      id: crypto.randomUUID(), type: "floow",
      position: { x: 120 + (nodes.length % 5) * 60, y: 80 + nodes.length * 30 },
      data: { label: "Novo", color: "zinc" },
    };
    setNodes((cur) => { const nx = [...cur, n]; push(nx, edges); return nx; });
    setSelId(n.id); setEditingId(n.id);
  }
  function paint(color: string) {
    if (!selId) return;
    setNodes((cur) => { const nx = cur.map((n) => n.id === selId ? { ...n, data: { ...n.data, color } } : n); push(nx, edges); return nx; });
  }
  function removeSelected() {
    if (!selId) return;
    setNodes((cur) => {
      const nx = cur.filter((n) => n.id !== selId);
      setEdges((ce) => { const ne = ce.filter((e) => e.source !== selId && e.target !== selId); push(nx, ne); return ne; });
      return nx;
    });
    setSelId(null);
  }

  // Injeta flags/handlers de edição nos nós exibidos (sem sujar o estado salvo).
  const displayNodes = useMemo(() => nodes.map((n) => ({
    ...n,
    data: { ...n.data, editable, editing: editable && n.id === editingId, onStart: startEdit, onCommit: commit },
  })), [nodes, editable, editingId, startEdit, commit]);

  return (
    <div className="relative h-full min-h-[440px] w-full overflow-hidden rounded-xl border border-zinc-800 bg-[#0c0c0e]">
      <ReactFlow
        nodes={displayNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        onNodesChange={editable ? onNodesChange : undefined}
        onEdgesChange={editable ? onEdgesChange : undefined}
        onConnect={editable ? onConnect : undefined}
        onNodeClick={(_, n) => setSelId(n.id)}
        onPaneClick={() => { setSelId(null); setEditingId(null); }}
        nodesDraggable={!!editable}
        nodesConnectable={!!editable}
        elementsSelectable={!!editable}
        deleteKeyCode={editable ? ["Delete", "Backspace"] : null}
        onNodesDelete={() => setSelId(null)}
        fitView
        proOptions={{ hideAttribution: true }}
        minZoom={0.2}
        maxZoom={2.5}
      >
        <Background color="#27272a" gap={20} />
        <Controls showInteractive={false} className="!border-zinc-700 [&_button]:!border-zinc-700 [&_button]:!bg-zinc-900 [&_button]:!fill-zinc-300" />
        <MiniMap pannable zoomable className="!bg-zinc-950" nodeColor={(n) => colorOf((n.data as FloowData)?.color).bd} maskColor="rgba(0,0,0,.6)" />
      </ReactFlow>

      {editable && (
        <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-1.5 backdrop-blur">
          <button onClick={addNode} className="flex items-center gap-1.5 rounded-lg bg-[#f5c518] px-2.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633]">
            <Plus size={14} /> Nó
          </button>
          <span className="mx-0.5 h-5 w-px bg-zinc-800" />
          <Palette size={13} className="text-zinc-500" />
          {Object.entries(PALETTE).map(([k, c]) => (
            <button key={k} onClick={() => paint(k)} disabled={!selId} title={`Pintar de ${k}`}
              style={{ background: c.bd }}
              className="h-5 w-5 rounded-full ring-1 ring-white/20 transition disabled:opacity-30 hover:scale-110" />
          ))}
          <span className="mx-0.5 h-5 w-px bg-zinc-800" />
          <button onClick={removeSelected} disabled={!selId} title="Excluir selecionado" className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/10 disabled:opacity-30">
            <Trash2 size={14} />
          </button>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-md bg-zinc-950/70 px-2 py-1 text-[10px] text-zinc-500 backdrop-blur">
        {editable ? "duplo-clique edita · arraste das bordas pra ligar · Delete apaga" : "arraste pra mover · zoom pelos controles"}
      </div>
    </div>
  );
}

// ── (de)serialização ──────────────────────────────────────────────────────
function parseGraph(value: string): Graph {
  try { const g = JSON.parse((value || "").trim()); if (Array.isArray(g?.nodes)) return { nodes: g.nodes, edges: g.edges ?? [] }; } catch { /* ignore */ }
  return { nodes: [], edges: [] };
}
function parseNodes(value: string): Node<FloowData>[] {
  return parseGraph(value).nodes.map((n) => ({
    id: n.id, type: "floow", position: { x: n.x ?? 0, y: n.y ?? 0 }, data: { label: n.label ?? "", color: n.color },
  }));
}
function parseEdges(value: string): Edge[] {
  return parseGraph(value).edges.map((e) => ({
    id: e.id, source: e.source, target: e.target, label: e.label,
    sourceHandle: e.sh ?? undefined, targetHandle: e.th ?? undefined,
  }));
}
function serialize(nodes: Node<FloowData>[], edges: Edge[]): string {
  const g: Graph = {
    nodes: nodes.map((n) => ({ id: n.id, label: n.data.label ?? "", x: Math.round(n.position.x), y: Math.round(n.position.y), color: n.data.color })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: typeof e.label === "string" ? e.label : undefined, sh: e.sourceHandle, th: e.targetHandle })),
  };
  return JSON.stringify(g);
}
