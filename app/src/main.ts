// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createApp } from 'vue'
import { vHold } from './hold'
import '@fontsource-variable/instrument-sans'
/* Wall's own typeface, and the only layout that brings one. Loaded with the
   rest rather than when the layout is picked: it is one variable face, the same
   order of weight as the one already here, and a panel that swapped its type a
   second after waking would be worse than one that carries 30KB it might not
   use. See layout.ts for why a layout gets to decide this at all. */
import '@fontsource-variable/plus-jakarta-sans'
/* The resting TV's titles and cards (design/tv-moments/): one face at one weight, Latin only, about 25KB. */
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource-variable/nunito'
import '@fontsource-variable/manrope'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/outfit'
import './panel.css'
import './styles.css'
import App from './App.vue'
import SetupWifi from './SetupWifi.vue'
import { onSetupWifi } from './wifi'
import NestPage from './NestPage.vue'
/* On the hub's own Wi-Fi only the one question is asked, and none of the house is loaded behind it. */
/* Nest's steps on a computer are a job of their own, for somebody who may not be one of the house's phones (design/nest/). */
createApp(onSetupWifi(location) ? SetupWifi : location.pathname === '/nest' ? NestPage : App).directive('hold', vHold).mount('#app')
