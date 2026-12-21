import { addStep } from '@/app/agency/clients/actions'
import { Submit } from './Buttons'

export function AddStep({ clientId, sections }: { clientId: string; sections: string[] }) {
  const all = [...new Set([...sections, 'Getting started', 'Questionnaire', 'Access', 'Our setup'])]
  return (
    <form action={addStep.bind(null, clientId)} className="panel grid gap-4">
      <h2 className="m-0">Add a step</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>Step<input name="title" required maxLength={200} placeholder="e.g. Send us your price list" /></label>
        <label>Who does it<select name="owner"><option value="team">Our team</option><option value="client">The client (shows in their portal)</option></select></label>
        <label>Section<input name="section" list="ob-sections" defaultValue={sections.at(-1) ?? 'Getting started'} /><datalist id="ob-sections">{all.map((x) => <option key={x} value={x} />)}</datalist></label>
        <label>Due<input type="date" name="due" /></label>
      </div>
      <label>Details<textarea name="details" rows={2} placeholder="What’s needed, or how to do it" /></label>
      <div><Submit className="btn">Add step</Submit></div>
    </form>
  )
}
