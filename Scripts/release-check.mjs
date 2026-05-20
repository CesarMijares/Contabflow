import { spawn } from 'node:child_process';

const withBuild = process.argv.includes('--with-build');
const withTests = process.argv.includes('--with-tests') || withBuild;
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const checks = [
  {
    name: 'TypeScript SaaS',
    command: npmCommand,
    args: ['run', 'typecheck'],
  },
  {
    name: 'TypeScript landing',
    command: npmCommand,
    args: ['--prefix', 'landing', 'run', 'typecheck'],
  },
  {
    name: 'ESLint',
    command: npmCommand,
    args: ['run', 'lint'],
  },
  ...(withTests
    ? [
        {
          name: 'Pruebas contables y API',
          command: npmCommand,
          args: ['run', 'test:accounting'],
        },
      ]
    : []),
  ...(withBuild
    ? [
        {
          name: 'Build SaaS',
          command: npmCommand,
          args: ['run', 'build'],
        },
        {
          name: 'Build landing',
          command: npmCommand,
          args: ['--prefix', 'landing', 'run', 'build'],
        },
      ]
    : []),
];

const run = ({ name, command, args }) =>
  new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const isWindows = process.platform === 'win32';
    console.log(`\n[release-check] ${name}`);
    console.log(`[release-check] $ ${[command, ...args].join(' ')}`);

    const child = spawn(isWindows ? [command, ...args].join(' ') : command, isWindows ? [] : args, {
      cwd: process.cwd(),
      stdio: 'inherit',
      shell: isWindows,
    });

    child.on('error', reject);
    child.on('exit', (code) => {
      const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
      if (code === 0) {
        console.log(`[release-check] OK ${name} (${elapsed}s)`);
        resolve();
        return;
      }

      reject(new Error(`${name} fallo con codigo ${code}`));
    });
  });

console.log(
  `[release-check] Iniciando verificacion${withBuild ? ' completa con build' : ' sin build'}${
    withTests ? ' y con pruebas' : ''
  }.`
);

if (!withTests) {
  console.log('[release-check] Nota: ejecuta npm run test:accounting para pruebas contables/API.');
}

try {
  for (const check of checks) {
    await run(check);
  }

  console.log('\n[release-check] Todo paso correctamente.');
} catch (error) {
  console.error(`\n[release-check] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
