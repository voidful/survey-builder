import {build} from "esbuild";
import {cp, mkdir, readFile, writeFile} from "node:fs/promises";

const result = await build({
  entryPoints: {survey: "src/index.js"},
  outdir: "build",
  bundle: true, minify: true, metafile: true,
  entryNames: "[name]-[hash]", target: "es2020",
  loader: {".js": "jsx"}, jsx: "automatic",
  define: {"process.env.NODE_ENV": '"production"'}
});
await mkdir("build", {recursive: true});
await cp("public", "build", {recursive: true, filter: name => name !== "public/index.html"});
const assets = Object.keys(result.metafile.outputs);
const filename = ext => assets.find(f => f.endsWith(ext)).slice("build/".length);
const html = (await readFile("public/index.html", "utf8"))
  .replace("{{script}}", filename(".js")).replace("{{style}}", filename(".css"));
await writeFile("build/index.html", html);
console.log("Built", assets.join(", "));
