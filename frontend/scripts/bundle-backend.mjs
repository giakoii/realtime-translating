// Collects what the installed desktop app needs to run the backend by itself.
import { execFileSync, execSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../../..')
const backend = join(root, 'backend')
const target = join(root, 'frontend/src-tauri/backend')
const javaHome = process.env.JAVA_HOME
if (!javaHome) throw new Error('Set JAVA_HOME to JDK 25 before building the installer.')

const maven = join(backend, 'mvnw.cmd')
execSync(`"${maven}" -B -ntp -q package -DskipTests`, { cwd: backend, stdio: 'inherit' })
const jars = readdirSync(join(backend, 'target')).filter(name => /^realtime-translator-.*\.jar$/.test(name))
if (jars.length !== 1) throw new Error(`Expected one backend jar, found: ${jars.join(', ') || 'none'}`)

rmSync(target, { recursive: true, force: true })
mkdirSync(target, { recursive: true })
copyFileSync(join(backend, 'target', jars[0]), join(target, 'app.jar'))
copyFileSync(join(root, 'compose.yaml'), join(target, 'compose.yaml'))
execFileSync(join(javaHome, 'bin/jlink'), [
  '--add-modules', 'java.se,jdk.unsupported,jdk.crypto.ec,jdk.zipfs',
  '--strip-debug', '--no-header-files', '--no-man-pages', '--compress', 'zip-6',
  '--output', join(target, 'runtime'),
], { stdio: 'inherit' })
console.log(`Backend ready in ${target}`)
