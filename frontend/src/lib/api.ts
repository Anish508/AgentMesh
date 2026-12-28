// Empty string uses same-origin routing (Vercel Services `/api/(.*)` rewrite & `vercel dev`).
// Set NEXT_PUBLIC_API_URL only when running frontend and backend on separate origins.
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "") || "";

const TOKEN_STORAGE_KEY = "agentmesh_jwt_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export interface ServiceCheck {
  status: "ok" | "error" | "unconfigured" | "degraded";
  ok: boolean;
  host?: string | null;
  database?: string | null;
  server_version?: string | null;
  bucket?: string | null;
  region?: string | null;
  namespace_cache?: string;
  namespace_app?: string;
  error?: string;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  environment: string;
  runtime: string;
  timestamp: string;
  services: {
    postgres: ServiceCheck;
    object_storage: ServiceCheck;
    redis: ServiceCheck;
    llm_providers: {
      gemini: { configured: boolean; model: string };
      groq: { configured: boolean; model: string };
      default_provider: string;
    };
  };
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
}

export interface AgentCapability {
  capability: string;
  description: string;
  proficiency: number;
}

export interface AgentPermission {
  permission: string;
  scope: string;
  granted_by: string;
  revoked_at: string | null;
}

export interface AgentKeyInfo {
  key_id: string;
  algorithm: string;
  public_key_b64: string;
  status: string;
  created_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface AgentProfile {
  id: string;
  handle: string;
  name: string;
  owner: string;
  description: string;
  domain: string;
  input_formats: string[];
  output_formats: string[];
  reputation_score: number;
  availability_status: string;
  is_system: boolean;
  is_test_account: boolean;
  public_key: string | null;
  active_key_id: string | null;
  capabilities: AgentCapability[];
  permissions: AgentPermission[];
  keys: AgentKeyInfo[];
  created_at: string;
  updated_at: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  domain: string;
  status: string;
  required_capabilities: string[];
  required_permissions: string[];
  dataset_object_key: string | null;
  report_object_key: string | null;
  final_report: Record<string, unknown> | null;
  failure_reason: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface DiscoveryCandidate {
  agent_id: string;
  handle: string;
  name: string;
  domain: string;
  availability_status: string;
  reputation_score: number;
  eligible: boolean;
  ineligible_reasons: string[];
  matched_capabilities: string[];
  missing_capabilities: string[];
  capability_match_score: number;
  reputation_component: number;
  availability_component: number;
  permission_component: number;
  discovery_score: number;
  selection_reason: string;
}

export interface NetworkStats {
  total_agents: number;
  active_agents: number;
  suspended_agents: number;
  running_tasks: number;
  completed_tasks: number;
  failed_tasks: number;
  cancelled_tasks: number;
  average_reputation: number;
  security_incidents: number;
  emergency_stop: boolean;
  cache_hit?: boolean;
  agent_reputation_breakdown: Array<{
    handle: string;
    name: string;
    reputation_score: number;
    status: string;
    is_test_account: boolean;
  }>;
}

export interface SecurityEventItem {
  id: string;
  event_type: string;
  severity: string;
  claimed_agent_id: string | null;
  actual_agent_id: string | null;
  task_id: string | null;
  summary: string;
  details: Record<string, unknown>;
  blocked: boolean;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  actor_type: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  task_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ReputationEventItem {
  id: string;
  agent_id: string;
  previous_score: number;
  delta: number;
  new_score: number;
  event_type: string;
  task_id: string | null;
  explanation: string;
  created_at: string;
}

export interface ReviewItem {
  id: string;
  task_id: string | null;
  reviewer_agent_id: string;
  subject_agent_id: string;
  rating: number;
  comment: string | null;
  status: string;
  rejection_reason: string | null;
  created_at: string;
}

export interface AgentMessageItem {
  id: string;
  message_id: string;
  sender_agent_id: string;
  receiver_agent_id: string | null;
  task_id: string | null;
  message_type: string;
  payload: Record<string, unknown>;
  timestamp: string;
  correlation_id: string;
  signing_key_id: string | null;
  signature_verified: boolean;
  rejected_reason: string | null;
  created_at: string;
}

export interface LLMUsageItem {
  id: string;
  provider: string;
  model: string;
  operation: string;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number;
  retry_count: number;
  cache_hit: boolean;
  error_status: string | null;
  created_at: string;
}

export interface TaskExecutionTimeline {
  task: TaskRecord;
  assignments: Array<{
    agent_id: string;
    handle: string | null;
    name: string | null;
    role: string;
    discovery_score: number;
    score_breakdown: Record<string, number>;
    selection_reason: string;
    status: string;
    assigned_at: string;
  }>;
  messages: Array<{
    message_id: string;
    sender_agent_id: string;
    receiver_agent_id: string | null;
    message_type: string;
    payload: Record<string, unknown>;
    timestamp: string;
    signing_key_id: string | null;
    signature_verified: boolean;
    rejected_reason: string | null;
  }>;
  outputs: Array<{
    agent_id: string;
    agent_role: string;
    output_json: Record<string, unknown>;
    schema_valid: boolean;
    created_at: string;
  }>;
  verifications: Array<{
    id: string;
    status: string;
    deterministic_score: number;
    passed_checks: Array<{ check_name: string; expected: string; actual: string; detail: string }>;
    failed_checks: Array<{ check_name: string; expected: string; actual: string; detail: string }>;
    evidence_refs: string[];
    required_corrections: string[];
    llm_notes: string | null;
    created_at: string;
  }>;
  reputation_events: Array<{
    agent_id: string;
    previous_score: number;
    delta: number;
    new_score: number;
    event_type: string;
    explanation: string;
    created_at: string;
  }>;
  audit_logs: Array<{
    actor_type: string;
    actor_id: string | null;
    action: string;
    entity_type: string;
    details: Record<string, unknown>;
    created_at: string;
  }>;
}

export interface LLMStatusResponse {
  routing: Record<string, string>;
  default_provider: string;
  providers: Record<
    string,
    {
      provider: string;
      configured: boolean;
      ok: boolean;
      status_code?: number;
      model: string;
      error?: string;
    }
  >;
}

export interface DatasetItem {
  id: string;
  name: string;
  filename: string;
  content_type: string;
  domain: string;
  source_type: string;
  raw_object_key: string;
  processed_object_key: string | null;
  sha256: string;
  byte_size: number;
  row_count: number;
  chunk_count: number;
  estimated_raw_tokens: number;
  estimated_compact_tokens: number;
  token_savings_pct: number;
  schema_summary: Record<string, unknown>;
  status: string;
  error_message: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  latest_job: {
    id: string;
    status: string;
    attempts: number;
    queue_backend: string;
    error_message: string | null;
    completed_at: string | null;
  } | null;
}

export interface QueueStatus {
  queue_name: string;
  queue_backend: string;
  redis_depth: number | null;
  jobs: {
    QUEUED: number;
    PROCESSING: number;
    COMPLETED: number;
    FAILED: number;
  };
}

export interface QAThreadItem {
  id: string;
  dataset_id: string;
  dataset_name: string | null;
  title: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface QAMessageItem {
  id: string;
  thread_id: string;
  role: "user" | "assistant";
  mode: "fast_qa" | "deep_analysis";
  question_text: string | null;
  answer_payload: {
    direct_answer?: string;
    key_takeaways?: Array<{ point: string; evidence_ref?: string }>;
    key_metrics?: Array<{
      metric: string;
      value: string;
      unit?: string;
      evidence_ref?: string;
    }>;
    evidence_refs?: string[];
    recommendations?: string[];
    uncertainties?: string[];
  };
  verification_flags: {
    valid_refs_count?: number;
    cited_refs?: string[];
    unknown_refs?: string[];
    verified_metrics_count?: number;
    passed_checks_count?: number;
    failed_checks_count?: number;
    value_mismatches?: Array<{
      metric: string;
      claimed_value: string;
      cited_ref: string;
      suggested_ref: string;
      field: string;
      detail: string;
    }>;
    has_warnings?: boolean;
    verification_status?: string;
    deterministic_score?: number;
    llm_notes?: string;
  };
  evidence_refs: string[];
  linked_task_id: string | null;
  provider: string | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number;
  cache_hit: boolean;
  created_at: string;
}

export interface QAThreadDetail extends QAThreadItem {
  dataset_domain?: string;
  dataset_rows?: number;
  messages: QAMessageItem[];
  suggested_questions: string[];
}

export interface CitationLookup {
  dataset_id: string;
  dataset_name: string;
  ref: string;
  raw_text: string;
  parsed: Record<string, unknown> | null;
}

function formatApiErrorDetail(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const rec = item as { loc?: unknown[]; msg?: unknown };
          const loc = Array.isArray(rec.loc)
            ? rec.loc.filter((p) => p !== "body").join(".")
            : "";
          const msg = typeof rec.msg === "string" ? rec.msg : JSON.stringify(item);
          return loc ? `${loc}: ${msg}` : msg;
        }
        return String(item);
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" · ");
  }
  if (detail && typeof detail === "object") {
    return JSON.stringify(detail);
  }
  return fallback;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      detail = formatApiErrorDetail(body.detail, detail);
    } catch {
      // Keep status message fallback
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

export const api = {
  health: () => apiRequest<HealthResponse>("/api/health"),
  login: (email: string, password: string) =>
    apiRequest<{ access_token: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  demoLogin: () =>
    apiRequest<{ access_token: string; user: AuthUser }>("/api/auth/demo-login", {
      method: "POST",
    }),
  me: () => apiRequest<AuthUser>("/api/auth/me"),
  stats: () => apiRequest<NetworkStats>("/api/network/stats"),
  networkState: () =>
    apiRequest<{
      emergency_stop: boolean;
      emergency_reason: string | null;
      updated_by: string | null;
      updated_at: string;
    }>("/api/network/state"),
  emergencyStop: (reason: string) =>
    apiRequest<Record<string, unknown>>("/api/network/emergency-stop", {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  resumeNetwork: () =>
    apiRequest<Record<string, unknown>>("/api/network/resume", {
      method: "POST",
    }),
  listAgents: (includeTest = true) =>
    apiRequest<AgentProfile[]>(`/api/agents?include_test=${includeTest}`),
  registerAgent: (payload: Record<string, unknown>) =>
    apiRequest<{
      agent: AgentProfile;
      private_key_b64: string;
      key_warning: string;
    }>("/api/agents/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  suspendAgent: (agentId: string, reason: string) =>
    apiRequest<AgentProfile>(`/api/agents/${agentId}/suspend`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  revokeKey: (agentId: string, reason: string) =>
    apiRequest<AgentProfile>(`/api/agents/${agentId}/keys/revoke`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  revokePermission: (agentId: string, permission: string) =>
    apiRequest<AgentProfile>(
      `/api/agents/${agentId}/permissions/${encodeURIComponent(permission)}/revoke`,
      { method: "POST" }
    ),
  listMessages: (limit = 50) =>
    apiRequest<AgentMessageItem[]>(`/api/messages?limit=${limit}`),
  searchDiscovery: (payload: {
    required_capabilities: string[];
    required_permissions: string[];
    include_test_accounts?: boolean;
  }) =>
    apiRequest<{
      candidates: DiscoveryCandidate[];
      cache_hit: boolean;
    }>("/api/discovery/search", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listTasks: () => apiRequest<TaskRecord[]>("/api/tasks"),
  createTask: (payload: {
    title: string;
    description: string;
    domain?: string;
    dataset_id?: string | null;
    required_capabilities?: string[];
    required_permissions?: string[];
  }) =>
    apiRequest<TaskRecord>("/api/tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listDatasets: () => apiRequest<DatasetItem[]>("/api/datasets"),
  uploadDataset: async (file: File, name: string, domain: string): Promise<DatasetItem> => {
    const token = getStoredToken();
    const form = new FormData();
    form.append("file", file);
    if (name.trim()) form.append("name", name.trim());
    form.append("domain", domain.trim() || "general");
    const response = await fetch(`${API_BASE_URL}/api/datasets/upload`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
      cache: "no-store",
    });
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { detail?: unknown };
        detail = formatApiErrorDetail(body.detail, detail);
      } catch {
        // Fallback status message
      }
      throw new Error(detail);
    }
    return (await response.json()) as DatasetItem;
  },
  addInlineDataset: (payload: {
    name: string;
    domain: string;
    format: "text" | "csv" | "tsv" | "json";
    content: string;
  }) =>
    apiRequest<DatasetItem>("/api/datasets/inline", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getDatasetUrl: (datasetId: string) =>
    apiRequest<{
      dataset_id: string;
      bucket: string;
      key: string;
      expires_in_seconds: number;
      url: string;
    }>(`/api/datasets/${datasetId}/url`),
  deleteDataset: (datasetId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/api/datasets/${datasetId}`, {
      method: "DELETE",
    }),
  queueStatus: () => apiRequest<QueueStatus>("/api/datasets/queue/status"),
  processQueue: () =>
    apiRequest<{ processed_count: number; results: Array<Record<string, unknown>> }>(
      "/api/datasets/queue/process",
      { method: "POST" }
    ),
  getTaskExecution: (taskId: string) =>
    apiRequest<TaskExecutionTimeline>(`/api/tasks/${taskId}/execution`),
  cancelTask: (taskId: string, reason: string) =>
    apiRequest<TaskRecord>(`/api/tasks/${taskId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  runImpersonation: () =>
    apiRequest<Record<string, unknown>>("/api/attacks/impersonation", {
      method: "POST",
    }),
  runFakeReviews: (fakeAccountCount = 5) =>
    apiRequest<Record<string, unknown>>("/api/attacks/fake-reviews", {
      method: "POST",
      body: JSON.stringify({ fake_account_count: fakeAccountCount }),
    }),
  runBadWork: () =>
    apiRequest<Record<string, unknown>>("/api/attacks/bad-work", {
      method: "POST",
    }),
  submitReview: (payload: {
    reviewer_agent_id: string;
    subject_agent_id: string;
    task_id?: string | null;
    rating: number;
    comment?: string;
  }) =>
    apiRequest<ReviewItem>("/api/reviews", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  securityEvents: () => apiRequest<SecurityEventItem[]>("/api/security/events"),
  auditLogs: (actorType?: string) =>
    apiRequest<AuditLogItem[]>(
      actorType
        ? `/api/audit-logs?actor_type=${encodeURIComponent(actorType)}`
        : "/api/audit-logs"
    ),
  exportAuditLogs: () =>
    apiRequest<{
      storage: Record<string, unknown> | null;
      storage_error: string | null;
      snapshot: Record<string, unknown>;
    }>("/api/audit-logs/export", { method: "POST" }),
  reputationEvents: () =>
    apiRequest<ReputationEventItem[]>("/api/reputation/events"),
  reviews: () => apiRequest<ReviewItem[]>("/api/reviews"),
  llmStatus: () => apiRequest<LLMStatusResponse>("/api/llm/status"),
  llmUsage: () => apiRequest<LLMUsageItem[]>("/api/llm/usage"),
  listQAThreads: (datasetId?: string) =>
    apiRequest<QAThreadItem[]>(
      datasetId
        ? `/api/qa/threads?dataset_id=${encodeURIComponent(datasetId)}`
        : "/api/qa/threads"
    ),
  createQAThread: (datasetId: string, title?: string) =>
    apiRequest<QAThreadDetail>("/api/qa/threads", {
      method: "POST",
      body: JSON.stringify({ dataset_id: datasetId, title }),
    }),
  getQAThread: (threadId: string) =>
    apiRequest<QAThreadDetail>(`/api/qa/threads/${threadId}`),
  deleteQAThread: (threadId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/api/qa/threads/${threadId}`, {
      method: "DELETE",
    }),
  askQAQuestion: (threadId: string, question: string) =>
    apiRequest<{
      thread_title: string;
      user_message: QAMessageItem;
      assistant_message: QAMessageItem;
    }>(`/api/qa/threads/${threadId}/ask`, {
      method: "POST",
      body: JSON.stringify({ question }),
    }),
  attachDeepTaskToThread: (threadId: string, question: string, taskId: string) =>
    apiRequest<QAMessageItem>(`/api/qa/threads/${threadId}/attach-deep-task`, {
      method: "POST",
      body: JSON.stringify({ question, task_id: taskId }),
    }),
  lookupCitation: (datasetId: string, refId: string) =>
    apiRequest<CitationLookup>(
      `/api/qa/datasets/${datasetId}/ref/${encodeURIComponent(refId)}`
    ),
  exportQAThread: async (threadId: string, format: "markdown" | "json"): Promise<string> => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE_URL}/api/qa/threads/${threadId}/export?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
    return await res.text();
  },
};

export async function streamTaskRun(
  taskId: string,
  onEvent: (eventName: string, data: Record<string, unknown>) => void,
  signal?: AbortSignal
): Promise<void> {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE_URL}/api/tasks/${taskId}/run`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Stream failed with HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const lines = block.split("\n");
      let eventName = "message";
      let dataLine = "";
      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLine += line.slice(5).trim();
        }
      }
      if (dataLine) {
        try {
          onEvent(eventName, JSON.parse(dataLine) as Record<string, unknown>);
        } catch {
          onEvent(eventName, { raw: dataLine });
        }
      }
    }
  }
}
