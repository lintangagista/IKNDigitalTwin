import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const cesiumSource = 'node_modules/cesium/Build/Cesium'

export default defineConfig({
  define: {
    CESIUM_BASE_URL: JSON.stringify('/cesium'),
  },
  plugins: [
    viteStaticCopy({
      targets: [
        { src: `${cesiumSource}/ThirdParty`, dest: 'cesium', rename: { stripBase: true } },
        { src: `${cesiumSource}/Workers`, dest: 'cesium', rename: { stripBase: true } },
        { src: `${cesiumSource}/Assets`, dest: 'cesium', rename: { stripBase: true } },
        { src: `${cesiumSource}/Widgets`, dest: 'cesium', rename: { stripBase: true } },
      ],
    }),
  ],
})