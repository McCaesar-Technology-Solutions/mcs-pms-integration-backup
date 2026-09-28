/**
 * Chainable Supabase-like stub for DEMO_MODE.
 * Returns empty data by default so pages that still hit createClient do not crash.
 */

type Result = { data: unknown; error: null; count: number | null }

function emptyResult(data: unknown = []): Result {
  return { data, error: null, count: Array.isArray(data) ? data.length : null }
}

function createBuilder(initialData: unknown = []): Record<string, unknown> {
  let single = false
  let maybe = false
  let head = false

  const builder: Record<string, unknown> = {}

  const terminal = async (): Promise<Result> => {
    if (head) return emptyResult(null)
    if (single || maybe) {
      const row = Array.isArray(initialData) ? initialData[0] ?? null : initialData
      return emptyResult(row)
    }
    return emptyResult(initialData)
  }

  const passthrough = () => builder

  for (const method of [
    'select',
    'insert',
    'update',
    'upsert',
    'delete',
    'eq',
    'neq',
    'gt',
    'gte',
    'lt',
    'lte',
    'like',
    'ilike',
    'is',
    'in',
    'contains',
    'containedBy',
    'rangeGt',
    'rangeGte',
    'rangeLt',
    'rangeLte',
    'rangeAdjacent',
    'overlaps',
    'textSearch',
    'match',
    'not',
    'or',
    'filter',
    'order',
    'limit',
    'range',
    'abortSignal',
    'returns',
    'csv',
    'geojson',
    'explain',
  ]) {
    builder[method] = passthrough
  }

  builder.single = () => {
    single = true
    return builder
  }
  builder.maybeSingle = () => {
    maybe = true
    return builder
  }
  builder.throwOnError = () => builder

  // Make thenable so `await supabase.from(...).select(...)` works
  builder.then = (
    onfulfilled?: (value: Result) => unknown,
    onrejected?: (reason: unknown) => unknown,
  ) => terminal().then(onfulfilled, onrejected)

  // head:true count queries
  const originalSelect = builder.select as () => typeof builder
  builder.select = (...args: unknown[]) => {
    const opts = args[1] as { head?: boolean; count?: string } | undefined
    if (opts?.head) head = true
    return originalSelect()
  }

  return builder
}

function createChannelStub() {
  const channel: {
    on: (...args: unknown[]) => typeof channel
    subscribe: (cb?: (status: string) => void) => typeof channel
    unsubscribe: () => undefined
  } = {
    on: (..._args: unknown[]) => channel,
    subscribe: (cb?: (status: string) => void) => {
      cb?.('SUBSCRIBED')
      return channel
    },
    unsubscribe: () => undefined,
  }
  return channel
}

export function createDemoStubClient() {
  return {
    from: (_table: string) => createBuilder([]),
    auth: {
      getUser: async () => ({
        data: { user: null },
        error: null,
      }),
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
    channel: (_name?: string) => createChannelStub(),
    removeChannel: () => undefined,
    storage: {
      from: () => ({
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
        createSignedUrl: async () => ({ data: null, error: null }),
        upload: async () => ({ data: null, error: null }),
        remove: async () => ({ data: null, error: null }),
      }),
    },
    rpc: async () => emptyResult(null),
  }
}

export type DemoStubClient = ReturnType<typeof createDemoStubClient>
