// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A house's door: one Durable Object per house, which introduces a phone to its hub (docs/away-direct.md).

   The hub keeps one WebSocket open here, hibernated while quiet so it costs nothing. A phone's call is one message
   handed to the hub and the hub's one reply handed back: the knock that proves which phone it is, then the WebRTC
   offer and answer. What they say is the hub's and the phone's; the object reads none of it, holds nothing between
   calls, and is out of the path once the two are connected. The Worker has already checked that the house is carried
   and that the hub holds the house's key before anything reaches here. */
import { DurableObject } from 'cloudflare:workers'

export type Env = { DOORS: DurableObjectNamespace<Door>; CALL_WAIT?: string }
type Reply = { body: unknown; turn: boolean }
type Waiting = { resolve: (r: Reply) => void; timer: ReturnType<typeof setTimeout> }

const CALL_WAIT = 15_000
export const QUIET = 'ping', ANSWER = 'pong'

export class Door extends DurableObject<Env> {
  private waiting = new Map<string, Waiting>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(QUIET, ANSWER))
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path === '/hub') return this.hub()
    if (path === '/call') return this.call(request)
    return new Response(null, { status: 404 })
  }

  /** The hub's end. A newer connection replaces an older one: the hub that dialed last is the one that answers. */
  private hub(): Response {
    for (const old of this.ctx.getWebSockets('hub')) old.close(4000, 'replaced')
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server, ['hub'])
    return new Response(null, { status: 101, webSocket: client })
  }

  private async call(request: Request): Promise<Response> {
    const [hub] = this.ctx.getWebSockets('hub')
    if (!hub) return Response.json({ detail: "The house isn't answering just now." }, { status: 503 })
    const id = crypto.randomUUID()
    const { body, from } = await request.json<{ body: unknown; from: string }>()
    const wait = Number(this.env.CALL_WAIT) || CALL_WAIT
    const reply = await new Promise<Reply | null>(resolve => {
      const timer = setTimeout(() => { this.waiting.delete(id); resolve(null) }, wait)
      this.waiting.set(id, { resolve, timer })
      try { hub.send(JSON.stringify({ call: id, from, body })) } catch { clearTimeout(timer); this.waiting.delete(id); resolve(null) }
    })
    if (!reply) return Response.json({ detail: "The house didn't answer in time." }, { status: 504 })
    return Response.json(reply)
  }

  async webSocketMessage(_ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string') return
    let m: { answer?: unknown; body?: unknown; turn?: unknown }
    try { m = JSON.parse(message) } catch { return }
    const w = typeof m.answer === 'string' ? this.waiting.get(m.answer) : undefined
    if (!w) return
    clearTimeout(w.timer)
    this.waiting.delete(m.answer as string)
    w.resolve({ body: m.body ?? null, turn: m.turn === true })
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code === 1005 ? 1000 : code, 'closed') } catch { /* already closed */ }
  }
}
