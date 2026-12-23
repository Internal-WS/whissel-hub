// The account audit log: who made, changed, locked or removed whose login, who connected or disconnected Claude or Grok,
// who changed a workflow's QA people or checklists, and which super admin viewed the hub as whom (view_as.start / .stop). Shown to super admins on each person's page (workflow changes on the page of the person who made them).
// Never put a password (or anything like one) in `details`.
import 'server-only'
import { db } from '@/db'
import { auditLog } from '@/db/schema'

type Person = { id: string; name?: string | null; username: string }

export async function audit(actor: Person | null, action: string, target: Person | null, details: Record<string, unknown> = {}) {
  await db.insert(auditLog).values({
    actorId: actor?.id ?? null, actor: actor ? actor.name || actor.username : 'system',
    action, targetUserId: target?.id ?? null, target: target?.username ?? null, details,
  })
}

export const AUDIT_LABEL: Record<string, string> = {
  'view_as.start': 'Viewed the hub as', 'view_as.stop': 'Stopped viewing as',
  'user.create': 'Login made', 'user.update': 'Details changed', 'user.role': 'Role or QA steps changed',
  'user.password_reset': 'Password reset', 'user.password_change': 'Changed their own password', 'user.locked': 'Locked after too many wrong passwords',
  'user.unlock': 'Unlocked', 'user.signout_all': 'Signed out everywhere', 'user.deactivate': 'Deactivated', 'user.reactivate': 'Reactivated',
  'user.delete': 'Deleted', 'user.access_add': 'Given portal access', 'user.access_role': 'Portal access changed', 'user.access_remove': 'Portal access removed', 'user.page_access': 'Page access changed',
  'workflow.owner': 'Changed who does a QA check', 'workflow.checklist': 'Changed a QA checklist',
  'app.connect': 'Connected an app', 'app.disconnect': 'Disconnected an app',
  'skill.upload': 'Uploaded a Claude skill', 'skill.resend': 'Sent a Claude skill again', 'skill.version': 'Changed a Claude skill’s version',
  'skill.use': 'Changed the writing skill', 'skill.link': 'Linked a Claude skill', 'skill.remove': 'Removed a Claude skill',
}
