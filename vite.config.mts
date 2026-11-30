import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";
import { defineConfig } from "vite";

const root = import.meta.dirname;

export default defineConfig(({ mode }) => ({
  root,
  plugins: [
    mode === "main" && {
      name: "package-dist",
      writeBundle() {
        const pkg = JSON.parse(
          readFileSync(join(root, "package.json"), "utf8"),
        );
        for (const key of ["devDependencies", "scripts", "packageManager"])
          delete pkg[key];
        pkg.version =
          process.env.RELEASE_VERSION?.trim().replace(/^v/, "") || pkg.version;
        pkg.qwqnt.inject = {
          main: "./main/index.js",
          preload: "./preload/index.js",
          renderer: "./renderer/index.js",
        };
        writeFileSync(
          join(root, "dist/package.json"),
          JSON.stringify(pkg, null, 2),
        );
        for (const file of ["LICENSE", "README.md"])
          copyFileSync(join(root, file), join(root, "dist", file));
      },
    },
  ],
  build: {
    minify: true,
    ...(mode === "main" && { ssr: true, target: "node23" }),
    outDir: `dist/${mode}`,
    lib: {
      entry: `src/${mode}/index.ts`,
      formats: [mode === "renderer" ? "iife" : "cjs"],
      name: "qwqntNudgeRenderer",
      fileName: () => "index.js",
    },
    rolldownOptions: { external: ["electron", /^node:/, ...builtinModules] },
  },
}));
