/* Room photos in the pretend house: memory only, separate from its TV album. */
const KINDS = ['living', 'kitchen', 'dining', 'bedroom', 'kids', 'bathroom', 'office', 'hallway', 'laundry', 'garage', 'garden', 'basement', 'house']

export function roomBackgrounds(ambient, rooms, push) {
  const files = new Map()
  ambient.backgrounds = {}
  ambient.pictures = {}
  return (req, res, path) => {
    if (!path.startsWith('/backgrounds/')) return false
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (path.startsWith('/backgrounds/photos/') && req.method === 'GET') {
      const file = files.get(path.slice('/backgrounds/photos/'.length))
      if (!file) json(404, { detail: 'No such photo.' })
      else { res.writeHead(200, { 'Content-Type': file.type }); res.end(file.bytes) }
      return true
    }
    const choosing = path.endsWith('/picture')
    const target = decodeURIComponent(path.slice('/backgrounds/'.length, choosing ? -'/picture'.length : undefined))
    if (target !== 'home' && !(target.startsWith('room:') && rooms.some(r => r.id === target.slice(5) && r.id !== 'unassigned'))) {
      json(404, { detail: 'That room is no longer here.' }); return true
    }
    if (choosing) {
      if (req.method !== 'PUT') { json(405, { detail: 'Not supported.' }); return true }
      let picture = null
      try { picture = JSON.parse(new TextDecoder().decode(req.bytes ?? new Uint8Array())).picture ?? null } catch { /* an empty body follows the name */ }
      if (picture !== null && picture !== 'plain' && !KINDS.includes(picture)) { json(400, { detail: 'That picture is no longer here.' }); return true }
      if (picture === null) delete ambient.pictures[target]
      else ambient.pictures[target] = picture
      push({ type: 'ambient', ambient }); json(200, ambient.pictures)
      return true
    }
    const old = ambient.backgrounds[target]
    if (req.method === 'DELETE') delete ambient.backgrounds[target]
    else if (req.method === 'POST') {
      const bytes = req.bytes
      const type = bytes?.[0] === 255 && bytes?.[1] === 216 ? 'image/jpeg' : bytes?.[0] === 137 && bytes?.[1] === 80 ? 'image/png' : null
      if (!type || bytes.length > 8 * 1024 * 1024) { json(400, { detail: 'That photo couldn’t be saved.' }); return true }
      const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16)
      files.set(id, { bytes, type }); ambient.backgrounds[target] = id
    } else { json(405, { detail: 'Not supported.' }); return true }
    if (old) files.delete(old)
    push({ type: 'ambient', ambient }); json(200, ambient.backgrounds)
    return true
  }
}
