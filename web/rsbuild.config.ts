import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig, loadEnv } from '@rsbuild/core'
import { pluginReact } from '@rsbuild/plugin-react'
import { pluginTailwindcss } from '@rsbuild/plugin-tailwindcss'
import { tanstackRouter } from '@tanstack/router-plugin/rspack'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig(({ envMode }) => {
  const env = loadEnv({ mode: envMode, prefixes: ['VITE_'] })
  const serverUrl =
    process.env.VITE_REACT_APP_SERVER_URL ||
    env.rawPublicVars.VITE_REACT_APP_SERVER_URL ||
    'http://localhost:3000'

  const isProd = envMode === 'production'
  const devProxy = Object.fromEntries(
    (['/api', '/v1', '/mj', '/pg','/robots.txt','/sitemap.xml'] as const).map((key) => [
      key,
      { target: serverUrl, changeOrigin: true },
    ])
  ) as Record<string, { target: string; changeOrigin: boolean }>

  return {
    plugins: [pluginReact(), pluginTailwindcss({ optimize: false })],
    // Rsbuild 2: replaces deprecated `performance.chunkSplit` (RSPack 2 aligned)
    splitChunks: {
      preset: 'default',
      cacheGroups: {
        'vendor-react': {
          test: /node_modules[\\/](react|react-dom)[\\/]/,
          name: 'vendor-react',
          chunks: 'all',
          priority: 0,
          enforce: true,
        },
        'vendor-ui-primitives': {
          test: /node_modules[\\/](@base-ui|@radix-ui)[\\/]/,
          name: 'vendor-ui-primitives',
          chunks: 'all',
          priority: 0,
          enforce: true,
        },
        'vendor-tanstack': {
          test: /node_modules[\\/]@tanstack[\\/]/,
          name: 'vendor-tanstack',
          chunks: 'all',
          priority: 0,
          enforce: true,
        },
      },
    },
    source: {
      entry: {
        index: './src/main.tsx',
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    html: {
      template: './index.html',
      favicon: './public/cxy/site-icon.svg',
    },
    server: {
      host: '0.0.0.0',
      strictPort: false,
      proxy: devProxy,
      // Use the same document policy during development. Keep the local
      // Rspack environment, entry tags and HMR, replacing only server content.
      setup: ({server,action})=>{
        if(action!=='dev')return
        const backend=new URL(serverUrl)
        server.middlewares.use(async(req,res,next)=>{
          const raw=req.url||''
          if(!['GET','HEAD'].includes(req.method||'') || !/^\/(?!\/)/.test(raw) ||
            raw.includes('\\') || req.headers['x-cxy-preview'] ||
            /^\/(api|v1[^/]*|mj|pg|static|cxy|assets|__[^/]*|sockjs-node)(?:\/|\?|$)/.test(raw) ||
            /\.[a-z0-9]{1,8}(?:[?#]|$)/i.test(raw) && !raw.startsWith('/pricing/')) return next()
          try{
            const target=new URL(raw,backend.origin)
            if(target.origin!==backend.origin) return next()
            // Never forward cookies, credentials or account-specific queries.
            const allowed=target.pathname==='/wallet'?['view','show_history']:target.pathname==='/profile'?['view']:[]
            for(const key of [...target.searchParams.keys()]) if(!allowed.includes(key)) target.searchParams.delete(key)
            const upstream=await fetch(target,{
              headers:{Accept:'text/html','x-cxy-preview':'1'},redirect:'manual',signal:AbortSignal.timeout(3500),
            })
            if(!upstream.headers.get('content-type')?.includes('text/html')) return next()
            const rendered=await upstream.text()
            let body=rendered
            if(rendered.includes('id="root"')){
              const head=rendered.match(/<!--cxy-head-start-->[\s\S]*?<!--cxy-head-end-->/)?.[0]
              if(!head) return next()
              const markup=rendered.match(/<!--cxy-body-start-->[\s\S]*?<!--cxy-body-end-->/)?.[0]||''
              const html=await server.environments.web.getTransformedHtml('index')
              body=html.replace(/<!--cxy-head-start-->[\s\S]*?<!--cxy-head-end-->/,()=>head)
                       .replace(/<div id="root"[^>]*>/,root=>root+markup)
            }
            res.statusCode=upstream.status
            res.setHeader('Content-Type','text/html; charset=utf-8')
            res.setHeader('Cache-Control','no-store')
            const robots=upstream.headers.get('x-robots-tag')
            if(robots)res.setHeader('X-Robots-Tag',robots)
            res.end(req.method==='HEAD'?undefined:body)
          }catch {next()}
        })
      },
    },
    output: {
      // Production optimizations
      minify: isProd,
      target: 'web',
      distPath: {
        root: 'dist',
        favicon: 'cxy',
      },
      // Rely on Rsbuild default legalComments ("linked" → per-chunk *.LICENSE.txt) in all modes.
      // Do not set "none" in production: that strips minifier-preserved third-party notices and
      // extracted license files, which some distributions require for open-source compliance.
    },
    performance: {
      // Remove console in production
      removeConsole: isProd ? ['log'] : false,
      buildCache: false,
    },
    tools: {
      rspack: {
        plugins: [
          tanstackRouter({
            target: 'react',
            // Keep feature bundles out of the public hot path in both builds.
            autoCodeSplitting: true,
          }),
        ],
      },
    },
  }
})
