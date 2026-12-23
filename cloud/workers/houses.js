// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* houses.elyir.app, the Elyir Home app's first address, where phones that never moved still keep their passes. It
   answers with exactly what Pages serves at home.elyir.com (cloud/terraform/names.tf says why it can't be a Pages
   domain of its own), so one publish (tools/publish-houses.sh) reaches both. */
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const asked = url.host
    url.host = env.PAGES
    const r = await fetch(new Request(url, request), { redirect: 'manual' })
    const to = r.headers.get('Location')
    if (!to || !to.includes(env.PAGES)) return r
    const out = new Response(r.body, r)
    out.headers.set('Location', to.replace(env.PAGES, asked))
    return out
  },
}
