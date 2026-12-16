/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { createApp, vaporInteropPlugin } from 'vue'
import App from './App.vue'
import './styles/main.css'

// 规范 1.2：Vapor 与 VDOM（reka-ui）混用必须注册互操作插件。
createApp(App).use(vaporInteropPlugin).mount("#app")
