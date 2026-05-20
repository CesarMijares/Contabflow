import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const roots = ['src/app', 'src/components', 'landing/app'];
const outputDir = 'reports';
const outputFile = join(outputDir, 'performance-inventory.json');

const walk = (dir, files = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
      continue;
    }

    if (/\.(tsx|ts|css)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }

  return files;
};

const read = (filePath) => readFileSync(filePath, 'utf8');
const isClientComponent = (source) => /^['"]use client['"];?/m.test(source);
const lineCount = (source) => source.split(/\r?\n/).length;

const files = roots.flatMap((root) => walk(root)).map((filePath) => {
  const source = read(filePath);
  const sizeBytes = statSync(filePath).size;
  return {
    path: relative(process.cwd(), filePath).replace(/\\/g, '/'),
    sizeBytes,
    lines: lineCount(source),
    clientComponent: isClientComponent(source),
    dynamicImports: (source.match(/import\(/g) ?? []).length,
    directFirebaseImports: /from ['"]firebase\//.test(source),
  };
});

const largestFiles = [...files].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 25);
const largestClientComponents = files
  .filter((file) => file.clientComponent)
  .sort((a, b) => b.sizeBytes - a.sizeBytes)
  .slice(0, 25);
const directFirebaseImports = files.filter((file) => file.directFirebaseImports);

const summary = {
  generatedAt: new Date().toISOString(),
  totals: {
    files: files.length,
    clientComponents: files.filter((file) => file.clientComponent).length,
    directFirebaseImports: directFirebaseImports.length,
  },
  largestFiles,
  largestClientComponents,
  directFirebaseImports,
};

mkdirSync(outputDir, { recursive: true });
writeFileSync(outputFile, `${JSON.stringify(summary, null, 2)}\n`);

console.log(`[performance-inventory] Archivo generado: ${outputFile}`);
console.log(`[performance-inventory] Archivos revisados: ${summary.totals.files}`);
console.log(`[performance-inventory] Client components: ${summary.totals.clientComponents}`);
console.log(`[performance-inventory] Imports directos Firebase: ${summary.totals.directFirebaseImports}`);
console.log('[performance-inventory] Top 5 archivos grandes:');
for (const file of largestFiles.slice(0, 5)) {
  console.log(`- ${file.path} (${file.sizeBytes} bytes, ${file.lines} lineas)`);
}
