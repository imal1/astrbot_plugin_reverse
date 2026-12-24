export type Stage = 'subtle' | 'emerging' | 'half_hidden' | 'revealing' | 'unmasked' | 'full'
export type Example = { user: string; assistant: string }
export type Draft = {
  name: string
  model_id?: string | null
  body: string
  fixed_settings: string
  base_persona_id: string | null
  examples: Example[]
  example_mode: 'follow_persona' | 'independent_stage' | 'base_only' | 'reverse_only' | 'disabled'
  example_stage: Stage
  stage?: Stage
}
export type Base = { id: string; name: string; body: string; examples: Example[] }
export type Progress = { x: number; h: number; c: number; trend: 'up' | 'flat' | 'down' }
export type Member = Platform & { user_id: string; label?: string }
export type Growth = Progress & {
  initial: Progress
  progress_revision: number
  enabled: boolean
  difficulty: 'very_easy' | 'easy' | 'normal' | 'hard' | 'very_hard'
  min_degree: number
  max_degree: number
  direction: 'both' | 'increase_only' | 'decrease_only'
  completion_threshold: number | null
  guide: string
  protection_enabled: boolean
  completion_active: boolean
  protected_x_floor: number | null
  protected_h_floor: number | null
  paused_reason: string | null
  access_mode: 'all' | 'whitelist' | 'blacklist'
  access_members: Member[]
  default_weight: number
  member_weights: (Member & { weight: number | null })[]
}
export type Persona = Draft & {
  id: string
  content_revision: number
  growth: Growth
  fusion_cache: {
    status: 'not_needed' | 'ready' | 'refreshing' | 'degraded' | 'failed'
    source: 'reverse' | 'fusion' | 'cache'
    last_error: { code: string; message: string } | null
    updated_at: number | null
    fused_x: number | null
  }
}
export type Platform = { platform: string; platform_instance_id: string }
export type Scene = Platform & { chat_type: 'private' | 'group'; target_id: string }
export type Binding = {
  id: string
  persona_id: string
  chat_type: Scene['chat_type']
  scope: 'target' | 'platform' | 'all'
  platform: string | null
  platform_instance_id: string | null
  target_id: string | null
  label?: string
  overrides?: string
  overridden_by?: string
  unbind_fallback?: string
}
export type Resolution = {
  persona_id: string | null
  layers: { scope: Binding['scope'] | 'native'; persona_id: string | null; binding_id: string | null }[]
}
export type Impact = {
  impact_id?: string
  bulk_rules?: {
    scope: 'platform' | 'all'
    platform: string
    chat_type: Scene['chat_type']
    after: string | null
  }[]
  scenes: (Scene & { before: string | null; after: string | null; changed: boolean })[]
  targets: number
  rules: number
  records: number
  progress?: Progress
  completion_active?: boolean
}
export type PreviewResult = {
  body: string
  examples: (Example & { source?: string })[]
  base_count: number
  reverse_count: number
  source: 'reverse' | 'fusion' | 'cache'
  error?: string
  reply?: string
}
export type Model = { id: string; name: string }
export type MemorySource = Model & {
  status: 'not_installed' | 'api_unavailable' | 'permission_denied' | 'daily_only' | 'available'
  scopes?: Model[]
}
export type Settings = {
  enabled: boolean
  command_enabled: boolean
  admin_scope?: 'astrbot' | 'custom'
  plugin_admins?: Member[]
  notify_admin_on_error?: boolean
  fusion_model_id: string | null
  eval_model_mode: 'decision' | 'custom_llm'
  eval_model_id: string | null
  eval_every_turns: number
  eval_idle_minutes: number
  memory_linkage_enabled: boolean
  memory_source_id: string | null
}
export type Snapshot = {
  version: number
  selected_id?: string
  personas: Persona[]
  bindings: Binding[]
  known_scenes?: Scene[]
  settings: Settings
  host_meta: {
    platforms: Platform[]
    base_personas: Base[]
    chat_models: Model[]
    decision_models: Model[]
    memory_sources: MemorySource[]
  }
  diagnostics: { status: string; message: string }[]
  clear_summary: {
    impact_id?: string
    personas: number
    bindings: number
    records: number
    caches: number
  }
}
export type LogEntry = {
  timestamp: number
  start_timestamp?: number
  count?: number
  source: string
  target: string
  event_type: string
  direction: string
  strength: number
  delta: number
  before: Progress
  after: Progress
  reason: string
  threshold: number
  completion_active: boolean
}
export type Logs = { records: LogEntry[]; sources: string[]; event_types: string[] }
export type Write = (action: string, payload: object) => Promise<Snapshot>
export type Management = { state: Snapshot; write: Write; dirty: (value: boolean) => void }
