// Runs the development app. `pnpm macos --help` lists the options.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const HELP = `Usage: pnpm macos [options]

Runs Vivo Dev, against the vivo built in ../vivo-cli (cargo build there first).

  --installed   use the vivo on your PATH instead
  --state <dir> read this vivo state directory (VIVO_STATE_DIR) instead of your own
  --show        open the panel at start, so you can look at it without clicking the icon
  -h, --help    show this`;

/** The environment the app is started with. Only debug builds read VIVO_BIN. */
export function plan(argv, inherited, root) {
  const { values } = parseArgs({
    args: argv.filter((a) => a !== '--'),
    options: { installed: { type: 'boolean' }, state: { type: 'string' }, show: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) return { help: true };
  const env = { ...inherited };
  const built = resolve(root, '../vivo-cli/target/debug/vivo');
  if (!values.installed) {
    if (!existsSync(built)) return { error: `There is no ${built}. Run cargo build in ../vivo-cli, or pass --installed.` };
    env.VIVO_BIN = built;
  }
  if (values.state) env.VIVO_STATE_DIR = resolve(values.state);
  if (values.show) env.VIVO_TRAY_SHOW = '1';
  return { env };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const result = plan(process.argv.slice(2), process.env, root);
  if (result.help) {
    console.log(HELP);
  } else if (result.error) {
    console.error(result.error);
    process.exit(1);
  } else {
    const child = spawn('pnpm', ['tauri', 'dev', '--config', 'src-tauri/tauri.dev.conf.json'], { cwd: root, env: result.env, stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code ?? 0));
  }
}
