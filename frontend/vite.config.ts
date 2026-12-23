/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// 产物按 /ui/ 路径提供，与主干 core/web.ts 的静态路由保持一致。
// 禁止外部 CDN：所有依赖都在构建期打包进本地产物。
export default defineConfig({
  base: "/ui/",
  plugins: [vue(), tailwindcss()],
  // 保留产物中的版权与 SPDX 注释（Vite 默认 legalComments: "none" 会删除）。
  esbuild: { legalComments: "inline" },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: '../core/ui',
    emptyOutDir: false,
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: 4096,
    rollupOptions: {
      // 新版控制台独立入口（/new），默认 / 仍是旧版 core/ui/index.html。
      input: fileURLToPath(new URL('./console.html', import.meta.url)),
      output: {
        entryFileNames: "console.js",
        chunkFileNames: "[name].js",
        assetFileNames: "[name][extname]",
        // 构建产物随主仓跟踪，保留版权与 SPDX 声明（仓库规则会检查新增 JS 源码）。
        banner: "/*! Copyright (c) 2026 iinukami and contributors.\n * SPDX-License-Identifier: AGPL-3.0-only\n * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.\n */",
      },
    },
  },
})
