
import { defineConfig } from 'vite'

export default defineConfig({
  define: {
    CESIUM_BASE_URL: JSON.stringify('/node_modules/cesium/Build/Cesium/')
  }
})
