import fs from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, prune, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const RAW_DIR = path.resolve('build/raw');
const OUT_DIR = path.resolve('public/assets/models');
const MANIFEST_PATH = path.resolve('public/assets/models/manifest.json');

async function main() {
  await MeshoptEncoder.ready;
  await fs.mkdir(OUT_DIR, { recursive: true });

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

  const files = (await fs.readdir(RAW_DIR)).filter((f) => f.endsWith('.raw.glb')).sort();
  if (files.length === 0) {
    throw new Error(`No .raw.glb files found in ${RAW_DIR}. Run pnpm run assets:blender first.`);
  }

  const manifest = { generatedAt: new Date().toISOString(), totalBytes: 0, models: {} };

  for (const file of files) {
    const inPath = path.join(RAW_DIR, file);
    const outName = file.replace('.raw.glb', '.glb');
    const outPath = path.join(OUT_DIR, outName);

    const rawStat = await fs.stat(inPath);
    const doc = await io.read(inPath);

    await doc.transform(
      dedup(),
      weld(),
      prune(),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }),
      meshopt({ encoder: MeshoptEncoder, level: 'high' })
    );

    await io.write(outPath, doc);
    const outStat = await fs.stat(outPath);
    manifest.totalBytes += outStat.size;

    const meshCount = doc.getRoot().listMeshes().length;
    const nodeNames = doc.getRoot().listNodes().map((n) => n.getName());
    manifest.models[outName] = {
      rawKB: Number((rawStat.size / 1024).toFixed(1)),
      compressedKB: Number((outStat.size / 1024).toFixed(1)),
      ratio: Number((outStat.size / rawStat.size).toFixed(2)),
      meshes: meshCount,
      nodes: nodeNames,
    };
    console.log(
      `  [OPT] ${outName.padEnd(28)} ${(rawStat.size / 1024).toFixed(1).padStart(6)} KB -> ${(outStat.size / 1024)
        .toFixed(1)
        .padStart(6)} KB (${meshCount} meshes)`
    );
  }

  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  console.log(`\n=== Total Tier B GLB Payload: ${(manifest.totalBytes / 1024).toFixed(1)} KB ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
