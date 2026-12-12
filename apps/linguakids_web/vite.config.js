import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from '@tailwindcss/vite';
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const requirePackage = createRequire(import.meta.url);
const ocrModels = Object.fromEntries(["eng","fil"].map(language => [
  `/assets/photo-ocr/${language}.traineddata.gz`,
  requirePackage.resolve(`@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`),
]));

function photoOcrModels() {
  return {
    name: "linguakids-photo-ocr-models",
    configureServer(server) {
      server.middlewares.use((request,response,next)=>{
        if (!Object.hasOwn(ocrModels,request.url)) return next();
        response.setHeader("Content-Type","application/gzip");
        response.end(readFileSync(ocrModels[request.url]));
      });
    },
    generateBundle() {
      for (const [url,path] of Object.entries(ocrModels)) {
        this.emitFile({type:"asset",fileName:url.slice(1),source:readFileSync(path)});
      }
    },
  };
}

function guardProductionQuizKeys() {
  return {
    name: "linguakids-production-quiz-keys",
    generateBundle(_options, bundle) {
      const demoSource = /\/(?:content\/missions\/(?:grade-mission-extensions|guardian-mission-expansion)\.json|src\/(?:preview\.(?:js|jsx)|preview-curriculum\.json|adventure\/(?:preview-missions\.js|home-curriculum\.(?:json|js))))(?:$|\?)/;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.moduleIds.some(id => demoSource.test(id.replaceAll("\\", "/")))) {
          this.error("The production bundle includes the demo quiz catalog.");
        }
      }
    },
  };
}

export default defineConfig(({mode}) => {
  const demo = mode === "preview" || mode === "development";
  return {
    plugins: [react(), tailwindcss(), photoOcrModels(), ...(demo ? [] : [guardProductionQuizKeys()])],
    build: {
      cssMinify: false,
      sourcemap: false,
      manifest: true,
      rolldownOptions: {
        input: {
          index: resolve("index.html"),
          offline: resolve("offline.html"),
          ...(demo ? {adventure: resolve("adventure-preview.html")} : {}),
        },
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test-setup.js"],
      restoreMocks: true,
      testTimeout: 25000,
    },
  };
});
