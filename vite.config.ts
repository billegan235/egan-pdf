import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function copyPdfJsAssetsPlugin(): Plugin {
  const copyAssets = (outDir: string) => {
    const srcRoot = path.resolve("node_modules/pdfjs-dist");
    const destRoot = path.resolve(outDir, "pdfjs");
    for (const folder of ["cmaps", "standard_fonts"]) {
      const src = path.join(srcRoot, folder);
      const dest = path.join(destRoot, folder);
      if (fs.existsSync(src)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.cpSync(src, dest, { recursive: true });
      }
    }
  };

  return {
    name: "copy-pdfjs-assets",
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const reqPath = (req.url || "").split("?")[0].replace(/^\/+/, "");
        const target = path.resolve("node_modules/pdfjs-dist", reqPath);
        const allowedRoot = path.resolve("node_modules/pdfjs-dist");
        if (target.startsWith(allowedRoot) && fs.existsSync(target) && fs.statSync(target).isFile()) {
          res.setHeader("Content-Type", "application/octet-stream");
          fs.createReadStream(target).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      copyAssets("dist");
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), copyPdfJsAssetsPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5176,
    strictPort: true,
  },
  optimizeDeps: {
    exclude: ["pdfjs-dist"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
