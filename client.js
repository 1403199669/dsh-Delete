window.__ModuleLoader__.load({
  id: 'dsh-quick-delete',
  factory() {
    const SESSION_PATH = '/api/quick-delete/session'
    const WORKSPACE_PATH = '/api/quick-delete/workspace'
    const DICT = {
      zh: {
        'session.action': '快捷删除会话',
        'workspace.action': '快捷删除工作区',
        'session.confirm': '确定快捷删除会话「{name}」吗？\n\n会话及其子代理会话、旁支会话会从本机永久删除，不进入回收站。此操作不可恢复。',
        'workspace.confirm': '确定快捷删除工作区「{name}」吗？\n\n该工作区名下的全部会话及其子代理会话、旁支会话会被永久删除，不进入回收站。硬盘上的文件夹会保留。此操作不可恢复。',
        'session.working': '正在快捷删除会话…',
        'workspace.working': '正在快捷删除工作区…',
        'session.done': '已快捷删除会话「{name}」',
        'workspace.done': '已快捷删除工作区「{name}」',
        'failure': '快捷删除失败',
        'error': '快捷删除失败：{message}',
      },
      en: {
        'session.action': 'Quick delete session',
        'workspace.action': 'Quick delete workspace',
        'session.confirm': 'Quick delete session "{name}"?\n\nThe session, its subagent sessions, and its side conversations will be permanently removed from this computer, skipping the trash. This cannot be undone.',
        'workspace.confirm': 'Quick delete workspace "{name}"?\n\nAll sessions in this workspace and their subagent and side-conversation descendants will be permanently removed, skipping the trash. The folder on disk is kept. This cannot be undone.',
        'session.working': 'Deleting session permanently…',
        'workspace.working': 'Deleting workspace permanently…',
        'session.done': 'Permanently deleted session "{name}"',
        'workspace.done': 'Permanently deleted workspace "{name}"',
        'failure': 'Quick delete failed',
        'error': 'Quick delete failed: {message}',
      },
    }

    function currentMainSessionId(ctx) {
      try {
        const snapshot = ctx.sessions?.list?.getSnapshot?.()
        const byId = snapshot?.byId ?? {}
        for (const session of Object.values(byId)) {
          if ((session?.retainedBy?.mainView ?? 0) > 0) return session.id
        }
      } catch {
        /* The delete still works; the open Session is left to the host. */
      }
      return undefined
    }

    async function post(ctx, path, body) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json().catch(() => ({}))
      return { ok: response.ok, data }
    }

    async function afterDelete(ctx, currentId, deleted) {
      try {
        await ctx.sessions?.refresh?.()
      } catch {
        /* A failed list refresh does not undo a completed deletion. */
      }
      if (currentId !== undefined && Array.isArray(deleted) && deleted.includes(currentId)) {
        try {
          ctx.uiWorkspace?.startSession?.()
        } catch {
          /* The host owns the open-Session fallback. */
        }
      }
    }

    return {
      inject: ['contextMenus', 'locale', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('quick-delete', DICT), 'quick-delete: locale')
        const t = ctx.locale.bind('quick-delete')

        const notifyError = (error) => {
          const message = String(error?.message ?? error)
          ctx.contextMenus.notify(t('error', { message }))
        }

        async function deleteSession(target) {
          const name = target.displayTitle || target.sessionId
          if (!window.confirm(t('session.confirm', { name }))) return
          ctx.contextMenus.notify(t('session.working'))
          const currentId = currentMainSessionId(ctx)
          try {
            const { ok, data } = await post(ctx, SESSION_PATH, { id: target.sessionId })
            await afterDelete(ctx, currentId, data?.deleted)
            if (ok && data?.ok !== false) {
              ctx.contextMenus.notify(t('session.done', { name }), true)
            } else {
              notifyError(data?.error ?? new Error(`HTTP ${ok ? 'error' : 'request'}`))
            }
          } catch (error) {
            notifyError(error)
          }
        }

        async function deleteWorkspace(target) {
          const name = target.displayTitle || target.workspaceId
          if (!window.confirm(t('workspace.confirm', { name }))) return
          ctx.contextMenus.notify(t('workspace.working'))
          const currentId = currentMainSessionId(ctx)
          try {
            const { ok, data } = await post(ctx, WORKSPACE_PATH, { id: target.workspaceId })
            await afterDelete(ctx, currentId, data?.deleted)
            if (ok && data?.ok !== false) {
              ctx.contextMenus.notify(t('workspace.done', { name }), true)
            } else {
              notifyError(data?.error ?? new Error(`HTTP ${ok ? 'error' : 'request'}`))
            }
          } catch (error) {
            notifyError(error)
          }
        }

        ctx.effect(() => ctx.contextMenus.register({
          id: 'quick-delete.session',
          target: 'session',
          order: 700,
          observe: () => [ctx.locale],
          resolve: target => [{
            id: 'permanent',
            label: t('session.action'),
            icon: { key: 'workspace.delete' },
            danger: true,
            separatorBefore: true,
            afterContent: true,
            failureLabel: t('failure'),
            run: () => deleteSession(target),
          }],
        }), 'quick-delete: session menu')

        ctx.effect(() => ctx.contextMenus.register({
          id: 'quick-delete.workspace',
          target: 'workspace',
          order: 350,
          observe: () => [ctx.locale],
          resolve: target => [{
            id: 'permanent',
            label: t('workspace.action'),
            icon: { key: 'workspace.delete' },
            danger: true,
            separatorBefore: true,
            failureLabel: t('failure'),
            run: () => deleteWorkspace(target),
          }],
        }), 'quick-delete: workspace menu')
      },
    }
  },
})
