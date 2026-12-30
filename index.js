/** Host half: permanent deletion routes for the Session and workspace context menus. */

export const name = 'quick-delete'
export const inject = ['connection', 'workspaceRegistry']

const SESSION_PATH = '/api/quick-delete/session'
const WORKSPACE_PATH = '/api/quick-delete/workspace'

function reply(status, body) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

async function readId(request) {
  let body
  try {
    body = await request.json()
  } catch {
    return null
  }
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  return id === '' ? null : id
}

/**
 * Delete the workspace's root sessions. Each root cascades to its subagent and
 * side-conversation descendants through the native Session deletion service.
 */
async function deleteWorkspaceSessions(registry, workspace) {
  const sessionIds = [...(workspace.sessionIds ?? [])]
  const idSet = new Set(sessionIds)
  const headers = typeof workspace.getSessionHeaders === 'function' ? workspace.getSessionHeaders() : []
  const parentOf = new Map(headers.map(header => [header.id, header.parentSession]))
  const roots = sessionIds.filter(id => {
    const parent = parentOf.get(id)
    return parent === undefined || !idSet.has(parent)
  })
  if (roots.length === 0 && sessionIds.length > 0) roots.push(...sessionIds)

  const deleted = []
  const deletedSet = new Set()
  const failed = []
  for (const id of roots) {
    if (deletedSet.has(id)) continue
    try {
      const ids = await registry.deleteSession(id)
      deleted.push(...ids)
      for (const gone of ids) deletedSet.add(gone)
    } catch (error) {
      failed.push({ id, message: String(error?.message ?? error) })
    }
  }
  return { deleted, failed }
}

export function apply(ctx) {
  ctx.effect(() => ctx.connection.fetch.register({
    path: SESSION_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const id = await readId(request)
      if (id === null) {
        return reply(400, { ok: false, error: { code: 'INVALID_ID', message: '缺少有效的会话 id' } })
      }
      try {
        const deleted = await ctx.workspaceRegistry.deleteSession(id)
        return reply(200, { ok: true, deleted })
      } catch (error) {
        return reply(500, { ok: false, error: { code: 'DELETE_FAILED', message: String(error?.message ?? error) } })
      }
    },
  }), 'quick-delete: session route')

  ctx.effect(() => ctx.connection.fetch.register({
    path: WORKSPACE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const id = await readId(request)
      if (id === null) {
        return reply(400, { ok: false, error: { code: 'INVALID_ID', message: '缺少有效的工作区 id' } })
      }
      const workspace = ctx.workspaceRegistry.get(id)
      if (workspace === undefined) {
        return reply(404, { ok: false, error: { code: 'NOT_FOUND', message: '工作区不存在' } })
      }
      try {
        const { deleted, failed } = await deleteWorkspaceSessions(ctx.workspaceRegistry, workspace)
        if (failed.length > 0) {
          return reply(409, {
            ok: false,
            deleted,
            failed,
            error: {
              code: 'DELETE_FAILED',
              message: `有 ${failed.length} 个会话未能删除，工作区保留。`,
            },
          })
        }
        const workspaceDeleted = await ctx.workspaceRegistry.delete(id)
        return reply(200, { ok: true, deleted, workspaceDeleted })
      } catch (error) {
        return reply(500, { ok: false, error: { code: 'DELETE_FAILED', message: String(error?.message ?? error) } })
      }
    },
  }), 'quick-delete: workspace route')
}
