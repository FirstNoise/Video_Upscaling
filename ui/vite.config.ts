import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import path from "path";

export default defineConfig(({ mode }) => ({
  plugins: [react(), svgr()],

  // ⚙️ 개발 서버 (Tauri 호환)
  server: {
    port: 5173,
    strictPort: true,
    open: false,
  },

  // ⚙️ 빌드 설정
  build: {
    outDir: "dist",
    emptyOutDir: true,

    // ✅ 멀티 페이지 빌드 추가 (메인 + 설정창)
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        settings: path.resolve(__dirname, "dialogs/settings.html"),
      },
    },
  },

  base: "./",
  clearScreen: false,

  // ⚙️ 개발 모드 플래그
  define: {
    __DEV__: mode === "development",
  },
}));
